const fs = require('node:fs/promises');
const {createReadStream} = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');

// Current build payload, shared with the desktop package hook. Older verified
// packs keep their own complete payload; this is not a new runtime requirement
// retroactively imposed on legacy manifests.
const runtimeFiles=Object.freeze(['managed.cjs','managed-controller.mjs','native-managed.cjs','local-service.mjs','session.mjs','native-session.mjs','desktop-session.mjs','document-session.mjs','native-features.cjs','approval-policy.mjs','journal.mjs','network.mjs','native-worker.cjs','browser.mjs','browser-dom.mjs','browser-frames.mjs','browser-text.mjs','browser-capture.mjs','browser-capture-witness.mjs','browser-png-mask.mjs','browser-shadow-coverage.mjs','browser-outcome.mjs','browser-observation.mjs','browser-scope.mjs','browser-workspace.mjs','browser-file-snapshot.mjs','browser-file-readback.mjs','browser-file-readback-engine.mjs','browser-file-binding.mjs','browser-upload-ledger-values.mjs','browser-upload-ledger.mjs','browser-owned-upload-store.mjs','browser-storage-check.mjs','native-json-keys.mjs','demo.mjs','pack.cjs','package.json']);
const runtimeModules=Object.freeze({'playwright':'1.62.1','playwright-core':'1.62.1','pngjs':'7.0.0'});

async function copyRuntimeModules(source,target) {
  for(const [name,version] of Object.entries(runtimeModules)) {
    const directory=path.join(source,'node_modules',name);
    const installed=JSON.parse(await fs.readFile(path.join(directory,'package.json'),'utf8'));
    if(installed.version!==version)throw Error(`Install the locked computer build dependencies: ${name} must be ${version}`);
    await fs.cp(directory,path.join(target,'node_modules',name),{recursive:true});
  }
}

async function digest(file) {
  const hash=createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}
async function entries(root, folder = root) {
  const result=[];
  for (const entry of await fs.readdir(folder,{withFileTypes:true})) {
    const file=path.join(folder,entry.name), relative=path.relative(root,file).split(path.sep).join('/');
    if (relative === 'manifest.json') continue;
    if (entry.isDirectory()) result.push(...await entries(root,file));
    else if (entry.isFile()) result.push({path:relative,sha256:await digest(file)});
    else if (entry.isSymbolicLink()) {
      const target=await fs.readlink(file);
      const resolved=path.resolve(path.dirname(file),target);
      if (!resolved.startsWith(path.resolve(root)+path.sep)) throw Error('pack_invalid');
      result.push({path:relative,link:target});
    } else throw Error('pack_invalid');
  }
  return result.sort((a,b)=>a.path.localeCompare(b.path));
}
async function createManifest(root, platform, arch, version) {
  const manifest={protocol:1,platform,arch,playwright:version,files:await entries(root)};
  const nativeFile=`native/offgrid-computer${platform==='win32'?'.exe':''}`;
  if(manifest.files.some(file=>file.path===nativeFile)) manifest.native=nativeProfile(platform);
  await fs.writeFile(path.join(root,'manifest.json'),JSON.stringify(manifest));
}
function nativeProfile(platform) {
  const driver={win32:'windows-uia',darwin:'macos-accessibility',linux:'linux-atspi'}[platform];
  if(!driver) throw Error('pack_invalid');
  return {protocol:2,driver,scope:'selected-window',operations:['observe','replace_text','activate','set_checked','shortcut','verify_text','verify_checked'],vision:false,qualified:false,contracts:{native_documents:1,...(platform==='win32'?{saved_document_reopen:1}:{})},...(platform==='win32'?{desktop_protocol:3,desktop_operations:['applications','open_application','surfaces','focus_surface','verify_application']}: {}),browser_storage:1};
}
async function verifyPack(root, platform = process.platform, arch = process.arch) {
  try {
    const manifest=JSON.parse(await fs.readFile(path.join(root,'manifest.json'),'utf8'));
    if (manifest.protocol!==1 || manifest.platform!==platform || manifest.arch!==arch || manifest.playwright!=='1.62.1') throw Error('pack_invalid');
    if (JSON.stringify(manifest.files)!==JSON.stringify(await entries(root))) throw Error('pack_invalid');
    for (const required of ['managed.cjs','native-managed.cjs','session.mjs','native-session.mjs','desktop-session.mjs','approval-policy.mjs','browser.mjs','pack.cjs']) {
      if (!manifest.files.some(file=>file.path===required)) throw Error('pack_invalid');
    }
    if (!manifest.files.some(file=>file.path.startsWith('browsers/'))) throw Error('pack_invalid');
    const hasNative=manifest.files.some(file=>file.path===`native/offgrid-computer${platform==='win32'?'.exe':''}`);
    if(hasNative) {
      const current=nativeProfile(platform),previous={...current},legacy={...current};delete previous.browser_storage;delete legacy.browser_storage;delete legacy.contracts;
      const documentsOnly={...current,contracts:{native_documents:1}}, earlierDocuments={...previous,contracts:{native_documents:1}};
      if(![current,previous,legacy,documentsOnly,earlierDocuments].some(profile=>JSON.stringify(manifest.native)===JSON.stringify(profile)))throw Error('pack_invalid');
      if(manifest.native.contracts&&!manifest.files.some(file=>file.path==='native-features.cjs'))throw Error('pack_invalid');
    }
    if(!hasNative && manifest.native) throw Error('pack_invalid');
  } catch { throw Error('pack_invalid'); }
}
async function verifyNativePack(root,platform=process.platform,arch=process.arch) {
  await verifyPack(root,platform,arch);
  const manifest=JSON.parse(await fs.readFile(path.join(root,'manifest.json'),'utf8'));
  if(!manifest.native) throw Error('computer_driver_unavailable');
  return manifest.native;
}

// The Windows policy menu only loads explicit local CommonJS modules and the
// native worker. Desktop attachment still verifies the complete pack before
// importing a task session or sending an enrollment code.
const policyBootFiles=['native-managed.cjs','native-worker.cjs','native-features.cjs','pack.cjs','package.json','native/offgrid-computer.exe'];
function verifyNativePolicyMenu(root,platform=process.platform,arch=process.arch) {
  return verifyWindowsDesktopFiles(root,platform,arch,policyBootFiles);
}
// Desktop tasks load code from the companion's root and native directory.
// Browser binaries and Playwright are loaded only by a separate browser host.
function verifyNativeDesktopTask(root,platform=process.platform,arch=process.arch) {
  return verifyWindowsDesktopFiles(root,platform,arch,[...runtimeFiles,'native/offgrid-computer.exe']);
}
async function verifyWindowsDesktopFiles(root,platform,arch,requiredFiles) {
  try {
    if(platform!=='win32'||arch!=='x64')throw Error('pack_invalid');
    const resolved=path.resolve(root);
    const samePath=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
    for(const folder of [resolved,path.join(resolved,'native')]) {
      if(!(await fs.lstat(folder)).isDirectory()||!samePath(await fs.realpath(folder),folder))throw Error('pack_invalid');
    }
    const native=await fs.readdir(path.join(resolved,'native'),{withFileTypes:true});
    if(native.length!==1||native[0].name!=='offgrid-computer.exe'||!native[0].isFile())throw Error('pack_invalid');
    const manifestFile=path.join(resolved,'manifest.json');
    if(!(await fs.lstat(manifestFile)).isFile()||!samePath(await fs.realpath(manifestFile),manifestFile))throw Error('pack_invalid');
    const manifest=JSON.parse(await fs.readFile(manifestFile,'utf8'));
    if(manifest.protocol!==1||manifest.platform!==platform||manifest.arch!==arch||manifest.playwright!=='1.62.1'||
      JSON.stringify(manifest.native)!==JSON.stringify(nativeProfile(platform))||!Array.isArray(manifest.files))throw Error('pack_invalid');
    const records=new Map();
    for(const entry of manifest.files) {
      if(typeof entry?.path!=='string'||records.has(entry.path.toLowerCase()))throw Error('pack_invalid');
      records.set(entry.path.toLowerCase(),entry);
      if(entry.path.toLowerCase().startsWith('native/')&&entry.path!=='native/offgrid-computer.exe')throw Error('pack_invalid');
    }
    await Promise.all(requiredFiles.map(async name=>{
      const record=records.get(name),file=path.join(resolved,name);
      if(record?.path!==name||Object.keys(record).length!==2||!/^[a-f0-9]{64}$/.test(record.sha256)||
        !(await fs.lstat(file)).isFile()||!samePath(await fs.realpath(file),file)||await digest(file)!==record.sha256)throw Error('pack_invalid');
    }));
    return manifest.native;
  }catch{throw Error('pack_invalid');}
}
module.exports={createManifest,verifyPack,verifyNativePack,verifyNativePolicyMenu,verifyNativeDesktopTask,runtimeFiles,runtimeModules,copyRuntimeModules};
