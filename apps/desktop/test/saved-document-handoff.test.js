const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {bindSavedDocumentHandoff}=require('../saved-document-handoff');

test('only the live local pair resolves a saved document and folder Stop revokes a pending open',async()=>{
  const child=new EventEmitter(), computer=new EventEmitter(), execution=new EventEmitter(), replies=[];
  const ref={host:'device',session:'executor1',grant:'grant1',revision:1};
  let stops=0;
  Object.assign(computer,{child,state:{state:'ready',target:{scope:'desktop',id:'native1'}},service:()=>'http://localhost',stop:async()=>{stops++;}});
  Object.assign(execution,{state:'ready',child:{},allowEditorReopen:true,resource:{reference:ref,root:'approved',backend:'local',permissions:{write:true}},owner:{workspace:'workspace1',principal:'user',service:'http://localhost'},status:async()=>{}});
  child.postMessage=message=>replies.push(message);
  bindSavedDocumentHandoff(computer,execution);
  computer.emit('status',computer.state);
  async function ask(change={}) {
    child.emit('message',{type:'saved-document-root',id:'request',reference:ref,workspace:'workspace1',actor:'user',session:'native1',...change});
    await new Promise(resolve=>setImmediate(resolve));
    return replies.pop()?.root;
  }
  for(const change of [{reference:{...ref,host:'other'}},{reference:{...ref,session:'different'}},{reference:{...ref,grant:'revoked'}},{reference:{...ref,revision:2}},{actor:'other'},{session:'different'}])assert.equal(await ask(change),undefined);
  execution.allowEditorReopen=false;
  assert.equal(await ask(),undefined);
  execution.allowEditorReopen=true;
  assert.equal(await ask(),'approved');
  execution.state='stopping';execution.emit('status');
  assert.equal(stops,1);
  assert.equal(await ask(),undefined);
});
