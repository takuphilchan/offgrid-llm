import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp,mkdir,writeFile,readFile,rm,copyFile,rename,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const {createManifest,verifyNativePack,verifyNativePolicyMenu,verifyNativeDesktopTask,runtimeFiles,copyRuntimeModules}=createRequire(import.meta.url)('../pack.cjs');

test('isolated packaged image masker resolves its pinned runtime dependencies',async t=>{
  const root=await mkdtemp(join(tmpdir(),'offgrid-browser-dependencies-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const source=fileURLToPath(new URL('..',import.meta.url));
  await copyRuntimeModules(source,root);
  await copyFile(join(source,'browser-png-mask.mjs'),join(root,'browser-png-mask.mjs'));
  const {maskBrowserPNG}=await import(pathToFileURL(join(root,'browser-png-mask.mjs')).href);
  const {PNG}=createRequire(join(root,'package.json'))('pngjs');
  const png=new PNG({width:4,height:4});png.data.fill(255);
  const masked=PNG.sync.read(maskBrowserPNG(PNG.sync.write(png),{width:4,height:4},[{x:1,y:1,width:1,height:1}]));
  assert.deepEqual([...masked.data.subarray(20,24)],[0,0,0,255]);
  await writeFile(join(root,'node_modules','pngjs','package.json'),JSON.stringify({version:'0.0.0'}));
  await assert.rejects(copyRuntimeModules(root,join(root,'invalid')),/pngjs must be 7\.0\.0/);
});

test('current desktop payload includes every first-party imported runtime module',async()=>{
  assert.equal(new Set(runtimeFiles).size,runtimeFiles.length);
  assert.ok(runtimeFiles.includes('document-session.mjs'));
  for(const file of runtimeFiles.filter(f=>/\.(mjs|cjs)$/.test(f))){
    const source=await readFile(new URL('../'+file,import.meta.url),'utf8');
    // Current first-party files use literal static imports/requires. This is a
    // build regression check, not a parser or execution of downloaded code.
    for(const match of source.matchAll(/(?:\bfrom\s*|\b(?:import|require)\s*\(\s*)['"]\.\/([^'"]+)['"]/g)){
      assert.ok(runtimeFiles.includes(match[1]),`${file} imports unpackaged ${match[1]}`);
    }
  }
  const hook=await readFile(new URL('../../desktop/prepare-computer.cjs',import.meta.url),'utf8');
  assert.match(hook,/for \(const file of runtimeFiles\)/);
});

for(const [platform,arch,driver] of [['win32','x64','windows-uia'],['darwin','x64','macos-accessibility'],['darwin','arm64','macos-accessibility'],['linux','x64','linux-atspi']]) {
  test(`native ${platform}/${arch} manifest cannot invent qualification or lose worker integrity`,async t=>{
    const root=await mkdtemp(join(tmpdir(),'offgrid-native-pack-'));
    t.after(()=>rm(root,{recursive:true,force:true}));
    await mkdir(join(root,'browsers'));await mkdir(join(root,'native'));
    for(const file of ['managed.cjs','native-managed.cjs','session.mjs','native-session.mjs','desktop-session.mjs','native-features.cjs','approval-policy.mjs','browser.mjs','pack.cjs'])await writeFile(join(root,file),'// test fixture');
    await writeFile(join(root,'browsers','fixture'),'not an executable');
    const worker=join(root,'native',platform==='win32'?'offgrid-computer.exe':'offgrid-computer');
    await writeFile(worker,'not an executable');
    await createManifest(root,platform,arch,'1.62.1');
    await verifyNativePack(root,platform,arch);
    const manifest=JSON.parse(await readFile(join(root,'manifest.json'),'utf8'));
    assert.equal(manifest.native.driver,driver);assert.equal(manifest.native.qualified,false);
    for(const changed of [{qualified:true},{vision:true},{scope:'whole-desktop'},{driver:'browser'},{contracts:{native_documents:2}},{contracts:{native_documents:1,shell:1}},{browser_storage:2}]) {
      await writeFile(join(root,'manifest.json'),JSON.stringify({...manifest,native:{...manifest.native,...changed}}));
      await assert.rejects(verifyNativePack(root,platform,arch),/pack_invalid/);
    }
    await writeFile(join(root,'manifest.json'),JSON.stringify(manifest));
    assert.equal((await verifyNativePack(root,platform,arch)).browser_storage,1);
    const previous={...manifest.native};delete previous.browser_storage;
    await writeFile(join(root,'manifest.json'),JSON.stringify({...manifest,native:previous}));
    assert.equal((await verifyNativePack(root,platform,arch)).browser_storage,undefined);
    const legacy={...previous};delete legacy.contracts;
    await writeFile(join(root,'manifest.json'),JSON.stringify({...manifest,native:legacy}));
    assert.equal((await verifyNativePack(root,platform,arch)).contracts,undefined);
    await writeFile(join(root,'manifest.json'),JSON.stringify(manifest));
    await writeFile(worker,'tampered executable');
    await assert.rejects(verifyNativePack(root,platform,arch),/pack_invalid/);
  });
}

test('Windows policy review verifies every boot input and rejects unexpected native files or directory redirection',async t=>{
 const root=await mkdtemp(join(tmpdir(),'offgrid-policy-pack-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const native=join(root,'native');
 await mkdir(native);await mkdir(join(root,'browsers'));
 const boot=['native-managed.cjs','native-worker.cjs','native-features.cjs','pack.cjs','package.json','native/offgrid-computer.exe'];
 const contents='isolated fixture';
 for(const file of new Set([...boot,...runtimeFiles,'browsers/fixture']))await writeFile(join(root,file),contents);
 await createManifest(root,'win32','x64','1.62.1');
 const verify=()=>verifyNativePolicyMenu(root,'win32','x64');
 assert.equal((await verify()).driver,'windows-uia');
 for(const file of boot){
   await writeFile(join(root,file),'changed');
   await assert.rejects(verify(),/pack_invalid/);
   await writeFile(join(root,file),contents);
 }
 await writeFile(join(native,'unexpected.dll'),contents);
 await assert.rejects(verify(),/pack_invalid/);
 await rm(join(native,'unexpected.dll'));
 await rename(native,join(root,'redirected'));
 await symlink(join(root,'redirected'),native,process.platform==='win32'?'junction':'dir');
 await assert.rejects(verify(),/pack_invalid/);
 await rm(native);await rename(join(root,'redirected'),native);
 const original=await readFile(join(root,'manifest.json'),'utf8');
 const manifest=JSON.parse(original);
 await writeFile(join(root,'manifest.json'),JSON.stringify({...manifest,native:{...manifest.native,qualified:true}}));
 await assert.rejects(verify(),/pack_invalid/);
 await writeFile(join(root,'manifest.json'),original);
 assert.equal((await verifyNativeDesktopTask(root,'win32','x64')).driver,'windows-uia');
 for(const name of ['desktop-session.mjs','local-service.mjs','document-session.mjs','journal.mjs']){
   await writeFile(join(root,name),'changed');
   await assert.rejects(verifyNativeDesktopTask(root,'win32','x64'),/pack_invalid/);
   await writeFile(join(root,name),contents);
 }
 await writeFile(join(root,'browsers','fixture'),'changed browser asset');
 assert.equal((await verify()).driver,'windows-uia');
 assert.equal((await verifyNativeDesktopTask(root,'win32','x64')).driver,'windows-uia');
 await assert.rejects(verifyNativePack(root,'win32','x64'),/pack_invalid/);
});

test('native task module graph can load without Chromium, Playwright or browser helpers',async t=>{
  const root=await mkdtemp(join(tmpdir(),'offgrid-native-task-module-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const nativeFiles=['desktop-session.mjs','native-session.mjs','document-session.mjs','native-features.cjs',
    'local-service.mjs','journal.mjs','approval-policy.mjs'];
  for(const file of nativeFiles){
    assert.ok(runtimeFiles.includes(file),file+' must be packaged');
    await copyFile(new URL('../'+file,import.meta.url),join(root,file));
  }
  assert.equal(typeof (await import(pathToFileURL(join(root,'desktop-session.mjs')))).DesktopSession,'function');
});
