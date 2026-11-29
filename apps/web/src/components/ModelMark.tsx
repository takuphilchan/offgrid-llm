import { resolveModelMark, type ModelMarkHints } from '../features/models/model-marks';
import './model-mark.css';

export function ModelMark(identity: ModelMarkHints & { hub?: boolean }) {
  const { brand, owner } = resolveModelMark(identity);
  if (!brand && owner) {
    const initials = Array.from(owner).slice(0, 2).join('').toUpperCase();
    return <span aria-hidden="true" dir="ltr" title={owner} className="model-mark model-owner-initials">{initials}</span>;
  }
  return <img className="model-mark" data-ink={(!brand || brand.ink) || undefined}
    src={'./brands/' + (brand?.file ?? 'model.svg')} width="20" height="20"
    alt="" aria-hidden="true" title={brand?.label}
    onError={event => {
      const image = event.currentTarget;
      if (image.getAttribute('src') === './brands/model.svg') return;
      image.dataset.ink = 'true';
      image.src = './brands/model.svg';
    }} />;
}
