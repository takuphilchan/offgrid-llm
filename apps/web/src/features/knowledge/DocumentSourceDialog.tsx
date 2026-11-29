import {useSetupHandoff} from '../../lib/setup-handoff';
import {useChatCapabilities} from '../chat/useChatCapabilities';
import {useDraftScope} from '../../lib/draft-scope';
import {knowledgeUnitLabels} from '../../i18n/knowledge-locators';
import { useEffect, useMemo, useRef, useState } from 'react';
import {DocumentReader} from '../chat/DocumentReader';
import type {ReaderSource} from '../chat/DocumentWorkspace';
import { api, type DocumentCitation } from '../../api/client';
import { useI18n } from '../../i18n';
import { workflow } from '../../i18n/workflow';
import { knowledgeOriginal, sourceClose } from '../../i18n/knowledge-original';
import { DocumentEvidenceNotice } from '../../components/DocumentEvidenceNotice';
import { DocumentReview } from '../chat/DocumentReview';
import { documentReview } from '../../i18n/document-review';
import {workspaceManagement} from '../../i18n/workspace-management';
import {DocumentFileIcon} from '../chat/DocumentFileIcon';
import {Icon} from '../../components/Icon';
import {restoreFocus} from '../../lib/restore-focus';
import './document-source.css';

export function DocumentSourceDialog({ id, citation, close, askDocument }: { id: string; citation?: DocumentCitation; close: () => void; askDocument?: () => void }) {
 const { messages: text, locale } = useI18n();
 const handoff=useSetupHandoff(),{sourceScopes}=useChatCapabilities(useDraftScope());
 const ask=(revision:string,page?:number,block?:import('../../api/client').DocumentBlock)=>{if(!source||!sourceScopes)return;handoff.askKnowledge([{id,name:source.document.name,revision,page,block_ids:block?[block.id]:undefined,scopeLabel:page?knowledgeUnitLabels[locale].page+' '+page:block?.text.slice(0,64)}]);close();};
 const copy = workflow[locale], original = knowledgeOriginal(locale);
 const ref = useRef<HTMLDialogElement>(null);
 const transfer = useRef<AbortController | null>(null);
 const objectURL = useRef('');
 const [source, setSource] = useState<Awaited<ReturnType<typeof api.documentSource>>>();
 const [error, setError] = useState('');
 const [downloadError, setDownloadError] = useState('');
 const [downloading, setDownloading] = useState(false);
 const [review, setReview] = useState(false), [reviewOpened, setReviewOpened] = useState(false);
 useEffect(() => {
  const dialog = ref.current!; let disposed = false;
  const controller = new AbortController();
  const previous = document.activeElement as HTMLElement | null;
  setSource(undefined); setError(''); setDownloadError(''); setDownloading(false); setReview(false); setReviewOpened(false);
  dialog.showModal();
  void api.documentSource(id, citation, controller.signal).then(value => {
   // Older services ignore citation parameters. Never label their document
   // prefix as the requested passage.
   if (value?.document?.id !== id || typeof value.document.name !== 'string' || typeof value.content !== 'string' || (citation && value.citation_verified !== true)) {
    throw new Error(copy.sourceMissing);
   }
   if (!disposed) setSource(value);
  })
   .catch(reason => { if (!disposed) setError(reason instanceof Error ? reason.message : copy.sourceMissing); });
  return () => {
   disposed = true; controller.abort(); transfer.current?.abort();
   if (objectURL.current) URL.revokeObjectURL(objectURL.current);
   objectURL.current = ''; dialog.close(); restoreFocus(previous);
  };
 }, [id, citation]);
 const readerSource=useMemo<ReaderSource|undefined>(()=>source?.document.original_retained&&source.document.extraction_revision?{name:source.document.name,path:'/v1/documents/source?'+new URLSearchParams({id,format:'preview'}),documentId:id,extractionRevision:source.document.extraction_revision,sha256:citation?.source_sha256,citation,verifiedText:citation?source.content:undefined,original:()=>api.documentOriginal(id)}:undefined,[source,id,citation]);
 const download = async () => {
  if (!source?.document.original_retained || downloading) return;
  const controller = new AbortController(); transfer.current = controller;
  setDownloading(true); setDownloadError('');
  try {
   const blob = await api.documentOriginal(id, controller.signal);
   if (controller.signal.aborted) return;
   if (objectURL.current) URL.revokeObjectURL(objectURL.current);
   objectURL.current = URL.createObjectURL(blob);
   const link = document.createElement('a'); link.href = objectURL.current;
   link.download = source.document.name; link.click();
  } catch (reason) {
   if (!controller.signal.aborted) setDownloadError(reason instanceof Error ? reason.message : text.common.error);
  } finally { if (!controller.signal.aborted) setDownloading(false); }
 };
 const chatAction = source && askDocument && <button type="button" className="secondary-button source-ask" onClick={askDocument}><Icon name="chat" size={16}/>{workspaceManagement(locale).askKnowledge}</button>;
 return <dialog closedby="any" ref={ref} className={`document-source-dialog ${readerSource?'document-source-reader-dialog':'source-text-dialog'}`} aria-label={copy.sourceTitle} onCancel={event => { event.preventDefault(); close(); }}>
  {readerSource ? <>
    <DocumentReader key={JSON.stringify([id,readerSource.extractionRevision,citation])} source={readerSource} close={close} selectPage={sourceScopes?page=>ask(readerSource.extractionRevision!,page):undefined} selectBlock={sourceScopes?(revision,block)=>ask(revision,undefined,block):undefined}/>
    {chatAction && <footer className="source-reading-footer">{chatAction}</footer>}
  </> : <>
  <header>{source && <DocumentFileIcon name={source.document.name}/>}<h2 dir="auto">{source?.document.name ?? copy.sourceTitle}</h2><button autoFocus className="icon-button" aria-label={sourceClose[locale]} title={sourceClose[locale]} onClick={close}><Icon name="close" size={18}/></button></header>
  {error ? <p role="alert">{error}</p> : !source ? <p role="status">{text.common.loading}</p> : <>
   {source.document.extraction_revision && <div className="document-review-tabs" role="group" aria-label={copy.sourceTitle}>
    <button className="text-button" aria-pressed={!review} onClick={() => setReview(false)}>{copy.sourceTitle}</button>
    <button className="text-button" aria-pressed={review} onClick={() => { setReview(true); setReviewOpened(true); }}>{documentReview(locale).title}</button>
   </div>}
   <div className="source-reading-body">
    <DocumentEvidenceNotice evidence={source.document.evidence}/>
    {source.truncated && <p role="status">{copy.sourceTruncated}</p>}
    <pre dir="auto" tabIndex={0} hidden={review}>{source.content}</pre>
    {reviewOpened && <div hidden={!review}><DocumentReview key={id + source.document.extraction_revision} id={id} revision={source.document.extraction_revision} highlight={citation ? source.content : ''} selectBlock={sourceScopes?(revision,block)=>ask(revision,undefined,block):undefined}/></div>}
   </div>
   <footer className="source-reading-footer">
    {source.document.original_retained ? <button className="text-button" disabled={downloading} onClick={() => void download()}>{downloading ? text.common.loading : original.download}</button> : <span>{original.missing}</span>}
    {downloadError && <p role="alert">{downloadError}</p>}{chatAction}
   </footer>
  </>}
  </>}
 </dialog>;
}
