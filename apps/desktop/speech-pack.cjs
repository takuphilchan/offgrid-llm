// Build-time native speech assets. No model downloads or end-user build tools.
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFile } = require('node:child_process');
const lock = require('../../runtimes/speech/engine.lock.json');
const languageCache = require('../../runtimes/speech/whisper-language-cache.cjs');
const windowsPowerShellEnv = require('../../scripts/release/windows-powershell-env.cjs');
const repo = path.resolve(__dirname, '../..');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const run = (file, args, options = {}) => new Promise((resolve, reject) => execFile(file, args, { windowsHide: true, timeout: 600000, maxBuffer: 16 * 1024 * 1024, ...options }, (err, stdout, stderr) => err ? reject(Error(`${file} failed: ${stderr || err.message}`)) : resolve(stdout)));

function target(platform, arch) {
  const value = lock.targets[`${platform}-${arch}`];
  if (!value) throw Error('Unsupported speech runtime target');
  // The pinned upstream macOS Piper archives omit libespeak-ng.1.dylib.
  // Shipping their executable would make a broken voice runtime look ready.
  return { ...value, suffix: platform === 'win32' ? '.exe' : '', piperBundled: platform !== 'darwin' };
}

function archiveExtractor(platform, systemRoot = process.env.SystemRoot) {
  return platform === 'win32' ? path.win32.join(systemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
}

function cpuFlags(arch, variant = 'portable') {
  if (!['portable', 'avx2'].includes(variant) || variant === 'avx2' && arch !== 'x64') throw Error('Unsupported speech CPU variant');
  return ['AVX', 'AVX2', 'FMA', 'F16C', 'BMI2'].map(feature => `-DGGML_${feature}=${variant === 'avx2' ? 'ON' : 'OFF'}`);
}

async function files(root, relative = '') {
  const result = [];
  for (const entry of await fs.readdir(path.join(root, relative), { withFileTypes: true })) {
    const name = path.posix.join(relative, entry.name);
    if (entry.isSymbolicLink()) throw Error('Linked speech payload');
    if (entry.isDirectory()) result.push(...await files(root, name));
    else if (entry.isFile()) result.push({ path: name, sha256: hash(await fs.readFile(path.join(root, name))) });
    else throw Error('Invalid speech payload');
  }
  return result.sort((a, b) => a.path.localeCompare(b.path));
}

async function whisperSourceInventories(source) {
  const inventory = await files(source);
  const accepted = new Set([JSON.stringify(inventory)]);
  // Upstream configure_file rewrites this source manifest with Windows line
  // endings. Accept that exact rendering of the pinned bytes on a warm build.
  const manifest = inventory.find(entry => entry.path === 'bindings/javascript/package.json');
  if (manifest) {
    const bytes = await fs.readFile(path.join(source, manifest.path));
    const windowsText = bytes.toString('latin1').replace(/\r?\n/g, '\r\n');
    manifest.sha256 = hash(Buffer.from(windowsText, 'latin1'));
    accepted.add(JSON.stringify(inventory));
  }
  return accepted;
}

// A Windows storage cleanup can leave an existing cache directory with only
// part of the pinned source. Keep any current build's paths intact and select
// a fresh source/build pair when its source differs from the new extraction.
async function whisperCache(cache, source, sourceKey, buildKey) {
  let expected;
  for (let generation = 0; ; generation++) {
    const suffix = generation ? '-' + generation : '';
    const stable = path.join(cache, 's-' + sourceKey + suffix);
    const build = path.join(cache, 'b-' + buildKey + suffix);
    let entry = await cachedEntry(stable);
    if (!entry) {
      try {
        await fs.rename(source, stable);
        return {stable, build};
      } catch (error) {
        // Another extractor can populate the same slot between the two calls.
        entry = await cachedEntry(stable);
        if (!entry) throw error;
      }
    }
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    expected ??= await whisperSourceInventories(source);
    // The extractor supplies the complete expected inventory. A missing
    // subdirectory, changed input or extra CMake file requires another slot.
    let contents;
    try { contents = await files(stable); }
    catch { continue; } // Unreadable entries and links cannot be used as build inputs.
    if (expected.has(JSON.stringify(contents))) return {stable, build};
  }
}

async function cachedEntry(file) {
  try { return await fs.lstat(file); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

async function verify(root, platform, arch) {
  const expected = target(platform, arch);
  const pack = JSON.parse(await fs.readFile(path.join(root, 'speech-pack.json'), 'utf8'));
  if (pack.schema_version !== 1 || pack.platform !== platform || pack.arch !== arch || pack.whisper_revision !== lock.whisper_revision || pack.piper_sha256 !== (expected.piperBundled ? expected.sha256 : null)) throw Error('Speech runtime identity mismatch');
  if (pack.whisper_patch !== undefined && pack.whisper_patch !== languageCache.revision) throw Error('Speech runtime patch identity mismatch');
  if (pack.whisper_worker !== undefined && pack.whisper_worker !== hash(await fs.readFile(path.join(repo, 'runtimes/speech/native-whisper.cpp')))) throw Error('Speech worker identity mismatch');
  if (pack.piper_pipe !== undefined && (pack.piper_pipe !== 1 || !expected.piperBundled)) throw Error('Piper pipe identity mismatch');
  if (pack.whisper_cpu !== undefined) cpuFlags(arch, pack.whisper_cpu);
  if (pack.whisper_blas !== undefined && (platform !== 'win32' || arch !== 'x64' || pack.whisper_blas !== lock.openblas.sha256)) throw Error('Speech BLAS identity mismatch');
  const actual = (await files(root)).filter(file => file.path !== 'speech-pack.json');
  if (JSON.stringify(actual) !== JSON.stringify(pack.files)) throw Error('Speech payload digest mismatch');
  const required = [`whisper/whisper-cli${expected.suffix}`, 'licenses/whisper.txt', 'licenses/piper.txt', 'licenses/espeak.txt', 'NOTICE.txt'];
  const workerName = `whisper/offgrid-whisper-worker${expected.suffix}`;
  if (pack.whisper_worker) required.push(workerName);
  else if (actual.some(file=>file.path===workerName)) throw Error('Unidentified speech worker');
  if (pack.whisper_blas) required.push('whisper/libopenblas.dll', 'licenses/openblas.txt');
  if (!pack.whisper_blas && actual.some(file => file.path === 'whisper/libopenblas.dll')) throw Error('Unidentified speech BLAS runtime');
  if (expected.piperBundled) required.push(`piper/piper${expected.suffix}`);
  for (const name of required) {
    if (!actual.some(file => file.path === name)) throw Error(`Missing speech runtime file: ${name}`);
  }
  if (expected.piperBundled && !actual.some(file => file.path.startsWith('piper/espeak-ng-data/'))) throw Error('Missing Piper language data');
  if (!expected.piperBundled && actual.some(file => file.path.startsWith('piper/'))) throw Error('Unqualified Piper runtime in speech payload');
  if(platform==='win32'&&pack.whisper_worker){
    if(pack.windows_dependencies!==1)throw Error('Missing Windows speech dependency closure');
    require('./speech-windows.cjs').verifyWindowsClosure(JSON.parse(await fs.readFile(path.join(root,'windows-dependencies.json'),'utf8')),actual);
  }
  return pack;
}

async function download(file, url, digest) {
  try { if (hash(await fs.readFile(file)) === digest) return; } catch (err) { if (err.code !== 'ENOENT') throw err; }
  const partial = `${file}.partial`;
  await run('curl', ['--fail', '--location', '--retry', '3', '--output', partial, url]);
  if (hash(await fs.readFile(partial)) !== digest) throw Error('Speech download digest mismatch');
  await fs.rename(partial, file);
}

async function cmakePath() {
  if (process.platform !== 'win32') return 'cmake';
  const finder = path.join(process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)', 'Microsoft Visual Studio/Installer/vswhere.exe');
  const found = (await run(finder, ['-latest', '-products', '*', '-find', '**/cmake.exe'])).trim().split(/\r?\n/)[0];
  if (!found) throw Error('CMake is required on the Windows build machine');
  return found;
}

async function prepare(context) {
  const platform = context.electronPlatformName, arch = require('builder-util').Arch[context.arch];
  const expected = target(platform, arch);
  // Kit maintainers can explicitly select their already-advertised AVX2 floor.
  // General desktop builds retain the portable baseline, never the build CPU's
  // native instruction set. Keep caches distinct and record the requirement.
  const cpuVariant = process.env.OFFGRID_SPEECH_CPU_VARIANT || 'portable';
  const cpu = cpuFlags(arch, cpuVariant);
  const useBlas = platform === 'win32' && arch === 'x64' && cpuVariant === 'avx2';
  if (platform !== process.platform) throw Error('Speech runtimes require a native platform build');
  const cache = path.join(repo, 'build/speech-source');
  const out = path.join(repo, 'build/speech-runtime', `${{ win32: 'win', darwin: 'mac', linux: 'linux' }[platform]}-${arch}`);
  await fs.mkdir(cache, { recursive: true });
  await download(path.join(cache, 'whisper.tar.gz'), `https://codeload.github.com/ggml-org/whisper.cpp/tar.gz/${lock.whisper_revision}`, lock.whisper_sha256);
  if (expected.piperBundled) await download(path.join(cache, expected.archive), `https://github.com/rhasspy/piper/releases/download/${lock.piper_revision}/${expected.archive}`, expected.sha256);
  if (useBlas) await download(path.join(cache, lock.openblas.archive), `https://github.com/OpenMathLib/OpenBLAS/releases/download/v${lock.openblas.revision}/${lock.openblas.archive}`, lock.openblas.sha256);
  // Only digest-pinned upstream archives are extracted, in a fresh owned folder.
  const work = await fs.mkdtemp(path.join(cache, 'prepare-'));
  // Windows' built-in BSD tar handles both the pinned ZIP and tar.gz archives.
  // Git Bash may put GNU tar first, which cannot read the Piper ZIP.
  const extractor = archiveExtractor(platform);
  // Relative arguments also avoid GNU tar interpreting drive letters as hosts.
  const workName = path.basename(work);
  await run(extractor, ['-xf', 'whisper.tar.gz', '-C', workName], { cwd: cache });
  if (expected.piperBundled) await run(extractor, ['-xf', expected.archive, '-C', workName], { cwd: cache });
  if (useBlas) {
    await fs.mkdir(path.join(work, 'openblas'));
    await run(extractor, ['-xf', lock.openblas.archive, '-C', path.join(workName, 'openblas')], {cwd:cache});
  }
  const source = path.join(work, `whisper.cpp-${lock.whisper_revision}`);
  const patchedSHA256 = await languageCache.patch(source);
  const workerSource = await fs.readFile(path.join(repo, 'runtimes/speech/native-whisper.cpp'));
  const workerHash = hash(workerSource);
  await fs.writeFile(path.join(source,'examples/cli/offgrid-whisper-worker.cpp'),workerSource);
  await fs.appendFile(path.join(source,'examples/cli/CMakeLists.txt'), '\nadd_executable(offgrid-whisper-worker offgrid-whisper-worker.cpp)\nset_property(TARGET offgrid-whisper-worker PROPERTY CXX_STANDARD 17)\ntarget_link_libraries(offgrid-whisper-worker PRIVATE whisper ${CMAKE_THREAD_LIBS_INIT})\n');
  // MSBuild creates another project and tracking logs below the CMake build
  // directory. Keep cache paths short enough for that compiler probe on Windows.
  const sourceKey = hash(Buffer.from(JSON.stringify([lock.whisper_revision, patchedSHA256, workerHash]))).slice(0, 20);
  const buildKey = hash(Buffer.from(JSON.stringify([sourceKey, platform, arch, cpuVariant, useBlas && lock.openblas.sha256]))).slice(0, 20);
  const cmake = await cmakePath();
  const flags = ['-DCMAKE_BUILD_TYPE=Release', '-DBUILD_SHARED_LIBS=OFF', '-DGGML_NATIVE=OFF', '-DGGML_OPENMP=OFF', ...cpu, '-DGGML_METAL=OFF', '-DWHISPER_BUILD_TESTS=OFF'];
  if (useBlas) flags.push('-DGGML_BLAS=ON', '-DGGML_BLAS_VENDOR=OpenBLAS', `-DBLAS_openblas_LIBRARY=${path.join(work,'openblas/lib/libopenblas.lib')}`, `-DBLAS_INCLUDE_DIRS=${path.join(work,'openblas/include')}`);
  if (platform === 'win32') flags.push('-A', 'x64', '-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded');
  if (platform === 'darwin') flags.push(`-DCMAKE_OSX_ARCHITECTURES=${arch === 'x64' ? 'x86_64' : 'arm64'}`);
  const { stable, build } = await whisperCache(cache, source, sourceKey, buildKey);
  await run(cmake, ['-S', stable, '-B', build, ...flags]);
  await run(cmake, ['--build', build, '--config', 'Release', '--parallel', '2', '--target', 'whisper-cli', 'offgrid-whisper-worker']);
  const staged = path.join(work, 'payload');
  await fs.mkdir(path.join(staged, 'whisper'), { recursive: true });
  if (expected.piperBundled) await fs.cp(path.join(work, 'piper'), path.join(staged, 'piper'), { recursive: true, dereference: true });
  await fs.copyFile(path.join(build, 'bin', ...(platform === 'win32' ? ['Release'] : []), `whisper-cli${expected.suffix}`), path.join(staged, 'whisper', `whisper-cli${expected.suffix}`));
  await fs.copyFile(path.join(build, 'bin', ...(platform === 'win32' ? ['Release'] : []), `offgrid-whisper-worker${expected.suffix}`), path.join(staged, 'whisper', `offgrid-whisper-worker${expected.suffix}`));
  if (useBlas) await fs.copyFile(path.join(work,'openblas/bin/libopenblas.dll'), path.join(staged,'whisper/libopenblas.dll'));
  await fs.cp(path.join(repo, 'runtimes/speech/licenses'), path.join(staged, 'licenses'), { recursive: true });
  await fs.copyFile(path.join(stable, 'LICENSE'), path.join(staged, 'licenses/whisper.txt'));
  await fs.copyFile(path.join(repo, 'runtimes/speech/NOTICE.txt'), path.join(staged, 'NOTICE.txt'));
  if (platform === 'win32') {
    await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File',
      path.join(repo, 'scripts/release/prepare-windows-speech.ps1'), '-BundleDirectory', staged,
      '-CMakeCache', path.join(build, 'CMakeCache.txt')], { env: windowsPowerShellEnv() });
  }
  // Help probes run with a system-only PATH, not developer-installed libraries.
  const env = { ...process.env, PATH: platform === 'win32' ? path.join(process.env.SystemRoot, 'System32') : '/usr/bin:/bin' };
  for (const [adapter, program] of [['whisper', 'whisper-cli'], ...(expected.piperBundled ? [['piper', 'piper']] : [])]) await run(path.join(staged, adapter, program + expected.suffix), ['--help'], { env, cwd: work, timeout: 15000 });
  await run(path.join(staged,'whisper','offgrid-whisper-worker'+expected.suffix),['--help'],{env,cwd:work,timeout:15000});
  const pack = { schema_version: 1, platform, arch, whisper_revision: lock.whisper_revision, whisper_patch: languageCache.revision, whisper_worker:workerHash, whisper_cpu: cpuVariant, piper_sha256: expected.piperBundled ? expected.sha256 : null, files: await files(staged) };
  if (expected.piperBundled) pack.piper_pipe = 1;
  if (platform==='win32')pack.windows_dependencies=1;
  if (useBlas) pack.whisper_blas = lock.openblas.sha256;
  await fs.writeFile(path.join(staged, 'speech-pack.json'), JSON.stringify(pack, null, 2) + '\n');
  await verify(staged, platform, arch);
  await fs.mkdir(path.dirname(out), { recursive: true });
  try { await fs.rename(out, `${out}-previous-${Date.now()}`); } catch (err) { if (err.code !== 'ENOENT') throw err; }
  // Windows scanners may retain a handle after the executable probe. Copy the
  // verified payload; the final verifier rejects incomplete or extra files.
  await fs.cp(staged, out, { recursive: true, force: false, errorOnExist: true });
  await verify(out, platform, arch);
  return out;
}

module.exports = { prepare, verify, target, files, archiveExtractor, cpuFlags, whisperCache };
