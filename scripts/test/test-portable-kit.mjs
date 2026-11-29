// Explicit side-effect scope: a fresh copy under the supplied test parent,
// hidden Electron windows, synthetic chat/audio, and a fresh PC-copy folder.
// No microphone, speaker, installed profile, host control, or global shortcut.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {verifyPortableDraftLatency} from './portable-preference-latency.mjs';
const require=createRequire(new URL('../../apps/web/package.json',import.meta.url));
const {_electron:electron}=require('playwright');
const master=path.resolve(process.argv[2]||''),parent=path.resolve(process.argv[3]||'');
assert.ok(process.argv[2]&&process.argv[3],'Pass a verified master and an existing isolated test parent');
const scratch=await fs.mkdtemp(path.join(parent,'native-portable-'));
let root=path.join(scratch,'usb'),app;
await fs.cp(master,root,{recursive:true,errorOnExist:true,force:false,filter:source=>source!==path.join(master,'models')});
// Immutable weights can share disk blocks on this isolated same-volume test;
// the real PC installer below still performs and verifies independent copies.
async function linkModels(source,destination){
  await fs.mkdir(destination);
  for(const entry of await fs.readdir(source,{withFileTypes:true})){
    const from=path.join(source,entry.name),to=path.join(destination,entry.name);
    if(entry.isDirectory())await linkModels(from,to);
    else {assert.ok(entry.isFile());await fs.link(from,to);}
  }
}
await linkModels(path.join(master,'models'),path.join(root,'models'));
const marker=JSON.parse(await fs.readFile(path.join(root,'portable-kit.json'),'utf8'));
const trap=path.join(scratch,'installed-profile-must-not-exist');
let externalRequests=0;
const external=createServer((_req,res)=>{externalRequests++;res.writeHead(503);res.end('Existing service fixture');});
external.listen(0,'127.0.0.1');await once(external,'listening');
const env={...process.env,OFFGRID_PORT:String(external.address().port),OFFGRID_DESKTOP_HOME:trap,OFFGRID_DESKTOP_TEST_HIDDEN:'1',HTTP_PROXY:'http://127.0.0.1:1',HTTPS_PROXY:'http://127.0.0.1:1',NO_PROXY:'127.0.0.1,localhost'};
delete env.ELECTRON_RUN_AS_NODE;
const events=[];
async function capture(file){
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false));
  const png=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined,{stayHidden:true,stayAwake:true})).toPNG().toString('base64'));
  await fs.writeFile(file,Buffer.from(png,'base64'));
}
async function openKit(){
  app=await electron.launch({executablePath:path.join(root,'application/OffGrid LLM Desktop.exe'),cwd:root,env,timeout:60000});
  const page=await app.firstWindow();
  page.on('pageerror',error=>events.push(String(error)));
  await page.waitForURL(/http:\/\/127\.0\.0\.1:\d+\/ui\//,{timeout:90000});
  await page.locator('.composer textarea').waitFor({timeout:60000});
  await app.evaluate(({app},log)=>{
    const fs=process.getBuiltinModule('fs');
    for(const child of process._getActiveHandles()){
      if(child.spawnfile?.endsWith('offgrid.exe')){
        child.stdout?.on('data',data=>fs.appendFileSync(log,data));
        child.stderr?.on('data',data=>fs.appendFileSync(log,data));
      }
    }
  },path.join(scratch,'service.log'));
  assert.equal(externalRequests,0,'Portable mode contacted the existing service');
  await assert.rejects(fs.stat(trap),{code:'ENOENT'});
  return page;
}
async function reply(page,prompt,expected){
  await page.locator('.composer textarea').fill(prompt);
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await Promise.race([
    page.getByText(expected,{exact:true}).last().waitFor({timeout:240000}),
    page.getByText('This conversation attempt did not complete.',{exact:true}).waitFor({timeout:240000}).then(()=>{throw Error('Conversation failed; inspect the isolated workspace run record');})
  ]);
  await page.getByRole('button',{name:'Stop',exact:true}).waitFor({state:'hidden',timeout:180000});
  return new URL(page.url()).hash;
}
try{
  let page=await openKit();
  assert.equal(await page.evaluate(()=>localStorage.getItem('offgrid.model')),marker.default_chat);
  const status=await page.evaluate(async()=>await (await fetch('/v1/audio/status')).json());
  assert.equal(status.profiles.filter(p=>p.adapter==='piper')[0].id,marker.default_tts.split('@')[0]);
  assert.equal(status.profiles.filter(p=>p.adapter==='whisper.cpp')[0].id,marker.default_asr.split('@')[0]);
  assert.ok(status.profiles.every(p=>p.available));
  await reply(page,'Reply with only the word PORTABLE_READY.','PORTABLE_READY');
  console.log('FIRST PORTABLE CHAT PASSED');
  const audio=await page.evaluate(async()=>{
    const response=await fetch('/v1/audio/speech',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({input:'Welcome to OffGrid. This runs from the portable kit.',response_format:'wav'})});
    if(!response.ok)throw Error(await response.text());
    return Array.from(new Uint8Array(await response.arrayBuffer()));
  });
  assert.equal(Buffer.from(audio).subarray(0,4).toString(),'RIFF');assert.ok(audio.length>1000);
  await fs.writeFile(path.join(scratch,'portable-voice.wav'),Buffer.from(audio));
  if(process.argv[4]){
    const bytes=Array.from(await fs.readFile(path.resolve(process.argv[4])));
    const transcription=await page.evaluate(async({bytes,model})=>{
      const form=new FormData();form.append('file',new Blob([new Uint8Array(bytes)],{type:'audio/wav'}),'sample.wav');form.append('model',model);form.append('language','en');
      const response=await fetch('/v1/audio/transcriptions',{method:'POST',body:form});if(!response.ok)throw Error(await response.text());return response.json();
    },{bytes,model:marker.default_asr});
    assert.ok(transcription.text?.trim());await fs.writeFile(path.join(scratch,'transcription.json'),JSON.stringify(transcription));
  }
  await capture(path.join(scratch,'portable-chat.png'));
  const chosen='Qwen3.5-4B-Q4_K_M';
  await verifyPortableDraftLatency(app,page,root);
  await page.evaluate(value=>localStorage.setItem('offgrid.model',value),chosen);
  await app.close();app=null;
  assert.ok((await fs.readFile(path.join(root,'workspace','portable-preferences.json'),'utf8')).includes('Final draft saved on close'));
  const moved=path.join(scratch,'different-drive-letter');
  assert.equal(path.dirname(await fs.realpath(root)),scratch);assert.equal(path.dirname(path.resolve(moved)),scratch);
  await fs.rename(root,moved);root=moved;
  page=await openKit();
  assert.equal(await page.evaluate(()=>localStorage.getItem('offgrid.model')),chosen);
  await page.locator('.history-open').filter({hasText:'Reply with only the word PORTABLE_READY.'}).click();
  await page.getByText('PORTABLE_READY',{exact:true}).last().waitFor({timeout:30000});
  console.log('RELOCATION, HISTORY AND PREFERENCES PASSED');
  // Opening a saved conversation restores that conversation's model choice.
  const installedSelection=await page.evaluate(()=>localStorage.getItem('offgrid.model'));
  const pcParent=process.argv[5] ? await fs.mkdtemp(path.join(path.resolve(process.argv[5]),'portable-pc-')) : scratch;
  const pc=path.join(pcParent,'OffGrid');
  // Exercise the production menu, drain, installer and recovery. Only replace
  // the OS folder picker with this explicitly scoped test destination.
  await app.evaluate(({dialog,BrowserWindow},destination)=>{
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[destination]});
    const show=BrowserWindow.prototype.show;
    BrowserWindow.prototype.show=function(){if(this.isModal())return;return show.call(this);};
  },pcParent);
  let nextDialog=app.waitForEvent('window');
  await app.evaluate(({Menu})=>{
    const item=Menu.getApplicationMenu().items.flatMap(item=>item.submenu?.items||[]).find(item=>item.label==='Install on this PC…');
    if(!item)throw Error('Install menu missing');item.click();
  });
  const confirmation=await nextDialog;
  nextDialog=app.waitForEvent('window',{timeout:600000});
  await confirmation.getByRole('button',{name:'Install',exact:true}).click();
  const completed=await nextDialog;
  await completed.locator('#title').filter({hasText:/\S/}).waitFor();
  assert.equal(await completed.locator('#title').innerText(),'OffGrid is installed and verified.',await completed.locator('body').innerText());
  await completed.locator('#actions').getByRole('button',{name:'Return to USB',exact:true}).click();
  await page.waitForURL(/http:\/\/127\.0\.0\.1:\d+\/ui\//,{timeout:90000});
  await page.waitForFunction(async()=>{try{return (await fetch('/health')).ok;}catch{return false;}},{},{timeout:90000});
  await page.locator('.composer textarea').waitFor({timeout:60000});
  const closed=app.waitForEvent('close');
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().find(w=>!w.isModal()).close());
  await closed;app=null;
  console.log('NATIVE INSTALL MENU, VERIFIED COPY AND USB RESUME PASSED');
  const offline=path.join(scratch,'usb-disconnected');
  assert.equal(path.dirname(await fs.realpath(root)),scratch);assert.equal(path.dirname(path.resolve(offline)),scratch);
  await fs.rename(root,offline);root=pc;
  page=await openKit();
  assert.equal(await page.evaluate(()=>localStorage.getItem('offgrid.model')),installedSelection);
  await page.locator('.history-open').filter({hasText:'Reply with only the word PORTABLE_READY.'}).click();
  await page.getByText('PORTABLE_READY',{exact:true}).last().waitFor({timeout:30000});
  // Use the lighter model for this host's independent PC inference check.
  await page.evaluate(value=>localStorage.setItem('offgrid.model',value),marker.default_chat);
  await app.close();app=null;page=await openKit();
  await page.locator('.history-open').filter({hasText:'Reply with only the word PORTABLE_READY.'}).click();
  await reply(page,'Reply with only the word PC_READY.','PC_READY');
  await capture(path.join(scratch,'pc-chat.png'));
  await app.close();app=null;
  await fs.writeFile(path.join(scratch,'result.json'),JSON.stringify({passed:true,first_chat:true,speech_synthesis:true,transcription:Boolean(process.argv[4]),relocation:true,history:true,preferences:true,native_install_menu:true,usb_resume:true,close_window_quits:true,pc_copy_without_source:true,external_service_requests:externalRequests,events,scope:'Local isolated Windows host; synthetic speech, no physical microphone/speaker or clean-machine qualification.'},null,2));
  console.log('PORTABLE NATIVE CHECKS PASSED',scratch);
}catch(error){
  if(app)for(const window of app.windows())console.error('Window:',window.url(),(await window.locator('body').innerText().catch(()=>'' )).slice(0,3000));
  if(app){const page=await app.firstWindow().catch(()=>null);if(page){console.error((await page.locator('body').innerText().catch(()=>'' )).slice(0,4500));await capture(path.join(scratch,'failure.png')).catch(()=>{});}}
  console.error('Evidence:',scratch);throw error;
}finally{if(app)await app.close().catch(()=>{});await new Promise(resolve=>external.close(resolve));}
