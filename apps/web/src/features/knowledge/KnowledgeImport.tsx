import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, APIError, type RAGStatus } from '../../api/client';
import { Icon } from '../../components/Icon';
import { useI18n } from '../../i18n';
import { knowledgeImport } from '../../i18n/knowledge-import';
import './knowledge-import.css';
import { KnowledgeImportRecovery } from './KnowledgeImportRecovery';
import { LibraryDocumentTools, type LibraryDocumentTool } from './LibraryDocumentTools';
import { documentRecovery } from '../../i18n/document-recovery';
import { documentProgress } from '../../i18n/document-progress';
import { runDocumentImport } from './import-progress';
import type {CollectionPolicy} from '../../api/collections';
import {KnowledgeImportReview} from './KnowledgeImportReview';
import {collectionErrorMessage} from '../../i18n/collection-errors';
import {libraryEntry,libraryFirst} from '../../i18n/library-entry';

type Result = { name: string; state: 'pending' | 'importing' | 'added' | 'failed' | 'unknown'; detail?: string };
type Props = { status: RAGStatus | null; disabled: boolean; setupDisabled?: boolean; refresh: () => Promise<void>; durable?: boolean; actionTarget?: HTMLElement | null; tool: LibraryDocumentTool | null; setTool: (value: LibraryDocumentTool | null) => void; collection:string; empty:boolean };

// These are acknowledgments for this selection, not a second durable job store.
// A lost response is never retried automatically: the service may have committed.
export function KnowledgeImport({ status, disabled, setupDisabled = disabled, refresh, durable = false, actionTarget, tool, setTool, collection, empty }: Props) {
  const { locale, messages } = useI18n();
  const copy = knowledgeImport(locale);
  const input = useRef<HTMLInputElement>(null);
  const chooseButton = useRef<HTMLButtonElement>(null);
  const section = useRef<HTMLElement>(null);
  const locked = useRef(false);
  const blocked = useRef(disabled);
  blocked.current = disabled;
  const mounted = useRef(true);
  const operation = useRef<AbortController | null>(null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; operation.current?.abort(); }; }, []);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Result[]>([]);
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);
  const [pending,setPending]=useState<File[]>([]);
  const [dragging,setDragging]=useState(false);
  const canChoose = !!status && !setupDisabled && !busy && !pending.length;
  const chooseFiles = (files:File[]) => {
    if(busy || pending.length || locked.current || !files.length)return;
    if(files.length>20){setNotice(copy.batchLimit);return;}
    setNotice('');setPending(files);
  };
  const formats = status?.document_formats;
  const onDropFiles = useRef(chooseFiles);
  onDropFiles.current = chooseFiles;
  useEffect(() => {
    const workspace = section.current?.closest<HTMLElement>('.knowledge-workspace');
    if (!workspace) return;
    const over = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      setDragging(true);
    };
    const leave = (event: DragEvent) => {
      if (!(event.relatedTarget instanceof Node) || !workspace.contains(event.relatedTarget)) setDragging(false);
    };
    const drop = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      setDragging(false);
      onDropFiles.current(Array.from(event.dataTransfer.files));
    };
    workspace.addEventListener('dragover', over);
    workspace.addEventListener('dragleave', leave);
    workspace.addEventListener('drop', drop);
    return () => {
      workspace.removeEventListener('dragover', over);
      workspace.removeEventListener('dragleave', leave);
      workspace.removeEventListener('drop', drop);
    };
  }, []);
  const accept = formats?.filter(format => ['available', 'installed_unchecked'].includes(format.runtime_state)).flatMap(format => format.extensions).join(',');

  const add = async (files: File[],destination:CollectionPolicy,language?:string) => {
    if (disabled || locked.current || !files.length) return;
    if (files.length > 20) { setNotice(copy.batchLimit); return; }
    locked.current = true;
    setPending([]);
    const abort = new AbortController(); operation.current = abort;
    setBusy(true); setNotice('');
    setResults(files.map(file => ({ name: file.name, state: 'pending' })));
    const update = (index: number, state: Result['state'], detail?: string) => setResults(items => items.map((item, i) => i === index ? { ...item, state, detail } : item));
    try {
      for (let index = 0; index < files.length; index++) {
        if (!mounted.current || blocked.current || abort.signal.aborted) break;
        const file = files[index];
        const suffix = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
        const format = formats?.find(item => item.extensions.includes(suffix));
        if (formats && (!format || !['available', 'installed_unchecked'].includes(format.runtime_state))) {
          update(index, 'failed', copy.missing); continue;
        }
        if (file.size > (format?.max_file_bytes ?? 50 * 1024 * 1024)) {
          update(index, 'failed', copy.sizeLimit); continue;
        }
        update(index, 'importing');
        try {
          {
            const accepted = await api.collections.acceptImport(destination.id,destination.revision,file,crypto.randomUUID(),abort.signal,language);
            if (!accepted.id || accepted.state!=='accepted' || !accepted.sha256) { update(index, 'unknown', copy.unknown); break; }
            // Navigation/cancellation after acceptance must not start extraction.
            if (!mounted.current || abort.signal.aborted) { update(index, 'unknown', copy.unknown); break; }
            const completed = await runDocumentImport(accepted.id, abort.signal, state => {
              if (mounted.current) update(index, 'importing', documentProgress(locale, state));
            });
            if (completed.id!==accepted.id||completed.collection_id!==destination.id||completed.collection_revision!==destination.revision||completed.sha256!==accepted.sha256||completed.state !== 'ready' || !completed.document_id) { update(index, 'unknown', copy.unknown); break; }
            update(index, 'added'); continue;
          }
        } catch (reason) {
          const code = reason instanceof APIError ? reason.data?.error_code ?? reason.data?.error?.code : undefined;
          if(code?.startsWith('collection_')){update(index,'unknown',collectionErrorMessage());break;}
          // Only explicit pre-extraction/input rejection proves no publication.
          const rejected = ['document_invalid', 'document_empty', 'document_unsupported', 'document_unsupported_format', 'document_encrypted', 'document_limit', 'document_storage_limit', 'document_parser_unavailable', 'document_ocr_required', 'document_ocr_language_missing', 'document_ocr_language_invalid', 'document_ocr_language_storage'].includes(code);
          if (code === 'document_busy') { update(index, 'failed', documentRecovery(locale, code)); break; }
          if (!rejected) { update(index, 'unknown', copy.unknown); break; }
          update(index, 'failed', documentRecovery(locale, code) ?? (reason instanceof Error ? reason.message : copy.failed));
        }
      }
      if (mounted.current) await refresh();
    } finally { locked.current = false; operation.current = null; if (mounted.current) { setBusy(false); setRevision(value => value + 1); } }
  };

  const discardSelection = () => {
    setPending([]);
    requestAnimationFrame(() => chooseButton.current?.focus());
  };
  const actions=<div className="knowledge-import-actions">
      <button ref={chooseButton} type="button" className="primary-button library-create-action" disabled={!canChoose} onClick={() => input.current?.click()}><Icon name="plus" size={17} />{busy ? copy.importing : messages.knowledge.add}</button>
      {busy && <button type="button" className="text-button" onClick={() => operation.current?.abort()}>{messages.models.cancel}</button>}
    </div>;
  return <section ref={section} className="knowledge-import" aria-label={messages.knowledge.add}>
    <input hidden ref={input} type="file" multiple accept={accept} data-knowledge-import onChange={event=>{chooseFiles([...event.target.files??[]]);event.target.value='';}}/>
    {pending.length>0 && status?.enabled && <KnowledgeImportReview collection={collection} files={pending} disabled={disabled} close={discardSelection} confirm={(destination,language)=>void add(pending,destination,language)}/>}
    {pending.length>0 && !status?.enabled && <div className="library-pending"><p role="status">{status ? libraryEntry[locale].pending : messages.common.loading}</p><ul>{pending.map((file,i)=><li key={i}><bdi>{file.name}</bdi></li>)}</ul><button className="text-button" onClick={discardSelection}>{messages.models.cancel}</button></div>}
    {empty && !pending.length && <div className="library-first-document" data-dragging={dragging||undefined}>
      <div className="library-paper" aria-hidden="true"><Icon name="file" size={32}/></div>
      <h3>{libraryFirst[locale].title}</h3><p>{libraryFirst[locale].hint}</p>
      {actions}
    </div>}
    {!empty && dragging && <div className="library-drop-strip" role="status">{libraryEntry[locale].drop}</div>}
    {!empty && !pending.length && (actionTarget ? createPortal(actions,actionTarget) : actions)}
    {notice && <p role="alert">{notice}</p>}
    {!!results.length && <div className="knowledge-import-results">
      <div className="knowledge-import-heading"><h3>{copy.recent}</h3>{!busy && <button type="button" className="text-button" onClick={() => { setResults([]); setNotice(''); }}>{copy.clear}</button>}</div>
      <ul aria-label={copy.recent}>{results.map((result, index) => <li key={index} data-state={result.state}><bdi title={result.name}>{result.name}</bdi><span>{copy[result.state]}</span>{result.detail && <p>{result.detail}</p>}</li>)}</ul>
      <p role="status" className="workspace-secondary">{busy ? copy.importing : `${copy.added}: ${results.filter(result => result.state === 'added').length} / ${results.length}`}</p>
    </div>}
    {durable && !busy && <KnowledgeImportRecovery revision={revision} disabled={disabled} refresh={refresh} openScanSetup={formats?.some(format => ['language_missing', 'language_invalid'].includes(format.ocr_state ?? '')) ? ()=>setTool('scan') : undefined} />}
    <LibraryDocumentTools tool={tool} close={()=>setTool(null)} formats={formats} disabled={setupDisabled || busy} refresh={refresh}/>
  </section>;
}
