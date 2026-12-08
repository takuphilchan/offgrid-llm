// Exercise the packaged card and its real preload in an isolated offscreen Electron process.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {once,EventEmitter} = require('node:events');
if (process.argv.length !== 4) throw Error('Usage: node scripts/test/test-desktop-approval-panel.cjs <packaged app.asar> <screenshot output directory>');
const root = path.resolve(process.argv[2]);
const evidence = path.resolve(process.argv[3]);
if (!process.versions.electron) {
  const {spawnSync} = require('node:child_process');
  const electron = require(require.resolve('electron',{paths:[path.resolve(__dirname,'../../apps/desktop')]}));
  const temp = fs.realpathSync(os.tmpdir());
  const profile = fs.mkdtempSync(path.join(temp,'offgrid-panel-render-'));
  try {
    const env = {...process.env, OFFGRID_PANEL_TEST_PROFILE:profile};
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.NODE_OPTIONS;
    const child = spawnSync(electron,[__filename,root,evidence],{env,windowsHide:true,stdio:'inherit',timeout:70000});
    if (child.error) throw child.error;
    process.exitCode = child.status ?? 1;
  } finally {
    if (path.dirname(fs.realpathSync(profile)) !== temp) throw Error('Unexpected test profile path');
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:8,retryDelay:150});
  }
  return;
}
const {app, BrowserWindow, ipcMain, nativeTheme} = require('electron');
const profile = process.env.OFFGRID_PANEL_TEST_PROFILE;
assert.ok(profile && fs.existsSync(profile),'Run this test with Node to create an isolated Electron profile');
app.setPath('userData', profile);
app.setPath('sessionData', profile);
app.commandLine.appendSwitch('disable-background-networking');
app.disableHardwareAcceleration();
const modes = ['ask_every_time','scoped_changes','full_task'];
const file = path.join(root, 'desktop-policy-panel.html');
const url = pathToFileURL(file).href;
const results = [];
const deadline = setTimeout(() => {console.error('Offscreen renderer timed out'); app.exit(1);}, 60000);

async function checkHostZoom(){
  // Run the real host and preload with an offscreen child. Only window focus
  // and monitor geometry are simulated; navigation, IPC and zoom are real.
  const parent=Object.assign(new EventEmitter(),{
    webContents:Object.assign(new EventEmitter(),{getZoomFactor:()=>1.25}),
    isFocused:()=>true,isDestroyed:()=>false,isVisible:()=>false,
  });
  const area={x:-1440,y:100,width:1440,height:870};
  const {policyPanelAnchor,showPolicyPanel}=require(path.join(root,'policy-panel.js'));
  const anchor=policyPanelAnchor({x:48,y:12,placement:'below',width:344,maxHeight:106},
    {x:-1120,y:320,width:680,height:164},1.25,area);
  let child,show,visible=false;
  const shown=new Promise(resolve=>{show=resolve;});
  function HiddenWindow(options){
    child=new BrowserWindow({...options,parent:undefined,useContentSize:true,
      webPreferences:{...options.webPreferences,offscreen:true,backgroundThrottling:false}});
    child.show=()=>{visible=true;show();};
    child.isVisible=()=>visible;child.isFocused=()=>visible;
    return child;
  }
  const stop=new AbortController();
  const review=showPolicyPanel({BrowserWindow:HiddenWindow,ipcMain,screen:{getDisplayNearestPoint:()=>({workArea:area})}},
    parent,anchor,{locale:'en',direction:'ltr',palette:{}},'scoped_changes',stop.signal);
  try{
    await shown;
    const actual=await child.webContents.executeJavaScript(`(async()=>{
      await document.fonts.ready;await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
      const main=document.querySelector('main'),settings=main.querySelector('button');
      return {width:innerWidth,height:innerHeight,cardHeight:main.getBoundingClientRect().height,settingsBottom:settings.getBoundingClientRect().bottom};
    })()`);
    assert.equal(child.webContents.getZoomFactor(),1.25);
    assert.equal(actual.width,344,'The real host must set zoom on the loaded panel');
    assert.ok(Math.abs(actual.height-actual.cardHeight)<=2);
    assert.ok(actual.settingsBottom<=actual.height);
    return {zoom:1.25,...actual};
  }finally{stop.abort();assert.equal(await review,'dismissed');}
}

async function render(mode,theme,width,locale,compact) {
  const zoom=compact?1.25:1;
  const anchor=compact && require(path.join(root,'policy-panel.js')).policyPanelAnchor(
    {x:48,y:12,placement:'below',width,maxHeight:106},compact.owner,zoom,compact.area);
  const maxHeight=anchor?.maxHeight??530;
  const inspector = new BrowserWindow({show:false, width:Math.ceil(width*zoom), height:565, useContentSize:true,frame:false,
    transparent:true, webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,
    offscreen:true, backgroundThrottling:false, partition:'offgrid-panel-render',preload:path.join(root,'policy-panel-preload.js')}});
  const contents=inspector.webContents;
  const palette=JSON.parse(fs.readFileSync(path.join(root,'theme-palettes.json'))).themes.offgrid[theme];
  nativeTheme.themeSource=theme;
  let answers=0;
  let lastChoice;
  const ready=event=>{
    assert.equal(event.sender,contents); assert.equal(event.senderFrame.url,url);
    contents.setZoomFactor(zoom);
    contents.send('policy-panel-init',{locale,direction:locale==='ar'?'rtl':'ltr',palette,selected:mode,maxHeight});
  };
  const choice=(event,value)=>{assert.equal(event.sender,contents);answers++;lastChoice=value};
  ipcMain.once('policy-panel-ready',ready);
  ipcMain.on('policy-panel-choice',choice);
  try {
    const sized=once(ipcMain,'policy-panel-size');
    await contents.loadFile(file);
    const [,heightRequested]=await sized;
    if(compact) {
      inspector.setContentSize(Math.ceil(width*zoom),Math.ceil(heightRequested*zoom));
      await contents.executeJavaScript('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))');
      assert.equal(contents.getZoomFactor(),zoom);
      assert.ok(Math.abs((await contents.executeJavaScript('innerWidth'))-width)<=1,'Measured CSS width must match the scaled card');
    }
    const details=await contents.executeJavaScript(`(async()=>{
      await document.fonts.ready;
      const main=document.querySelector('main');
      const rows=[...main.querySelectorAll('label')];
      const box=el=>{const r=el.getBoundingClientRect();return [r.x,r.y,r.width,r.height]};
      return {geometry:[main,...rows,main.querySelector('button')].map(box),
        checked:main.querySelector('input:checked')?.value,
        labels:rows.map(el=>el.querySelector('strong').textContent),
        checks:rows.map(el=>{const cs=getComputedStyle(el.querySelector('.access-selection')); return cs.visibility!=='hidden'&&cs.display!=='none'&&cs.opacity!=='0';}),
        heading:main.querySelector('legend').textContent,settings:main.querySelector('button').innerText,
        font:getComputedStyle(main).fontFamily,fonts:[...document.fonts].filter(f=>f.status==='loaded').map(f=>f.family),
        direction:document.documentElement.dir, surface:getComputedStyle(main).backgroundColor};
    })()`);
    assert.equal(details.checked,mode);
    assert.deepEqual(details.checks,modes.map(m=>m===mode));
    assert.ok(details.geometry[0][3]<=maxHeight);
    if(locale==='en'){
      assert.deepEqual(details.labels,['Ask every time','Approve scoped changes','Full task access']);
      assert.equal(details.heading,'Action approvals');
      assert.equal(details.settings,'Settings');
    }
    // Capture from the offscreen compositor. This fixture never opens a visible OS window.
    const height=Math.ceil(details.geometry[0][3]);
    const paintedWidth=Math.ceil(details.geometry[0][2]);
    contents.debugger.attach('1.3');
    // The compact window is already sized to the card. CDP interprets an
    // explicit screenshot clip in DIP; a CSS-sized clip would crop at 125%.
    const frame=await contents.debugger.sendCommand('Page.captureScreenshot',
      compact?{format:'png'}:{format:'png',clip:{x:0,y:0,width:paintedWidth,height,scale:1}});
    const screenshot=Buffer.from(frame.data,'base64');
    assert.ok(screenshot.length>3500,'Expected painted controls and text');
    if(compact){
      const [pixelWidth,pixelHeight]=inspector.getContentSize();
      assert.equal(screenshot.readUInt32BE(16),pixelWidth);
      assert.equal(screenshot.readUInt32BE(20),pixelHeight);
    }
    const name=[locale,theme,width,mode,compact?.name].filter(Boolean).join('-')+'.png';
    fs.writeFileSync(path.join(evidence,name),screenshot);
    if(compact){
      const press=async(key,code)=>{
        const event={key,code:key,windowsVirtualKeyCode:code};
        await contents.debugger.sendCommand('Input.dispatchKeyEvent',key==='Enter'
          ?{...event,type:'keyDown',text:'\r'}:{...event,type:'rawKeyDown'});
        await contents.debugger.sendCommand('Input.dispatchKeyEvent',{...event,type:'keyUp'});
      };
      const visible=await contents.executeJavaScript('document.querySelector("main").scrollHeight <= innerHeight+1');
      assert.equal(visible,!compact.scroll,'Only a genuinely short display should scroll');
      for(const [key,code,expected] of [['Home',36,modes[0]],['ArrowDown',40,modes[1]],['ArrowDown',40,modes[2]],['End',35,'settings']]){
        await press(key,code);
        const focus=await contents.executeJavaScript(`(()=>{
          const target=document.activeElement,row=target.closest('label')??target,rect=row.getBoundingClientRect();
          return {choice:target.value||target.dataset.policySettings!==undefined&&'settings',
            reachable:rect.bottom>0&&rect.top<innerHeight};
        })()`);
        assert.deepEqual(focus,{choice:expected,reachable:true});
      }
      assert.equal(answers,0,'Keyboard inspection must not choose a policy');
      assert.equal(await contents.executeJavaScript('document.querySelector("main input:checked").value'),mode);
      if(compact.scroll){
        const bottom=await contents.debugger.sendCommand('Page.captureScreenshot',{format:'png'});
        fs.writeFileSync(path.join(evidence,'compact-scroll-to-settings.png'),Buffer.from(bottom.data,'base64'));
      }
      const received=once(ipcMain,'policy-panel-choice');
      await press('Enter',13);await received;
      assert.equal(answers,1);assert.equal(lastChoice,'settings');
      return {mode,theme,width,locale,anchor,zoom,heightRequested,...details,screenshot:name,verifiedKeyboard:lastChoice};
    }
    await contents.executeJavaScript("document.querySelector('main input[value=full_task]').click()");
    await new Promise(r=>setTimeout(r,30));
    assert.equal(answers,0,'scripted clicks must never grant access');
    // Send Chromium pointer events to this hidden renderer's own surface.
    // The fixture records a choice and cannot issue a device permission.
    const index=(modes.indexOf(mode)+1)%modes.length;
    const [x,y,w,h]=details.geometry[index+1];
    const point={x:x+w/2,y:y+h/2,button:'left',clickCount:1};
    const received = once(ipcMain,'policy-panel-choice');
    await contents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mousePressed',...point});
    await contents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mouseReleased',...point});
    await received;
    assert.equal(answers,1,'one card click should send one choice');
    assert.equal(lastChoice,modes[index]);
    return {mode,theme,width,locale,...details,screenshot:name,verifiedClick:lastChoice};
  } finally {
    ipcMain.removeListener('policy-panel-ready',ready);
    ipcMain.removeListener('policy-panel-choice',choice);
    inspector.destroy();
  }
}

app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
  fs.mkdirSync(evidence,{recursive:true});
  const hostZoom=await checkHostZoom();
  for (const [locale,theme,width] of [['en','light',344],['en','dark',344],['en','light',292],['ar','dark',306]]) {
    let geometry;
    for (const mode of modes){
      const result=await render(mode,theme,width,locale);
      if (geometry)assert.deepEqual(result.geometry,geometry,'Menu moved between approval modes at '+width+'px');
      geometry=result.geometry;
      results.push(result);
    }
  }
  for(const compact of [
    {name:'compact',owner:{x:-1120,y:320,width:680,height:164},area:{x:-1440,y:100,width:1440,height:870},scroll:false},
    {name:'compact-short-display',owner:{x:100,y:-180,width:544,height:164},area:{x:100,y:-185,width:544,height:185},scroll:true},
  ])results.push(await render('scoped_changes','light',344,'en',compact));
  fs.writeFileSync(path.join(evidence,'results.json'),JSON.stringify({archive:root,offscreen:true,hostZoom,results},null,2)+'\n');
  console.log('Verified '+results.length+' offscreen packaged menu renders, including compact keyboard access to Settings.');
  clearTimeout(deadline);app.exit(0);
}).catch(err=>{console.error(err);clearTimeout(deadline);app.exit(1)});
