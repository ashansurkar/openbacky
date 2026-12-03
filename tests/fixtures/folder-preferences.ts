import {expect} from 'bun:test';
import type {Database} from 'bun:sqlite';

type Person={id:string};
type Call=(who:Person,path:string,method?:string,body?:unknown)=>Promise<{status:number;value:any}>;
let pageKey=40000;
const ids=(value:any)=>value.folders.map((item:any)=>item.id);

function tree(db:Database){
 const folder=(owner:string,name:string,parent:string|null=null)=>{const id=crypto.randomUUID();db.query("INSERT INTO entries(id,owner,parent,name,kind,size,created,modified,page_key) VALUES(?,?,?,?,'folder',0,1,1,?)").run(id,owner,parent,name,++pageKey);return id;};
 const photo=(owner:string,parent:string|null,name:string,created:number,mime='image/jpeg')=>{const id=crypto.randomUUID();db.query("INSERT INTO entries(id,owner,parent,name,kind,size,mime,created,modified,page_key,object_key) VALUES(?,?,?,?,'file',1,?,?,?,?,?)").run(id,owner,parent,name,mime,created,created,++pageKey,'managed/'+owner+'/'+id);return id;};
 const share=(owner:string,recipient:string,entry:string,permission='VIEW')=>{const id=crypto.randomUUID();db.query('INSERT INTO recipient_shares(id,owner,recipient,entry_id,allow_download,permission,created,page_key) VALUES(?,?,?,?,1,?,1,?)').run(id,owner,recipient,entry,permission,++pageKey);return id;};
 return{folder,photo,share};
}

/** Pins are personal, limited to folders the caller can open, and survive only while the folder does. */
export async function checkPinnedFolders(db:Database,{owner,recipient,outsider}:{owner:Person;recipient:Person;outsider:Person},call:Call,{otherHousehold=false}={}){
 const {folder,photo,share}=tree(db);
 const first=folder(owner.id,'Trips'),second=folder(owner.id,'Taxes'),child=folder(owner.id,'2026',first),privateFolder=folder(owner.id,'Private'),file=photo(owner.id,first,'beach.jpg',10);
 const grant=share(owner.id,recipient.id,first),outsiderGrant=share(owner.id,outsider.id,second);
 expect((await call(owner,'/pinned-folders')).value).toEqual({folders:[]});
 const pinned=await call(owner,'/pinned-folders/'+first,'PUT');
 expect(pinned.status).toBe(200);
 expect(pinned.value).toMatchObject({pinned:true,folder:{id:first,name:'Trips',parent:null,connector_id:null,keep_out_of_photos:0,shared:false,libraryShare:null,owner:{id:owner.id}}});
 expect((await call(owner,'/pinned-folders/'+first,'PUT')).status).toBe(200);
 expect(db.query('SELECT COUNT(*) n FROM pinned_folders WHERE user_id=?').get(owner.id)).toEqual({n:1});
 expect((await call(owner,'/pinned-folders/'+second,'PUT')).status).toBe(200);
 expect(ids((await call(owner,'/pinned-folders')).value)).toEqual([second,first]);
 expect((await call(owner,'/pinned-folders/'+file,'PUT')).status).toBe(400);
 expect((await call(owner,'/pinned-folders/'+crypto.randomUUID(),'PUT')).status).toBe(404);
 expect((await call(owner,'/pinned-folders/not-a-folder','PUT')).status).toBe(404);
 expect((await call(owner,'/pinned-folders','POST')).status).toBe(405);

 // Recipients pin shared folders and their subfolders, never the owner's other folders.
 const sharedPin=await call(recipient,'/pinned-folders/'+first,'PUT');
 expect(sharedPin.status).toBe(200);
 expect(sharedPin.value.folder).toMatchObject({id:first,parent:null,shared:true,libraryShare:{id:grant,entryId:first,permission:'VIEW',allowDownload:true},owner:{id:owner.id}});
 expect((await call(recipient,'/pinned-folders/'+child,'PUT')).value.folder).toMatchObject({id:child,parent:first,shared:true,libraryShare:{id:grant}});
 for(const id of [privateFolder,second])expect((await call(recipient,'/pinned-folders/'+id,'PUT')).status).toBe(404);
 expect(ids((await call(recipient,'/pinned-folders')).value)).toEqual([child,first]);
 expect(ids((await call(owner,'/pinned-folders')).value)).toEqual([second,first]);
 expect(JSON.stringify((await call(recipient,'/pinned-folders')).value)).not.toContain('managed/');
 // Hosted pins follow the Library: a grant from another household cannot be pinned.
 expect(ids((await call(outsider,'/pinned-folders')).value)).toEqual([]);
 expect((await call(outsider,'/pinned-folders/'+first,'PUT')).status).toBe(404);
 expect((await call(outsider,'/pinned-folders/'+second,'PUT')).status).toBe(otherHousehold?404:200);
 expect(ids((await call(outsider,'/pinned-folders')).value)).toEqual(otherHousehold?[]:[second]);

 // Lost access hides pins without deleting them; restored access shows them again.
 for(const [change,undo,id] of [
  ['UPDATE recipient_shares SET expires_at=1 WHERE id=?','UPDATE recipient_shares SET expires_at=NULL WHERE id=?',grant],
  ['UPDATE users SET disabled=1 WHERE id=?','UPDATE users SET disabled=0 WHERE id=?',owner.id],
  ['UPDATE entries SET deleted_at=1 WHERE id=?','UPDATE entries SET deleted_at=NULL WHERE id=?',first]
 ]){db.query(change).run(id);expect(ids((await call(recipient,'/pinned-folders')).value)).toEqual([]);db.query(undo).run(id);}
 db.query('UPDATE entries SET deleted_at=1 WHERE id=?').run(child);
 expect(ids((await call(recipient,'/pinned-folders')).value)).toEqual([first]);
 db.query('UPDATE entries SET deleted_at=NULL WHERE id=?').run(child);
 db.query('DELETE FROM recipient_shares WHERE id=?').run(grant);
 expect(ids((await call(recipient,'/pinned-folders')).value)).toEqual([]);
 // Unpinning needs no access, so stale pins can always be removed.
 expect((await call(recipient,'/pinned-folders/'+first,'DELETE')).value).toEqual({pinned:false});
 expect((await call(recipient,'/pinned-folders/'+first,'DELETE')).status).toBe(200);
 expect(db.query('SELECT entry_id FROM pinned_folders WHERE user_id=?').all(recipient.id)).toEqual([{entry_id:child}]);
 expect((await call(owner,'/pinned-folders/'+second,'DELETE')).status).toBe(200);
 expect(ids((await call(owner,'/pinned-folders')).value)).toEqual([first]);

 // Permanent deletion removes every pin on the folder.
 expect((await call(owner,'/pinned-folders/'+second,'PUT')).status).toBe(200);
 db.query('DELETE FROM recipient_shares WHERE id=?').run(outsiderGrant);db.query('DELETE FROM entries WHERE id=?').run(second);
 expect(db.query('SELECT COUNT(*) n FROM pinned_folders WHERE entry_id=?').get(second)).toEqual({n:0});

 // The limit counts only pins the person can still open.
 const many=Array.from({length:49},(_,index)=>folder(owner.id,'Pinned '+index));
 for(const id of many)expect((await call(owner,'/pinned-folders/'+id,'PUT')).status).toBe(200);
 const extra=folder(owner.id,'One too many'),limited=await call(owner,'/pinned-folders/'+extra,'PUT');
 expect(limited.status).toBe(409);expect(limited.value.error).toContain('50');
 expect((await call(owner,'/pinned-folders/'+first,'PUT')).status).toBe(200);
 db.query('UPDATE entries SET deleted_at=1 WHERE id=?').run(many[0]);
 expect((await call(owner,'/pinned-folders/'+extra,'PUT')).status).toBe(200);
 const listed=ids((await call(owner,'/pinned-folders')).value);
 expect(listed).toHaveLength(50);expect(listed[0]).toBe(extra);expect(listed).not.toContain(many[0]);
}

/** Keep out of Photos hides a folder subtree from every viewer's Photos feed, except Favourites. */
export async function checkKeepOutOfPhotos(db:Database,{owner,recipient}:{owner:Person;recipient:Person},call:Call){
 const {folder,photo,share}=tree(db);
 const top=folder(owner.id,'Family'),kept=folder(owner.id,'Receipts',top),inner=folder(owner.id,'Scans',kept),normal=folder(owner.id,'Holiday',top);
 const loose=photo(owner.id,null,'loose.jpg',10),keptPhoto=photo(owner.id,kept,'receipt.jpg',20),innerPhoto=photo(owner.id,inner,'scan.jpg',30),normalPhoto=photo(owner.id,normal,'holiday.jpg',40),keptVideo=photo(owner.id,kept,'clip.mp4',50,'video/mp4');
 share(owner.id,recipient.id,top);const innerGrant=share(owner.id,recipient.id,inner);
 const feed=async(who:Person,query='',sort='uploaded')=>{const result=await call(who,'/library-feed?connector=all&view=media&direction=desc&sort='+sort+query);expect(result.status).toBe(200);return result.value.entries.map((item:any)=>item.id).filter((id:string)=>everything.includes(id));};
 const everything=[keptVideo,normalPhoto,innerPhoto,keptPhoto,loose];
 expect(await feed(owner)).toEqual(everything);
 expect(await feed(recipient)).toEqual(everything.filter(id=>id!==loose));

 expect((await call(recipient,'/entries/'+kept+'/keep-out-of-photos','PUT')).status).toBe(404);
 expect((await call(owner,'/entries/'+keptPhoto+'/keep-out-of-photos','PUT')).status).toBe(400);
 expect((await call(owner,'/entries/'+kept+'/keep-out-of-photos')).value).toEqual({keepOutOfPhotos:false,inherited:false});
 const changed=await call(owner,'/entries/'+kept+'/keep-out-of-photos','PUT');
 expect(changed.status).toBe(200);expect(changed.value).toEqual({keepOutOfPhotos:true,inherited:false});
 expect((await call(owner,'/entries/'+kept+'/keep-out-of-photos','PUT')).value).toEqual({keepOutOfPhotos:true,inherited:false});
 expect((await call(owner,'/entries/'+inner+'/keep-out-of-photos')).value).toEqual({keepOutOfPhotos:false,inherited:true});

 // The subtree leaves Photos for the owner and for people it is shared with, including through a grant inside it.
 expect(await feed(owner)).toEqual([normalPhoto,loose]);
 expect((await feed(owner,'','size')).sort()).toEqual([normalPhoto,loose].sort());
 expect(await feed(recipient)).toEqual([normalPhoto]);
 // Favourites still show favourites kept out of Photos.
 db.query('INSERT INTO entry_favourites(user_id,entry_id,created) VALUES(?,?,1)').run(owner.id,innerPhoto);
 db.query('INSERT INTO entry_favourites(user_id,entry_id,created) VALUES(?,?,1)').run(recipient.id,keptPhoto);
 expect(await feed(owner,'&favourite=1')).toEqual([innerPhoto]);
 expect(await feed(recipient,'&favourite=1')).toEqual([keptPhoto]);
 // Files listings, folder pickers and received folders are unaffected and expose the flag.
 const listing=await call(owner,'/entries?parent='+kept);
 expect(listing.value.entries.map((item:any)=>item.id).sort()).toEqual([inner,keptPhoto,keptVideo].sort());
 expect((await call(owner,'/entries?parent='+top)).value.entries.find((item:any)=>item.id===kept).keep_out_of_photos).toBe(1);
 expect((await call(owner,'/entries?parent='+top+'&sort=name&direction=asc')).value.entries.find((item:any)=>item.id===kept).keep_out_of_photos).toBe(1);
 expect((await call(owner,'/entries?connector=all')).value.entries.find((item:any)=>item.id===top).keep_out_of_photos).toBe(0);
 expect((await call(owner,'/folders?connector=all')).value.folders.find((item:any)=>item.id===kept).keep_out_of_photos).toBe(1);
 expect((await call(recipient,'/received/'+innerGrant)).value.entries.map((item:any)=>item.id)).toEqual([innerPhoto]);

 // Moving a photo into the folder hides it; turning the setting off restores everything.
 expect((await call(owner,'/entries/'+normalPhoto,'PATCH',{parent:inner})).status).toBe(200);
 expect(await feed(owner)).toEqual([loose]);
 expect((await call(owner,'/entries/'+kept+'/keep-out-of-photos','DELETE')).value).toEqual({keepOutOfPhotos:false,inherited:false});
 expect(await feed(owner)).toEqual(everything);
 // Folders kept out by the owner stay out when a subfolder is the one marked.
 expect((await call(owner,'/entries/'+inner+'/keep-out-of-photos','PUT')).status).toBe(200);
 expect(await feed(recipient)).toEqual([keptVideo,keptPhoto]);
}
