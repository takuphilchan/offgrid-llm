const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const kit=require('../portable-kit.cjs');
async function fixture(t){
  const account={username:'portable-fixture-user'};
  t.mock.method(os,'hostname',()=>'portable-fixture-host');
  t.mock.method(os,'userInfo',()=>account);
  const parent=await fs.mkdtemp(path.join(os.tmpdir(),'offgrid-portable-'));
  t.after(()=>fs.rm(parent,{recursive:true,force:true}));
  const root=path.join(parent,'usb');await fs.mkdir(path.join(root,'application'),{recursive:true});await fs.mkdir(path.join(root,'models'));
  await fs.writeFile(path.join(root,'application','OffGrid LLM Desktop.exe'),'desktop fixture');
  await fs.writeFile(path.join(root,'models','starter.gguf'),'model fixture');
  await fs.writeFile(path.join(root,'Start OffGrid.exe'),'launcher fixture');
  await fs.writeFile(path.join(root,'portable-kit.json'),JSON.stringify({schema_version:1,platform:'windows-x64',default_chat:'starter',default_asr:'small@v1',default_tts:'english@v1'}));
  await fs.writeFile(path.join(root,'kit.json'),JSON.stringify({schema_version:2,profile:'portable',files:await kit.inventory(root)}));
  const value=kit.detect(path.join(root,'application','OffGrid LLM Desktop.exe'));kit.initialize(value);
  return {parent,root,value,account,destination:path.join(parent,'pc')};
}
test('portable root follows executable, isolates configuration and preserves preferences after relocation',async t=>{
  const f=await fixture(t);
  assert.equal(f.value.workspace,path.join(f.root,'workspace'));
  const env=kit.environment(f.value,{PATH:'system',OFFGRID_DATA_DIR:'private-installed-data',OFFGRID_API_KEY:'private-key'});
  assert.equal(env.PATH,'system');assert.equal(env.OFFGRID_API_KEY,undefined);
  assert.equal(env.OFFGRID_DATA_DIR,path.join(f.value.workspace,'data'));
  assert.equal(env.OFFGRID_MODELS_DIR,f.value.models);
  assert.equal(env.HERMES_HOME,path.join(f.value.hostRoot,'hermes'));
  assert.equal(env.OFFGRID_INTEGRATION_BUNDLES_DIR,path.join(f.value.hostRoot,'providers'));
  assert.equal(env.OPENCLAW_CONFIG_PATH,path.join(f.value.hostRoot,'openclaw','openclaw.json'));
  assert.equal(env.OFFGRID_DEFAULT_MODEL,'starter');
  assert.equal(env.OFFGRID_CHAT_CONTEXT,'4096');assert.equal(env.OFFGRID_ADAPTIVE_CONTEXT,'false');
  const earlier=kit.savePreferences(f.value,{'offgrid.model':'earlier'});
  await Promise.all([earlier,kit.savePreferences(f.value,{'offgrid.model':'changed','offgrid.onboarding.stage':'working','auth.token':'secret','offgrid.apiKey':'secret'})]);
  const moved=path.join(f.parent,'different-letter');await fs.rename(f.root,moved);
  const next=kit.detect(path.join(moved,'application','OffGrid LLM Desktop.exe'));kit.initialize(next);
  assert.deepEqual(kit.loadPreferences(next),{'offgrid.model':'changed','offgrid.onboarding.stage':'working'});
  f.account.username='another-fixture-user';
  const other=kit.detect(path.join(moved,'application','OffGrid LLM Desktop.exe'));
  assert.notEqual(other.hostRoot,next.hostRoot);
});
test('portable startup pins both Electron paths to this kit and account',async t=>{
  const {root,parent,value}=await fixture(t);
  const {openDesktopProfile}=require('../desktop-profile.cjs');
  const paths={};
  const app={
    isPackaged:true,
    getPath(key){assert.equal(key,'exe');return path.join(root,'application','OffGrid LLM Desktop.exe');},
    setPath(key,location){paths[key]=location;},
    setName(){}
  };
  const installed=path.join(parent,'installed profile');
  const selected=openDesktopProfile(app,false,[],{OFFGRID_DESKTOP_HOME:installed});
  assert.equal(selected.configRoot,value.workspace);
  const directory=path.join(value.hostRoot,'electron');
  assert.deepEqual(paths,{userData:directory,sessionData:directory});
  assert.ok((await fs.stat(directory)).isDirectory());
  await assert.rejects(fs.stat(installed),{code:'ENOENT'});
});
test('the optional portable Hermes profile starts offline and preserves user edits',async t=>{
  const f=await fixture(t);
  const python=path.join(f.root,'application/resources/bin/agent-runtimes/hermes/python');
  await fs.mkdir(python,{recursive:true});await fs.writeFile(path.join(python,'python.exe'),'fixture');
  kit.initialize(f.value);
  const config=path.join(f.value.hostRoot,'hermes','config.yaml');
  assert.match(await fs.readFile(config,'utf8'),/model_catalog:\n  enabled: false/);
  await fs.writeFile(config,'model_catalog:\n  enabled: true\n');
  kit.initialize(f.value);
  assert.equal(await fs.readFile(config,'utf8'),'model_catalog:\n  enabled: true\n');
});
test('PC copy preserves portable preferences but never browser cookies or host grants',async t=>{
  const f=await fixture(t);await kit.savePreferences(f.value,{'offgrid.model':'chosen'});
  await fs.writeFile(path.join(f.value.hostRoot,'private-cookie'),'machine credential');
  await kit.install(f.value,f.destination);
  const installed=kit.detect(path.join(f.destination,'application','OffGrid LLM Desktop.exe'));kit.initialize(installed);
  assert.equal(installed.installed,true);
  assert.equal(f.value.installed,false);
  assert.deepEqual(kit.loadPreferences(installed),{'offgrid.model':'chosen'});
  await assert.rejects(fs.stat(path.join(installed.hostRoot,'private-cookie')),{code:'ENOENT'});
  assert.equal(await fs.readFile(path.join(f.root,'models','starter.gguf'),'utf8'),'model fixture');
  await assert.rejects(kit.install(f.value,f.destination),/already exists/);
  await assert.rejects(kit.install(f.value,path.join(f.root,'inside')),/outside/);
});
test('corruption and mutation refuse completion; source remains available',async t=>{
  const f=await fixture(t);
  await fs.writeFile(path.join(f.root,'models','starter.gguf'),'bad');
  await assert.rejects(kit.install(f.value,f.destination),/integrity/);
  await assert.rejects(fs.stat(f.destination),{code:'ENOENT'});
  await fs.writeFile(path.join(f.root,'models','starter.gguf'),'model fixture');
  let changed=false;
  await assert.rejects(kit.install(f.value,f.destination,{progress:()=>{if(!changed){changed=true;require('node:fs').writeFileSync(path.join(f.root,'workspace','changed'),'new');}}}),/Source changed/);
  await assert.rejects(fs.stat(path.join(f.destination,'kit.json')),{code:'ENOENT'});
});
test('workspace is copied through an ownership-checked snapshot and restore',async t=>{
  const f=await fixture(t);await fs.mkdir(path.join(f.value.workspace,'data'));await fs.writeFile(path.join(f.value.workspace,'data','chat.json'),'history');
  const calls=[];
  await kit.install(f.value,f.destination,{maintenance:async args=>{
    calls.push(args);
    if(args[1]==='backup')await fs.writeFile(args[args.indexOf('--output')+1],'snapshot');
    else {const dir=args[args.indexOf('--data-dir')+1];await fs.mkdir(dir);await fs.writeFile(path.join(dir,'chat.json'),'history');}
  }});
  assert.equal(calls[0][1],'backup');assert.equal(calls[1][1],'restore');
  assert.equal(await fs.readFile(path.join(f.destination,'workspace/data/chat.json'),'utf8'),'history');
});
test('interruption cannot publish a runnable incomplete copy',async t=>{
  const f=await fixture(t),abort=new AbortController();
  await assert.rejects(kit.install(f.value,f.destination,{signal:abort.signal,progress:()=>abort.abort()}),/abort/i);
  await assert.rejects(fs.stat(path.join(f.destination,'kit.json')),{code:'ENOENT'});
  await assert.rejects(fs.stat(f.destination),{code:'ENOENT'});
  await kit.install(f.value,f.destination);
});
test('folder selection reports insufficient space before reading model files or stopping the service',async t=>{
  const f=await fixture(t);
  const manifest=JSON.parse(await fs.readFile(path.join(f.root,'kit.json'),'utf8'));
  manifest.files.find(file=>file.path.startsWith('models/')).size=Number.MAX_SAFE_INTEGER;
  await fs.writeFile(path.join(f.root,'kit.json'),JSON.stringify(manifest));
  await assert.rejects(kit.planInstall(f.value,f.destination),/GB free/);
  await assert.rejects(fs.stat(f.destination),{code:'ENOENT'});
});
test('linked workspace and unsafe kit paths are refused',async t=>{
  const f=await fixture(t);await fs.rm(f.value.workspace,{recursive:true});
  await fs.symlink(f.parent,f.value.workspace,'junction');
  assert.throws(()=>kit.detect(path.join(f.root,'application','OffGrid LLM Desktop.exe')),/Linked/);
  for(const value of ['../file','C:/file','/absolute','a\\b','NUL.txt'])assert.throws(()=>kit.safeName(value));
});
