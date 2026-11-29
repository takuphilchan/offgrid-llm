import {useCallback,useEffect,useMemo,useSyncExternalStore} from 'react';
import {usePreparationStore,type ModelPreparation} from './ModelPreparationProvider';

// Navigation detaches only the observer. The workspace owner retains pending
// work and the last successful preparation; real inference still validates the
// resident process before use. A different selection never inherits readiness.
export function useModelPreparation(model:string,scope:string,enabled:boolean,profile?:string){
 const key=enabled&&model?JSON.stringify([scope,model,profile]):'';
 const store=usePreparationStore();
 const pending=useMemo<ModelPreparation>(()=>({key,state:key?'preparing':'idle'}),[key]);
 const snapshot=useCallback(()=>key&&store.snapshot.key===key?store.snapshot:pending,[key,store,pending]);
 const result=useSyncExternalStore(store.subscribe,snapshot);
 const retry=useCallback(()=>store.prepare(key,model,true,profile),[store,key,model,profile]);
 useEffect(()=>{
  if(key)store.prepare(key,model,false,profile);
 },[store,key,model,profile]);
 return {state:result.state,preparing:result.state==='preparing',error:result.error,code:result.code,retry};
}
