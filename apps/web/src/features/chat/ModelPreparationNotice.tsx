import {useEffect} from 'react';
import {useI18n} from '../../i18n';
import {chatRecovery} from '../../i18n/chat-recovery';
import {presentation} from '../../i18n/presentation';
import {modelPreparationText} from '../../i18n/model-preparation';
import {chatAvailable} from '../../api/model-capabilities';
import type {Model} from '../../api/client';
import type {StartupPreparation} from '../../lib/workspace-startup';
import {useModelPreparation} from './useModelPreparation';

export function useInitialModelPreparation(model:string,scope:string,enabled:boolean,models:Model[],settled:boolean,onReady?: (state:StartupPreparation)=>void,profile?:string){
 const local=window.electron?.isDesktop===true&&['127.0.0.1','localhost','[::1]'].includes(location.hostname);
 const preparation=useModelPreparation(model,scope,local&&enabled&&!model.startsWith('endpoint:')&&models.some(item=>item.id===model&&chatAvailable(item)&&(!item.format||item.format==='gguf')) ,profile);
 useEffect(()=>{
  if(settled)onReady?.({state:preparation.state,error:preparation.error,retry:preparation.retry});
 },[settled,onReady,preparation.state,preparation.error,preparation.retry]);
 return preparation;
}

export function ModelPreparationNotice({preparation,onOpenModels}:{preparation:ReturnType<typeof useModelPreparation>;onOpenModels:()=>void}){
 const {messages:text,locale}=useI18n(),copy=modelPreparationText[locale];
 if(preparation.state==='idle')return null;
 return <div className={`model-preparation ${preparation.state==='failed'?'chat-readiness':'sr-only'}`} role="status" data-state={preparation.state}>
  <span>{preparation.preparing?copy.preparing:preparation.state==='ready'?copy.ready:preparation.code==='insufficient_runtime_capacity'?chatRecovery[locale]:copy.failed}</span>
  {preparation.state==='failed'&&<><button type="button" className="text-button" onClick={preparation.retry}>{text.common.retry}</button><button type="button" className="text-button" onClick={onOpenModels}>{text.onboarding.chooseModel}</button>{preparation.error && <details><summary>{presentation[locale].details}</summary><p>{preparation.error}</p></details>}</>}
 </div>;
}
