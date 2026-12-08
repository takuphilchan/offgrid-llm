import { useEffect, useState } from 'react';
import {createPortal} from 'react-dom';
import {Icon} from '../../components/Icon';
import { api, type ComputerSession } from '../../api/client';
import { useI18n } from '../../i18n';
import { computerTaskText } from '../../i18n/computer-task';
import {computerExperience} from '../../i18n/computer-experience';
import {stopBrowserAssistance} from './stopBrowser';
import {nativeAppFeedback,approvalPolicyText} from '../../i18n/native-app';
import {taskDesktopText} from '../../i18n/task-desktop';
import {browserManualText} from '../../i18n/browser-manual';

// Mounted in the workspace shell, not a page. Stopping the local browser must
// remain possible while navigating, checking a model or waiting for approval.
export function ComputerActivity({idleTarget,composerTarget}:{idleTarget?:HTMLSpanElement|null;composerTarget?:HTMLSpanElement|null}) {
 const { locale } = useI18n(); const text = computerTaskText(locale);
 const [sessions, setSessions] = useState<ComputerSession[]>([]);
 const [lost, setLost] = useState(false), [busy, setBusy] = useState(false), [stopping, setStopping] = useState(false);
 const [error, setError] = useState('');
 const [native,setNative]=useState(false);
 const [local,setLocal]=useState({active:false,state:'idle'});
 const nativeText=nativeAppFeedback(locale);
 const approvalText=approvalPolicyText(locale);
 useEffect(()=>{
  const host=window.electron;
  if(!host?.getComputerStatus)return;
  let disposed=false,revision=0;
  let timer:ReturnType<typeof setTimeout>;
  const refresh=async()=>{
   const request=++revision;
   try{
    const status=await host.getComputerStatus!();
    if(!disposed&&request===revision)setLocal({active:!!status.active&&!status.reviewingPolicy&&status.state!=='access_ready',state:status.state});
   }
   catch{ /* Keep the last known active Stop control if IPC is temporarily lost. */ }
   finally{if(!disposed&&!host.onComputerStatusChanged)timer=setTimeout(()=>void refresh(),500);}
  };
  const unsubscribe=host.onComputerStatusChanged?.(()=>void refresh());
  void refresh();return()=>{disposed=true;clearTimeout(timer);unsubscribe?.();};
 },[]);
 useEffect(() => {
  let disposed = false; let timer: ReturnType<typeof setTimeout>;
  async function refresh() {
   let delay=2500;
   try {
    const data = await api.computerSessions();
    if (!disposed) {
     setSessions(current=>!data.sessions.length&&!current.length?current:data.sessions);
     if(stopping&&!data.sessions.length)setStopping(false);
     if(data.sessions.length)setNative(data.sessions.some(s=>!!s.driver&&s.driver!=='browser'));
     else if(!local.active&&window.electron?.onComputerStatusChanged)delay=10000;
     setLost(false);
    }
   }
   catch { if (!disposed) setLost(true); }
   finally { if (!disposed) timer = setTimeout(() => void refresh(), delay); }
  }
  void refresh(); return () => { disposed = true; clearTimeout(timer); };
 }, [local.active,local.state,stopping]);
 async function stop() {
  setBusy(true); setError('');
  try { const result=await stopBrowserAssistance();if(result.locallyStopped)setLocal({active:false,state:'stopped'});setStopping(result.revoked);setError(result.error?(result.error==='lost'?text.lost:computerExperience(locale)[result.error]):''); }
  finally { setBusy(false); }
 }
 const idleGrant=local.state==='access_ready'&&!sessions.length;
 if(!composerTarget&&idleTarget&&idleGrant&&!error&&!stopping){
  return createPortal(<button type="button" className="utility-button" title={nativeText.stop}
    aria-label={nativeText.stop} disabled={busy} onClick={()=>void stop()}><Icon name="stop" size={15}/><span>{nativeText.stop}</span></button>,idleTarget);
 }
 if (!idleGrant && !sessions.length && !local.active && !stopping && !error) return null;
 const handoff=['manual','taking_over','resuming'].includes(local.state),manualCopy=browserManualText(locale);
 const locallyStopped=!native&&local.state==='stopped';
 const waiting=['starting','consent','selecting'].includes(local.state);
 const heading=locallyStopped?computerExperience(locale).stopped:local.state==='manual'?manualCopy.manual:handoff?manualCopy.pending:waiting?taskDesktopText(locale).working:native?nativeText.connected:text.connected;
 const sessionLabels=sessions.map(s=>[s.desktop?taskDesktopText(locale).desktop:s.origin,s.approval_mode==='full_task'?approvalText.full:s.approval_mode==='scoped_changes'?approvalText.scoped:approvalText.ask,s.state==='awaiting_consent'?taskDesktopText(locale).working:text[s.state??'in_use']].join(' · '));
 if(composerTarget){
  const label=native||local.active||idleGrant?nativeText.stop:text.stop;
  const status=idleGrant?approvalText.full:heading;
  const feedback=error||(!idleGrant&&lost?text.lost:'');
  const noticeTarget=composerTarget.closest('.composer,.talk-surface-content');
  return <>{createPortal(<span className="composer-device-control" role="group" aria-label={status}>
   <button type="button" className="utility-button icon-button" aria-label={label} title={[label,status,...sessionLabels].join('\n')} disabled={busy} onClick={()=>void stop()}><Icon name="stop" size={17}/></button>
  </span>,composerTarget)}
  {noticeTarget&&(feedback||stopping||handoff)&&createPortal(<div className="composer-device-feedback">
   {feedback?<p role="alert">{feedback}</p>:<p role="status">{stopping?(native?nativeText.stopping:text.stopping):heading}</p>}
  </div>,noticeTarget)}</>;
 }
 return <aside className="computer-activity" aria-label={heading}>
  <div><strong>{heading}</strong>{!handoff&&!locallyStopped&&sessions.map((s,i) => <p key={s.id}>{sessionLabels[i]}</p>)}
  {stopping && <p role="status">{native?nativeText.stopping:text.stopping}</p>}{(lost || error) && <p role="alert">{error || text.lost}</p>}</div>
  {stopping && !sessions.length && !local.active && !lost && !error ? <button type="button" className="secondary-button" onClick={() => setStopping(false)}>{text.close}</button> : <button type="button" className="secondary-button" disabled={busy} onClick={() => void stop()}>{native||local.active?nativeText.stop:text.stop}</button>}
 </aside>;
}
