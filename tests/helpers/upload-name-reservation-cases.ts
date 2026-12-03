import assert from 'node:assert/strict';
import type {Database} from 'bun:sqlite';
type Reply={status:number;value:any};
type Send=(path:string,method:string,body?:any)=>Promise<Reply>;

export async function uploadNameReservationCases(db:Database,owner:string,table:'upload_sessions'|'uploads',first:Send,second:Send,other:Send){
  const name='Pending phone photo.jpg',body={name,size:0,mime:'image/jpeg'},ids=[crypto.randomUUID(),crypto.randomUUID()];
  const replies=await Promise.all(ids.map((id,i)=>(i?second:first)('/uploads','POST',{...body,id})));
  assert.deepEqual(replies.map(reply=>reply.status).sort(),[201,409],'pending filenames must be reserved atomically');
  const winner=replies.findIndex(reply=>reply.status===201),winnerId=ids[winner],loserId=ids[1-winner];
  const replay=await first('/uploads','POST',{...body,id:winnerId});
  assert.ok(replay.status===200||replay.status===201,'same-ID replay remains idempotent');
  assert.equal((await second('/uploads','POST',{...body,id:loserId})).status,409);
  const folder=crypto.randomUUID();
  db.query("INSERT INTO entries(id,owner,name,kind,size,created,modified,page_key) VALUES(?,?,'Other folder','folder',0,1,1,?)").run(folder,owner,-10000);
  assert.equal((await first('/uploads','POST',{...body,id:crypto.randomUUID(),parent:folder})).status,201,'other folders do not conflict');
  assert.equal((await other('/uploads','POST',{...body,id:crypto.randomUUID()})).status,201,'other owners do not conflict');
  assert.equal((await first('/uploads/'+winnerId,'DELETE')).status,200);
  assert.equal((await second('/uploads','POST',{...body,id:loserId})).status,201,'cancelled uploads release the name');
  db.query(`UPDATE ${table} SET expires=1 WHERE id=?`).run(loserId);
  const finalId=crypto.randomUUID();
  assert.equal((await first('/uploads','POST',{...body,id:finalId})).status,201,'expired uploads release the name');
  assert.equal((await first('/uploads/'+finalId+'/complete','POST')).status,200);
  assert.equal((await second('/uploads','POST',{...body,id:crypto.randomUUID()})).status,409,'completed entries still reserve the name');
}
