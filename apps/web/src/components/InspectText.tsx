import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { sourceClose } from '../i18n/knowledge-original';
import { restoreFocus } from '../lib/restore-focus';
import { Icon } from './Icon';
import './inspect-text.css';

/** Read a technical record without expanding or moving its surrounding list. */
export function InspectText({ label, title = label, value }: { label: string; title?: string; value: string }) {
  const { locale } = useI18n();
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [open]);
  return <>
    <button ref={trigger} type="button" className="text-button inspect-text-trigger" aria-haspopup="dialog" onClick={() => setOpen(true)}>{label}</button>
    {open && <dialog ref={dialog} closedby="any" className="document-source-dialog inspect-text-dialog" aria-label={title}
      onClose={() => { setOpen(false); restoreFocus(trigger.current); }}>
      <header><h2 dir="auto">{title}</h2><button type="button" autoFocus className="icon-button" aria-label={sourceClose[locale]} onClick={event => event.currentTarget.closest('dialog')?.close()}><Icon name="close" size={18}/></button></header>
      <pre tabIndex={0} dir="auto">{value}</pre>
    </dialog>}
  </>;
}
