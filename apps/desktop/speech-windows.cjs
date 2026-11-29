'use strict';
const system=new Set(['kernel32.dll','kernelbase.dll','ntdll.dll','advapi32.dll','shell32.dll','shlwapi.dll','user32.dll','userenv.dll','gdi32.dll','ole32.dll','oleaut32.dll','ws2_32.dll','bcrypt.dll','crypt32.dll','secur32.dll','rpcrt4.dll','msvcrt.dll','ucrtbase.dll','version.dll','winmm.dll','psapi.dll','normaliz.dll','cfgmgr32.dll','dxgi.dll','d3d12.dll','setupapi.dll']);
function verifyWindowsClosure(manifest,files){
 if(manifest.schema_version!==1||!Array.isArray(manifest.files))throw Error('Invalid Windows speech dependency manifest');
 const records=new Map();
 for(const record of manifest.files){
  if(!/^(whisper|piper)\/[a-z0-9_.-]+\.(exe|dll)$/i.test(record.path)||records.has(record.path.toLowerCase())||!Array.isArray(record.dependencies)||!record.dependencies.length)throw Error('Invalid speech dependency record');
  if(!files.some(file=>file.path.toLowerCase()===record.path.toLowerCase()&&file.sha256===record.sha256))throw Error('Speech dependency digest mismatch');
  records.set(record.path.toLowerCase(),record);
 }
 for(const file of ['whisper/whisper-cli.exe','whisper/offgrid-whisper-worker.exe','piper/piper.exe'])if(!records.has(file))throw Error('Missing speech executable dependency closure');
 for(const record of records.values())for(const name of record.dependencies){
  if(typeof name!=='string'||!/^[a-z0-9_.-]+\.dll$/i.test(name))throw Error('Invalid speech import');
  const dll=name.toLowerCase();if(system.has(dll)||/^(api|ext)-ms-win-[a-z0-9-]+\.dll$/.test(dll))continue;
  if(!records.has(record.path.split('/')[0].toLowerCase()+'/'+dll))throw Error('Missing app-local speech dependency: '+name);
 }
}
module.exports={verifyWindowsClosure};
