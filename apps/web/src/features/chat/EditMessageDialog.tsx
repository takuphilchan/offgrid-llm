import {useEffect, useId, useRef, useState} from 'react';
import {useI18n} from '../../i18n';
import {chatMessageActions} from '../../i18n/chat-message-actions';
import {restoreFocus} from '../../lib/restore-focus';

export function EditMessageDialog({initial, close, submit, blocked, error}: {
  initial:string; close:()=>void; submit:(value:string)=>void; blocked:boolean; error:string;
}) {
  const {messages, locale} = useI18n();
  const copy = chatMessageActions[locale];
  const ref = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState(initial);
  const hint = useId();
  useEffect(() => {
    const dialog = ref.current!, previous = document.activeElement as HTMLElement | null;
    dialog.showModal();
    const field = dialog.querySelector('textarea')!;
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
    return () => { dialog.close(); restoreFocus(previous); };
  }, []);
  return <dialog closedby={value===initial?"any":"closerequest"} ref={ref} className="history-delete-dialog edit-message-dialog" aria-label={copy.edit} onCancel={event=>{event.preventDefault();close();}}>
    <form onSubmit={event=>{event.preventDefault();if(!blocked && value.trim())submit(value);}}>
      <h2>{copy.edit}</h2>
      <textarea value={value} aria-label={copy.edit} aria-describedby={hint} onChange={event=>setValue(event.target.value)} dir="auto" rows={5}/>
      <p id={hint}>{copy.hint}</p>
      {error && <p role="alert">{error}</p>}
      <div className="history-dialog-actions"><button type="button" className="secondary-button" onClick={close}>{messages.models.cancel}</button>
        <button className="primary-button" disabled={blocked || !value.trim()}>{copy.again}</button></div>
    </form>
  </dialog>;
}
