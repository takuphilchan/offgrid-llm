import {useCallback,useEffect,useRef,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {Icon} from '../../components/Icon';
import {useI18n} from '../../i18n';
import {talkText,talkInterruptionText,voicePhaseLabels} from '../../i18n/talk';
import {operationFeedback} from '../../i18n/operation-feedback';
import {voiceSettingsText} from '../../i18n/voice-settings';
import type {VoiceCaptureCapability} from '../../lib/voice-capture';
import type {TalkState} from './useTalkMode';
import type {SpeechState} from '../../lib/response-speech';
import './talk-surface.css';

type CapturePhase = 'idle'|'checking'|'permission'|'recording'|'transcribing'|'monitoring';
export function TalkSurface({state,speechState,attention,needsPermission,error,end,openChat,retry,canRetry,interrupt,canInterrupt=false,renderCapture,accessMenu}:{state:TalkState;speechState:SpeechState;attention?:string;needsPermission?:boolean;error:string;end:()=>void;openChat:()=>void;retry:()=>void;canRetry:boolean;interrupt:()=>void;canInterrupt?:boolean;accessMenu?:ReactNode;renderCapture:(onLevel:(level:number)=>void,onPhase:(phase:CapturePhase)=>void,onCapability:(capability:VoiceCaptureCapability)=>void)=>ReactNode}) {
 const {locale,messages}=useI18n(), copy=talkText(locale), feedback=operationFeedback(locale);
 const [capturePhase,setCapturePhase]=useState<CapturePhase>('checking');
 const [capability,setCapability]=useState<VoiceCaptureCapability>();
 const surface=useRef<HTMLElement>(null), meter=useRef<HTMLDivElement>(null);
 const lastLevel=useRef(0);
 const level=useCallback((value:number)=>{
  const next=Math.round(Math.max(0,Math.min(1,value))*12)/12;
  if(next!==lastLevel.current){lastLevel.current=next;meter.current?.style.setProperty('--voice-energy',String(next));}
 },[]);
 useEffect(()=>{
  const target=surface.current!,previous=document.activeElement as HTMLElement|null;
  const shell=document.querySelector<HTMLElement>('.app-shell');
  const composer=shell?.querySelector<HTMLTextAreaElement>('.composer textarea');
  const wasInert=shell?.inert??false;
  // Text and voice are two presentations of the same work. Keep text mounted
  // to preserve drafts and scroll position, but remove it from sight and input.
  if(shell){shell.inert=true;shell.setAttribute('data-voice-hidden','');}
  target.focus({preventScroll:true});
  return()=>{
   if(shell){shell.inert=wasInert;shell.removeAttribute('data-voice-hidden');}
   // Exiting voice returns to typing, regardless of whether the removed Talk
   // trigger or body was active when this effect ran. Retain the originating
   // composer reference instead of querying for another one during cleanup.
   if(composer?.isConnected)composer.focus({preventScroll:true});else if(previous?.isConnected)previous.focus({preventScroll:true});
  };
 },[]);
 const playback=state==='speaking'&&speechState==='playing';
 const visualState=state==='listening'&&capturePhase!=='recording'&&capturePhase!=='monitoring'?'checking'
  :state==='speaking'&&!playback?(speechState==='preparing'?'preparing':'thinking'):state;
 let status = copy.checking;
 if (playback) status = copy.speaking;
 else if (state === 'needs_attention') status = copy.attention;
 else if (visualState === 'preparing') status = voicePhaseLabels[locale].audio;
 else if (visualState === 'thinking') status = voicePhaseLabels[locale].reply;
 else if (state === 'transcribing') status = copy.transcribing;
 else if (capturePhase === 'permission') status = feedback.permissionPending;
 else if (visualState === 'listening') status = copy.listening;

 // Skip fleeting processing announcements. Listening and audible playback
 // always update immediately so the user knows when to speak.
 const transient = state === 'transcribing' || visualState === 'preparing' || visualState === 'thinking';
 const [settledStatus, setSettledStatus] = useState(status);
 useEffect(() => {
  if (!transient) { setSettledStatus(status); return; }
  const timer = window.setTimeout(() => setSettledStatus(status), 180);
  return () => window.clearTimeout(timer);
 }, [status, transient]);
 const visibleStatus = transient ? settledStatus : status;
 const desktopPhase = playback ? 'speaking' : state === 'needs_attention' ? 'off' : state === 'transcribing' ? 'transcribing'
  : capturePhase === 'permission' || needsPermission ? 'permission' : visualState === 'listening' ? 'listening' : visualState === 'checking' ? 'checking' : 'working';
 useEffect(()=>{void window.electron?.setTalkIndicator?.(desktopPhase).catch(()=>{});},[desktopPhase]);
 useEffect(()=>()=>{void window.electron?.setTalkIndicator?.('off').catch(()=>{});},[]);
 return createPortal(<section ref={surface} className="talk-surface" tabIndex={-1} aria-label={copy.start} onKeyDown={event=>{if(event.key==='Escape'&&!event.currentTarget.querySelector(':popover-open,dialog:modal')){event.preventDefault();event.stopPropagation();end();}}}>
  <div className="talk-surface-content">
  <div className="talk-visual" ref={meter} data-state={visualState} aria-hidden="true"><div className="voice-core" /></div>
  <div className="talk-surface-copy"><p role="status" aria-atomic="true"><span key={visibleStatus}>{visibleStatus}</span></p></div>
  <div className="talk-surface-controls">
   <button type="button" className="talk-end" aria-label={copy.stop} title={copy.stop} onClick={end}>
    <span className="talk-end-symbol" aria-hidden="true" />
   </button>
   {renderCapture(level,setCapturePhase,setCapability)}
   <div className="talk-options">
    {(attention || capturePhase!=='recording'&&(state==='thinking'||state==='speaking'))&&<button type="button" className="talk-chat" aria-label={messages.nav.chat} title={messages.nav.chat} onClick={openChat}><Icon name="chat" size={18}/></button>}
    {capturePhase!=='recording'&&(state==='speaking'||state==='thinking'&&canInterrupt)&&<button type="button" className="talk-microphone" aria-label={copy.talkNow} title={copy.talkNow} onClick={interrupt}><Icon name="mic" size={18}/></button>}
    {state==='needs_attention'&&canRetry&&<button type="button" className="talk-retry" aria-label={messages.common.retry} title={messages.common.retry} onClick={retry}><Icon name="refresh" size={18}/></button>}
   </div>
  </div>
  {accessMenu&&<div className="talk-access">{accessMenu}</div>}
   <div className="talk-feedback">{attention && <p role="status">{attention}</p>}{playback&&capability?.automatic===false&&<p className="voice-interruption-hint">{talkInterruptionText(locale)}</p>}{error&&<p className="talk-surface-error" role="alert">{error}</p>}{state==='needs_attention'&&<a href="#/settings/voice" onClick={end}>{voiceSettingsText(locale).title}</a>}</div>
  </div>
 </section>,document.body);
}
