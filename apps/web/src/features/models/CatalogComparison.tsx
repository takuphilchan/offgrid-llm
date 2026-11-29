import type { CatalogModel } from '../../api/client';
import { useI18n } from '../../i18n';
import { modelComparison } from '../../i18n/model-comparison';
import { modelAcquisition } from '../../i18n/model-acquisition';
import { modelLibrary } from '../../i18n/model-library';
import { formatBytes } from './model-format';

import {ModelMark} from '../../components/ModelMark';

export function CatalogComparison({ models, clear }: { models: CatalogModel[]; clear: () => void }) {
  const { locale } = useI18n(), copy = modelComparison[locale], acquisition = modelAcquisition[locale], unknown = modelLibrary(locale).unknown;
  if (!models.length) return null;
  return <section className="catalog-comparison" aria-label={copy.title}>
    <div className="catalog-comparison-heading"><h3>{copy.title} · {models.length}/3</h3>
      <button type="button" className="text-button" onClick={clear}>{copy.clear}</button></div>
    <p className="workspace-secondary">{copy.hint}</p>
    <div className="catalog-comparison-grid">{models.map(model => <article key={model.id}>
      <h4><ModelMark id={model.id} name={model.name} repository={model.repo}/>{model.name || model.id}</h4><small dir="auto">{model.id}</small>
      <dl>
        <dt>{copy.parameters}</dt><dd>{model.parameters || unknown}</dd>
        <dt>{acquisition.transfer}</dt><dd>{model.size_bytes > 0 ? formatBytes(model.size_bytes, locale) : unknown}</dd>
        <dt>{copy.ram}</dt><dd>{model.min_ram_gb > 0 ? `${model.min_ram_gb} GB` : unknown}</dd>
        <dt>{copy.quant}</dt><dd>{model.quant || unknown}</dd>
        <dt>{acquisition.license}</dt><dd>{model.license || unknown}</dd>
      </dl>
    </article>)}</div>
  </section>;
}
