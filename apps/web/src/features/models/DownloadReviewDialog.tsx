import {useEffect, useRef, useState, type ReactNode} from 'react';
import {Icon} from '../../components/Icon';
import {useI18n} from '../../i18n';
import {sourceClose} from '../../i18n/knowledge-original';
import {modelAcquisition} from '../../i18n/model-acquisition';

export function DownloadReviewDialog({name, disabled, children}: {
  name: string;
  disabled: boolean;
  children: (close: () => void) => ReactNode;
}) {
  const {locale} = useI18n();
  const label = modelAcquisition[locale].preview;
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const close = () => dialog.current?.close();
  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal();
  }, [open]);
  return <>
    <button type="button" className="primary-button" disabled={disabled} aria-haspopup="dialog" onClick={() => {
      setOpen(true);
    }}>{label}</button>
    <dialog ref={dialog} className="document-source-dialog model-review-dialog" closedby="any"
      aria-label={label + ' · ' + name} onClose={() => setOpen(false)}>
      {open && <>
        <header><h2>{name}</h2><button type="button" className="icon-button" aria-label={sourceClose[locale]} onClick={close}><Icon name="close" size={18}/></button></header>
        {children(close)}
      </>}
    </dialog>
  </>;
}
