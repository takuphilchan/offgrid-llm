import type {AgentRun,AgentStep} from '../../api/client';
import type {LocaleCode} from '../../i18n';
import {computerExperience} from '../../i18n/computer-experience';
import {spokenDeviceText} from '../../i18n/spoken-device';
import {observedPage} from '../agents/BrowserActionSummary';
import {forecastChartDataSite} from '../agents/browser-scope';
import type {CanonicalInput} from './canonical-input';
import {uncertainActionMessage,verifiedApplication} from './application-outcome';

export function spokenWorkID(input:CanonicalInput) {
  return input.created_work_id || (input.incorporation==='correction'||input.incorporation==='worker_answer' ? input.work_id||input.input.focused_work_id : undefined);
}

type Copy=ReturnType<typeof spokenDeviceText>;
type Evidence=Record<string,any>;
const digest=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{64}$/u.test(value);
const text=(value:unknown,limit:number):value is string=>typeof value==='string'&&!!value.trim()&&value.length<=limit;
const isoDay=(value:unknown):value is string=>typeof value==='string'&&/^\d{4}-\d\d-\d\d$/u.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
const timestamp=(value:unknown):value is string=>typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/u.test(value)&&Number.isFinite(Date.parse(value));
const fieldsMatch=(a:Evidence|undefined,b:Evidence|undefined,fields:string[])=>fields.every(key=>text(a?.[key],256)&&a?.[key]===b?.[key]);

function savedFile(run:AgentRun,step:AgentStep,result:Evidence,copy:Copy) {
  const file=result.receipt?.result,ref=run.execution;
  if(!ref || result.operation!=='file_write'||result.receipt?.state!=='complete'||file?.created!==true||
     file.verified!==true||result.host!==ref.host||result.session!==ref.session||file.host!==ref.host||
     !digest(file.revision)||!Number.isSafeInteger(file.bytes)||file.bytes<0||!text(file.path,32768))return;
  const args=JSON.parse(step.tool_args??'null');
  const name=file.path.split(/[\\/]/u).pop();
  if(!text(name,180)||name!==args?.name||!step.id||!Number.isInteger(args.read_step)||args.read_step<1||args.read_step>=step.id)return;
  const source=run.steps.find(entry=>entry.id===args.read_step&&entry.type==='action'&&entry.tool_name==='computer_read_text'&&entry.provenance!=='human_reported');
  const read=JSON.parse(source?.tool_result??'null');
  if(read?.complete!==true||read.text_sha256!==file.revision||read.bytes!==file.bytes)return;
  const opened=result.opened_document;
  const editor=result.editor_reopen==='verified'&&file.backend==='local'&&text(file.file_identity,256)&&text(file.root_identity,256)&&
    opened?.sha256===file.revision&&['document','generation','container','editor','observation','revision'].every(key=>text(opened.binding?.[key],256))&&
    fieldsMatch(opened.binding?.target,read.binding?.target,['driver','os_session','process_generation','surface']);
  let detail=copy.unconfirmed;
  if(editor)detail=copy.reopened;
  else if(result.editor_reopen==='unavailable')detail=copy.reopenUnavailable;
  else if(result.editor_reopen==='dispatched')detail=copy.openRequested+'. '+copy.unconfirmed;
  return [name,copy.saved,detail].join('. ')+'.';
}

function providerChoice(result:Evidence,copy:Copy) {
  if(result.status==='clarify'&&Array.isArray(result.choices)&&result.choices.length>1&&result.choices.every((choice:unknown)=>text(choice,200)))return copy.which+' '+result.choices.slice(0,5).join(', ');
}

function spokenForecast(result:Evidence,copy:Copy,format:Intl.NumberFormat) {
  if(result.status==='unavailable')return copy.unavailable;
  if(result.status==='clarify')return providerChoice(result,copy);
  if(!['available','partial'].includes(result.status)||!text(result.place,300)||!text(result.timezone,100)||!isoDay(result.date)||
     !text(result.period,50)||!timestamp(result.retrieved_at)||!forecastChartDataSite(result.source_url)||!Array.isArray(result.hours)||!result.hours.length)return;
  const query=new URL(result.source_url).searchParams;
  if(query.get('start_date')!==result.date||query.get('end_date')!==result.date||query.get('timezone')!==result.timezone)return;
  const period=/^(\d\d):00 to (\d\d):00$/u.exec(result.period);
  if(!period||Number(period[1])>=Number(period[2])||Number(period[2])>24)return;
  // Validate the provider's IANA zone before attributing its wall-clock hours.
  new Intl.DateTimeFormat('en',{timeZone:result.timezone});
  const coverage=result.coverage;
  if(!Number.isInteger(coverage?.expected_hours)||coverage.expected_hours<1||coverage.expected_hours>25||result.hours.length>coverage.expected_hours)return;
  let peak:number|undefined,at='',rain=0,rainHours=0,chanceHours=0;
  const seen=new Set<string>();
  const temperatures:number[]=[];
  for(const hour of result.hours) {
    if(!text(hour?.local_time,16)||!hour.local_time.startsWith(result.date+'T')||!/^\d\d:00$/u.test(hour.local_time.slice(11))||seen.has(hour.local_time))return;
    const localHour=Number(hour.local_time.slice(11,13));
    if(localHour<Number(period[1])||localHour>=Number(period[2]))return;
    seen.add(hour.local_time);
    const p=hour.precipitation_probability_percent;
    if(p!==null){if(!Number.isFinite(p)||p<0||p>100)return;chanceHours++;if(peak===undefined||p>peak){peak=p;at=hour.local_time.slice(11);}}
    if(hour.rain_mm!==null){if(!Number.isFinite(hour.rain_mm)||hour.rain_mm<0)return;rain+=hour.rain_mm;rainHours++;}
    if(Number.isFinite(hour.temperature_c))temperatures.push(hour.temperature_c);
  }
  if(coverage.precipitation_probability_hours!==chanceHours||coverage.rain_amount_hours!==rainHours||
    result.status==='available'&&(chanceHours!==coverage.expected_hours||rainHours!==coverage.expected_hours))return;
  const parts=[result.place,result.date,result.period,result.timezone];
  if(peak!==undefined)parts.push(copy.chance+' '+format.format(peak)+'% ('+at+')');
  else if(rainHours)parts.push(format.format(rain)+' mm');
  if(temperatures.length)parts.push(format.format(Math.min(...temperatures))+'–'+format.format(Math.max(...temperatures))+' °C');
  if(result.status==='partial')parts.push(copy.partial);
  return parts.join('. ')+'.';
}

function spokenQuotes(result:Evidence,copy:Copy,format:Intl.NumberFormat) {
  if(result.status==='unavailable')return copy.unavailable;
  if(result.source!=='Alpha Vantage'||!timestamp(result.retrieved_at)||!Array.isArray(result.results)||!result.results.length||result.results.length>4)return;
  const lines=result.results.map((quote:Evidence)=>{
    if(!text(quote?.requested,80))return copy.unavailable;
    const unknown=quote.requested+'. '+copy.unavailable;
    if(quote.status!=='available')return providerChoice(quote,copy)??unknown;
    const price=Number(quote.price),previous=Number(quote.previous_close);
    if(!text(quote.symbol,32)||!text(quote.currency,8)||!isoDay(quote.trading_date)||!isoDay(quote.market_local_date)||quote.trading_date>quote.market_local_date||
      quote.from_today!==(quote.trading_date===quote.market_local_date)||quote.freshness!=='end_of_day'||
      !text(quote.price,40)||!text(quote.previous_close,40)||![price,previous,quote.change_percent].every(Number.isFinite)||price<=0||previous<=0||
      Math.abs((price-previous)/previous*100-quote.change_percent)>0.00501)return unknown;
    const change=(quote.change_percent>0?'+':'')+format.format(quote.change_percent)+'%';
    return [quote.symbol,copy.close+' '+quote.trading_date,format.format(price)+' '+quote.currency,copy.previous+' '+format.format(previous),change].join(', ');
  });
  return [...lines,copy.checked+' '+result.retrieved_at.replace('T',' ').replace('Z',' UTC')].join('. ')+'.';
}

export function spokenWorkResult(run:AgentRun,locale:LocaleCode,status:(value:string)=>string) {
  if(run.status==='uncertain'&&run.uncertain_call_id)return uncertainActionMessage(run,locale);
  if(run.status!=='completed')return status(run.status);
  const notVerified=computerExperience(locale).notVerified,copy=spokenDeviceText(locale);
  const step=[...(run.steps??[])].reverse().find(item=>/^(workspace_|computer_|browser_|weather_forecast$|market_quotes$)/u.test(item.tool_name??''));
  if(!step||step.type!=='action'||!step.call_id||step.provenance==='human_reported')return notVerified;
  let message:string|undefined;
  try {
    const result=JSON.parse(step.tool_result??'null');
    if(!result||typeof result!=='object')return notVerified;
    if(step.tool_name==='workspace_save_document')message=savedFile(run,step,result,copy);
    else if(step.tool_name==='computer_read_text'){
      const page=result.page;
      if(result.version===1&&result.complete===true&&result.composition==='stable'&&digest(result.text_sha256)&&text(result.snapshot,256)&&
        page?.snapshot===result.snapshot&&page.source_complete===true&&page.start===0&&page.next==null&&page.end===page.total_scalars&&
        text(page.text,1800)&&page.end===Array.from(page.text).length&&result.bytes===new TextEncoder().encode(page.text).length&&
        fieldsMatch(page.binding,result.binding,['document','generation','container','editor','observation','revision'])&&fieldsMatch(page.binding?.target,result.binding?.target,['driver','os_session','process_generation','surface']))message=page.text;
    } else if(step.tool_name==='computer_verify_application'){
      if(verifiedApplication(step))message=copy.opened;
    } else if(step.tool_name?.startsWith('browser_'))message=observedPage(step,result)?.excerpt;
    else {
      const format=new Intl.NumberFormat(locale,{maximumFractionDigits:2});
      if(step.tool_name==='weather_forecast')message=spokenForecast(result,copy,format);
      if(step.tool_name==='market_quotes')message=spokenQuotes(result,copy,format);
    }
  }catch{ /* Older or incomplete evidence cannot certify this operation. */ }
  if(!message)return notVerified;
  const verification=run.verification;
  if(verification) {
    const checks=verification.checks;
    const incomplete=Array.isArray(checks)&&checks.length>0&&(
      verification.state!=='checks_passed'||checks.some(check=>check?.state!=='verified')
    );
    if(![1,2].includes(verification.version)||!Array.isArray(checks)||incomplete)return message+' '+notVerified;
  }
  return message;
}
