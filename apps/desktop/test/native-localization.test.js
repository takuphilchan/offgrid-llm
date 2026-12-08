const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const registry=require('../language-registry.json');
const {nativeWorkflowCopy,formatNative,phaseKeys}=require('../native-workflows');
const {editorReopenCopy}=require('../folder-trust-copy');
const placeholders=text=>[...text.matchAll(/\{(\w+)\}/g)].map(m=>m[1]).sort();
test('all selectable languages cover native workflows and reopening consent without English fallback',()=>{
  for(const name of ['native-workflows','editor-reopen','recovery-messages']){
    const catalog=require(`../${name}.json`);
    assert.deepEqual(Object.keys(catalog).sort(),Object.keys(registry).sort());
    for(const [language,row] of Object.entries(catalog)){
      assert.deepEqual(Object.keys(row).sort(),Object.keys(catalog.en).sort());
      for(const [key,text] of Object.entries(row)){
        assert.ok(text.trim(),`${language}/${name}/${key}`);
        assert.deepEqual(placeholders(text),placeholders(catalog.en[key]),`${language}/${name}/${key}`);
      }
      if(language!=='en'){
        assert.notDeepEqual(editorReopenCopy(language),editorReopenCopy('en'));
        assert.notEqual(nativeWorkflowCopy(language).installBody,catalog.en.installBody??nativeWorkflowCopy('en').installBody);
      }
    }
  }
});
test('native install formatting preserves paths and translates every emitted progress phase',()=>{
  const destination='C:\\fixture\\{size} & <saved>'; // Never interpret substituted text twice.
  for(const locale of Object.keys(registry)){
    const copy=nativeWorkflowCopy(locale);
    const result=formatNative(copy.installBody,{path:destination,size:'1.5'});
    assert.ok(result.includes(destination));
    for(const key of Object.values(phaseKeys))assert.ok(copy[key]?.trim());
  }
  const source=fs.readFileSync(path.join(__dirname,'../portable-kit.cjs'),'utf8');
  for(const [,phase] of source.matchAll(/phase:\s*'([^']+)'/g))assert.ok(phaseKeys[phase],phase);
});
test('new native catalogs and helpers are included in packaged apps',()=>{
  const files=require('../package.json').build.files;
  for(const name of ['native-workflows.js','native-workflows.json','editor-reopen.json','recovery-messages.js','recovery-messages.json','tray-icon.js','assets/tray-light.png','assets/tray-light@2x.png','assets/tray-dark.png','assets/tray-dark@2x.png'])assert.ok(files.includes(name),name);
});
test('recovery localization preserves status, authority and unknown process diagnostics',()=>{
  const {localizeRecovery,reasons}=require('../recovery-messages');
  for(const locale of Object.keys(registry))for(const reason of Object.keys(reasons)){
    const state={state:'error',reason,managedByDesktop:false,canOpenBrowser:false};
    const translated=localizeRecovery(state,locale);
    assert.equal(translated.state,state.state);assert.equal(translated.managedByDesktop,false);assert.equal(translated.canOpenBrowser,false);
    if(locale!=='en')assert.notEqual(translated.reason,reason);
  }
  const state={state:'error',reason:'fixture.exe: EACCES /tmp/private'};
  assert.equal(localizeRecovery(state,'ar'),state);
  const stopped=localizeRecovery({reason:'The desktop service stopped (exit 23). Another process may own this workspace, or startup failed. Retry after checking the workspace.'},'fr');
  assert.ok(stopped.reason.includes('23'));assert.ok(!stopped.reason.startsWith('The desktop'));
});
test('Windows tray keeps the badge while other platforms use OS contrast and macOS templates',()=>{
  const {trayIcon}=require('../tray-icon');
  for(const platform of ['win32','darwin','linux'])for(const dark of [false,true]){
    let loaded,template=false;
    const icon={setTemplateImage:v=>template=v};
    assert.equal(trayIcon({platform,nativeTheme:{shouldUseDarkColors:!dark,shouldUseDarkColorsForSystemIntegratedUI:dark},nativeImage:{createFromPath:p=>{loaded=p;return icon;}}}),icon);
    assert.ok(loaded.endsWith(platform==='win32'?'tray-badge.png':`tray-${platform!=='darwin'&&dark?'dark':'light'}.png`));
    assert.ok(require('../package.json').build.files.includes(`assets/${path.basename(loaded)}`));
    assert.ok(require('../package.json').build.files.includes(`assets/${path.basename(loaded).replace('.png','@2x.png')}`));
    assert.equal(template,platform==='darwin');
    const png=fs.readFileSync(loaded);assert.equal(png.readUInt32BE(16),16);
    const retina=fs.readFileSync(loaded.replace('.png','@2x.png'));assert.equal(retina.readUInt32BE(16),32);
  }
});
