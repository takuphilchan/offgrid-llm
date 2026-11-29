import {useId,useLayoutEffect,useRef} from 'react';
import {createPortal} from 'react-dom';
import type {RAGStatus} from '../../api/client';
import {Icon} from '../../components/Icon';
import {useI18n} from '../../i18n';
import {documentRecovery} from '../../i18n/document-recovery';
import {knowledgeImport} from '../../i18n/knowledge-import';
import {sourceClose} from '../../i18n/knowledge-original';
import {ocrSetup} from '../../i18n/ocr-setup';
import {restoreFocus} from '../../lib/restore-focus';
import {OCRLanguageSetup} from './OCRLanguageSetup';

export type LibraryDocumentTool = 'formats' | 'scan';

export function LibraryDocumentTools({tool,close,formats,disabled,refresh}:{
  tool:LibraryDocumentTool|null; close:()=>void; formats:RAGStatus['document_formats']; disabled:boolean; refresh:()=>Promise<void>;
}) {
  const {locale}=useI18n(), copy=knowledgeImport(locale), titleId=useId();
  const dialog=useRef<HTMLDialogElement>(null), opener=useRef<HTMLElement|null>(null);
  useLayoutEffect(()=>{
    const node=dialog.current;
    if(tool && node && !node.open){
      opener.current=document.activeElement instanceof HTMLElement ? document.activeElement : null;
      node.showModal();
    }
  },[tool]);
  return createPortal(<dialog ref={dialog} closedby="any" className="history-delete-dialog library-document-dialog"
    aria-labelledby={titleId} onClose={()=>{close();restoreFocus(opener.current);}}>
    <header><h2 id={titleId}>{tool==='scan' ? ocrSetup(locale).title : copy.formats}</h2>
      <button type="button" autoFocus className="icon-button" aria-label={sourceClose[locale]} onClick={()=>dialog.current?.close()}><Icon name="close" size={18}/></button>
    </header>
    {tool==='formats' && <ul className="knowledge-format-details">{formats?.map(format=><li key={format.id}>
      <strong><bdi>{format.extensions.join(', ')}</bdi></strong>
      <span>{format.runtime_state==='unavailable' ? copy.unavailable : format.runtime_state==='installed_unchecked' ? copy.unchecked : copy.available}</span>
      {['pdf','image_document','tiff'].includes(format.id) && !format.ocr_available && format.ocr_state!=='installed_unchecked' &&
        <small>{['language_missing','language_invalid'].includes(format.ocr_state ?? '') ? documentRecovery(locale,'document_ocr_language_missing') : copy.ocr}</small>}
    </li>)}</ul>}
    <OCRLanguageSetup active={tool==='scan'} disabled={disabled} refresh={refresh}/>
  </dialog>, document.body);
}
