'use strict';
// Portable media is explicit opt-in. No renderer-supplied path or environment
// selects a workspace, executable, or installation destination.
// Electron virtualizes app.asar through node:fs. Payload inventory/copy must
// read the archive's actual bytes, not treat it as an internal directory.
const fs = process.versions.electron ? require('original-fs') : require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');
const MARKER = 'portable-kit.json';
const preferenceLimit = 2 * 1024 * 1024;

function safeName(value) {
  if (typeof value !== 'string' || !value || /[\\:*?"<>|\x00-\x1f]/.test(value) || value.split('/').some(p => !p || p === '.' || p === '..' || /[. ]$/.test(p) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p))) throw Error('Unsafe kit path');
  return value;
}
function confined(root, relative, missing = false) {
  const parts = safeName(relative).split('/'); let current = root;
  for (const part of parts) {
    current = path.join(current, part);
    try { if (fs.lstatSync(current).isSymbolicLink()) throw Error('Linked kit paths are not supported'); }
    catch (e) { if (missing && e.code === 'ENOENT') continue; throw e; }
  }
  return current;
}
function readJSON(file, limit = 4 * 1024 * 1024) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > limit) throw Error('Invalid kit metadata');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}
function detect(executable, packaged = true) {
  if (!packaged) return null;
  const root = path.dirname(path.dirname(executable));
  const marker = path.join(root, MARKER);
  if (!fs.existsSync(marker)) return null;
  if (path.basename(path.dirname(executable)).toLowerCase() !== 'application') throw Error('Invalid portable application layout');
  if (fs.lstatSync(root).isSymbolicLink()) throw Error('Linked kit root is not supported');
  const config = readJSON(confined(root, MARKER));
  if (config.schema_version !== 1 || config.platform !== 'windows-x64' || typeof config.default_chat !== 'string' || !/^[a-z0-9_.-]+$/i.test(config.default_chat) || !['default_asr','default_tts'].every(k => typeof config[k] === 'string' && /^[a-z0-9_.-]+@[a-z0-9_.-]+$/i.test(config[k]))) throw Error('Invalid portable kit configuration');
  const manifest = readJSON(confined(root, 'kit.json'));
  if (manifest.schema_version !== 2 || manifest.profile !== 'portable' || !Array.isArray(manifest.files)) throw Error('Portable kit is incomplete');
  const workspace = confined(root, 'workspace', true);
  const host = crypto.createHash('sha256').update(os.hostname() + '\0' + os.userInfo().username).digest('hex').slice(0, 24);
  return {root, config, workspace, installed: fs.existsSync(confined(root, 'installation.json', true)), models: confined(root, 'models'), hostRoot: path.join(workspace, 'hosts', host), preferences: path.join(workspace, 'portable-preferences.json')};
}
function initialize(kit) {
  confined(kit.root, 'workspace', true);
  fs.mkdirSync(kit.workspace, {recursive:true});
  confined(kit.root, path.relative(kit.root, kit.hostRoot).split(path.sep).join('/'), true);
  fs.mkdirSync(kit.hostRoot, {recursive:true});
  if (fs.existsSync(confined(kit.root,'application/resources/bin/agent-runtimes/hermes/python/python.exe',true))) {
    const relative = path.relative(kit.root,path.join(kit.hostRoot,'hermes','config.yaml')).split(path.sep).join('/');
    const profile = confined(kit.root,relative,true);
    fs.mkdirSync(path.dirname(profile),{recursive:true});
    try { fs.writeFileSync(profile,'updates:\n  check: false\nmodel_catalog:\n  enabled: false\n',{flag:'wx'}); }
    catch (error) { if(error.code!=='EEXIST') throw error; }
  }
  const probe = path.join(kit.workspace, '.write-check-' + crypto.randomUUID());
  try { fs.writeFileSync(probe, '', {flag:'wx'}); } finally { if (fs.existsSync(probe)) fs.unlinkSync(probe); }
  const config = path.join(kit.workspace, 'service-config.json');
  if (!fs.existsSync(config)) fs.writeFileSync(config, '{}\n', {flag:'wx'});
  else readJSON(confined(kit.root, 'workspace/service-config.json'));
  // Check default artifact presence/size without hashing gigabytes on every
  // launch. Full digests are checked during assembly, media verification/copy.
  const manifest = readJSON(confined(kit.root, 'kit.json'));
  for (const entry of manifest.files) {
    safeName(entry.path);
    if (entry.path.startsWith('models/')) {
      const stat = fs.statSync(confined(kit.root, entry.path));
      if (!stat.isFile() || stat.size !== entry.size) throw Error('A bundled model is missing or incomplete: ' + entry.path);
    }
  }
}
function environment(kit, inherited = process.env) {
  const env = Object.fromEntries(Object.entries(inherited).filter(([key]) => !/^OFFGRID_/i.test(key)));
  return {...env, OFFGRID_CONFIG:path.join(kit.workspace,'service-config.json'), OFFGRID_DEFAULT_MODEL:kit.config.default_chat,
    OFFGRID_MODELS_DIR:kit.models, OFFGRID_DATA_DIR:path.join(kit.workspace,'data'),
    OFFGRID_INTEGRATIONS_DIR:path.join(kit.hostRoot,'integrations'), HERMES_HOME:path.join(kit.hostRoot,'hermes'),
    OFFGRID_INTEGRATION_BUNDLES_DIR:path.join(kit.hostRoot,'providers'),
    OPENCLAW_STATE_DIR:path.join(kit.hostRoot,'openclaw'), OPENCLAW_CONFIG_PATH:path.join(kit.hostRoot,'openclaw','openclaw.json'),
    OFFGRID_DEFAULT_ASR:kit.config.default_asr, OFFGRID_DEFAULT_TTS:kit.config.default_tts,
    OFFGRID_PREWARM_MODELS:'false', OFFGRID_MAX_CONTEXT:'4096', OFFGRID_CHAT_CONTEXT:'4096', OFFGRID_ADAPTIVE_CONTEXT:'false', OFFGRID_ENABLE_P2P:'false'};
}
function preferences(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Buffer.byteLength(JSON.stringify(value)) > preferenceLimit) throw Error('Invalid portable preferences');
  const result = {};
  for (const [key, entry] of Object.entries(value)) {
    // UI preferences/drafts only. Never carry authentication or native grants.
    if (!/^offgrid\.(model(?:\.|$)|onboarding\.|draft\.|chat\.|response[.-]|locale$|theme$|appearance\.|preferences\.)/.test(key)) continue;
    if (typeof entry !== 'string' || key.length > 4096) throw Error('Invalid portable preference value');
    result[key] = entry;
  }
  return result;
}
function loadPreferences(kit) {
  if (!fs.existsSync(kit.preferences)) return {'offgrid.model':kit.config.default_chat, 'offgrid.onboarding.stage':'working'};
  return preferences(readJSON(confined(kit.root, 'workspace/portable-preferences.json'), preferenceLimit));
}
const preferenceWrites = new WeakMap();
function savePreferences(kit, value) {
  const data = JSON.stringify(preferences(value));
  const write = async () => {
    confined(kit.root, 'workspace/portable-preferences.json', true);
    const temporary = kit.preferences + '.' + crypto.randomUUID() + '.tmp';
    const fd = await fsp.open(temporary, 'wx', 0o600);
    try {
      try { await fd.writeFile(data); await fd.sync(); } finally { await fd.close(); }
      await fsp.rename(temporary, kit.preferences);
    } catch (error) {
      await fsp.unlink(temporary).catch(()=>{});
      throw error;
    }
  };
  const previous = preferenceWrites.get(kit) ?? Promise.resolve();
  const next = previous.then(write, write);
  preferenceWrites.set(kit, next);
  return next;
}
async function digest(file) {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}
async function inventory(root, prefix = '', excludeData = false, hashContents = true) {
  const records = [];
  for (const entry of await fsp.readdir(prefix ? confined(root,prefix) : root, {withFileTypes:true})) {
    const relative = prefix ? prefix + '/' + entry.name : entry.name;
    safeName(relative);
    if (entry.isSymbolicLink()) throw Error('Linked paths cannot be installed');
    // Machine-bound browser cookies/credentials and active ownership locks do
    // not travel in a PC installation. Portable UI preferences are separate.
    if (relative === 'workspace/hosts' || (excludeData && relative === 'workspace/data') || relative.endsWith('/.offgrid-owner.lock')) continue;
    if (entry.isDirectory()) records.push(...await inventory(root,relative,excludeData,hashContents));
    else if (entry.isFile()) {
      const file = confined(root,relative), stat = await fsp.stat(file);
      records.push({path:relative,size:stat.size,...(hashContents ? {sha256:await digest(file)} : {})});
    } else throw Error('Unsupported kit file');
  }
  return records.sort((a,b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}
async function planInstall(kit, destination) {
  const source = await fsp.realpath(kit.root);
  const parent = await fsp.realpath(path.dirname(path.resolve(destination)));
  const target = path.join(parent, path.basename(destination));
  const relative = path.relative(source, target);
  if (!relative || (!relative.startsWith('..'+path.sep) && relative !== '..' && !path.isAbsolute(relative))) throw Error('Choose a destination outside this kit');
  try { await fsp.lstat(target); throw Error('Destination already exists. Choose a different parent folder.'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const manifestPath = confined(source, 'kit.json'), manifest = readJSON(manifestPath);
  const seen = new Set();
  if (!Array.isArray(manifest.files) || !manifest.files.length) throw Error('Invalid kit manifest');
  for (const entry of manifest.files) {
    const name = safeName(entry.path).toLowerCase();
    if (seen.has(name) || /^(workspace(\/|$)|kit\.json$|installation\.json$)/.test(name) || !Number.isSafeInteger(entry.size) || entry.size < 0 || !/^[0-9a-f]{64}$/.test(entry.sha256)) throw Error('Invalid kit file record');
    seen.add(name);
  }
  const payloadBytes = manifest.files.reduce((sum, entry) => sum + entry.size, 0);
  const disk = await fsp.statfs(parent);
  const available = disk.bavail * disk.bsize;
  const checkSpace = required => {
    if (available < required) throw Error(`OffGrid needs at least ${(required/1e9).toFixed(1)} GB here. This drive has ${(available/1e9).toFixed(1)} GB free. Choose another drive or free space and try again.`);
  };
  checkSpace(payloadBytes + 64*1024*1024);
  return {source, parent, target, manifest, manifestHash:await digest(manifestPath), payloadBytes, checkSpace};
}

async function install(kit, destination, {progress = () => {}, signal, maintenance} = {}) {
  const {source,parent,target,manifest,manifestHash,payloadBytes,checkSpace} = await planInstall(kit, destination);
  signal?.throwIfAborted();
  const workspaceFiles = await inventory(source, 'workspace', true);
  const dataPath = confined(source, 'workspace/data', true), hasData = fs.existsSync(dataPath);
  const dataBytes = hasData ? (await inventory(source,'workspace/data',false,false)).reduce((sum,f) => sum+f.size,0) : 0;
  const total = payloadBytes + workspaceFiles.reduce((sum,f) => sum+f.size,0);
  checkSpace(total+dataBytes*2+64*1024*1024);
  const stage = await fsp.mkdtemp(path.join(parent,'.offgrid-install-'));
  const runMaintenance = maintenance || (async args => {
    const run = require('node:util').promisify(require('node:child_process').execFile);
    await run(confined(source,'application/resources/bin/offgrid.exe'),args,{cwd:source,env:environment(kit),windowsHide:true,timeout:30*60*1000,maxBuffer:1024*1024,signal});
  });
  let copied = 0, lastProgress = 0;
  const update = (phase, bytes=copied) => progress({phase,bytes,total});
  try {
    const snapshot = path.join(stage,'.offgrid-workspace-copy.zip');
    if (hasData) {
      update('Saving your workspace');
      await runMaintenance(['workspace','backup','--data-dir',dataPath,'--output',snapshot,'--json']);
    }
    const ordered = [...manifest.files, ...workspaceFiles];
    for (const file of ordered) {
      signal?.throwIfAborted();
      const src = confined(source,file.path), dst = confined(stage,file.path,true);
      const st = await fsp.lstat(src);
      if (!st.isFile() || st.size !== file.size) throw Error('Kit integrity check failed: '+file.path);
      await fsp.mkdir(path.dirname(dst), {recursive:true});
      if (file.size >= 16*1024*1024) {
        const reader = fs.createReadStream(src,{highWaterMark:1024*1024});
        let current = 0;
        reader.on('data', chunk => {
          current += chunk.length;
          if (Date.now()-lastProgress >= 300) { lastProgress=Date.now();update('Copying and verifying',copied+current); }
        });
        await require('node:stream/promises').pipeline(reader,fs.createWriteStream(dst,{flags:'wx'}),{signal});
      } else {
        await fsp.copyFile(src,dst,fs.constants.COPYFILE_EXCL);
      }
      const fd = await fsp.open(dst,'r+');try { await fd.sync(); } finally { await fd.close(); }
      if ((await fsp.stat(dst)).size !== file.size || await digest(dst) !== file.sha256) throw Error('Kit integrity check failed: '+file.path);
      copied += file.size;
      if (!lastProgress || Date.now()-lastProgress >= 150 || copied === total) { lastProgress=Date.now();update('Copying and verifying'); }
    }
    if (hasData) {
      update('Restoring your chats and settings');
      await runMaintenance(['workspace','restore',snapshot,'--data-dir',path.join(stage,'workspace/data'),'--yes','--json']);
      await fsp.unlink(snapshot);
    }
    if (JSON.stringify(await inventory(source,'workspace',true)) !== JSON.stringify(workspaceFiles)) throw Error('Source changed during installation. Try again.');
    signal?.throwIfAborted();
    await fsp.copyFile(confined(source,'kit.json'),path.join(stage,'kit.json'),fs.constants.COPYFILE_EXCL);
    if (await digest(path.join(stage,'kit.json')) !== manifestHash) throw Error('Kit manifest changed during installation');
    const receipt = {schema_version:1,completed_at:new Date().toISOString(),files:ordered.length+1,bytes:total,workspace_snapshot:hasData,kit_manifest_sha256:manifestHash};
    await fsp.writeFile(path.join(stage,'installation.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});
    signal?.throwIfAborted();
    // A concurrently published installation wins. Never merge into an existing kit.
    try { await fsp.lstat(target); throw Error('Destination already exists.'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    await fsp.rename(stage,target);
    return {destination:target,...receipt};
  } finally {
    // Only the unique staging directory created by this operation can be removed.
    if (path.dirname(stage) === parent && path.basename(stage).startsWith('.offgrid-install-')) await fsp.rm(stage,{recursive:true,force:true});
  }
}
module.exports = {detect,initialize,environment,preferences,loadPreferences,savePreferences,planInstall,install,inventory,digest,safeName,confined};
