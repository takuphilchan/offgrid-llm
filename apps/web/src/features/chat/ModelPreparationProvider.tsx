import {createContext,useContext,useEffect,useState,type ReactNode} from 'react';
import {api,APIError} from '../../api/client';
import {refreshModelResidency} from '../../lib/model-inventory';

export type ModelPreparation = {key:string;state:'idle'|'preparing'|'ready'|'failed';error?:string;code?:string};
const idle:ModelPreparation={key:'',state:'idle'};

// One selected model per admitted workspace. Route observers do not own the
// load; selection changes and the keyed workspace provider do. No disk cache
// or cross-account readiness is used, and failures require an explicit retry.
export class ModelPreparationStore {
 snapshot:ModelPreparation=idle;
 private controller?:AbortController;
 private listeners=new Set<()=>void>();
 subscribe=(listener:()=>void)=>{this.listeners.add(listener);return()=>{this.listeners.delete(listener);};};
 private publish(value:ModelPreparation){this.snapshot=value;for(const listener of this.listeners)listener();}
 prepare(key:string,model:string,retry=false,profile?:string){
  if(!key||this.snapshot.key===key&&!retry)return;
  this.controller?.abort();
  const controller=new AbortController();this.controller=controller;
  this.publish({key,state:'preparing'});
  // Avoid starting discarded StrictMode work; a real workspace unmount still
  // aborts the request before any later completion can publish readiness.
  queueMicrotask(()=>{
   if(controller.signal.aborted)return;
   void api.prepareSelectedModel(model,controller.signal,profile).then(value=>{
    if(this.controller!==controller||controller.signal.aborted)return;
    // An incomplete receipt uses the localized preparation failure and retry action.
    this.publish({key,state:value.model===model && value.prepared===true?'ready':'failed'});
    refreshModelResidency();
   }).catch(reason=>{
    if(this.controller!==controller||controller.signal.aborted)return;
    this.publish({key,state:'failed',error:reason instanceof Error?reason.message:undefined,code:reason instanceof APIError ? reason.data?.error?.code ?? reason.data?.error_code : undefined});
    refreshModelResidency();
   });
  });
 }
 reset(){this.controller?.abort();this.controller=undefined;this.publish(idle);}
}

const PreparationContext=createContext<ModelPreparationStore|null>(null);
export function ModelPreparationProvider({children}:{children:ReactNode}){
 const [store]=useState(()=>new ModelPreparationStore());
 useEffect(()=>()=>store.reset(),[store]);
 return <PreparationContext.Provider value={store}>{children}</PreparationContext.Provider>;
}
export function usePreparationStore(){
 const store=useContext(PreparationContext);
 if(!store)throw Error('Model preparation requires a workspace owner');
 return store;
}
