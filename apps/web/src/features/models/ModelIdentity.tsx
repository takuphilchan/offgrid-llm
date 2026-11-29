import { useI18n } from '../../i18n';
import { modelAcquisition } from '../../i18n/model-acquisition';
import { modelLibrary, modelProviderDetails } from '../../i18n/model-library';
import { formatBytes } from './model-format';
import type { ModelDisplay } from './model-display';
import type {ReactNode} from 'react';
import {ModelMark} from '../../components/ModelMark';
import './model-library.css';

// One identity/size grammar. The caller still owns its exact operation API and
// package readiness; an installed file never becomes a runtime qualification.
export function ModelIdentity({ model, select, selected, badge }: { model: ModelDisplay; select?: () => void; selected?: boolean; badge?:ReactNode }) {
  const { locale } = useI18n(), copy = modelLibrary(locale), acquisition = modelAcquisition[locale];
  const provider = modelProviderDetails(locale);
  const runtime = model.runtime === 'unavailable' ? `${provider.ready}: ${provider.no}` : model.runtime === 'ready' ? provider.ready : model.runtime ? copy[model.runtime] : '';
  const size = model.bytes === undefined ? copy.unknown : `${formatBytes(model.bytes, locale)}${model.maximumBytes && model.maximumBytes !== model.bytes ? ` – ${formatBytes(model.maximumBytes, locale)}` : ''}`;
  return <div className="model-display">
    <div className="model-identity-heading"><ModelMark {...model} repository={model.source}/>{select ? <button className="secondary-button installed-model-main" aria-label={model.id} aria-pressed={selected} onClick={select}><strong>{model.name}</strong></button> : <h3>{model.name}</h3>}{badge}</div>
    <div className="model-summary">
      <p className="model-meta">{model.category && <span>{acquisition[model.category]}</span>}{runtime && <span>{runtime}</span>}</p>
      {model.bytes!==undefined && <p className="model-size">{model.sizeMeaning === 'installed' ? copy.installedSize : acquisition.transfer}: {size}</p>}
    </div>
    <details className="model-display-details"><summary>{copy.details}</summary>
      <p className="model-identity">{model.id}{model.revision ? ` · ${model.revision}` : ''}</p>
      {model.source && <p>{acquisition.source}: <bdi>{model.source}</bdi></p>}
      {model.quant && <p>{model.quant}</p>}
      {model.license && <p>{acquisition.license}: <bdi>{model.license}</bdi></p>}
    </details>
  </div>;
}
