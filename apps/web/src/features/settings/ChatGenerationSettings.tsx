import {useId} from 'react';
import {useI18n} from '../../i18n';
import {generationCopy} from '../../i18n/chat-generation';
import type {ChatGenerationOptions} from '../chat/chat-presentation';

export function ChatGenerationSettings({value = {}, save}: {
  value?: ChatGenerationOptions;
  save: (options?: ChatGenerationOptions) => void;
}) {
  const id = useId();
  const {locale, language} = useI18n();
  const copy = generationCopy[locale];
  function sampling(key:'temperature'|'top_p', label:string, choices:number[]) {
    const current = value[key];
    if (current !== undefined && !choices.includes(current)) choices = [...choices,current].sort((a,b)=>a-b);
    return <div className="response-setting-row">
      <label htmlFor={id+key}>{label}</label>
      <select data-setting={key} id={id+key} value={current ?? ''} onChange={event=>save({...value,[key]:event.target.value === '' ? undefined : Number(event.target.value)})}>
        <option value="">{copy.defaults}</option>
        {choices.map(n=><option key={n} value={n}>{n.toLocaleString(language)}</option>)}
      </select>
    </div>;
  }
  return <div className="chat-generation-settings">
    <label htmlFor={id+'instructions'}>{copy.instructions}</label>
    <small id={id+'hint'}>{copy.hint}</small>
    <textarea id={id+'instructions'} data-setting="chat-instructions" aria-describedby={id+'hint'} rows={3} maxLength={2000}
      value={value.instructions ?? ''} onChange={event=>save({...value,instructions:event.target.value || undefined})}/>
    <details><summary>{copy.sampling}</summary>
      {sampling('temperature',copy.temperature,Array.from({length:21},(_,i)=>i/10))}
      {sampling('top_p','Top P',Array.from({length:20},(_,i)=>(i+1)/20))}
      <small>{copy.help}</small>
    </details>
    {Object.values(value).some(v=>v!==undefined) && <button type="button" className="text-button" onClick={()=>save(undefined)}>{copy.reset}</button>}
  </div>;
}
