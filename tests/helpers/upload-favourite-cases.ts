import assert from 'node:assert/strict';
import type {Database} from 'bun:sqlite';

export async function uploadFavouriteCases(db:Database,userId:string,post:(path:string,body:any)=>Promise<{status:number}>) {
  const id=crypto.randomUUID();
  const count=()=> (db.query('SELECT COUNT(*) n FROM entry_favourites WHERE entry_id=?').get(id) as {n:number}).n;
  assert.equal((await post('/uploads',{id,name:id+'.jpg',size:0,mime:'image/jpeg'})).status,201);
  assert.equal((await post(`/uploads/${id}/complete`,{favourite:'true'})).status,400);
  assert.equal(count(),0);
  assert.equal(db.query('SELECT id FROM entries WHERE id=?').get(id),null);
  for(const body of [{favourite:true},{favourite:true},{favourite:false},{}]) {
    assert.equal((await post(`/uploads/${id}/complete`,body)).status,200);
    assert.equal(count(),1,'replays are idempotent and never clear an existing favourite');
  }
  assert.equal((db.query('SELECT user_id FROM entry_favourites WHERE entry_id=?').get(id) as any).user_id,userId);
  const pending=crypto.randomUUID();
  assert.equal((await post('/uploads',{id:pending,name:pending+'.jpg',size:1,mime:'image/jpeg'})).status,201);
  assert.equal((await post(`/uploads/${pending}/complete`,{favourite:true})).status,409);
  assert.equal(db.query('SELECT entry_id FROM entry_favourites WHERE entry_id=?').get(pending),null);
  assert.equal((await post(`/uploads/${crypto.randomUUID()}/complete`,{favourite:true})).status,404);
  const plain=crypto.randomUUID();
  assert.equal((await post('/uploads',{id:plain,name:plain+'.jpg',size:0,mime:'image/jpeg'})).status,201);
  assert.equal((await post(`/uploads/${plain}/complete`,{favourite:false})).status,200);
  assert.equal(db.query('SELECT entry_id FROM entry_favourites WHERE entry_id=?').get(plain),null);
}
