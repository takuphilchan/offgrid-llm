// Real-runtime equivalence check; requires explicit existing model and WAV.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
const [binary,model,wav]=process.argv.slice(2);
if(!binary||!model||!wav)throw Error('Pass patched whisper-cli, existing model, and known WAV');
const root=await fs.mkdtemp(path.join(os.tmpdir(),'whisper-language-cache-check-'));
const original=await fs.readFile(wav),results=[];
// Our generated WAV fixture is PCM16 with a standard RIFF data chunk. Repeat
// its samples to exercise later encoder windows, without recording a device.
let at=12,dataAt=0,dataSize=0;
while(at+8<=original.length){const size=original.readUInt32LE(at+4);if(original.toString('ascii',at,at+4)==='data'){dataAt=at+8;dataSize=size;break;}at+=8+size+(size%2);}
assert.ok(dataAt&&dataSize&&dataAt+dataSize<=original.length);
const copies=Math.ceil(34/(dataSize/original.readUInt32LE(28)));
const long=Buffer.concat([original.subarray(0,dataAt),...Array(copies).fill(original.subarray(dataAt,dataAt+dataSize))]);long.writeUInt32LE(long.length-8,4);long.writeUInt32LE(dataSize*copies,dataAt-4);
await fs.writeFile(path.join(root,'long.wav'),long);
console.log('Evidence: '+root);
for(const scenario of [{name:'auto',file:wav,args:['-l','auto']},{name:'explicit',file:wav,args:['-l','en']},{name:'offset',file:wav,args:['-l','auto','-ot','1000']},{name:'multiple-windows',file:path.join(root,'long.wav'),args:['-l','auto']}]){
 let reference;
 for(const enabled of ['0','1']){
  const out=path.join(root,scenario.name+'-'+enabled),start=performance.now();let output='';
  const child=spawn(binary,['-m',model,'-f',scenario.file,'-t','4','-oj','-of',out,...scenario.args],{windowsHide:true,env:{...process.env,OFFGRID_WHISPER_REUSE_LANGUAGE_ENCODER:enabled}});
  child.stdout.on('data',v=>output+=v);child.stderr.on('data',v=>output+=v);
  const timeout=setTimeout(()=>child.kill(),180000);
  const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve);});clearTimeout(timeout);
  await fs.writeFile(out+'.log',output);assert.equal(code,0,output.slice(-1500));
  const transcript=JSON.parse(await fs.readFile(out+'.json','utf8'));
  const stable={transcription:transcript.transcription,language:transcript.result?.language};
  if(reference)assert.deepEqual(stable,reference,scenario.name+' transcript changed');else reference=stable;
  const item={scenario:scenario.name,reuse:enabled==='1',ms:performance.now()-start,language:stable.language,text:stable.transcription.map(s=>s.text).join(''),encoder:output.split('\n').find(line=>line.includes('encode time'))};results.push(item);console.log(JSON.stringify(item));
 }
}
await fs.writeFile(path.join(root,'results.json'),JSON.stringify(results,null,2)+'\n');
