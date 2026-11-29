import { useEffect, useId, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { restoreFocus } from '../lib/restore-focus';

export function ConfirmDialog({ title, body, confirm, close, confirmLabel, tone = 'danger' }: { title: string; body: string; confirm: () => Promise<void>; close: () => void; confirmLabel?: string; tone?: 'danger' | 'neutral' }) {
 const {messages:text}=useI18n();const dialog=useRef<HTMLDialogElement>(null);const lock=useRef(false);
 const bodyID = useId();
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{const node=dialog.current!;const previous=document.activeElement as HTMLElement|null;node.showModal();return()=>{node.close();restoreFocus(previous);};},[]);
 const run=async()=>{if(lock.current)return;lock.current=true;setBusy(true);setError('');try{await confirm();close();}catch(reason){setError(reason instanceof Error?reason.message:text.common.error);}finally{lock.current=false;setBusy(false);}};
 return <dialog closedby="any" ref={dialog} className="history-delete-dialog" aria-label={title} aria-describedby={bodyID} onCancel={event=>{event.preventDefault();if(!lock.current)close();}}>
   <h2>{title}</h2><p id={bodyID}>{body}</p>
   {error && <p role="alert">{error}</p>}
   <div className="history-dialog-actions">
     <button type="button" autoFocus disabled={busy} className="secondary-button" onClick={close}>{text.models.cancel}</button>
     <button type="button" disabled={busy} className={tone==='danger'?'danger-button':'primary-button'} onClick={()=>void run()}>{busy?text.common.loading:confirmLabel??text.models.confirmDelete}</button>
   </div>
 </dialog>;
}
