import {useEffect, useRef} from 'react';
import {useI18n} from '../../i18n';
import {useTaskRun} from '../agents/useTaskRun';
import {MarkdownMessage} from '../../components/MarkdownMessage';
import {inputRoutesToWork, type CanonicalInput} from './canonical-input';
import {pendingCanonicalInputs} from './CanonicalInputActivity';

// Subscribe only to the active input's existing run. Reading never starts work.
// Source-checked server snapshots explicitly opt in; older services stay buffered.
export function CanonicalResponsePreview({inputs, messages, onSettled, onPreview, onRevoked}: {inputs:CanonicalInput[]; messages:readonly {role:string;job_id?:string}[]; onSettled?:()=>void; onPreview?:(text:string,input:CanonicalInput)=>void; onRevoked?:(input:CanonicalInput)=>void}) {
  const visibleRun = useRef('');
  const input = pendingCanonicalInputs(inputs).find(item=>item.run_id && !item.context_unavailable)
    ?? inputs.find(item=>item.run_id===visibleRun.current && !item.context_unavailable && !item.stopped_at && item.run_status==='completed');
  const id = input?.run_id ?? '';
  const {run,error} = useTaskRun(id);
  const {messages:text} = useI18n();
  const saved = messages.some(message=>message.role==='assistant' && message.job_id===id);
  // A completed, source-checked job already carries its committed output. Use
  // that during the conversation readback, rather than blanking the answer for
  // a poll interval. Never retain provisional text after failure or revocation.
  if (run?.status==='running') visibleRun.current = run.response_preview_allowed ? id : '';
  // The run can settle before the next inbox poll. A completed decision
  // tool's job output is a routing receipt; its worker owns the final answer.
  const decisionStep = run?.steps.some(step => step.tool_name === 'conversation_decide');
  const content = saved || input?.context_unavailable || input && inputRoutesToWork(input) ? ''
    : run?.status==='running' && run.response_preview_allowed ? run.progress?.preview ?? ''
    : run?.status==='completed' && !decisionStep && visibleRun.current===id ? run.output ?? '' : '';
  const settled = useRef(onSettled); settled.current=onSettled;
  const spoken=useRef(onPreview);spoken.current=onPreview;
  const revoked=useRef(onRevoked);revoked.current=onRevoked;
  const spokenRun=useRef('');
  useEffect(()=>{if(run && ['completed','failed','cancelled'].includes(run.status))settled.current?.();},[id,run?.status]);
  useEffect(()=>{
    if(content&&input){spokenRun.current=id;spoken.current?.(content,input);}
    else if(input&&spokenRun.current===id&&(!run&&error || run?.status==='running'&&run.response_preview_allowed===false || run&&['failed','cancelled'].includes(run.status))){
      spokenRun.current='';revoked.current?.(input);
    }
  },[id,content,error,run?.status,run?.response_preview_allowed]);
  // Immediately conceal revoked text instead of retaining deferred data.
  if (!content) return null;
  const author = run?.profile?.name || run?.conversation_configuration?.profile?.settings.name || text.chat.assistant;
  return <article className="message assistant canonical-live-response"><div className="message-heading"><div className="message-label" dir="auto">{author}</div></div><div className="message-body" dir="auto"><MarkdownMessage content={content} streaming /></div>{run?.status==='running' && run.progress?.truncated && <small>{text.agentLive.previewLimit}</small>}<div className="message-actions" aria-hidden="true"/></article>;
}
