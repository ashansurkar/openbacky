import {digestSecret} from './device-sessions.ts';

type Catalog={get:(sql:string,args?:any[])=>Promise<any>;run:(sql:string,args?:any[])=>Promise<any>};
type Actor={id:string;role?:string;household_id?:string};
type Options={hosted?:boolean;pageKey:()=>Promise<number>;authorize:()=>Promise<void>};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const fail=(message='Choose a backup destination that is still available.',status=409)=>Object.assign(new Error(message),{status,code:'DESTINATION_UNAVAILABLE',details:{code:'DESTINATION_UNAVAILABLE'}});
const idValue=(value:unknown)=>{if(value===null||value===undefined)return null;if(typeof value!=='string'||!uuid.test(value))throw fail();return value;};
async function stableId(key:string){const hex=await digestSecret('openbacky-backup-v1:'+key);return `${hex.slice(0,8)}-${hex.slice(8,12)}-4${hex.slice(13,16)}-a${hex.slice(17,20)}-${hex.slice(20,32)}`;}
function name(value:string){
  const clean=value.normalize('NFKC').replace(/[\\/\u0000-\u001f\u007f]/g,'_').trim();
  if(!clean||clean==='.'||clean==='..'||new TextEncoder().encode(clean).length>200)throw fail('This phone folder name cannot be used.',400);
  return clean;
}
function input(data:any){
  if(!data||!data.destination||typeof data.sourceKey!=='string'||!data.sourceKey||data.sourceKey.length>1024||typeof data.volume!=='string'||!data.volume||data.volume.length>128||typeof data.path!=='string'||data.path.length>1024)throw fail('Choose a local folder.',400);
  if(!Object.hasOwn(data.destination,'parentId')||!Object.hasOwn(data.destination,'connectorId'))throw fail('Choose an explicit backup destination.',400);
  if(typeof data.preserveFolders!=='boolean'||typeof data.createAlbums!=='boolean')throw fail('Choose how to organize backup.',400);
  const rawParts=data.path.replace(/^\/+|\/+$/g,'').split('/'),parts=rawParts.map(name);
  if(parts.length>16)throw fail('This phone folder is nested too deeply.',400);
  return{parentId:idValue(data.destination.parentId),connectorId:idValue(data.destination.connectorId),sourceKey:data.sourceKey,volume:data.volume,parts,rawParts,preserveFolders:data.preserveFolders,createAlbums:data.createAlbums};
}
async function root(db:Catalog,actor:Actor,parentId:string|null,connectorId:string|null,hosted:boolean){
  const user=await db.get(hosted?'SELECT id,role,disabled,household_id FROM users WHERE id=?':'SELECT id,role,disabled FROM users WHERE id=?',[actor.id]);
  if(!user||user.disabled)throw fail('This account is no longer available.',403);
  if(connectorId){
    const connector=await db.get(hosted?'SELECT id FROM connectors WHERE id=? AND household_id=?':"SELECT id FROM connectors WHERE id=? AND (?='ADMIN' OR EXISTS(SELECT 1 FROM connector_access WHERE connector_id=connectors.id AND user_id=?))",hosted?[connectorId,user.household_id]:[connectorId,user.role,actor.id]);
    if(!connector)throw fail();
  }
  let current=parentId,label='Phone backup',depth=0;
  while(current){
    if(++depth>128)throw fail();
    const row=await db.get("SELECT name,parent FROM entries WHERE id=? AND owner=? AND connector_id IS ? AND kind='folder' AND deleted_at IS NULL",[current,actor.id,connectorId]);
    if(!row)throw fail();
    if(depth===1)label=row.name;
    current=row.parent;
  }
  return label;
}

/** Only creates deterministic children under an owned root; never moves, shares or deletes. */
export async function resolveDeviceBackupTarget(db:Catalog,actor:Actor,data:any,options:Options){
  const value=input(data),label=await root(db,actor,value.parentId,value.connectorId,!!options.hosted);
  const base=JSON.stringify([actor.id,value.connectorId,value.parentId]);
  let parentId=value.parentId;
  if(value.preserveFolders){
    for(let index=0;index<value.parts.length;index++){
      const prefix=value.rawParts.slice(0,index+1).join('/');
      const legacyKey=value.sourceKey===value.volume+':'+value.rawParts.join('/')?'':value.sourceKey;
      const id=await stableId(JSON.stringify(['folder',base,value.volume,prefix,index===value.parts.length-1?legacyKey:'']));
      let row=await db.get('SELECT owner,parent,connector_id,kind,deleted_at FROM entries WHERE id=?',[id]);
      if(!row){
        let title=value.parts[index];
        const occupied=await db.get('SELECT id FROM entries WHERE owner=? AND parent IS ? AND connector_id IS ? AND name=? AND deleted_at IS NULL',[actor.id,parentId,value.connectorId,title]);
        if(occupied&&occupied.id!==id)title+=` (${id.slice(0,6)})`;
        await options.authorize();
        await root(db,actor,value.parentId,value.connectorId,!!options.hosted);
        await db.run("INSERT OR IGNORE INTO entries(id,owner,parent,connector_id,name,kind,size,created,modified,page_key) SELECT ?,?,?,?,?,'folder',0,?,?,? WHERE ? IS NULL OR EXISTS(SELECT 1 FROM entries WHERE id=? AND owner=? AND connector_id IS ? AND kind='folder' AND deleted_at IS NULL)",[id,actor.id,parentId,value.connectorId,title,Date.now(),Date.now(),await options.pageKey(),parentId,parentId,actor.id,value.connectorId]);
        row=await db.get('SELECT owner,parent,connector_id,kind,deleted_at FROM entries WHERE id=?',[id]);
      }
      if(!row||row.owner!==actor.id||row.parent!==parentId||row.connector_id!==value.connectorId||row.kind!=='folder'||row.deleted_at!==null)throw fail();
      parentId=id;
    }
  }
  let albumId:string|null=null;
  if(value.createAlbums){
    albumId=await stableId(JSON.stringify(['album',base,value.sourceKey]));
    await options.authorize();
    await root(db,actor,value.parentId,value.connectorId,!!options.hosted);
    await db.run("INSERT OR IGNORE INTO albums(id,owner,title,description,created,updated,page_key) VALUES(?,?,?,'',?,?,?)",[albumId,actor.id,`${value.parts.at(-1)} — ${label}`.slice(0,200),Date.now(),Date.now(),await options.pageKey()]);
    const album=await db.get('SELECT owner,archived FROM albums WHERE id=?',[albumId]);
    if(!album||album.owner!==actor.id||album.archived)throw fail('Restore the backup album or turn off matching albums.');
  }
  return{destination:{connectorId:value.connectorId,parentId},albumId};
}

export async function addDeviceBackupAlbumItem(db:Catalog,actor:Actor,data:any,options:Options){
  const entryId=idValue(data?.entryId);if(!entryId)throw fail('Choose a completed backup.',400);
  const target=await resolveDeviceBackupTarget(db,actor,data,options);
  if(!target.albumId)return{ok:true};
  await options.authorize();
  await root(db,actor,data.destination.parentId,data.destination.connectorId,!!options.hosted);
  const entry=await db.get("SELECT id FROM entries WHERE id=? AND owner=? AND parent IS ? AND connector_id IS ? AND kind='file' AND deleted_at IS NULL AND (mime LIKE 'image/%' OR mime LIKE 'video/%')",[entryId,actor.id,target.destination.parentId,target.destination.connectorId]);
  if(!entry)throw fail('The completed backup is no longer available.');
  await db.run("INSERT OR IGNORE INTO album_items(album_id,entry_id,contributor,created,position) SELECT ?,e.id,?,?,COALESCE((SELECT MAX(position)+1 FROM album_items WHERE album_id=?),1) FROM entries e JOIN albums a ON a.id=? AND a.owner=? AND a.archived=0 WHERE e.id=? AND e.owner=? AND e.parent IS ? AND e.connector_id IS ? AND e.deleted_at IS NULL",[target.albumId,actor.id,Date.now(),target.albumId,target.albumId,actor.id,entryId,actor.id,target.destination.parentId,target.destination.connectorId]);
  if(!await db.get('SELECT 1 FROM album_items WHERE album_id=? AND entry_id=?',[target.albumId,entryId]))throw fail();
  await db.run('UPDATE albums SET updated=? WHERE id=? AND owner=?',[Date.now(),target.albumId,actor.id]);
  return{ok:true};
}
