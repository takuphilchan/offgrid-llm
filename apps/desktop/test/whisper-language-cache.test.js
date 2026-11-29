const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {patch,transform,revision}=require('../../../runtimes/speech/whisper-language-cache.cjs');

test('language encoder reuse patch fails closed for unknown or already patched source',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'whisper-patch-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 await fs.mkdir(path.join(root,'src'));
 const file=path.join(root,'src/whisper.cpp');
 for(const source of ['',`// ${revision}`, 'arbitrary source']){
  await fs.writeFile(file,source);await assert.rejects(patch(root),/exact pinned unmodified source/);
  assert.equal(await fs.readFile(file,'utf8'),source);
 }
 assert.throws(()=>transform('#include <cstring>'),/source changed/);
});
