// Disposable browser harness for trusted preload-owned text; no Electron IPC,
// user profile, native folder dialog, installation or local service is used.
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const root=resolve(import.meta.dirname,'../..');
const require=createRequire(resolve(root,'apps/web/package.json'));
const {chromium}=require('playwright');
const registry=require(resolve(root,'apps/desktop/language-registry.json'));
const {nativeWorkflowCopy}=require(resolve(root,'apps/desktop/native-workflows'));
const {localizedCopy}=require(resolve(root,'apps/desktop/locale-messages'));
const captions=require(resolve(root,'apps/desktop/window-controls.json'));
const preload=readFileSync(resolve(root,'apps/desktop/preload.js'),'utf8');
const out=resolve(root,'build/translation-audit-20261130/native-rendered');mkdirSync(out,{recursive:true});
const browser=await chromium.launch({headless:true});const results=[];
try{
 for(const [locale,definition] of Object.entries(registry)){
  const context=await browser.newContext({viewport:{width:760,height:560}});
  const nativeCopy=nativeWorkflowCopy(locale),presentation={locale,direction:definition.direction,nativeCopy,windowControls:Object.values(localizedCopy(captions,locale,'desktop/window-controls'))};
  await context.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><body></body></html>'}));
  await context.addInitScript(({presentation})=>{
   const listeners={};window.__nativeListeners=listeners;
   window.process={platform:'win32',argv:['--offgrid-portable','--offgrid-presentation='+btoa(unescape(encodeURIComponent(JSON.stringify(presentation))))]};
   window.Buffer={from:value=>({toString:()=>decodeURIComponent(escape(atob(value)))})};
   const electron={contextBridge:{exposeInMainWorld:(name,value)=>window[name]=value},webFrame:{getZoomFactor:()=>1},ipcRenderer:{
    on:(name,fn)=>{(listeners[name]??=[]).push(fn);},removeListener:()=>{},send:()=>{},sendSync:()=>({ok:true,values:{}}),
    invoke:async(name)=>name==='get-presentation'?presentation:name==='window-chrome-state'?false:undefined
   }};
   window.require=name=>{if(name!=='electron')throw Error('Unexpected dependency');return electron;};
   const original=Element.prototype.attachShadow;
   Element.prototype.attachShadow=function(options){const shadow=original.call(this,options);window.__nativeShadow=shadow;return shadow;};
  },{presentation});
  await context.addInitScript(preload);
  const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto('http://127.0.0.1:5199/ui/');
  await page.evaluate(({locale,direction})=>{document.documentElement.lang=locale;document.documentElement.dir=direction;},{locale,direction:definition.direction});
  const labels=await page.evaluate(()=>{const s=window.__nativeShadow;return {install:s.querySelector('.install-pc').textContent,title:s.querySelector('strong').textContent,progress:s.querySelector('progress').getAttribute('aria-label')};});
  assert.deepEqual(labels,{install:nativeCopy.installAction,title:nativeCopy.installing,progress:nativeCopy.progress},locale);
  await page.evaluate(()=>{for(const fn of window.__nativeListeners['portable-install-progress'])fn({}, {phase:'Copying and verifying',phaseKey:'copyVerify',bytes:1,total:2});});
  const status=await page.evaluate(()=>window.__nativeShadow.querySelector('.pc-copy-status span').textContent);
  assert.ok(status.startsWith(nativeCopy.copyVerify),locale+': progress');
  assert.deepEqual(errors,[],locale);
  if(['en','fr','ar','zh-Hans','fil'].includes(locale))await page.screenshot({path:resolve(out,locale+'.png')});
  results.push({locale,labels,status,errors});await context.close();
 }
 writeFileSync(resolve(out,'results.json'),JSON.stringify(results,null,2)+'\n');
 console.log(`Verified native preload labels, progress and accessibility names in ${results.length} locales.`);
}finally{await browser.close();}
