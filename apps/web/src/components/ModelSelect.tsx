import type { Model } from '../api/client';
import { supportsChat, imageChatAvailable } from '../api/model-capabilities';
import { useI18n } from '../i18n';
import { useRef, useState, type KeyboardEvent } from 'react';
import { UtilityPopover } from './UtilityPopover';
import { SearchField } from './SearchField';
import { Icon } from './Icon';
import { compactModelName, readableModelName } from '../features/models/model-display';
import {ModelMark} from './ModelMark';
import { modelLibrary, modelProviderDetails } from '../i18n/model-library';
import { chatReadiness } from '../i18n/chat-readiness';
import './model-select.css';
import {refreshModelResidency} from '../lib/model-inventory';

export function ModelSelect({ models, value, onChange, onOpenModels, compact = false, images = false, preparingLabel }: { models: Model[]; value: string; onChange: (value: string) => void; onOpenModels?: () => void; compact?: boolean; images?: boolean; preparingLabel?:string }) {
  const { messages: text, locale , language} = useI18n(), copy = modelLibrary(locale), runtime = modelProviderDetails(locale);
  const [query, setQuery] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const eligible = models.filter(images ? imageChatAvailable : supportsChat);
  const names = new Map<string, number>();
  for (const item of eligible) {
    const name = readableModelName(item.id).toLocaleLowerCase(language);
    names.set(name, (names.get(name) ?? 0) + 1);
  }
  const selected = models.find(model => model.id === value);
  const matches = eligible.filter(model => `${readableModelName(model.id)} ${model.id}`.toLocaleLowerCase(language).includes(query.trim().toLocaleLowerCase(language)));
  const choose = (id: string, option: HTMLElement) => {
    onChange(id);
    option.closest<HTMLElement>('[popover]')?.hidePopover();
    root.current?.querySelector<HTMLButtonElement>('.model-select-trigger')?.focus();
  };
  const navigate = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement;
    const options = [...(target.closest('.model-select-panel')?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [])];
    const index = options.indexOf(target.ownerDocument.activeElement as HTMLButtonElement);
    if (event.key === 'Enter' && target.tagName === 'INPUT' && !event.nativeEvent.isComposing) {
      // Filtering inside the profile form must never submit that form.
      event.preventDefault(); options[0]?.focus(); return;
    }
    const next = event.key === 'ArrowDown' ? Math.min(index + 1, options.length - 1) : event.key === 'ArrowUp' ? Math.max(0, index - 1) : event.key === 'Home' && index >= 0 ? 0 : event.key === 'End' && index >= 0 ? options.length - 1 : -1;
    if (next >= 0 && !event.nativeEvent.isComposing) { event.preventDefault(); options[next]?.focus(); }
  };
  return <div ref={root} className="model-select" onKeyDown={navigate}>
    <UtilityPopover floatInCommandWindow={compact} label={text.chat.model} triggerClassName="secondary-button model-select-trigger" panelClassName="model-select-panel" panelTabIndex={-1} anchorToTrigger align="end" preferredHeight={eligible.length>4 ? 360 : undefined}
      trigger={<>{value && <ModelMark {...(selected ?? {id:value})}/>}<span title={value} className={compact ? 'model-trigger-name' : undefined}>{compact && value ? <><span className="model-label-regular">{compactModelName(value) || text.chat.model}</span><span className="model-label-narrow">{compactModelName(value,14) || text.chat.model}</span></> : value ? readableModelName(value) : text.chat.selectModel}</span>{preparingLabel ? <span className="model-warm-indicator" title={preparingLabel} aria-hidden="true"/> : <Icon name="chevron-down" size={14} />}</>}
      onOpenChange={(open,panel) => { if (open) { refreshModelResidency(); setQuery(''); const target=panel.querySelector<HTMLElement>('input[type="search"]') ?? panel.querySelector<HTMLElement>('[role="option"][aria-selected="true"]') ?? panel.querySelector<HTMLElement>('[role="option"], a[href]'); target?.focus(); } }}>
      {eligible.length>1 && <SearchField label={copy.filterInstalled} value={query} onChange={setQuery} />}
      <div role="listbox" aria-label={text.chat.model} className="model-select-options">
        {matches.map((model, index) => {
          const name=readableModelName(model.id);
          const duplicate=(names.get(name.toLocaleLowerCase(language)) ?? 0)>1;
          const status=model.loaded ? copy.loaded : model.runtime_ready===false ? `${runtime.ready}: ${runtime.no}` : '';
          const detail=[model.id, model.context_window && `${runtime.context}: ${model.context_window.toLocaleString(language)}`].filter(Boolean).join(' · ');
          return <button type="button" role="option" aria-selected={model.id===value} title={detail} tabIndex={model.id===value || !matches.some(m=>m.id===value) && index===0 ? 0 : -1} key={model.id} onClick={event=>choose(model.id,event.currentTarget)}>
            <span className="model-select-name"><ModelMark {...model}/><strong>{name}</strong>{status && <small>{status}</small>}{model.id===value && <Icon name="check" size={15}/>}</span>
            {duplicate && <small className="model-select-id" dir="auto">{model.id}</small>}
          </button>;
        })}
      </div>
      {!matches.length && <p className="model-select-empty" role="status">{eligible.length ? copy.noMatches : chatReadiness[locale].setup}</p>}
      {value && !eligible.some(model => model.id === value) && <p role="status" dir="auto">{value} · {copy.unknown}</p>}
      <a className="text-button model-select-library" href="#/models" onClick={event => { if (onOpenModels) { event.preventDefault(); onOpenModels(); } }}>{text.nav.models}<Icon name="chevron-right" size={15} /></a>
    </UtilityPopover>
  </div>;
}
