type Row=Record<string,any>;
export type OrganizationDB={all:(sql:string,args?:any[])=>Promise<Row[]>;get:(sql:string,args?:any[])=>Promise<Row|null>;run:(sql:string,args?:any[])=>Promise<unknown>};
const fail=(status:number,message:string)=>Object.assign(Error(message),{status});
export function tagName(value:unknown){if(typeof value!=='string')throw fail(400,'Enter a tag name.');const name=value.normalize('NFKC').trim().replace(/\s+/g,' ');if(!name||name.length>40||/[\x00-\x1f\x7f]/.test(name))throw fail(400,'Use a tag name of 1–40 characters.');return{name,normalized:name.toLowerCase()};}
/** All tag writes bind the actor and recheck the current scope in SQL. */
export async function tagRoute(db:OrganizationDB,actor:Row,url:URL,method:string,input:Row,authorize:(albumId:string,entryId:string,action:string)=>Promise<void>){
  const match=/^\/api\/organization\/tags(?:\/([0-9a-f-]{36}))?$/.exec(url.pathname);if(!match)return null;
  const albumId=url.searchParams.get('album')||'',entryId=url.searchParams.get('entry')||'',id=match[1];
  await authorize(albumId,entryId,method==='GET'?'view':method==='POST'||(method==='DELETE'&&entryId)?'contribute':'edit-album');
  const album=albumId?await db.get('SELECT owner FROM albums WHERE id=?',[albumId]):null,owner=album?.owner||actor.id;
  const levels=method==='PATCH'||(method==='DELETE'&&!entryId)?"'MANAGE'":"'CONTRIBUTE','MANAGE'";
  const guard=`EXISTS(SELECT 1 FROM users u WHERE u.id=? AND u.disabled=0) AND (?='' OR EXISTS(SELECT 1 FROM albums a JOIN users o ON o.id=a.owner AND o.disabled=0 WHERE a.id=? AND (a.owner=? OR EXISTS(SELECT 1 FROM album_grants g WHERE g.album_id=a.id AND g.user_id=? AND g.permission IN (${levels})))) )`;
  const guardArgs=[actor.id,albumId,albumId,actor.id,actor.id];
  const scope='owner=? AND album_id IS ?',scopeArgs=[owner,albumId||null];
  if(method==='POST'&&!id){
    if(!entryId)throw fail(400,'Choose a file to tag.');const name=tagName(input.name);
    const count=await db.get(`SELECT COUNT(*) n FROM tags WHERE ${scope}`,scopeArgs),existing=await db.get(`SELECT id FROM tags WHERE ${scope} AND normalized=?`,[...scopeArgs,name.normalized]);
    if(!existing&&count!.n>=200)throw fail(409,'This tag collection has 200 tags. Rename or remove an unused tag first.');
    const attachment=await db.get('SELECT COUNT(*) n FROM entry_tags WHERE entry_id=?',[entryId]);if(attachment!.n>=30&&!existing)throw fail(409,'A file can have up to 30 tags.');
    await db.run(`INSERT OR IGNORE INTO tags(id,owner,album_id,name,normalized,created) SELECT ?,?,?,?,?,? WHERE ${guard} AND (SELECT COUNT(*) FROM tags WHERE ${scope})<200`,[crypto.randomUUID(),owner,albumId||null,name.name,name.normalized,Date.now(),...guardArgs,...scopeArgs]);
    const tag=await db.get(`SELECT id FROM tags WHERE ${scope} AND normalized=?`,[...scopeArgs,name.normalized]);if(!tag)throw fail(409,'Tag access or limits changed. Refresh and try again.');
    await db.run(`INSERT OR IGNORE INTO entry_tags(tag_id,entry_id,added_by,created) SELECT ?,?,?,? WHERE ${guard} AND (SELECT COUNT(*) FROM entry_tags WHERE entry_id=?)<30 AND EXISTS(SELECT 1 FROM entries e JOIN users u ON u.id=e.owner AND u.disabled=0 WHERE e.id=? AND e.deleted_at IS NULL AND ((?='' AND e.owner=?) OR EXISTS(SELECT 1 FROM album_items i WHERE i.album_id=? AND i.entry_id=e.id)))`,[tag.id,entryId,actor.id,Date.now(),...guardArgs,entryId,entryId,albumId,actor.id,albumId]);
    if(!await db.get('SELECT 1 FROM entry_tags WHERE tag_id=? AND entry_id=?',[tag.id,entryId]))throw fail(409,'The file changed or reached its tag limit. Refresh and try again.');
  }else if(method==='PATCH'&&id){const name=tagName(input.name);const conflict=await db.get(`SELECT id FROM tags WHERE ${scope} AND normalized=? AND id!=?`,[...scopeArgs,name.normalized,id]);if(conflict)throw fail(409,'That tag already exists.');await db.run(`UPDATE tags SET name=?,normalized=? WHERE id=? AND ${scope} AND ${guard}`,[name.name,name.normalized,id,...scopeArgs,...guardArgs]);}
  else if(method==='DELETE'&&id){if(entryId)await db.run(`DELETE FROM entry_tags WHERE tag_id=? AND entry_id=? AND tag_id IN (SELECT id FROM tags WHERE ${scope}) AND ${guard}`,[id,entryId,...scopeArgs,...guardArgs]);else await db.run(`DELETE FROM tags WHERE id=? AND ${scope} AND ${guard}`,[id,...scopeArgs,...guardArgs]);}
  else if(method!=='GET')throw fail(405,'Method not allowed.');
  await authorize(albumId,entryId,'view');
  return{tags:await db.all(`SELECT id,name,album_id FROM tags WHERE ${scope} ${entryId?'AND EXISTS(SELECT 1 FROM entry_tags e WHERE e.tag_id=tags.id AND e.entry_id=?)':''} ORDER BY normalized,id LIMIT 200`,[...scopeArgs,...(entryId?[entryId]:[])])};
}
