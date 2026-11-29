import {useSyncExternalStore} from 'react';
import {readPreference, writePreference} from './preferences';

type Behavior = 'enter-to-send' | 'recent-on-home' | 'expanded-quick-window';
function subscribe(update:()=>void) {
  window.addEventListener('offgrid-preference-save',update);
  window.addEventListener('storage',update);
  return ()=>{window.removeEventListener('offgrid-preference-save',update);window.removeEventListener('storage',update);};
}
export function useWorkspaceBehavior(key:Behavior):[boolean,(value:boolean)=>void] {
  const id='offgrid.behavior.'+key;
  const enabled=useSyncExternalStore(subscribe,()=>{
    const value=readPreference(id);
    return value===null ? key!=='expanded-quick-window' : value==='true';
  });
  return [enabled, value=>writePreference(id,String(value))];
}
