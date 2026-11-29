import {useEffect,useState} from 'react';
import type {CommandWindowState} from '../../platform';
import {useI18n} from '../../i18n';
import {desktopCommand} from '../../i18n/desktop-command';
import {Icon} from '../../components/Icon';
import {workspaceBehavior} from '../../i18n/workspace-behavior';
import {useWorkspaceBehavior} from '../../lib/workspace-behavior';
export function DesktopCommandSettings() {
 const {locale,messages} = useI18n(), copy = desktopCommand(locale);
 const [expanded,setExpanded]=useWorkspaceBehavior('expanded-quick-window');
 const [state,setState] = useState<CommandWindowState|null>(null), [error,setError] = useState(''), [busy,setBusy] = useState(false);
 useEffect(()=>{
  let mounted = true, received = false;
  const unsubscribe=window.electron?.onCommandWindow?.(value=>{received=true;if(mounted)setState(value);});
  void window.electron?.getCommandWindow?.().then(value=>{if(mounted&&!received)setState(value);}).catch(()=>{if(mounted)setError(messages.common.error);});
  return ()=>{mounted=false;unsubscribe?.();};
 },[]);
 if (!window.electron?.setCommandShortcut) return null;
 return <div className="settings-preference-list">
  <div className="general-preference-row desktop-command-settings">
  <label className="field" htmlFor="desktop-command-shortcut">{copy.shortcut}</label><select id="desktop-command-shortcut" disabled={!state||busy} value={state?.shortcut??''} onChange={async event=>{
   setBusy(true);setError('');try{setState(await window.electron!.setCommandShortcut!(event.target.value));}catch{setError(messages.common.error);}finally{setBusy(false);}
  }}><option value="">{copy.off}</option>{['CommandOrControl+Shift+Space','Alt+Space','CommandOrControl+Alt+Space'].map(value=><option key={value} value={value}>{value.replace('CommandOrControl',window.electron?.platform==='darwin'?'⌘':'Ctrl').replaceAll('+',' + ')}</option>)}</select>
  </div>
  {state?.shortcut&&!state.registered&&<p role="status">{copy.conflict}</p>}
  <div className="settings-behavior"><label className="general-preference-row" htmlFor="quick-expanded">{workspaceBehavior[locale].expanded}<input type="checkbox" role="switch" id="quick-expanded" checked={expanded} onChange={event=>setExpanded(event.target.checked)}/></label></div>
  <button type="button" className="general-preference-row settings-action-row desktop-command-open" disabled={!window.electron.openCommandWindow} onClick={()=>void window.electron?.openCommandWindow?.().catch(()=>setError(messages.common.error))}>
    <span className="general-label"><Icon name="quick-window" size={18}/>{copy.open}</span><Icon name="chevron-right" size={16}/>
  </button>
  {error&&<p role="alert">{error}</p>}
  <p className="settings-scope">{copy.background}</p>
 </div>;
}
