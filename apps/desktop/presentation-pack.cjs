// Build-time check of the copied archive, not the source manifest alone.
const fs=require('node:fs');
const path=require('node:path');
// Check the native entry modules against the same manifest electron-builder
// consumes. A missing local require otherwise opens a native error dialog.
const modules=require('./package.json').build.files.filter(file=>typeof file==='string' && /\.(?:c?js)$/.test(file) && !file.includes('*'));
const required=[...new Set([...modules,'startup-surface.css','startup-game.js','startup-welcome.js','theme-palettes.json','language-registry.json','theme-NOTICE.txt','select-controls.css','overlay-surfaces.css','action-colors.css','scrollbars.css','terminal-translations.js','terminal-accessibility.js','locale-messages.js'])];
const mapped={'locale-overrides/feature-packs.json':'../web/src/i18n/feature-packs.json','workspace-recovery.json':'../web/src/i18n/workspace-recovery.json','desktop-policy-panel.html':'../web/dist/desktop-policy-panel.html'};
function verify(resources, archive=require('@electron/asar')) {
 const file=path.join(resources,'app.asar');
 for(const name of [...required,...Object.keys(mapped)]){
  let data;
  try{data=archive.extractFile(file,name);}catch{throw Error('Desktop presentation asset missing from app.asar: '+name);}
  if(!data.length)throw Error('Desktop presentation asset is empty: '+name);
  if(!data.equals(fs.readFileSync(path.join(__dirname,mapped[name]??name))))throw Error('Desktop presentation asset differs from source: '+name);
 }
}
function verifyExecutable(binary,version) {
 const archive=require('@electron/asar');
 const resources=process.platform==='darwin'?path.resolve(path.dirname(binary),'../Resources'):path.join(path.dirname(binary),'resources');
 verify(resources,archive);
 const packaged=JSON.parse(archive.extractFile(path.join(resources,'app.asar'),'package.json')).version;
 if(packaged!==version)throw Error(`Packaged desktop is ${packaged}. Expected ${version} for this checkout.`);
}
module.exports={verify,verifyExecutable,required,mapped};
