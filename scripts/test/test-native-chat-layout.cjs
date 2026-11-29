// A real Windows terminal and CLI, two synthetic turns, and an isolated service.
// The loopback fixture owns the workspace, model stub, and inference receipts.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const {once} = require('node:events');
const pty = require('../../apps/desktop/node_modules/node-pty');
const {Terminal} = require('../../apps/desktop/node_modules/@xterm/headless');

async function main() {
  if (process.platform !== 'win32' || !process.argv[2]) throw Error('Pass a Windows CLI executable to test.');
  const model = 'Chat-0.5B';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'offgrid-conpty-chat-'));
  const turns = [], routes = [];
  let ready, answer, exited = false;
  const server = http.createServer(async (req,res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : {};
    const route = req.url.split('?')[0];
    routes.push(route);
    let json = {};
    if (route === '/api/v2/system') json = {product:'offgrid',capabilities:['selected-model-preparation-v1']};
    if (route === '/health') json = {status:'healthy'};
    if (route === '/v1/models') json = {data:[{id:model}]};
    if (route === '/v1/inference/prepare') {
      await new Promise(resolve => ready=resolve);
      json = {model:body.model,prepared:true};
    }
    if (route === '/v1/chat/completions') {
      assert.equal(req.headers['x-offgrid-response-profile'], 'interactive');
      turns.push(body);
      res.writeHead(200,{'content-type':'text/event-stream'});
      res.write('data: '+JSON.stringify({choices:[{delta:{content:'First token'}}]})+'\n\n');
      await new Promise(resolve => answer=resolve);
      res.end('data: '+JSON.stringify({choices:[{delta:{content:' arrived.'}}]})+'\n\ndata: [DONE]\n\n');
      return;
    }
    res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(json));
  });
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^OFFGRID_|^ELECTRON_/i.test(k)));
  Object.assign(env,{USERPROFILE:dir,HOME:dir,LOCALAPPDATA:dir,APPDATA:dir,OFFGRID_MODELS_DIR:dir,OFFGRID_DATA_DIR:dir,OFFGRID_CONFIG:path.join(dir,'settings.json'),OFFGRID_PORT:String(server.address().port),OFFGRID_ANIMATIONS:'0',TERM:'xterm-256color'});
  const terminal = new Terminal({rows:26,cols:88,allowProposedApi:true});
  const child = pty.spawn(path.resolve(process.argv[2]), ['run',model], {useConpty:true,useConptyDll:true,rows:26,cols:88,cwd:dir,env});
  child.onExit(()=>{exited=true;}); child.onData(chunk=>terminal.write(chunk)); terminal.onData(chunk=>{if (!exited) child.write(chunk);});
  const screen = ()=>Array.from({length:terminal.buffer.active.length},(_,i)=>terminal.buffer.active.getLine(i)?.translateToString(true)||'').join('\n').trimEnd();
  async function until(predicate) {
    const deadline=Date.now()+14000;
    while(Date.now()<deadline){if(predicate())return; await new Promise(resolve=>setTimeout(resolve,40));}
    throw Error(JSON.stringify({routes,screen:screen().slice(-1200)}));
  }
  try {
    await until(()=>ready && screen().includes('OffGrid Chat'));
    child.write('remember this\r');
    await until(()=>screen().includes('remember this') && screen().includes('Preparing model'));
    assert.equal(turns.length,0);
    assert.doesNotMatch(screen(), /^\s*[›>]\s*$/m, 'A second empty prompt appeared during the turn');
    ready(); await until(()=>answer && screen().includes('First token'));
    assert.equal(turns.length,1); assert.equal(turns[0].reasoning_effort,'none'); answer();
    await until(()=>screen().includes('First token arrived.'));
    child.write('yes\r'); await until(()=>turns.length===2);
    assert.deepEqual(turns[1].messages.filter(m=>m.role!=='system').map(m=>[m.role,m.content]),[['user','remember this'],['assistant','First token arrived.'],['user','yes']]);
    answer(); await until(()=>screen().split('First token arrived.').length===3);
    const rows=screen().split('\n'), last=rows.findLastIndex(row=>row.includes('First token arrived.'));
    assert.ok(rows.length-last <= 5, 'Composer separated from transcript');assert.doesNotMatch(screen(),/Message OffGrid/);
    assert.equal(routes.filter(r=>r==='/v1/inference/prepare').length,1);
    child.write('/exit\r');await until(()=>exited);
    console.log('Verified native warm-up, a queued first turn, live tokens, follow-up history and compact input.');
  } finally {ready?.();answer?.();if(!exited)child.kill();terminal.dispose();server.closeAllConnections();server.close();}
}
main().then(()=>process.exit(0),error=>{console.error(error);process.exit(1);});
