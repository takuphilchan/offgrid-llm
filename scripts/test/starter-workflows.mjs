// Opt-in qualification helpers. All writes belong to the benchmark's disposable
// service. Real capture DSP and playback receive synthetic audio, never a mic.
import {spawn} from 'node:child_process';
import {performance} from 'node:perf_hooks';

export async function installSyntheticMicrophone(page) {
 await page.addInitScript(()=>{
  const NativeContext=window.AudioContext,NativeAudio=window.Audio;
  window.voiceEvidence={events:[],captures:[],permissions:0,stops:0};
  const nativeFetch=window.fetch.bind(window);
  window.fetch=async(input,init)=>{
   if(String(input).endsWith('/v1/audio/transcriptions')&&init?.body instanceof FormData){
    const file=init.body.get('file');
    if(file instanceof Blob){const header=new DataView(await file.slice(0,44).arrayBuffer());window.voiceEvidence.captures.push({sample_rate:header.getUint32(24,true),channels:header.getUint16(22,true),bits:header.getUint16(34,true),bytes:file.size});}
   }
   return nativeFetch(input,init);
  };
  window.Audio=class extends NativeAudio {
   constructor(...args){super(...args);for(const type of ['playing','ended','error'])this.addEventListener(type,()=>window.voiceEvidence.events.push({type,time:performance.now()}));}
  };
  Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>{
   const context=new NativeContext(),output=context.createMediaStreamDestination();await context.resume();
   const track=output.stream.getAudioTracks()[0],stop=track.stop.bind(track);
   track.stop=()=>{window.voiceEvidence.stops++;stop();void context.close();};
   // No speaker-to-microphone loop exists in this synthetic graph. This setting
   // exercises continuous capture, not a claim about physical echo cancellation.
   track.getSettings=()=>({echoCancellation:true,noiseSuppression:true});
   window.syntheticMicrophone={context,output};window.voiceEvidence.permissions++;return output.stream;
  }}});
 });
}

export async function qualifyVoice(page,wav) {
 const requests=[],responses=[];
 const observed=url=>/\/v1\/audio\/(transcriptions|speech)$/.test(url);
 const onRequest=request=>{
  if(!observed(request.url()))return;
  const item={kind:request.url().split('/').at(-1),at:performance.now()};
  requests.push(item);
 };
 const onResponse=async response=>{if(observed(response.url()))responses.push({kind:response.url().split('/').at(-1),at:performance.now(),status:response.status(),...(response.url().endsWith('/transcriptions')?{result:await response.json()}:{} )});};
 page.on('request',onRequest);page.on('response',onResponse);
 const turns=[];
 try {
  await page.getByRole('button',{name:'Talk',exact:true}).click();
  await page.locator('[data-capture-phase=monitoring]').waitFor({state:'attached',timeout:20000});
  await page.locator('.talk-surface-copy [role=status]').filter({hasText:'Listening'}).waitFor({timeout:20000});
  for(let i=0;i<2;i++){
   const before=await page.locator('article.message.assistant:not(.canonical-live-response):not(.streaming-response)').count();
   const start=performance.now(),requestStart=requests.length,responseStart=responses.length;
   const utterance=await page.evaluate(async ({base64,before})=>{
    const {context,output}=window.syntheticMicrophone;
    const data=Uint8Array.from(atob(base64),char=>char.charCodeAt(0));
    const buffer=await context.decodeAudioData(data.buffer),source=context.createBufferSource();source.buffer=buffer;source.connect(output);
    window.voiceEvidence.events=[];window.voiceEvidence.captures=[];window.voiceEvidence.firstText=null;
    const observer=new MutationObserver(()=>{const bodies=[...document.querySelectorAll('article.message.assistant .message-body')];if(bodies.length>before&&bodies.at(-1).textContent.trim())window.voiceEvidence.firstText??=performance.now();});
    observer.observe(document.querySelector('.conversation'),{subtree:true,childList:true,characterData:true});window.voiceEvidence.observer=observer;
    const started=performance.now();source.start(context.currentTime+.1);return {started,ended:started+100+buffer.duration*1000,duration_ms:buffer.duration*1000};
   },{base64:Buffer.from(wav).toString('base64'),before});
   await page.waitForFunction(()=>window.voiceEvidence.events.some(e=>e.type==='playing'),null,{timeout:180000});
   await page.waitForFunction(before=>document.querySelectorAll('article.message.assistant:not(.canonical-live-response):not(.streaming-response)').length>before,before,{timeout:180000});
   await page.waitForFunction(()=>document.querySelector('.talk-surface-copy [role=status]')?.textContent==='Listening'&&window.voiceEvidence.events.some(e=>e.type==='ended'),null,{timeout:180000});
   const evidence=await page.evaluate(()=>{window.voiceEvidence.observer.disconnect();return {events:window.voiceEvidence.events,captures:window.voiceEvidence.captures,firstText:window.voiceEvidence.firstText,permissions:window.voiceEvidence.permissions,reply:[...document.querySelectorAll('article.message.assistant .message-body')].at(-1)?.textContent};});
   if(evidence.events.some(e=>e.type==='error')||!evidence.reply?.trim())throw Error('Automatic voice playback failed');
   const turn={iteration:i,utterance_ms:utterance.duration_ms,end_to_text_ms:evidence.firstText-utterance.ended,end_to_audio_ms:evidence.events.find(e=>e.type==='playing').time-utterance.ended,total_ms:performance.now()-start,permissions:evidence.permissions,reply:evidence.reply,requests:requests.slice(requestStart).map(e=>({...e,at:e.at-start})),responses:responses.slice(responseStart).map(e=>({...e,at:e.at-start}))};
   if(turn.responses.filter(e=>e.kind==='transcriptions').length!==1||turn.responses.some(e=>e.status!==200))throw Error('Unexpected voice request lifecycle');
   const transcript = turn.responses.find(response => response.kind === 'transcriptions').result?.text ?? '';
   const normalized = transcript.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
   if (normalized !== 'what is the capital of kenya please answer in one short sentence' || !/\bnairobi\b/i.test(turn.reply)) {
    throw Error('Auto Talk failed to recognize or answer the spoken fixture: '+JSON.stringify({transcript,reply:turn.reply}));
   }
   if (evidence.firstText == null || turn.end_to_text_ms < 0 || turn.end_to_audio_ms < 0) throw Error('Missing voice timing observation');
   turn.captures=evidence.captures;
   if(evidence.captures.length!==1||evidence.captures[0].sample_rate!==16000||evidence.captures[0].channels!==1||evidence.captures[0].bits!==16)throw Error('Automatic capture did not use the native recognition format: '+JSON.stringify(evidence.captures));
   turns.push(turn);console.log(JSON.stringify({automatic_voice:turn}));
  }
  await page.getByRole('button',{name:'Stop Talk',exact:true}).click();
  if(await page.evaluate(()=>window.voiceEvidence.permissions!==1||window.voiceEvidence.stops!==1))throw Error('Auto mode reopened or leaked microphone');
  return turns;
 } finally {page.off('request',onRequest);page.off('response',onResponse);}
}

export async function qualifyCLI(binary,env,cwd,model,service) {
 const child=spawn(binary,['agent','--model',model],{cwd,env,windowsHide:true,stdio:['pipe','pipe','pipe']});
 let output='', submittedAt, answerAt, preparingAt, preparedAt;
 const submitWhenReady = () => {
  if (submittedAt === undefined && preparingAt !== undefined && preparedAt !== undefined) {
   submittedAt = performance.now();
   child.stdin.end('What is the capital of Kenya? Answer with the city name.\n/exit\n');
  }
 };
 // During this phase the CLI is the only client issuing preparation requests.
 // Observe the owned service's actual completion, independent of CLI rendering.
 let serviceTail = '', preparedTokens, submittedTokens;
 const observeService = chunk => {
  const lines = (serviceTail + chunk).split('\n');
  serviceTail = lines.pop().slice(-4096);
  for (const line of lines) {
   const prompt = /prompt eval time\s*=\s*[\d.]+ ms\s*\/\s*(\d+) tokens/.exec(line);
   if (prompt) {
    if (preparedAt === undefined) preparedTokens = Number(prompt[1]);
    else submittedTokens ??= Number(prompt[1]);
   }
   if (preparedAt === undefined && line.includes('POST /v1/inference/prepare 200')) {
    preparedAt = performance.now();
    submitWhenReady();
   }
  }
 };
 service.stdout.on('data',observeService); service.stderr.on('data',observeService);
 const observe = chunk => {
  output += chunk;
  if (preparingAt === undefined && output.includes('Preparing '+model)) {
   preparingAt = performance.now();
   submitWhenReady();
  }
  if (submittedAt !== undefined && answerAt === undefined && /\bnairobi\b/i.test(output)) answerAt = performance.now();
 };
 child.stdout.on('data',observe);child.stderr.on('data',observe);
 // Accept creation only in the disposable workspace. Keep both the wait at
 // entry and the time a recipient sees after typing into a prepared prompt.
 child.stdin.write('y\n');
 const timer=setTimeout(()=>child.kill(),180000);
 let code;
 try { code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve);}); }
 finally {clearTimeout(timer);service.stdout.off('data',observeService);service.stderr.off('data',observeService);}
 if(code!==0||submittedAt===undefined||answerAt===undefined||output.includes('Startup preparation was unavailable'))throw Error('Packaged CLI warm-up or first answer failed: '+output.slice(-2000));
 // The short unseen question should reuse the prepared profile. A mismatched
 // schema previously passed functional checks while re-evaluating 1,928 tokens.
 if (!(preparedTokens > 0 && submittedTokens > 0 && submittedTokens < preparedTokens / 4)) {
  throw Error('The first CLI question did not reuse its initial profile: '+JSON.stringify({preparedTokens,submittedTokens}));
 }
 return {model,admitted:true,profile_created:true,prepared:true,answered:true,prepared_tokens:preparedTokens,submitted_tokens:submittedTokens,preparation_wait_ms:submittedAt-preparingAt,submitted_to_city_ms:answerAt-submittedAt,entry_to_city_ms:answerAt-preparingAt};
}

export async function qualifyKnowledge(json) {
 const model='multilingual-e5-small-f16';
 await json('/v1/rag/enable',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({embedding_model:model})});
 const source='The town library opens at nine in the morning and closes at five in the afternoon. Books may be borrowed for two weeks.';
 const form=new FormData();form.append('file',new Blob([source],{type:'text/plain'}),'library-hours.txt');
 const imported=await (await json('/v1/documents/ingest',{method:'POST',body:form})).json();
 if(!imported.success||!imported.document?.id)throw Error('Knowledge import failed');
 const answers=[];
 for(const query of ['When does the library open?','À quelle heure ouvre la bibliothèque ?','متى تفتح المكتبة؟','Maktaba inafunguliwa saa ngapi?','A que horas abre a biblioteca?']){
  const start=performance.now();const result=await (await json('/v1/documents/search',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query,top_k:1})})).json();
  if(!JSON.stringify(result).includes('nine in the morning'))throw Error('Knowledge retrieval lost source: '+JSON.stringify(result));
  answers.push({query,ms:performance.now()-start});
 }
 return {model,document_id:imported.document.id,queries:answers};
}
