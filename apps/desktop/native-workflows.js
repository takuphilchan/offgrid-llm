'use strict';
const {localizedCopy}=require('./locale-messages');
const catalogs=require('./native-workflows.json');
function nativeWorkflowCopy(locale){return localizedCopy(catalogs,locale,'desktop/native-workflows');}
function formatNative(text,values={}){
  return text.replace(/\{(\w+)\}/g,(match,key)=>Object.hasOwn(values,key)?String(values[key]):match);
}
const phaseKeys={
  'Checking available space':'checkSpace','Saving your settings':'saveSettings',
  'Pausing USB work':'pauseWork','Saving your workspace':'saveWorkspace',
  'Copying and verifying':'copyVerify','Restoring your chats and settings':'restoreWorkspace'
};
module.exports={nativeWorkflowCopy,formatNative,phaseKeys};
