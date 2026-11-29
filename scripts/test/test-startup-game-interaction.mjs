// Isolated startup interaction probe. Simulated CPU throttling is a renderer
// stress test. External display latency and physical touch hardware are unmeasured.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
const root=path.resolve(import.meta.dirname,'../..');
const require=createRequire(path.join(root,'apps/web/package.json'));
const {chromium}=require('playwright');
const browser=await chromium.launch();
try {
  const page=await browser.newPage({viewport:{width:1280,height:760},hasTouch:true,deviceScaleFactor:process.env.OFFGRID_DOC_CAPTURES==='1'?2:1});
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
  await page.addInitScript(()=>{
    window.electron={
      presentation:{locale:'en',effectiveTheme:'light',copy:{opening:'Opening your workspace',startupOpeningBody:'Restoring your workspace and getting things ready.'}},
      getBackendInfo:async()=>({state:'starting'}),onStartupState:()=>()=>{}
    };
  });
  const external=[];
  page.on("request",request=>{if(!request.url().startsWith("file:"))external.push(request.url());});
  await page.goto(pathToFileURL(path.join(root,'apps/desktop/loading.html')).href);
  const cells=page.locator('.game-cell');
  await cells.first().waitFor();
  await cdp.send('Performance.enable');
  const metrics=async()=>Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]));
  const collect=async()=>{await cdp.send('HeapProfiler.collectGarbage');return metrics();};
  await collect();
  const begin=await metrics();
  const idleMutations=await page.evaluate(async()=>{
    let count=0;
    const observer=new MutationObserver(records=>{count+=records.length;});
    observer.observe(document.querySelector('.startup-game'),{attributes:true,childList:true,subtree:true,characterData:true});
    await new Promise(resolve=>setTimeout(resolve,1500));observer.disconnect();return count;
  });
  const idle=await metrics();
  assert.equal(idleMutations,0);
  await cells.first().tap();
  assert.equal(await cells.first().textContent(),'X'); assert.equal(await cells.nth(4).textContent(),'O');
  await cells.nth(8).focus(); await cells.nth(8).press('Space');
  assert.equal(await cells.nth(8).textContent(),'X');
  if (process.env.OFFGRID_DOC_CAPTURES === '1') {
    const directory=path.join(root,'build/documentation-captures');
    await fs.mkdir(directory,{recursive:true});
    await page.evaluate(()=>document.fonts.ready);
    await page.screenshot({path:path.join(directory,'starter-startup.png'),animations:'disabled'});
  }
  const rounds=await page.evaluate(async()=>{
    const host=document.createElement('aside');
    document.body.append(host);
    const endings={},times=[];
    function visit(history){
      const widget=window.OffGridGame.mount(host,{locale:'en'});
      widget.restore(history);
      const squares=[...host.querySelectorAll('.game-cell')];
      const playable=squares.flatMap((cell,i)=>cell.getAttribute('aria-disabled')==='false'?[i]:[]);
      if(!playable.length) endings[host.querySelector('.game-status').textContent]??=history;
      widget.dispose();
      if(Object.keys(endings).length<3) for(const i of playable)visit(history+i);
    }
    visit('');
    for (const [result,history] of Object.entries(endings)){
      const widget=window.OffGridGame.mount(host,{locale:'en'});
      for(const digit of history){
        const start=performance.now();host.querySelectorAll('.game-cell')[+digit].click();
        await new Promise(requestAnimationFrame);times.push(performance.now()-start);
      }
      if(host.querySelector('.game-status').textContent!==result)throw Error('Round did not replay');
      const final=host.textContent;
      host.querySelector('.game-cell').click();widget.restore('');
      if(host.textContent!==final)throw Error('Terminal board or newer moves were overwritten');
      host.querySelector('.game-replay').click();
      if(host.querySelector('[data-mark=X]'))throw Error('Replay did not clear the board');
      widget.dispose();
    }
    const widget=window.OffGridGame.mount(host,{});
    for(const invalid of ['04','00','92','123456','__proto__']){
      widget.restore(invalid);
      if(host.querySelector('[data-mark=X]'))throw Error('Accepted invalid history');
    }
    widget.dispose();host.remove();times.sort((a,b)=>a-b);
    return {endings,samples:times.length,p95_input_to_frame_callback_ms:times[Math.ceil(times.length*.95)-1]};
  });
  assert.equal(Object.keys(rounds.endings).length,3);
  await page.emulateMedia({forcedColors:'active',reducedMotion:'reduce'});
  assert.ok((await cells.nth(3).boundingBox()).height>=44);
  // Scale just the widget allocation in the same renderer. Compare against the
  // same retained, empty host elements after GC. A single cross-navigation
  // heap delta is smaller than normal browser allocation noise.
  const copies=48;
  await page.evaluate(n=>{window.probeBoards=Array.from({length:n},()=>document.createElement('aside'));},copies);
  const beforeBoards=await collect();
  await page.evaluate(()=>{window.probeWidgets=window.probeBoards.map(host=>window.OffGridGame.mount(host,{locale:'en'}));});
  const afterBoards=await collect();
  await page.evaluate(()=>{window.probeWidgets.forEach(game=>game.dispose());delete window.probeWidgets;delete window.probeBoards;});
  await page.route('**/startup-game.js',r=>r.fulfill({contentType:'text/javascript',body:''}));
  await page.reload();assert.equal(await cells.count(),0);
  await collect();
  assert.deepEqual(external,[]);
  const report={cpu_slowdown:4,...rounds,external_requests:external.length,idle_mutations:idleMutations,
    idle_renderer_task_ms_in_1500ms:Math.round((idle.TaskDuration-begin.TaskDuration)*1000),
    retained_js_bytes_per_board:Math.round((afterBoards.JSHeapUsedSize-beforeBoards.JSHeapUsedSize)/copies),dom_nodes_per_board:Math.round((afterBoards.Nodes-beforeBoards.Nodes)/copies),copies,
    script_bytes:(await fs.stat(path.join(root,'apps/desktop/startup-game.js'))).size};
  if(process.argv[2])await fs.writeFile(process.argv[2],JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report));
} finally {await browser.close();}
