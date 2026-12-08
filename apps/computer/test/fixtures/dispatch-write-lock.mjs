import {workerData,parentPort} from 'node:worker_threads';
import {DatabaseSync} from 'node:sqlite';

const db=new DatabaseSync(workerData.path);
if(workerData.upgrade){
  // Other connections can still read the old version while this writer holds
  // a reserved lock. Its new version becomes visible when it commits.
  db.exec('BEGIN IMMEDIATE; PRAGMA user_version=19');
}else{
  db.exec('BEGIN EXCLUSIVE');
}
parentPort.postMessage('locked');
parentPort.once('message',()=>{
  setTimeout(()=>{db.exec('COMMIT');db.close();parentPort.close();},250);
});
