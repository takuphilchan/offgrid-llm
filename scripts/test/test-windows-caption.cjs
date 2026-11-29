// Real caption input in a disposable native window. The window is transparent
// during the test; the user's currently open OffGrid window is never targeted.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),net=require('node:net');
const {once}=require('node:events');
const {_electron,expect}=require('../../apps/web/node_modules/@playwright/test');

async function verify() {
  if(process.platform!=='win32' || !process.argv[2]) throw Error('Pass the packaged Windows desktop executable.');
  const port=net.createServer();port.listen(0,'127.0.0.1');await once(port,'listening');
  const isolatedPort=port.address().port;await new Promise(resolve=>port.close(resolve));
  const profile=fs.mkdtempSync(path.join(os.tmpdir(),'offgrid-caption-'));
  const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^OFFGRID_|^ELECTRON_RUN_AS_NODE$/i.test(key)));
  Object.assign(env,{OFFGRID_DESKTOP_HOME:profile,OFFGRID_PORT:String(isolatedPort),OFFGRID_ENABLE_P2P:'false',OFFGRID_DESKTOP_TEST_HIDDEN:'1',OFFGRID_MODELS_DIR:path.join(profile,'models'),OFFGRID_DATA_DIR:path.join(profile,'data')});
  fs.mkdirSync(env.OFFGRID_MODELS_DIR);fs.mkdirSync(env.OFFGRID_DATA_DIR);
  const app=await _electron.launch({executablePath:path.resolve(process.argv[2]),env});
  try {
    const page=await app.firstWindow();
    await page.waitForURL(/\/ui\//);
    await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.setOpacity(0);w.showInactive();});
    const cdp=await page.context().newCDPSession(page);
    async function buttons(){
      const {root}=await cdp.send('DOM.getDocument',{depth:-1,pierce:true});
      const descendants=n=>[n,...(n.children||[]).flatMap(descendants),...(n.shadowRoots||[]).flatMap(descendants)];
      const chrome=descendants(root).find(n=>n.attributes?.includes('offgrid-native-chrome'));
      assert.ok(chrome,'caption strip missing');
      return descendants(chrome).filter(n=>n.nodeName==='BUTTON').map(n=>{
        const attributes=n.attributes,svg=descendants(n).find(child=>child.nodeName.toLowerCase()==='path');
        return {nodeId:n.nodeId,label:attributes[attributes.indexOf('aria-label')+1],glyph:svg?.attributes[svg.attributes.indexOf('d')+1]};
      });
    }
    async function press(label){
      const button=(await buttons()).find(b=>b.label===label);assert.ok(button,label);
      const {model}=await cdp.send('DOM.getBoxModel',{nodeId:button.nodeId});
      const p=model.content;await page.mouse.click((p[0]+p[4])/2,(p[1]+p[5])/2);
    }
    const middle=async()=>(await buttons())[1];
    await expect.poll(async()=>(await middle()).label).toBe('Maximize');
    const normal=(await middle()).glyph;
    await press('Maximize');
    await expect.poll(async()=>(await middle()).label).toBe('Restore down');
    assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].isMaximized()),true);
    assert.notEqual((await middle()).glyph,normal);
    await page.reload();await expect.poll(async()=>(await middle()).label).toBe('Restore down');
    await press('Restore down');await expect.poll(async()=>(await middle()).glyph).toBe(normal);
    assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].isMaximized()),false);
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].maximize());
    await expect.poll(async()=>(await middle()).label).toBe('Restore down');
    await press('Minimize');
    await expect.poll(()=>app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].isMinimized())).toBe(true);
    console.log('Native maximize, restore, minimize, external maximize and maximized renderer reload passed.');
  } finally {await app.close();}
}
verify().catch(error=>{console.error(error);process.exitCode=1;});
