const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const {createHash}=require('node:crypto');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const { target, verify, files, archiveExtractor, cpuFlags, whisperCache } = require('../speech-pack.cjs');
const lock = require('../../../runtimes/speech/engine.lock.json');

test('Whisper reuses complete pinned sources and isolates partial or changed caches', async t => {
  const cache = await fs.mkdtemp(path.join(os.tmpdir(), 'offgrid-whisper-cache-'));
  t.after(() => fs.rm(cache, { recursive: true, force: true }));
  async function select() {
    const source = await fs.mkdtemp(path.join(cache, 'upstream-'));
    await fs.mkdir(path.join(source, 'src'));
    await fs.writeFile(path.join(source, 'CMakeLists.txt'), 'verified configuration');
    await fs.writeFile(path.join(source, 'src', 'worker.cpp'), 'verified worker');
    return whisperCache(cache, source, 'source', 'target');
  }
  const empty = path.join(cache, 's-source');
  await fs.mkdir(empty);
  const original = await select();
  assert.notEqual(original.stable, empty);
  assert.deepEqual(await select(), original);
  await fs.unlink(path.join(original.stable, 'CMakeLists.txt'));
  const repaired = await select();
  assert.notEqual(repaired.stable, original.stable);
  assert.notEqual(repaired.build, original.build);
  assert.equal(await fs.readFile(path.join(repaired.stable, 'CMakeLists.txt'), 'utf8'), 'verified configuration');
  assert.deepEqual(await select(), repaired);
  await fs.writeFile(path.join(repaired.stable, 'src', 'worker.cpp'), 'changed worker');
  const replaced = await select();
  assert.notEqual(replaced.build, repaired.build);
  assert.equal(await fs.readFile(path.join(replaced.stable, 'src', 'worker.cpp'), 'utf8'), 'verified worker');
});

test('Whisper reuses the configured Windows manifest while rejecting changes to its contents', async t => {
  const cache = await fs.mkdtemp(path.join(os.tmpdir(), 'offgrid-whisper-manifest-'));
  t.after(() => fs.rm(cache, { recursive: true, force: true }));
  const manifest = 'bindings/javascript/package.json';
  const upstream = '{\n  "version": "1.0"\n}\n';
  async function select() {
    const source = await fs.mkdtemp(path.join(cache, 'upstream-'));
    await fs.mkdir(path.join(source, path.dirname(manifest)), { recursive: true });
    await fs.writeFile(path.join(source, manifest), upstream);
    await fs.writeFile(path.join(source, 'other.json'), upstream);
    return whisperCache(cache, source, 'source', 'target');
  }
  const original = await select();
  assert.deepEqual(await select(), original);
  const configured = upstream.replace(/\n/g, '\r\n');
  const cached = path.join(original.stable, manifest);
  await fs.writeFile(cached, configured);
  assert.deepEqual(await select(), original);
  assert.equal(await fs.readFile(cached, 'utf8'), configured);
  await fs.writeFile(cached, configured.replace('1.0', '2.0'));
  const repaired = await select();
  assert.notEqual(repaired.build, original.build);
  assert.equal(await fs.readFile(path.join(repaired.stable, manifest), 'utf8'), upstream);
  await fs.writeFile(path.join(repaired.stable, 'other.json'), configured);
  assert.notEqual((await select()).build, repaired.build);
});

test('optimized speech builds require an explicit compatible CPU floor', () => {
  assert.ok(cpuFlags('x64').every(flag => flag.endsWith('=OFF')));
  assert.ok(cpuFlags('arm64').every(flag => flag.endsWith('=OFF')));
  assert.ok(cpuFlags('x64', 'avx2').includes('-DGGML_AVX2=ON'));
  assert.throws(() => cpuFlags('arm64', 'avx2'), /Unsupported/);
  assert.throws(() => cpuFlags('x64', 'native'), /Unsupported/);
});

test('speech packaging binds supported architectures and includes the full runtime directory', () => {
  assert.equal(target('win32', 'x64').suffix, '.exe');
  assert.equal(target('darwin', 'arm64').archive, 'piper_macos_aarch64.tar.gz');
  assert.equal(target('darwin', 'arm64').piperBundled, false);
  assert.equal(archiveExtractor('win32', 'D:\\Windows'), 'D:\\Windows\\System32\\tar.exe');
  assert.equal(archiveExtractor('darwin'), 'tar');
  assert.throws(() => target('win32', 'arm64'), /Unsupported/);
  assert.throws(() => target('linux', '../x64'), /Unsupported/);
  const resource = require('../package.json').build.extraResources.find(item => item.to === 'speech-runtime');
  assert.equal(resource.from, '../../build/speech-runtime/${os}-${arch}');
});

test('macOS speech payload advertises recognition without an incomplete Piper runtime', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'offgrid-mac-speech-pack-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  for (const file of ['whisper/whisper-cli', 'licenses/whisper.txt', 'licenses/piper.txt', 'licenses/espeak.txt', 'NOTICE.txt']) {
    await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await fs.writeFile(path.join(root, file), 'fixture');
  }
  const pack = { schema_version: 1, platform: 'darwin', arch: 'arm64', whisper_revision: lock.whisper_revision, piper_sha256: null, files: await files(root) };
  await fs.writeFile(path.join(root, 'speech-pack.json'), JSON.stringify(pack));
  await verify(root, 'darwin', 'arm64');
  await fs.mkdir(path.join(root, 'piper'));
  await fs.writeFile(path.join(root, 'piper/piper'), 'incomplete');
  pack.files = (await files(root)).filter(file => file.path !== 'speech-pack.json');
  await fs.writeFile(path.join(root, 'speech-pack.json'), JSON.stringify(pack));
  await assert.rejects(verify(root, 'darwin', 'arm64'), /Unqualified Piper runtime/);
});

test('copied speech payload rejects drift, corruption, omitted assets and extra code', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'offgrid-speech-pack-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const required = ['whisper/whisper-cli.exe', 'piper/piper.exe', 'piper/espeak-ng-data/en', 'licenses/whisper.txt', 'licenses/piper.txt', 'licenses/espeak.txt', 'NOTICE.txt'];
  for (const file of required) { await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true }); await fs.writeFile(path.join(root, file), 'fixture'); }
  const pack = { schema_version: 1, platform: 'win32', arch: 'x64', whisper_revision: lock.whisper_revision, piper_sha256: target('win32', 'x64').sha256, files: await files(root) };
  const manifest = path.join(root, 'speech-pack.json');
  await fs.writeFile(manifest, JSON.stringify(pack));
  await verify(root, 'win32', 'x64');
  pack.piper_pipe=2;
  await fs.writeFile(manifest,JSON.stringify(pack));
  await assert.rejects(verify(root,'win32','x64'),/Piper pipe identity/);
  pack.piper_pipe=1;
  pack.whisper_worker=hash(await fs.readFile(path.join(__dirname,'../../../runtimes/speech/native-whisper.cpp')));
  await fs.writeFile(manifest,JSON.stringify(pack));
  await assert.rejects(verify(root,'win32','x64'),/Missing speech runtime file/);
  delete pack.whisper_worker;
  await fs.writeFile(manifest,JSON.stringify(pack));
  pack.whisper_blas = 'unknown';
  await fs.writeFile(manifest, JSON.stringify(pack));
  await assert.rejects(verify(root, 'win32', 'x64'), /BLAS identity/);
  pack.whisper_blas = lock.openblas.sha256;
  await fs.writeFile(manifest, JSON.stringify(pack));
  await assert.rejects(verify(root, 'win32', 'x64'), /Missing speech runtime file/);
  for (const name of ['whisper/libopenblas.dll', 'licenses/openblas.txt']) await fs.writeFile(path.join(root,name),'fixture');
  pack.files=(await files(root)).filter(file=>file.path!=='speech-pack.json');
  await fs.writeFile(manifest, JSON.stringify(pack));
  await verify(root, 'win32', 'x64');
  pack.whisper_patch = 'unknown';
  await fs.writeFile(manifest, JSON.stringify(pack));
  await assert.rejects(verify(root, 'win32', 'x64'), /patch identity mismatch/);
  pack.whisper_patch = require('../../../runtimes/speech/whisper-language-cache.cjs').revision;
  pack.whisper_cpu = 'native';
  await fs.writeFile(manifest, JSON.stringify(pack));
  await assert.rejects(verify(root, 'win32', 'x64'), /Unsupported speech CPU/);
  pack.whisper_cpu = 'avx2';
  await fs.writeFile(manifest, JSON.stringify(pack));
  await verify(root, 'win32', 'x64');
  await assert.rejects(verify(root, 'darwin', 'x64'), /identity mismatch/);
  await fs.writeFile(path.join(root, 'piper/piper.exe'), 'corrupted');
  await assert.rejects(verify(root, 'win32', 'x64'), /digest mismatch/);
  await fs.writeFile(path.join(root, 'piper/piper.exe'), 'fixture');
  await fs.writeFile(path.join(root, 'unexpected.exe'), 'extra');
  await assert.rejects(verify(root, 'win32', 'x64'), /digest mismatch/);
  await fs.unlink(path.join(root, 'unexpected.exe'));
  await fs.unlink(path.join(root, 'licenses/espeak.txt'));
  // Even a re-hashed manifest cannot omit mandatory runtime components.
  pack.files = (await files(root)).filter(file => file.path !== 'speech-pack.json');
  await fs.writeFile(manifest, JSON.stringify(pack));
  await assert.rejects(verify(root, 'win32', 'x64'), /Missing speech runtime file/);
});
