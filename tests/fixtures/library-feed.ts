import {expect} from 'bun:test';
import type {Database} from 'bun:sqlite';
import {libraryShareFixture} from './library-shares';

export async function checkLibraryFeed(db:Database,owner:{id:string;household_id?:string},recipient:{id:string},get:(path:string)=>Promise<{status:number;value:any}>){
 const fixture=libraryShareFixture(db,owner.id,recipient.id,owner.household_id),nested=crypto.randomUUID();
 db.query("INSERT INTO entries(id,owner,connector_id,parent,name,kind,size,created,modified,page_key) VALUES(?,?,?,?,'Nested','folder',0,1,1,9700)").run(nested,owner.id,fixture.connector,fixture.folder);
 const add=(id:string,who:string,parent:string|null,connector:string|null,name:string,created:number,mime='image/jpeg')=>db.query("INSERT INTO entries(id,owner,connector_id,parent,name,kind,size,mime,created,modified,page_key,object_key) VALUES(?,?,?,?,?,'file',1,?,?,?,?,?)").run(id,who,connector,parent,name,mime,created,created,created+10000,connector?'private-prefix'+id:'managed/'+who+'/'+id);
 const own=crypto.randomUUID(),shared=crypto.randomUUID(),deep=crypto.randomUUID(),privateFile=crypto.randomUUID(),doc=crypto.randomUUID();
 add(own,recipient.id,null,null,'mine.jpg',10);add(shared,owner.id,fixture.folder,fixture.connector,'shared.jpg',20);add(deep,owner.id,nested,fixture.connector,'nested.jpg',30);add(privateFile,owner.id,fixture.sibling,fixture.connector,'private.jpg',40);add(doc,owner.id,fixture.folder,fixture.connector,'notes.pdf',50,'application/pdf');
 const path='/library-feed?connector=all&view=media&sort=uploaded&direction=desc';
 let response=await get(path);expect(response.status).toBe(200);expect(response.value.entries.map((item:any)=>item.id)).toEqual([deep,shared,own]);
 // Jump to a date counts exactly what the feed shows, per local month of the active date sort.
 const months=async(query:string)=>{const result=await get('/library-feed/months?connector=all&view=media'+query);expect(result.status).toBe(200);return result.value.months;};
 expect(await months('&sort=uploaded')).toEqual([{month:'1970-01',count:3}]);
 expect(await months('&sort=uploaded&filterName=nested')).toEqual([{month:'1970-01',count:1}]);
 expect((await get('/library-feed/months?connector=all&view=documents&sort=uploaded')).value.months).toEqual([{month:'1970-01',count:1}]);
 for(const query of ['sort=name','sort=size','sort=created&offset=1.5','sort=created&offset=900','sort=created&offset=east','view=albums&sort=created'])expect((await get('/library-feed/months?connector=all&'+query)).status).toBe(400);
 db.query('UPDATE entries SET size=? WHERE id=?').run(900,deep);
 db.query('UPDATE entries SET size=? WHERE id=?').run(7,own);
 db.query("UPDATE entries SET size=?,mime='image/png' WHERE id=?").run(2000,shared);
 const jpg='/library-feed?connector=all&view=media&sort=size&direction=desc&fileType=jpeg&limit=1';
 const jpegPage=await get(jpg);expect(jpegPage.status).toBe(200);expect(jpegPage.value.entries.map((item:any)=>item.id)).toEqual([deep]);
 expect((await get(jpg+'&cursor='+jpegPage.value.nextCursor)).value.entries.map((item:any)=>item.id)).toEqual([own]);
 expect((await get(jpg.replace('jpeg','png')+'&cursor='+jpegPage.value.nextCursor)).status).toBe(400);
 expect((await get(jpg.replace('jpeg','unknown'))).status).toBe(400);
 const received=await get('/received/'+fixture.share+'?view=files&sort=size&fileType=png');
 expect(received.status).toBe(200);expect(received.value.entries.map((item:any)=>item.id)).toEqual([shared]);
 const item=response.value.entries.find((item:any)=>item.id===shared);expect(item.libraryShare).toMatchObject({id:fixture.share,permission:'VIEW',allowDownload:false,person:{id:owner.id}});expect(item.canRemove).toBe(false);expect(item.canRename).toBe(false);expect(response.value.entries.find((item:any)=>item.id===own).libraryShare).toBeUndefined();
 expect(JSON.stringify(response.value)).not.toContain('private-object-key');expect(JSON.stringify(response.value)).not.toContain('private-prefix');expect(JSON.stringify(response.value)).not.toContain('credentials');
 const first=(await get(path+'&limit=1')).value,second=(await get(path+'&limit=1&cursor='+first.nextCursor)).value,third=(await get(path+'&limit=1&cursor='+second.nextCursor)).value;expect([...first.entries,...second.entries,...third.entries].map((item:any)=>item.id)).toEqual([deep,shared,own]);expect(third.nextCursor).toBeNull();
 const setCapture=db.query('UPDATE entries SET capture_time=? WHERE id=?');
 const morning=Date.parse('2026-09-21T09:00:00Z'),evening=Date.parse('2026-09-21T18:00:00Z');
 setCapture.run(morning,deep);setCapture.run(evening,own);setCapture.run(evening,shared);
 expect(await months('&sort=created')).toEqual([{month:'2026-09',count:3}]);
 // Half past ten on 30 September in UTC is already October three hours east.
 setCapture.run(Date.parse('2026-09-30T22:30:00Z'),shared);
 expect(await months('&sort=created&offset=-180')).toEqual([{month:'2026-10',count:1},{month:'2026-09',count:2}]);
 expect(await months('&sort=created&offset=0')).toEqual([{month:'2026-09',count:3}]);
 setCapture.run(evening,shared);
 for(const direction of ['asc','desc']){
  const content='/library-feed?connector=all&view=media&sort=created&limit=1&direction='+direction;
  const ids:string[]=[];let cursor:string|null=null;
  for(let page=0;page<3;page++){
   const result=await get(content+(cursor?'&cursor='+cursor:''));
   expect(result.status).toBe(200);ids.push(...result.value.entries.map((entry:any)=>entry.id));cursor=result.value.nextCursor;
  }
  expect(ids).toEqual(direction==='desc'?[shared,own,deep]:[deep,own,shared]);expect(cursor).toBeNull();
 }
 expect((await get('/library-feed?view=media&connector='+fixture.connector)).value.entries.map((item:any)=>item.id)).toEqual([deep,shared]);expect((await get('/library-feed?view=media')).value.entries.map((item:any)=>item.id)).toEqual([own]);
 expect((await get(path+'&filterName=nested')).value.entries.map((item:any)=>item.id)).toEqual([deep]);expect((await get('/library-feed?connector=all&view=documents')).value.entries.map((item:any)=>item.id)).toEqual([doc]);
 db.query('INSERT INTO entry_favourites(user_id,entry_id,created) VALUES(?,?,1)').run(owner.id,shared);expect((await get(path+'&favourite=1')).value.entries).toEqual([]);db.query('INSERT INTO entry_favourites(user_id,entry_id,created) VALUES(?,?,1)').run(recipient.id,deep);expect((await get(path+'&favourite=1')).value.entries.map((item:any)=>item.id)).toEqual([deep]);
 const overlap=crypto.randomUUID();db.query("INSERT INTO recipient_shares(id,owner,recipient,entry_id,allow_download,permission,created,page_key) VALUES(?,?,?,?,1,'MANAGE',1,9800)").run(overlap,owner.id,recipient.id,nested);
 response=await get(path);expect(response.value.entries.map((item:any)=>item.id)).toEqual([deep,shared,own]);expect(response.value.entries[0]).toMatchObject({libraryShare:{id:overlap,allowDownload:true},canRemove:true,canRename:true});
 db.query('DELETE FROM recipient_shares WHERE id=?').run(overlap);
 for(const [change,undo,id] of [
  ['UPDATE recipient_shares SET expires_at=1 WHERE id=?','UPDATE recipient_shares SET expires_at=NULL WHERE id=?',fixture.share],
  ['UPDATE users SET disabled=1 WHERE id=?','UPDATE users SET disabled=0 WHERE id=?',owner.id],
  ['UPDATE entries SET deleted_at=1 WHERE id=?','UPDATE entries SET deleted_at=NULL WHERE id=?',fixture.folder],
  ['UPDATE entries SET deleted_at=1 WHERE id=?','UPDATE entries SET deleted_at=NULL WHERE id=?',fixture.ancestor]
 ]){db.query(change).run(id);expect((await get(path)).value.entries.map((item:any)=>item.id)).toEqual([own]);expect(await months('&sort=uploaded')).toEqual([{month:'1970-01',count:1}]);db.query(undo).run(id);}
 db.query('UPDATE entries SET connector_id=NULL,object_key=NULL WHERE id=?').run(deep);expect((await get(path)).value.entries.map((item:any)=>item.id)).toEqual([shared,own]);
 db.query('DELETE FROM recipient_shares WHERE id=?').run(fixture.share);expect((await get(path)).value.entries.map((item:any)=>item.id)).toEqual([own]);
 const pageIds=Array.from({length:200},()=>crypto.randomUUID()),favouriteIds=[pageIds[0],pageIds[80],pageIds[199]];
 for(const [index,id] of pageIds.entries())add(id,recipient.id,null,null,'page-limit-'+index+'.jpg',100+index);
 for(const id of favouriteIds)db.query('INSERT INTO entry_favourites(user_id,entry_id,created) VALUES(?,?,1)').run(recipient.id,id);
 db.query('INSERT INTO entry_favourites(user_id,entry_id,created) VALUES(?,?,1)').run(owner.id,pageIds[40]);
 const paged=path+'&filterName=page-limit-',firstPage=await get(paged),nextPage=await get(paged+'&cursor='+firstPage.value.nextCursor),fullPage=await get(paged+'&limit=200');
 for(const page of [firstPage,nextPage,fullPage])expect(page.status).toBe(200);
 expect(firstPage.value.entries).toHaveLength(100);expect(nextPage.value.entries).toHaveLength(100);expect(nextPage.value.nextCursor).toBeNull();
 expect([...firstPage.value.entries,...nextPage.value.entries].map((item:any)=>item.id)).toEqual([...pageIds].reverse());
 expect(fullPage.value.entries).toHaveLength(200);expect(fullPage.value.entries.filter((item:any)=>item.favourite).map((item:any)=>item.id).sort()).toEqual([...favouriteIds].sort());
 expect((await get(path+'&limit=201')).status).toBe(400);expect((await get('/library-feed?connector=invalid')).status).toBe(400);
}
