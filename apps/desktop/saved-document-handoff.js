'use strict';

// Only an owned native utility process can request the approved root. The
// service supplies a grant reference and receipt, never a path for the OS.
function bindSavedDocumentHandoff(computer,execution) {
  const children=new WeakSet();
  const leases=new Map();
  execution.on('status',()=>{
    for(const [child,resource] of leases) {
      if(execution.state!=='ready'||execution.resource!==resource) {
        leases.delete(child);
        if(computer.child===child)void computer.stop().catch(()=>{});
      }
    }
  });
  computer.on('status',state=>{
    const child=computer.child;
    if(state.state!=='ready'||state.target?.scope!=='desktop'||!child||children.has(child))return;
    children.add(child);
    child.once('exit',()=>leases.delete(child));
    child.on('message',async message=>{
      if(message?.type==='saved-document-finished') {leases.delete(child);return;}
      if(message?.type!=='saved-document-root')return;
      const {id,reference,actor,workspace,session}=message;
      const current=()=>computer.child===child&&!computer.stopping&&computer.state.state==='ready'&&computer.state.target?.scope==='desktop'&&computer.state.target.id===session;
      try {
        if(!current()||typeof id!=='string'||!reference)throw Error();
        await execution.status();
        const resource=execution.resource,owner=execution.owner;
        if(!current()||!execution.child||execution.state!=='ready'||!resource?.permissions?.write||resource.backend!=='local'||
          !execution.allowEditorReopen||!owner||owner.service!==computer.service()||owner.workspace!==workspace||owner.principal!==actor||
          !['host','session','grant','revision'].every(key=>reference[key]===resource.reference[key]))throw Error();
        leases.set(child,resource);
        child.postMessage({type:'saved-document-root',id,root:resource.root});
      }catch{if(computer.child===child)child.postMessage({type:'saved-document-root',id});}
    });
  });
}
module.exports={bindSavedDocumentHandoff};
