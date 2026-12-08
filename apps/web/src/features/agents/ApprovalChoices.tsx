import type {Ref} from 'react';
import {Icon} from '../../components/Icon';
import {approvalPolicyText} from '../../i18n/native-app';
import {composerAccess} from '../../i18n/composer-access';
import type {LocaleCode} from '../../i18n';
import type {ComputerSession} from '../../api/client';

export type Policy = ComputerSession['approval_mode'];

export function approvalChoices(locale:LocaleCode, fullHelp = composerAccess[locale].fullHelp) {
  const copy=approvalPolicyText(locale);
  return [
    {value:'ask_every_time',label:copy.ask,help:copy.askHelp,icon:'hand'},
    {value:'scoped_changes',label:copy.scoped,help:copy.scopedHelp,icon:'shield'},
    {value:'full_task',label:copy.full,help:fullHelp,icon:'quick-window'},
  ] as const;
}

// This component also generates the installed host's isolated, script-free
// policy card at build time. The host reads decisions in its own preload.
export function ApprovalChoices({id,locale,selected,disabled,fullHelp,onSelect}:{id:string;locale:LocaleCode;selected?:Policy;disabled?:boolean;fullHelp?:string;onSelect?:(value:Policy)=>void}){
  return <fieldset className="access-policies" disabled={disabled}>
    <legend>{approvalPolicyText(locale).title}</legend>
    {approvalChoices(locale,fullHelp).map(choice=><label className="task-policy-choice" key={choice.value}>
      <input type="radio" name={id} value={choice.value} aria-label={choice.label} aria-describedby={id+choice.value}
        checked={selected===choice.value} readOnly onClick={()=>onSelect?.(choice.value)}/>
      <Icon name={choice.icon} size={17}/>
      <span><strong>{choice.label}</strong><small id={id+choice.value}>{choice.help}</small></span>
      <span className="access-selection"><Icon name="check" size={15}/></span>
    </label>)}
  </fieldset>;
}

export function ApprovalSettings({label,buttonRef,onOpen}:{label:string;buttonRef?:Ref<HTMLButtonElement>;onOpen?:()=>void}){
  return <div className="access-menu-footer"><button type="button" className="access-nav" ref={buttonRef} onClick={onOpen} data-policy-settings="">
    <Icon name="sliders" size={16}/><span>{label}</span><Icon name="chevron-right" size={14}/>
  </button></div>;
}
