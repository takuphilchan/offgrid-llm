import {expect,test} from '@playwright/test';
import {spokenWorkResult} from '../src/features/chat/spoken-work-result';
import type {AgentRun} from '../src/api/client';

function spoken(tool:string,result:unknown,fields:Record<string,unknown>={}) {
  const run={run_id:'run',status:'completed',output:'Saved, live, sunny and verified.',steps:[{id:1,call_id:'call',type:'action',tool_name:tool,tool_result:JSON.stringify(result)}],...fields};
  return spokenWorkResult(run as AgentRun,'en',value=>value);
}

test('uncertain speech separates recorded app readiness from launch or window focus',()=>{
  const target={id:'window',driver:'windows-uia',os_session:'local',process_generation:'process',surface:'surface'};
  const lookup={type:'action',call_id:'lookup',tool_name:'computer_find_applications',tool_result:JSON.stringify({resolution:'unique',total_matches:1,applications:[{id:'editor',name:'Notepad'}]})};
  const verify={type:'action',call_id:'verify',tool_name:'computer_verify_application',tool_args:'{"application_id":"editor"}',tool_result:JSON.stringify({verified:true,check:'application_open',application_id:'editor',readiness:'ready',target,view:{observation:{target}}})};
  const focus={tool:'computer_focus_window',arguments:{target_id:target.id}};
  const say=(call:object,steps:object[])=>spoken('',null,{status:'uncertain',uncertain_call_id:'later-call',uncertain_call:call,steps});
  expect(say({tool:'computer_open_application',arguments:{application_id:'editor'}},[lookup])).toBe('I couldn’t confirm whether Notepad opened.');
  expect(say(focus,[lookup,verify])).toBe('Notepad was open when I checked. I couldn’t confirm whether its window came to the front.');
  for(const steps of [[lookup],[lookup,{...verify,provenance:'human_reported'}],[lookup,{...verify,tool_args:'{"application_id":"another"}'}],[lookup,verify,{type:'action',call_id:'list',tool_name:'computer_windows',tool_result:JSON.stringify({windows:[{application_id:'another',identity:target}]})}]]){
    expect(say(focus,steps)).toBe('I couldn’t confirm the result. I won’t repeat the action automatically.');
  }
});

test('provider failures, ambiguous names and absent rows never certify an invented answer',()=>{
  expect(spoken('market_quotes',{status:'unavailable',reason:'no credentials'})).toBe('Unavailable');
  expect(spoken('weather_forecast',{status:'clarify',choices:['Paris, Texas','Paris, France']})).toContain('Which one? Paris, Texas, Paris, France');
  expect(spoken('market_quotes',{results:[]})).toBe('Not verified');
  expect(spoken('weather_forecast',{status:'available'})).toBe('Not verified');
  const available={status:'available',requested:'Apple',symbol:'AAPL',currency:'USD',freshness:'end_of_day',trading_date:'2026-11-27',market_local_date:'2026-11-30',from_today:false,price:'102',previous_close:'100',change_percent:2};
  const quote={source:'Alpha Vantage',retrieved_at:'2026-11-30T14:00:00Z',results:[available,{status:'unavailable',requested:'Microsoft'}]};
  const answer=spoken('market_quotes',quote);
  for(const part of ['AAPL','2026-11-27','102 USD','Previous close 100','+2%','Microsoft. Unavailable','14:00:00 UTC'])expect(answer).toContain(part);
  expect(answer).not.toContain('live');
  expect(spoken('market_quotes',{...quote,results:[{...available,previous_close:null}]})).not.toContain('+2%');
});

test('forecast speech uses local hourly precipitation and partial coverage',()=>{
  const forecast={status:'partial',source_url:'https://open-meteo.com/en/docs?latitude=-17.8&longitude=31.05&start_date=2026-12-01&end_date=2026-12-01&timezone=Africa%2FHarare#api_response',place:'Harare, Zimbabwe',date:'2026-12-01',period:'12:00 to 18:00',timezone:'Africa/Harare',retrieved_at:'2026-11-30T12:00:00Z',
    coverage:{expected_hours:6,precipitation_probability_hours:1,rain_amount_hours:0},hours:[{local_time:'2026-12-01T15:00',precipitation_probability_percent:70,rain_mm:null,temperature_c:26}]};
  const answer=spoken('weather_forecast',forecast);
  for(const part of ['Harare','2026-12-01','70% (15:00)','Partial forecast'])expect(answer).toContain(part);
  expect(spoken('weather_forecast',{...forecast,status:'available'})).toBe('Not verified');
  expect(spoken('weather_forecast',{...forecast,hours:[{...forecast.hours[0],local_time:'2026-12-05T15:00'}]})).toBe('Not verified');
  expect(spoken('weather_forecast',{...forecast,hours:[{...forecast.hours[0],local_time:'2026-12-01T03:00'}]})).toBe('Not verified');
});

test('Talk uses the same page evidence as the visible excerpt and rejects missing attribution',()=>{
  const page={url:'https://weather.example.org/harare',frame_id:'f',frame_document_id:'d',observation_id:'o',text:'Navigation',reading_excerpt:{landmark:'main',text:'Afternoon rain 60%.'}};
  expect(spoken('browser_observe',page)).toBe('Afternoon rain 60%.');
  for(const changed of [{url:'file:///local'},{observation_status:'unavailable'},{frame_document_id:null},{search:{text:'rain'},text_match:false}])expect(spoken('browser_observe',{...page,...changed})).toBe('Not verified');
  expect(spoken('browser_fill',page)).toBe('Not verified');
  expect(spoken('browser_observe',page,{verification:{version:2,state:'partial',checks:[{}]}})).toContain('Not verified');
  expect(spoken('browser_observe',page,{verification:{version:2,state:'checks_passed',checks:[{state:'pending'}]}})).toContain('Not verified');
});

test('a claimed editor reopen without a matching new document keeps only the disk outcome',()=>{
  const hash='a'.repeat(64),target={driver:'windows-uia',os_session:'os',process_generation:'proc',surface:'surface'};
  const args={name:'Workshop.txt',read_step:1};
  const read={id:1,type:'action',tool_name:'computer_read_text',call_id:'read',tool_result:JSON.stringify({complete:true,text_sha256:hash,bytes:20,binding:{target}})};
  const execution={host:'local',session:'ex',grant:'grant',revision:1};
  const result={host:'local',session:'ex',operation:'file_write',editor_reopen:'verified',text:'The file was opened',receipt:{state:'complete',result:{host:'local',backend:'local',file_identity:'win:file',root_identity:'win:dir',path:'C:\\demo\\Workshop.txt',revision:hash,bytes:20,created:true,verified:true}}};
  const evaluate=(view:unknown)=>spoken('',{}, {execution,steps:[read,{id:2,call_id:'save',type:'action',tool_name:'workspace_save_document',tool_args:JSON.stringify(args),tool_result:JSON.stringify(view)}]});
  expect(evaluate(result)).toBe('Workshop.txt. Saved on disk. Editor reopen unconfirmed.');
  expect(evaluate({...result,opened_document:{sha256:hash,binding:{document:'new',generation:'gen',container:'tab',editor:'editor',observation:'obs',revision:'rev',target}}})).toContain('Reopened and checked');
  expect(evaluate({...result,editor_reopen:'dispatched'})).toContain('Editor open requested. Editor reopen unconfirmed.');
  expect(evaluate({...result,session:'wrong'})).toBe('Not verified');
});
