import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import {spawn} from 'node:child_process';import {performance} from 'node:perf_hooks';
const root=await fs.mkdtemp(path.join(os.tmpdir(),'offgrid-blas-languages-'));
const [kit,baseline,optimized]=process.argv.slice(2);
if(!kit||!baseline||!optimized)throw Error('Pass verified kit, baseline Whisper executable and candidate Whisper executable');
const packages=path.join(kit,'models/.packages');

const model=path.join(packages,'whisper-small/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-small.bin');
async function run(exe,args,input){const start=performance.now(),p=spawn(exe,args,{windowsHide:true,env:{...process.env,OFFGRID_WHISPER_REUSE_LANGUAGE_ENCODER:'1',OPENBLAS_NUM_THREADS:'4'},stdio:['pipe','pipe','pipe']});let log='';p.stdout.on('data',x=>log+=x);p.stderr.on('data',x=>log+=x);p.stdin.end(input);const code=await new Promise((resolve,reject)=>{p.on('error',reject);p.on('exit',resolve);});if(code!==0)throw Error(log);return {ms:performance.now()-start,log};}
const cases=[['fr','piper-fr_fr-siwis-medium','Bonjour. Bienvenue sur OffGrid. Cet ordinateur fonctionne sans connexion internet.'],['ar','piper-ar_jo-kareem-medium','Ù…Ø±Ø­Ø¨Ø§. Ø£Ù‡Ù„Ø§ Ø¨Ùƒ ÙÙŠ Ø£ÙˆÙ ØºØ±ÙŠØ¯. ÙŠØ¹Ù…Ù„ Ù‡Ø°Ø§ Ø§Ù„ÙƒÙ…Ø¨ÙŠÙˆØªØ± Ø¯ÙˆÙ† Ø§ØªØµØ§Ù„ Ø¨Ø§Ù„Ø¥Ù†ØªØ±Ù†Øª.'],['sw','piper-sw_cd-lanfrica-medium','Habari. Karibu OffGrid. Kompyuta hii inafanya kazi bila intaneti.'],['pt','piper-pt_br-faber-medium','OlÃ¡. Bem-vindo ao OffGrid. Este computador funciona sem internet.']];
console.log(root);const results=[];
for(const [language,id,text] of cases){
 const revision=(await fs.readdir(path.join(packages,id)))[0],dir=path.join(packages,id,revision),manifest=JSON.parse(await fs.readFile(path.join(dir,'manifest.json'),'utf8'));
 const weight=manifest.artifacts.find(a=>a.role==='weights').path,config=manifest.artifacts.find(a=>a.role==='config').path,wav=path.join(root,language+'.wav');
 await run(path.join(kit,'application/resources/speech-runtime/piper/piper.exe'),['--model',path.join(dir,weight),'--config',path.join(dir,config),'--output_file',wav],text+'\n');
 const pair=[];
 for(const [name,exe] of [['baseline',baseline],['blas',optimized]]){
  const prefix=path.join(root,language+'-'+name),result=await run(exe,['-m',model,'-f',wav,'-l','auto','-t','4','-oj','-of',prefix]);await fs.writeFile(prefix+'.log',result.log);
  const json=JSON.parse(await fs.readFile(prefix+'.json','utf8'));pair.push({name,ms:result.ms,language:json.result.language,transcription:json.transcription});
 }
 const result={language,input:text,runs:pair,exact_equal:JSON.stringify(pair[0].transcription)===JSON.stringify(pair[1].transcription)&&pair[0].language===pair[1].language};results.push(result);console.log(JSON.stringify(result));
}
await fs.writeFile(path.join(root,'results.json'),JSON.stringify(results,null,2)+'\n');
