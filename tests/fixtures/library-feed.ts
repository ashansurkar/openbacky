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
 for(const query of ['sort=name','sort=size','sort=created&offset=1.5','sort=created&offset=900','sort=created&offset=east','sort=uploaded&timeZone=Invalid%2FZone','view=albums&sort=created'])expect((await get('/library-feed/months?connector=all&'+query)).status).toBe(400);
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
 // Captures are camera wall clocks; video and fallback timestamps are instants. Force a page boundary.
 for(const [date,hour] of [['2025-07-09','04'],['2025-01-09','03']]){
  const photo=Date.parse(date+'T16:10:00Z'),video=Date.parse(date+'T'+hour+':15:00Z');
  setCapture.run(photo,shared);setCapture.run(video,deep);setCapture.run(photo,own);
  db.query("UPDATE entries SET name='nested.mp4',mime='video/mp4' WHERE id=?").run(deep);
  const content='/library-feed?view=media&connector=all&sort=created&timeZone=Pacific%2FAuckland&limit=1';
  const ids: string[]=[];let cursor:string|null=null;
  for(let i=0;i<3;i++){const r=await get(content+(cursor?'&cursor='+cursor:''));expect(r.status).toBe(200);ids.push(r.value.entries[0].id);cursor=r.value.nextCursor;}
  expect(ids).toEqual([deep,shared,own]);expect(cursor).toBeNull();
  const first=(await get(content+'&direction=asc')).value;
  expect(first.entries[0].id).toBe(own);
  expect((await get(content.replace('Auckland','Fiji')+'&direction=asc&cursor='+first.nextCursor)).status).toBe(400);
  expect((await get(content.replace('Pacific%2FAuckland','Invalid%2FZone'))).status).toBe(400);
  const fallback=crypto.randomUUID();
  add(fallback,recipient.id,null,null,'fallback.jpg',video); // Missing capture time uses the upload instant.
  expect((await get(content.replace('/library-feed?','/entries?'))).value.entries[0].id).toBe(fallback);
  db.query('DELETE FROM entries WHERE id=?').run(fallback);
  db.query('UPDATE entries SET parent=? WHERE id=?').run(fixture.folder,deep);
  const received=await get(content.replace('/library-feed?','/received/'+fixture.share+'?'));
  expect(received.value.entries[0].id).toBe(deep);
  db.query('UPDATE entries SET parent=? WHERE id=?').run(nested,deep);
 }
 db.query("UPDATE entries SET name='nested.jpg',mime='image/jpeg' WHERE id=?").run(deep);
 if(!owner.household_id){
  setCapture.run(Date.parse('2025-07-31T16:15:00Z'),shared);
  for(const [name,mime] of [['legacy.jpg',null],['legacy.jpg','application/octet-stream'],['legacy.jpg','application/x-jpeg'],['legacy.NEF','binary/octet-stream; version=1']]){
   db.query('UPDATE entries SET mime=?,name=? WHERE id=?').run(mime,name,shared);
   const range='&takenFrom=2025-07-31&takenTo=2025-07-31&takenFromOffset=-720&takenUntilOffset=-720';
   expect((await get(path+range)).value.entries.map((e:any)=>e.id)).toEqual([shared]);
   expect((await get('/received/'+fixture.share+'?view=media&sort=created'+range)).value.entries.map((e:any)=>e.id)).toEqual([shared]);
   expect(await months('&sort=created&filterName=legacy&offset=-720'+range)).toEqual([{month:'2025-07',count:1}]);
  }
  db.query("UPDATE entries SET name='shared.jpg',mime='image/png' WHERE id=?").run(shared);
 }
 // The same photo was taken in May and added in July. The video still falls in June
 // in Auckland, even when the browser's current summer offset would put it in July.
 const capture=crypto.randomUUID(),juneVideo=crypto.randomUUID();
 const juneEnd=Date.parse('2025-06-30T11:30:00Z'),julyStart=Date.parse('2025-06-30T12:00:00Z');
 add(capture,recipient.id,null,null,'picker-camera.jpg',julyStart);
 add(juneVideo,recipient.id,null,null,'picker-recording.mp4',juneEnd,'video/mp4');
 setCapture.run(Date.parse('2024-05-31T23:55:00Z'),capture);
 setCapture.run(juneEnd,juneVideo);
 const picker='&filterName=picker-&timeZone=Pacific%2FAuckland&offset=-780';
 expect(await months('&sort=created'+picker)).toEqual([{month:'2025-06',count:1},{month:'2024-05',count:1}]);
 expect(await months('&sort=uploaded'+picker)).toEqual([{month:'2025-07',count:1},{month:'2025-06',count:1}]);
 // St John's rolled back across midnight a minute into November in 2009.
 db.query('UPDATE entries SET created=? WHERE id=?').run(Date.parse('2009-11-01T02:30:30Z'),capture);
 db.query('UPDATE entries SET created=? WHERE id=?').run(Date.parse('2009-11-01T02:31:00Z'),juneVideo);
 expect(await months('&sort=uploaded&filterName=picker-&timeZone=America%2FSt_Johns')).toEqual([{month:'2009-11',count:1},{month:'2009-10',count:1}]);
 db.query('DELETE FROM entries WHERE id IN (?,?)').run(capture,juneVideo);
 const morning=Date.parse('2026-09-21T09:00:00Z'),evening=Date.parse('2026-09-21T18:00:00Z');
 setCapture.run(morning,deep);setCapture.run(evening,own);setCapture.run(evening,shared);
 expect(await months('&sort=created')).toEqual([{month:'2026-09',count:3}]);
 // EXIF already holds camera wall time. A video at the same UTC instant falls in October three hours east.
 db.query("UPDATE entries SET name='shared.mp4',mime='video/mp4' WHERE id=?").run(shared);
 setCapture.run(Date.parse('2026-09-30T22:30:00Z'),shared);
 expect(await months('&sort=created&offset=-180')).toEqual([{month:'2026-10',count:1},{month:'2026-09',count:2}]);
 expect(await months('&sort=created&offset=0')).toEqual([{month:'2026-09',count:3}]);
 expect((await get('/library-feed?connector=all&view=media&takenFrom=2026-10-01&takenTo=2026-10-01&takenFromOffset=-180&takenUntilOffset=-180')).value.entries.map((item:any)=>item.id)).toEqual([shared]);
 db.query("UPDATE entries SET name='shared.jpg',mime='image/png' WHERE id=?").run(shared);
 expect(await months('&sort=created&offset=-180')).toEqual([{month:'2026-09',count:3}]);
 setCapture.run(evening,shared);
 const byCapture='/library-feed?connector=all&view=media&sort=created&direction=desc&takenFrom=2026-09-21&takenTo=2026-09-21';
 expect((await get(byCapture+'&limit=2')).value.entries.map((item:any)=>item.id)).toEqual([shared,own]);
 expect((await get(byCapture+'&from=2026-09-21')).value.entries).toEqual([]);
 expect((await get(byCapture+'&from=1970-01-01&to=1970-01-01')).value.entries).toHaveLength(3);
 expect((await get(byCapture.replace('/library-feed?','/entries?'))).value.entries.map((item:any)=>item.id)).toEqual([own]);
 expect((await get('/received/'+fixture.share+'?view=media&sort=created&takenFrom=2026-09-01')).value.entries.map((item:any)=>item.id)).toEqual([shared]);
 expect((await get('/received/'+fixture.share+'?view=media&sort=created&takenTo=2025-12-31')).value.entries).toEqual([]);
 const capturedPage=(await get(byCapture+'&limit=2')).value.nextCursor;
 expect((await get(byCapture+'&cursor='+capturedPage)).value.entries.map((item:any)=>item.id)).toEqual([deep]);
 expect((await get(byCapture+'&takenFromOffset=-60&cursor='+capturedPage)).status).toBe(400);
 expect((await get(byCapture.replace('takenFrom=2026-09-21','takenFrom=2026-09-22'))).status).toBe(400);
 expect(await months('&sort=created&takenFrom=2026-09-21&takenTo=2026-09-21')).toEqual([{month:'2026-09',count:3}]);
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
