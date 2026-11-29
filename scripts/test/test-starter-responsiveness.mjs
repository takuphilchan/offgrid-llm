// Opt-in real CPU benchmark. Uses supplied immutable kit weights and runtimes,
// disposable service/browser state, loopback only, and synthetic audio/images.
import fs from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {performance} from 'node:perf_hooks';
import {createHash} from 'node:crypto';
import {installSyntheticMicrophone,qualifyVoice,qualifyCLI,qualifyKnowledge} from './starter-workflows.mjs';
const repo=path.resolve(import.meta.dirname,'../..');
const require=createRequire(path.join(repo,'apps/web/package.json'));
const {chromium}=require('playwright');
const [binary,kitArg,threads='4',speechDirectory,uiDirectory,startupMode='on-demand']=process.argv.slice(2);
if(!['on-demand','desktop'].includes(startupMode))throw Error('Startup mode must be on-demand or desktop');
if(!binary||!kitArg||(threads!=='auto'&&(!/^\d+$/.test(threads)||+threads<1)))throw Error('Pass built service executable, verified portable kit and a positive thread count or auto');
const kit=await fs.realpath(kitArg),marker=JSON.parse(await fs.readFile(path.join(kit,'portable-kit.json'),'utf8'));
const scratch=await fs.mkdtemp(path.join(os.tmpdir(),'offgrid-responsiveness-'));
const workspaceParent=process.env.OFFGRID_BENCH_WORKSPACE_PARENT;
const dataDir=workspaceParent ? await fs.mkdtemp(path.join(await fs.realpath(workspaceParent),'offgrid-bench-')) : path.join(scratch,'data');
if(!workspaceParent)await fs.mkdir(dataDir);
await fs.writeFile(path.join(scratch,'config.json'),'{}');
const socket=net.createServer();await new Promise(r=>socket.listen(0,'127.0.0.1',r));const port=socket.address().port;await new Promise(r=>socket.close(r));
const base=`http://127.0.0.1:${port}`,resources=path.join(kit,'application/resources');
const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.startsWith('OFFGRID_')));
Object.assign(env,{OFFGRID_HOST:'127.0.0.1',OFFGRID_PORT:String(port),OFFGRID_DATA_DIR:dataDir,OFFGRID_CONFIG:path.join(scratch,'config.json'),OFFGRID_MODELS_DIR:path.join(kit,'models'),OFFGRID_UI_DIR:uiDirectory?path.resolve(uiDirectory):path.join(repo,'apps/web/dist'),OFFGRID_LLAMA_SERVER_PATH:path.join(resources,'bin/llama-server.exe'),OFFGRID_REQUIRE_AUTH:'false',OFFGRID_ENABLE_P2P:'false',OFFGRID_ENABLE_GPU:'false',OFFGRID_PREWARM_MODELS:'false',OFFGRID_MAX_CONTEXT:'4096',OFFGRID_CHAT_CONTEXT:'4096',OFFGRID_ADAPTIVE_CONTEXT:'false',OFFGRID_NUM_THREADS:threads,OFFGRID_DEFAULT_MODEL:marker.default_chat,OFFGRID_DEFAULT_ASR:marker.default_asr,OFFGRID_DEFAULT_TTS:marker.default_tts,HTTP_PROXY:'http://127.0.0.1:1',HTTPS_PROXY:'http://127.0.0.1:1',NO_PROXY:'127.0.0.1,localhost'});
// Only the explicitly supplied native runtime directories are added for this
// child; no global environment or installed workspace is changed.
if(threads==='auto')delete env.OFFGRID_NUM_THREADS;
const pathKey=Object.keys(env).find(key=>key.toLowerCase()==='path')||'PATH';
env[pathKey]=[speechDirectory?path.resolve(speechDirectory):path.join(resources,'speech-runtime/whisper'),path.join(resources,'speech-runtime/piper'),env[pathKey]||''].join(path.delimiter);
const log=createWriteStream(path.join(scratch,'service.log'));
const child=spawn(path.resolve(binary),['serve'],{cwd:scratch,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
child.stdout.pipe(log,{end:false});child.stderr.pipe(log,{end:false});
const stopped=new Promise(r=>child.once('exit',r));let browser,page, finishStartupProbes;
const report={data_directory:dataDir,created_at:new Date().toISOString(),hardware:{cpu:os.cpus()[0]?.model,logical_cpus:os.cpus().length,ram_bytes:os.totalmem(),free_ram_start:os.freemem(),threads:threads==='auto'?'auto':Number(threads)},kit,ui_directory:env.OFFGRID_UI_DIR,speech_directory:speechDirectory??null,model:marker.default_chat,chat:[],speech:[],errors:[]};
console.log('Evidence: '+scratch);
async function json(url,options){const response=await fetch(base+url,{...options,signal:AbortSignal.timeout(180_000)});if(!response.ok)throw Error(`${url}: ${response.status} ${await response.text()}`);return response;}
try{
 for(let i=0;;i++){if(i>300||child.exitCode!==null)throw Error('Service startup failed');try{if((await fetch(base+'/health')).ok)break;}catch{}await new Promise(r=>setTimeout(r,200));}
 browser=await chromium.launch({headless:true,args:['--autoplay-policy=no-user-gesture-required']});page=await browser.newPage();page.on('pageerror',err=>report.errors.push(String(err)));
 report.input_requests=[];report.http_errors=[];
 page.on('request',request=>{if(request.method()==='POST'&&/\/api\/v2\/conversations\/.+\/(commands|inputs)$/.test(request.url()))report.input_requests.push({url:request.url(),body:request.postDataJSON()});});
 page.on('response',async response=>{if(response.status()>=400&&response.url().startsWith(base))report.http_errors.push({url:response.url(),status:response.status(),body:await response.text()});});
 await installSyntheticMicrophone(page);
 let preparationRequests=0;page.on('request',request=>{if(request.url()===base+'/v1/inference/prepare')preparationRequests++;});
 await page.addInitScript(({model,desktop,usb})=>{
  localStorage.setItem('offgrid.model',model);localStorage.setItem('offgrid.onboarding.stage','working');localStorage.setItem('offgrid.locale','en');
  if(desktop)window.electron={isDesktop:true,runsFromUSB:usb,getSystemTheme:async()=> 'light',onThemeChange:()=>()=>{}};
 },{model:marker.default_chat,desktop:startupMode==='desktop',usb:process.env.OFFGRID_BENCH_USB==='1'});
 const opening=performance.now();
 const preparedResponse=startupMode==='desktop'?page.waitForResponse(response=>response.url()===base+'/v1/inference/prepare',{timeout:310000}):null;
 await page.goto(base+'/ui/#/chat');await page.locator('.composer textarea').waitFor({state:'attached',timeout:60000});
 if(startupMode==='desktop'){
  // The initial workspace is deliberately hidden until preparation completes.
  // Observe readiness in the DOM so failures cannot become a visibility timeout.
  const entrance=page.locator('#workspace-startup');
  await entrance.waitFor({state:'visible',timeout:10000});
  let probing=true;
  const observations={health:[],live:[],errors:[],timer_lag_ms:[]};
  const sample=async(path,key)=>{
   const start=performance.now();
   try {
    const response=await fetch(base+path,{signal:AbortSignal.timeout(30000)});
    await response.arrayBuffer();
    if(!response.ok)throw Error('HTTP '+response.status);
    observations[key].push(Math.round(performance.now()-start));
   } catch(error) {
    observations.errors.push({path,elapsed_ms:Math.round(performance.now()-start),error:String(error)});
   }
  };
  const checks=(async()=>{
   while(probing){
    await Promise.all([sample('/health','health'),sample('/livez','live')]);
    const start=performance.now();
    await new Promise(resolve=>setTimeout(resolve,900));
    observations.timer_lag_ms.push(Math.round(Math.max(0,performance.now()-start-900)));
   }
  })();
  finishStartupProbes=async()=>{probing=false;await checks;report.startup_probes=observations;};
  await page.getByRole('button',{name:'Open workspace while preparing',exact:true}).waitFor({timeout:10000});
  const cells=entrance.locator('.game-cell');
  await cells.first().click();
  await cells.nth(4).filter({hasText:'O'}).waitFor();
  report.startup_interaction={player:await cells.first().innerText(),computer:await cells.nth(4).innerText()};
  await page.screenshot({path:path.join(scratch,'preparing.png')});
  await page.locator('.model-preparation[data-state="ready"],.model-preparation[data-state="failed"]').waitFor({state:'attached',timeout:310000});
  if(await page.locator('.model-preparation').getAttribute('data-state')!=='ready')throw Error('Desktop model preparation failed');
  report.startup={mode:startupMode,model_ready_ms:performance.now()-opening};
  probing=false;
  report.startup.preparation=await (await preparedResponse).json();
  if(report.startup.preparation.prefix_prepared===false)throw Error('Runtime loaded without preparing the conversation prefix');
  await entrance.waitFor({state:'detached',timeout:5000});
  await page.locator('.composer textarea').waitFor({state:'visible',timeout:5000});
  report.startup.workspace_visible_ms=performance.now()-opening;
  if(await page.locator('#root').evaluate(node=>node.inert))throw Error('Prepared workspace remained inert');
  console.log(JSON.stringify({startup:report.startup}));
  await page.screenshot({path:path.join(scratch,'prepared.png')});
  for(let i=0;i<3;i++){
   await page.evaluate(()=>{location.hash='#/settings';});await page.locator('.composer textarea').waitFor({state:'detached'});
   await page.evaluate(()=>{location.hash='#/chat';});await page.locator('.model-preparation[data-state="ready"]').waitFor({timeout:5000});
  }
  if(preparationRequests!==1)throw Error('Navigation repeated model preparation');
  report.navigation={round_trips:3,preparation_requests:preparationRequests};
 }
 // Count read amplification at the client boundary for this one submitted turn.
 // Response bodies and session identifiers are never included in these metrics.
 const projectionReads = {session:0, conversation:0, inputs:0};
 page.on('request', request => {
  if (request.method() !== 'GET') return;
  const path = new URL(request.url()).pathname;
  if (/^\/v1\/sessions\/[^/]+$/.test(path)) projectionReads.session++;
  else if (/^\/api\/v2\/conversations\/[^/]+$/.test(path)) projectionReads.conversation++;
  else if (/^\/api\/v2\/conversations\/[^/]+\/inputs$/.test(path)) projectionReads.inputs++;
 });
 async function reply(prompt,label){
  const startingReads = {...projectionReads};
  const before=await page.locator('article.message.assistant:not(.canonical-live-response):not(.streaming-response)').count();
  await page.locator('.composer textarea').fill(prompt);
  await page.evaluate(before=>{
   const state=window.benchmark={start:performance.now(),first:null};
   const observe=()=>{const bodies=[...document.querySelectorAll('article.message.assistant .message-body')];if(bodies.length>before&&bodies.at(-1).textContent.trim()){state.first??=performance.now()-state.start;}};
   state.observer=new MutationObserver(observe);state.observer.observe(document.querySelector('.conversation'),{subtree:true,childList:true,characterData:true});
  },before);
  await page.getByRole('button',{name:'Send',exact:true}).click();
  const issues='.chat-workspace .inline-error, .canonical-response-issue p';
  await page.waitForFunction(({before,issues})=>document.querySelectorAll('article.message.assistant:not(.canonical-live-response):not(.streaming-response)').length>before||!!document.querySelector(issues),{before,issues},{timeout:180000});
  if(await page.locator(issues).count())throw Error('Chat failed: '+await page.locator(issues).allTextContents());
  const result=await page.evaluate(label=>{const state=window.benchmark;state.observer.disconnect();return {label,first_visible_ms:state.first,completion_ms:performance.now()-state.start,text:[...document.querySelectorAll('article.message.assistant:not(.canonical-live-response):not(.streaming-response) .message-body')].at(-1)?.textContent};},label);
  if(!result.text?.trim())throw Error('No visible final answer');
  result.projection_reads=Object.fromEntries(Object.keys(startingReads).map(key=>[key, projectionReads[key]-startingReads[key]]));
  report.chat.push(result);console.log(JSON.stringify(result));
  await page.getByRole('button',{name:'Stop',exact:true}).waitFor({state:'hidden',timeout:60000});
 }
 await reply('Hello! What can you help me with? Answer in one short sentence.',startupMode==='desktop'?'first greeting after startup preparation':'cold greeting');
 await reply('Give me one practical example in one short sentence.','warm follow-up');
 await reply('What is the capital of Kenya? Answer in one short sentence.','warm factual');
 await page.screenshot({path:path.join(scratch,'chat.png')});
 // Match the failing Surface screenshot dimensions without using personal photos.
 const picture=await page.evaluate(()=>{
  const canvas=document.createElement('canvas');canvas.width=2736;canvas.height=1824;
  const draw=canvas.getContext('2d');draw.fillStyle='white';draw.fillRect(0,0,2736,1824);
  draw.fillStyle='red';draw.fillRect(768,312,1200,1200);
  return canvas.toDataURL('image/jpeg',0.9).split(',')[1];
 });
 await page.locator('input[type=file][accept="image/png,image/jpeg"]').setInputFiles({name:'surface-size.jpg',mimeType:'image/jpeg',buffer:Buffer.from(picture,'base64')});
 await reply('What color is the square in this image? Answer with the color only.','image');
 if(!/\bred\b/i.test(report.chat.at(-1).text))throw Error('Full-resolution image did not produce the expected visual answer');
 await page.screenshot({path:path.join(scratch,'image.png')});
 await page.locator('.new-chat-button:visible').click();
 await reply('What is the capital of Ghana? Reply with the city only.','fresh text after image');
 if(!/\baccra\b/i.test(report.chat.at(-1).text))throw Error('Fresh text after image returned the wrong city');
 let voiceFixture;
 for(let i=0;i<2;i++){
  let start=performance.now();const response=await json('/v1/audio/speech',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({input:'What is the capital of Kenya? Please answer in one short sentence.',response_format:'wav'})});const wav=await response.arrayBuffer();voiceFixture=wav;
  if(wav.byteLength<=44)throw Error('Empty speech');report.speech.push({kind:'tts',iteration:i,ms:performance.now()-start,bytes:wav.byteLength});await fs.writeFile(path.join(scratch,`speech-${i}.wav`),Buffer.from(wav));
  console.log(JSON.stringify(report.speech.at(-1)));
 }
 // A real synthesizer can produce slightly different audio each time. A
 // recorded benchmark utterance makes service/renderer comparisons reproducible.
 if(process.env.OFFGRID_BENCH_VOICE_WAV) voiceFixture=await fs.readFile(process.env.OFFGRID_BENCH_VOICE_WAV);
 report.voice_fixture_sha256=createHash('sha256').update(Buffer.from(voiceFixture)).digest('hex');
 report.automatic_voice=await qualifyVoice(page,voiceFixture);
 report.cli=await qualifyCLI(path.resolve(binary),{...env,OFFGRID_SERVER_URL:base},scratch,marker.default_chat,child);
 report.knowledge=await qualifyKnowledge(json);
 // Exercise a real multi-page PDF through upload, extraction, scoped selection
 // and model inference. The answer occurs near the end of the source.
 const fixture=await browser.newPage();
 const pages=Array.from({length:12},(_,i)=>
  '<section><h1>Field maintenance report '+(i+1)+'</h1><p>'+
  'Routine site visits covered water storage and local maintenance. '.repeat(25)+
  (i===10?' The pump identifier is MAPLE-618.':'')+'</p></section>');
 await fixture.setContent('<style>section{break-after:page}section:last-child{break-after:auto}</style>'+pages.join(''));
 const pdf=await fixture.pdf({format:'A4'});await fixture.close();
 await page.locator('.new-chat-button:visible').click();
 const upload=page.waitForResponse(response=>response.request().method()==='POST'&&new URL(response.url()).pathname.endsWith('/attachments'));
 await page.locator('input[data-attachment="files"]').setInputFiles({name:'field-report.pdf',mimeType:'application/pdf',buffer:pdf});
 const {attachment}=await (await upload).json();
 if(attachment?.status!=='ready'||!attachment.revision)throw Error('PDF extraction did not return a ready revision');
 report.document={bytes:pdf.length,status:attachment.status,coverage:attachment.coverage,evidence:attachment.evidence};
 await page.locator('.file-attachments li[data-state="ready"]').waitFor({timeout:60000});
 await reply('What is the pump identifier? Give only its code.','multi-page PDF');
 const documentAnswer=report.chat.at(-1).text.trim();
 report.document.identifier_correct=/\bMAPLE[\s-]*618\b/i.test(documentAnswer);
 report.document.exact_requested_format=documentAnswer==='MAPLE-618';
 if(!report.document.identifier_correct)throw Error('PDF response did not contain the identifier from the late passage');
 const inventory=await (await json('/v1/models')).json();
 report.default_model_architecture=inventory.data?.find(model=>model.id===marker.default_chat)?.architecture??null;
 await page.goto(base+'/ui/#/models');
 await page.locator('.installed-model').first().waitFor();
 await page.evaluate(()=>document.fonts.ready);
 await page.screenshot({path:path.join(scratch,'installed-models.png')});
}catch(error){report.errors.push(String(error));await page?.screenshot({path:path.join(scratch,'failure.png')}).catch(()=>{});throw error;}
finally{
 await finishStartupProbes?.();
 await browser?.close();child.kill();await stopped;log.end();
 await fs.writeFile(path.join(scratch,'results.json'),JSON.stringify(report,null,2)+'\n');
 console.log('Saved '+path.join(scratch,'results.json'));
}
