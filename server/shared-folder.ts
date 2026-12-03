import {entryAvailableSQL} from './policy';
import type {OrganizationDB} from './organization';
const fail=(status:number,message:string)=>Object.assign(Error(message),{status});
export async function sharedFolder(db:OrganizationDB,actor:{id:string;disabled?:number;household_id?:string},id:string,selected?:string|null,write=false){
 const grant=await db.get('SELECT r.*,e.connector_id,u.id storage_owner FROM recipient_shares r JOIN entries e ON e.id=r.entry_id AND e.owner=r.owner AND e.kind=\'folder\' AND e.deleted_at IS NULL JOIN users u ON u.id=r.owner AND u.disabled=0 JOIN users recipient ON recipient.id=r.recipient AND recipient.disabled=0 WHERE r.id=? AND r.recipient=? AND (r.expires_at IS NULL OR r.expires_at>?)'+(actor.household_id?'':' AND '+entryAvailableSQL('e')),[id,actor.id,Date.now()]);
 if(!grant)throw fail(404,'Shared folder is unavailable.');if(write&&!['CONTRIBUTE','MANAGE'].includes(grant.permission))throw fail(403,'This folder is shared for viewing only.');
 const entry=await db.get(`WITH RECURSIVE ancestors(id,parent,depth) AS (SELECT id,parent,0 FROM entries WHERE id=? AND owner=? AND connector_id IS ? AND deleted_at IS NULL UNION ALL SELECT e.id,e.parent,a.depth+1 FROM entries e JOIN ancestors a ON e.id=a.parent WHERE e.owner=? AND e.connector_id IS ? AND e.deleted_at IS NULL AND a.depth<128) SELECT e.* FROM entries e WHERE e.id=? AND EXISTS(SELECT 1 FROM ancestors WHERE id=?)`,[selected||grant.entry_id,grant.owner,grant.connector_id,grant.owner,grant.connector_id,selected||grant.entry_id,grant.entry_id]);
 if(!entry)throw fail(404,'Choose an item inside this shared folder.');return{grant,entry};
}
export function folderPermission(value:unknown,kind:string){const permission=String(value===undefined?'VIEW':value),allowed=kind==='folder'?['VIEW','CONTRIBUTE','MANAGE']:kind==='album'?['VIEW','CONTRIBUTE']:['VIEW'];if(!allowed.includes(permission))throw fail(400,kind==='album'?'External album access can view or contribute.':'Contribution and management access require a folder.');return permission;}
export async function folderManager(db:OrganizationDB,actor:{id:string;household_id?:string},share:string){
 const shared=await sharedFolder(db,actor,share),{grant}=shared;
 if(grant.permission!=='MANAGE')throw fail(403,'Managing folder access requires manager access.');
 if(actor.household_id){const owner=await db.get('SELECT household_id FROM users WHERE id=?',[grant.owner]),manager=await db.get('SELECT household_id FROM users WHERE id=?',[actor.id]);if(!owner||manager?.household_id!==owner.household_id)throw fail(403,'Only household managers can invite people.');}
 return shared;
}
export function folderManagerGuard(actor:{id:string;household_id?:string},grant:Record<string,any>,download=false){
 return{sql:"EXISTS(SELECT 1 FROM recipient_shares m JOIN users u ON u.id=m.recipient AND u.disabled=0 JOIN users o ON o.id=m.owner AND o.disabled=0 JOIN entries e ON e.id=m.entry_id AND e.owner=m.owner AND e.kind='folder' AND e.deleted_at IS NULL WHERE m.id=? AND m.recipient=? AND m.owner=? AND m.entry_id=? AND m.permission='MANAGE' AND (m.expires_at IS NULL OR m.expires_at>CAST(unixepoch('subsec')*1000 AS INTEGER))"+(download?' AND m.allow_download=1':'')+(actor.household_id?' AND o.household_id=u.household_id AND e.household_id=o.household_id':'')+")",args:[grant.id,actor.id,grant.owner,grant.entry_id]};
}
export async function folderPeople(db:OrganizationDB,actor:{id:string;household_id?:string},share:string,method:string,input:any,maxShares:number){
 const {grant}=await folderManager(db,actor,share);
 if(method==='PUT'){
  const person=await db.get('SELECT id FROM users WHERE (username=? COLLATE NOCASE OR email=? COLLATE NOCASE) AND disabled=0',[String(input.username||'').trim(),String(input.username||'').trim()]);
  if(!person||person.id===grant.owner||person.id===actor.id)throw fail(400,'Choose another active account.');
  if(!['VIEW','CONTRIBUTE',null].includes(input.permission))throw fail(403,'Only the owner can grant management access.');
  const existing=await db.get('SELECT id,permission FROM recipient_shares WHERE entry_id=? AND owner=? AND recipient=?',[grant.entry_id,grant.owner,person.id]);
  if(existing?.permission==='MANAGE')throw fail(403,'Only the owner can change manager access.');
  const {sql:guard,args:authority}=folderManagerGuard(actor,grant,!!grant.allow_download);
  if(input.permission===null){if(existing)await db.run(`DELETE FROM recipient_shares WHERE id=? AND permission!='MANAGE' AND ${guard}`,[existing.id,...authority]);}
  else if(existing)await db.run(`UPDATE recipient_shares SET permission=? WHERE id=? AND permission!='MANAGE' AND ${guard}`,[input.permission,existing.id,...authority]);
  else{const countSQL='(SELECT COUNT(*) FROM recipient_shares WHERE owner=?)'+(actor.household_id?'+(SELECT COUNT(*) FROM folder_guest_invites WHERE owner=?)':''),countArgs=actor.household_id?[grant.owner,grant.owner]:[grant.owner];const count=await db.get(`SELECT ${countSQL} n`,countArgs);if(count!.n>=maxShares)throw fail(409,'The owner has reached the private share limit.');
   const page=await db.get('INSERT INTO page_sequence DEFAULT VALUES RETURNING id',[]);await db.run('DELETE FROM page_sequence WHERE id=?',[page!.id]);
   const id=crypto.randomUUID();await db.run(`INSERT INTO recipient_shares(id,owner,recipient,entry_id,allow_download,created,page_key,permission,invited_by) SELECT ?,?,?,?,?,?,?,?,? WHERE ${guard} AND ${countSQL}<?`,[id,grant.owner,person.id,grant.entry_id,grant.allow_download,Date.now(),page!.id,input.permission,actor.id,...authority,...countArgs,maxShares]);
   if(!await db.get('SELECT id FROM recipient_shares WHERE id=?',[id]))throw fail(409,'Folder access or the owner’s share limit changed. Refresh and try again.');
  }
 }else if(method!=='GET')throw fail(405,'Method not allowed.');
 const current=await folderManager(db,actor,share);if(current.grant.permission!=='MANAGE')throw fail(403,'Your management access changed.');
 return{owner:grant.owner,folderName:(await db.get('SELECT name FROM entries WHERE id=?',[grant.entry_id]))?.name,people:await db.all('SELECT r.id,r.permission,u.username,u.display_name,i.username invited_by_username,i.display_name invited_by_name FROM recipient_shares r JOIN users u ON u.id=r.recipient AND u.disabled=0 LEFT JOIN users i ON i.id=r.invited_by WHERE r.owner=? AND r.entry_id=? ORDER BY u.username LIMIT 200',[grant.owner,grant.entry_id])};
}
