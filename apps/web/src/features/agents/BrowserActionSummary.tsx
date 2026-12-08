import type {AgentStep} from '../../api/client';
import {useI18n} from '../../i18n';
import {browserActionLabel,browserSourceText,computerExperience} from '../../i18n/computer-experience';
import {approvalAuditText,approvalPolicyText} from '../../i18n/native-app';

export function BrowserActionSummary({tool,args,steps}:{tool:string;args:Record<string,unknown>;steps:AgentStep[]}) {
 const {locale}=useI18n(); const text=computerExperience(locale);
 let target=typeof args.url==='string'?args.url:typeof args.element==='string'?args.element:'';
 let option=typeof args.option==='string'?args.option:'';
 for(const step of [...steps].reverse()) {
  try {
   const view=JSON.parse(step.tool_result??'{}');
   if((view.observation_id??view.observation?.id)!==args.observation_id || !Array.isArray(view.elements)) continue;
   const element=view.elements.find((entry:{id:string})=>entry.id===args.element);
   if(typeof element?.label==='string' && element.label) target=element.label;
   if(typeof element?.name==='string' && element.name) target=element.name;
   const choice=Array.isArray(element?.options)?element.options.find((entry:{id:string})=>entry.id===args.option):undefined;
   if(typeof choice?.label==='string' && choice.label) option=choice.label;
   break;
  }catch{ /* Missing evidence must not become an invented control label. */ }
 }
 return <div className="browser-action-summary"><h2>{browserActionLabel(locale,tool)}</h2><dl>
  {target && <><dt>{text.target}</dt><dd>{target}</dd></>}
  {typeof args.text==='string' && <><dt>{text.value}</dt><dd>{args.text}</dd></>}
  {option && <><dt>{text.change}</dt><dd>{option}</dd></>}
  {typeof args.shortcut==='string' && <><dt>{text.change}</dt><dd>{args.shortcut.replace('_',' ')}</dd></>}
  {typeof args.checked==='boolean' && <><dt>{text.change}</dt><dd>{text.checkboxStates[args.checked?0:1]}</dd></>}
 </dl></div>;
}

function parsedResult(step:AgentStep):Record<string,unknown> {
 try {
  const value=JSON.parse(step.tool_result??'null');
  if(value && typeof value==='object' && !Array.isArray(value))return value;
 }catch{/* Older steps can have a plain-text result. */}
 return {};
}

const pageReads=new Set(['browser_observe','browser_search','browser_inspect','browser_frame_select']);
const pageChanges=new Set(['browser_navigate','browser_click','browser_select','browser_fill','browser_set_checked','browser_tab_open','browser_tab_select','browser_tab_close']);

export function observedPage(step:AgentStep,result:Record<string,unknown>) {
 // Tool arguments, manual reconciliation and proposed actions describe intent.
 // Only a companion observation can attribute page text to a document.
 const proof=result.verified_passage as {text?:unknown;limited?:unknown}|null;
 const verified=step.tool_name==='browser_verify'&&result.check==='page_contains_text'&&result.verified===true&&typeof proof?.text==='string'&&typeof result.text==='string'&&!!result.text.trim()&&proof.text.includes(result.text);
 if(step.type!=='action'||!step.call_id||step.provenance==='human_reported'||
    !step.tool_name||!(verified||pageReads.has(step.tool_name)||(pageChanges.has(step.tool_name)&&result.observation_status==='available'))||
    ![...(verified?[]:[result.observation_id]),result.frame_id,result.frame_document_id].every(id=>typeof id==='string'&&id.length>0)||
    typeof result.url!=='string'||result.url_limited===true||result.observation_status==='unavailable')return null;
 let url:URL;
 try{url=new URL(result.url);}catch{return null;}
 if((url.protocol!=='https:'&&!(url.protocol==='http:'&&url.hostname==='127.0.0.1'))||url.username||url.password)return null;
 const landmark=result.reading_excerpt as {landmark?:unknown;text?:unknown;limited?:unknown}|null;
 const hasLandmark=(landmark?.landmark==='main'||landmark?.landmark==='article')&&typeof landmark.text==='string'&&!!landmark.text.trim();
 const search=result.search as {text?:unknown}|null;
 const searched=typeof search?.text==='string'&&!!search.text;
 let raw=typeof result.text==='string'?result.text:'';
 if(hasLandmark)raw=String(landmark.text);
 if(searched&&result.text_match!==true)raw='';
 if(verified)raw=String(proof?.text);
 const text=raw.replace(/\s+/gu,' ').trim();
 const excerpt=Array.from(text).slice(0,360).join('');
 const limited=verified ? proof?.limited===true : hasLandmark ? landmark.limited===true : result.text_limited===true;
 const blocked=Array.isArray(result.blocked_origins)?result.blocked_origins.filter((site):site is string=>{
  if(typeof site!=='string'||site.length>256)return false;
  try {const origin=new URL(site);return origin.protocol==='https:'&&origin.origin===site;} catch {return false;}
 }).slice(0,20):[];
 return {origin:url.origin,url:url.href,title:typeof result.title==='string'?result.title.slice(0,256):'',excerpt:excerpt&&(excerpt.length<text.length||limited)?excerpt+'…':excerpt,blocked};
}

function PageExcerpt({page}:{page:NonNullable<ReturnType<typeof observedPage>>}) {
 const {locale}=useI18n(),copy=browserSourceText[locale];
 return <figure className="browser-page-excerpt" aria-label={copy.source}>
  <figcaption><small>{copy.source}</small>{page.title&&<strong dir="auto">{page.title}</strong>}
   <bdi dir="ltr" title={page.url}>{page.origin}</bdi></figcaption>
  {page.excerpt&&<blockquote cite={page.url} dir="auto">{page.excerpt}</blockquote>}
  {page.blocked.length>0&&<details><summary>{copy.blocked} ({page.blocked.length})</summary>
   <ul>{page.blocked.map(site=><li key={site}><bdi dir="ltr">{site}</bdi></li>)}</ul><p>{copy.hint}</p>
  </details>}
 </figure>;
}

/** Keep the last document observation visible without opening the technical log. */
export function LatestBrowserPage({steps}:{steps:AgentStep[]}) {
 for(let index=steps.length-1;index>=0;index--){
  const step=steps[index];
  if(!step.tool_name?.startsWith('browser_'))continue;
  const page=observedPage(step,parsedResult(step));
  // A missing current passage cannot establish that an older page is still open.
  return page ? <PageExcerpt page={page}/> : null;
 }
 return null;
}

export function BrowserActivity({steps}:{steps:AgentStep[]}) {
 const {locale}=useI18n(); const text=computerExperience(locale); const policy=approvalPolicyText(locale); const audit=approvalAuditText(locale);
 return <ol className="browser-task-timeline">{steps.filter(step=>step.tool_name?.startsWith('browser_')||step.tool_name?.startsWith('computer_')).map((step,index)=>{
   const result=parsedResult(step);
   const page=observedPage(step,result);
   const artifact=result.artifact as Record<string,unknown>|undefined;
   const file=result.file as Record<string,unknown>|undefined;
   return <li key={step.id??index}><strong>{browserActionLabel(locale,step.tool_name!)}</strong>
    {page&&<PageExcerpt page={page}/>}
    {step.authorization && <p className="agent-action-authorization">{step.authorization==='exact_approval'?audit.exact:`${audit.automatic} · ${step.authorization==='automatic:full_task'?policy.full:step.authorization==='automatic:scoped_changes'?policy.scoped:policy.ask}`}</p>}
    {['browser_verify','computer_verify','computer_verify_checked'].includes(step.tool_name??'') && <p>{result.verified===true?text.verified:text.notVerified}{typeof result.text==='string'?`: ${result.text}`:typeof result.checked==='boolean'?`: ${text.checkboxStates[result.checked?0:1]}`:''}</p>}
    {step.tool_name==='browser_download' && result.verified===true && typeof artifact?.name==='string' && <p>{text.verified}: <bdi>{artifact.name}</bdi> · {typeof artifact.size==='number'?new Intl.NumberFormat(locale,{style:'unit',unit:'byte',unitDisplay:'short'}).format(artifact.size):'—'}</p>}
    {step.tool_name==='browser_upload' && result.verified===true && typeof file?.name==='string' && <p>{text.verified}: {String(file.name)}</p>}
    {step.tool_name==='browser_capture' && result.captured===true && <p>{String(result.width)} × {String(result.height)}</p>}
    {step.type==='rejected' && typeof result.message==='string' && <p role="status">{String(result.message)}</p>}
    <details><summary>{text.details}</summary><pre>{step.tool_result}</pre></details>
   </li>;
 })}</ol>;
}
