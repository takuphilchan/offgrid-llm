const {test}=require('node:test');
const assert=require('node:assert/strict');
const {verifyWindowsClosure}=require('../speech-windows.cjs');

test('speech closure requires app-local C++ runtime even when a developer PC has it installed',()=>{
 const names=['whisper/whisper-cli.exe','whisper/offgrid-whisper-worker.exe','piper/piper.exe'];
 const records=names.map(path=>({path,sha256:'a'.repeat(64),dependencies:['kernel32.dll']}));
 records[2].dependencies.push('vcruntime140.dll');
 const manifest={schema_version:1,files:records};
 const files=records.map(({path,sha256})=>({path,sha256}));
 assert.throws(()=>verifyWindowsClosure(manifest,files),/Missing app-local/);
 const runtime={path:'piper/vcruntime140.dll',sha256:'b'.repeat(64),dependencies:['api-ms-win-crt-runtime-l1-1-0.dll']};
 records.push(runtime);files.push({path:runtime.path,sha256:runtime.sha256});
 verifyWindowsClosure(manifest,files);
 files.at(-1).sha256='c'.repeat(64);
 assert.throws(()=>verifyWindowsClosure(manifest,files),/digest mismatch/);
 files.at(-1).sha256=runtime.sha256;records.at(-1).dependencies.push('../injected.dll');
 assert.throws(()=>verifyWindowsClosure(manifest,files),/Invalid speech import/);
});
