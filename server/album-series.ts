import type {OrganizationDB} from './organization';
import {receivedAlbumAvailableSQL} from './received-albums';

type Row=Record<string,any>;
type Statement={sql:string;args:any[]};
type Context={
 db:OrganizationDB;actor:Row;hosted:boolean;guard:Statement;defaultLimit:number;
 batch:(statements:Statement[])=>Promise<number>;pageKey?:()=>Promise<number>;
};
const fail=(status:number,message:string)=>Object.assign(Error(message),{status});
const missing=()=>fail(404,'This series is unavailable. Ask the owner to invite your account.');
const idPattern=/^[0-9a-f-]{36}$/;
const titleOf=(value:unknown)=>{
 if(typeof value!=='string'||!value.trim()||value.trim().length>200)throw fail(400,'Use a name of 1–200 characters.');
 return value.trim();
};
function outingDate(value:unknown){
 if(typeof value!=='string'||!/^\d{4}-\d\d-\d\d$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value)throw fail(400,'Choose a valid outing date.');
 return value;
}
const scope=`FROM album_series s JOIN album_series_members m ON m.series_id=s.id
 JOIN users o ON o.id=s.owner AND o.disabled=0 JOIN users viewer ON viewer.id=m.user_id AND viewer.disabled=0
 WHERE m.user_id=?`;
const fields=`s.id,s.title,s.created,m.role,
 (SELECT COUNT(*) FROM album_series_members WHERE series_id=s.id) member_count`;
// Apply the same album grant and archive rules to the list count and the outings.
const visibleOutings=`FROM album_series_members audience
 JOIN album_series_items i ON i.series_id=audience.series_id
 JOIN albums a ON a.id=i.album_id AND a.owner=i.added_by AND a.hidden=0
 JOIN users u ON u.id=a.owner AND u.disabled=0
 LEFT JOIN album_series_access x ON x.album_id=a.id AND x.recipient=audience.user_id
 LEFT JOIN recipient_shares r ON r.series_source=x.id AND r.recipient=x.recipient AND r.album_id=a.id AND r.owner=a.owner
 WHERE (a.owner=audience.user_id OR r.id IS NOT NULL)
 AND (a.archived=0 OR a.owner=audience.user_id OR audience.role='OWNER')`;
async function readSeries({db,actor,hosted}:Context,id:string){
 if(!id)return {series:await db.all(`SELECT ${fields},
  (SELECT COUNT(*) ${visibleOutings} AND audience.series_id=s.id AND audience.user_id=m.user_id) album_count
  ${scope} ORDER BY s.created DESC,s.id`,[actor.id])};
 const current=()=>db.get(`SELECT ${fields} ${scope} AND s.id=?`,[actor.id,id]);
 const series=await current();if(!series)throw missing();
 // A series link is only an address. The signed-in viewer must also hold the
 // specific album edge. Never expose an owner's paths, other invites or links.
 const visible=`e.deleted_at IS NULL AND ${receivedAlbumAvailableSQL(hosted)}`;
 const albums=await db.all(`SELECT a.id,a.title,i.outing_date,a.archived,a.owner=audience.user_id AS mine,r.id AS share_id,
  (SELECT COUNT(*) FROM album_items ai JOIN entries e ON e.id=ai.entry_id WHERE ai.album_id=a.id AND ${visible}) item_count,
  (SELECT e.id FROM album_items ai JOIN entries e ON e.id=ai.entry_id JOIN albums cover ON cover.id=ai.album_id WHERE ai.album_id=a.id AND ${visible}
    AND (e.mime LIKE 'image/%' OR e.mime LIKE 'video/%') ORDER BY e.id IS cover.cover_entry_id DESC,ai.created,e.id LIMIT 1) cover_id
 ${visibleOutings} AND audience.series_id=? AND audience.user_id=?
 ORDER BY i.outing_date,i.created,i.album_id`,[id,actor.id]);
 const people=series.role==='VIEW'?[]:await db.all(`SELECT u.id,u.display_name,u.username,m.role,m.allow_download FROM album_series_members m
  JOIN users u ON u.id=m.user_id AND u.disabled=0 WHERE m.series_id=? ORDER BY m.role='OWNER' DESC,m.created,m.user_id`,[id]);
 if((await current())?.role!==series.role)throw missing();
 return {series:{...series,album_count:albums.length},albums,people};
}

export const seriesPath=/^\/api\/album-series(?:\/([a-f0-9-]{36})(?:\/(members|albums)(?:\/([a-f0-9-]{36}))?)?)?$/;
export async function albumSeries(ctx:Context,match:RegExpExecArray,method:string,input:Row){
 const {db,actor,guard,hosted,batch,defaultLimit}=ctx;
 const [,id,section,target]=match,stamp=Date.now(),user=actor.id;
 if(!input||typeof input!=='object'||Array.isArray(input))throw fail(400,'Choose valid series settings.');
 if(actor.kind==='device')throw fail(403,'Sign in to manage album series.');
 if(method==='GET'&&!section)return readSeries(ctx,id);
 const write=async(sql:string,args:any[],before:Statement[]=[])=>{
  let changes:number;
  try{changes=await batch([...before,{sql:sql+' AND '+guard.sql,args:[...args,...guard.args]}]);}
  catch(error){
   if(String(error).includes('UNIQUE constraint'))throw fail(409,section==='members'?'This person is already in the series.':'This album already belongs to a series.');
   throw error;
  }
  if(!changes)throw fail(409,'Access or sharing limits changed. Refresh and try again.');
 };
 if(!id&&method==='POST'){
  const key=crypto.randomUUID();
  await write('INSERT INTO album_series(id,owner,title,created) SELECT ?,?,?,? WHERE 1',[key,user,titleOf(input.title),stamp]);
  return {id:key};
 }
 if(!id)throw fail(405,'Method not allowed.');
 const member=await db.get(`SELECT m.role ${scope} AND s.id=?`,[user,id]);
 if(!member)throw missing();
 const owner=member.role==='OWNER';
 const ownerOnly=()=>{if(!owner)throw fail(403,'Only the series owner can do that.');};
 if(!section&&method==='PATCH'){
  ownerOnly();await write('UPDATE album_series SET title=? WHERE id=? AND owner=?',[titleOf(input.title),id,user]);return {ok:true};
 }
 if(!section&&method==='DELETE'){
  ownerOnly();await write('DELETE FROM album_series WHERE id=? AND owner=?',[id,user]);return {ok:true};
 }
 // Each inherited album invitation counts against its actual owner's allowance.
 // Check all affected owners in the same statement as the membership change.
 const limit=`COALESCE((SELECT max_private_shares FROM workspace_entitlements WHERE workspace=${hosted?'u.household_id':"'installation'"}),?)`;
 const allowed=(extra:string)=>`(SELECT COUNT(*) FROM recipient_shares WHERE owner=u.id)+${extra}<=${limit}`;
 const controls='EXISTS(SELECT 1 FROM album_series WHERE id=? AND owner=?)';
 if(section==='members'){
  if(target&&method==='DELETE'){
   if(target!==user)ownerOnly();
   await write(`DELETE FROM album_series_members WHERE series_id=? AND user_id=? AND role!='OWNER' AND (user_id=? OR ${controls})`,[id,target,user,id,user]);
   return {ok:true};
  }
  ownerOnly();
  if(!['VIEW','CONTRIBUTE'].includes(input.role)||typeof input.allowDownload!=='boolean')throw fail(400,'Choose an access level and download setting.');
  const values=[input.role,Number(input.allowDownload)];
  if(!target&&method==='POST'){
   const recipient=input.userId;
   if(typeof recipient!=='string'||!idPattern.test(recipient)||recipient===user)throw fail(400,'Choose another openBacky account.');
   await write(`INSERT INTO album_series_members(series_id,user_id,role,allow_download,created)
    SELECT ?,id,?,?,? FROM users WHERE id=? AND disabled=0 AND ${controls}
    AND NOT EXISTS(SELECT 1 FROM album_series_items i JOIN users u ON u.id=i.added_by WHERE i.series_id=?
     GROUP BY u.id HAVING NOT (${allowed('COUNT(*)')}))`,[id,...values,stamp,recipient,id,user,id,defaultLimit]);
   return {ok:true};
  }
  if(target&&method==='PATCH'){
   await write(`UPDATE album_series_members SET role=?,allow_download=? WHERE series_id=? AND user_id=? AND role!='OWNER' AND ${controls}`,[...values,id,target,id,user]);
   return {ok:true};
  }
 }
 if(section==='albums'&&!target&&method==='GET'){
  if(!['OWNER','CONTRIBUTE'].includes(member.role))throw fail(403,'Contribute access is required to add an album.');
  return {albums:await db.all(`SELECT id,title FROM albums a WHERE a.owner=? AND a.archived=0 AND a.hidden=0
   AND NOT EXISTS(SELECT 1 FROM album_series_items WHERE album_id=a.id) ORDER BY a.title COLLATE NOCASE,a.id`,[user])};
 }
 if(section==='albums'&&target&&method==='PATCH'){
  await write(`UPDATE album_series_items SET outing_date=? WHERE series_id=? AND album_id=? AND (added_by=? OR ${controls})`,[outingDate(input.date),id,target,user,id,user]);return {ok:true};
 }
 if(section==='albums'&&target&&method==='DELETE'){
  await write(`DELETE FROM album_series_items WHERE series_id=? AND album_id=? AND (added_by=? OR ${controls})`,[id,target,user,id,user]);return {ok:true};
 }
 if(section==='albums'&&!target&&method==='POST'){
  if(!['OWNER','CONTRIBUTE'].includes(member.role))throw fail(403,'Contribute access is required to add an album.');
  const date=outingDate(input.date),create=input.albumId===undefined,albumId=create?crypto.randomUUID():input.albumId;
  if(typeof albumId!=='string'||!idPattern.test(albumId))throw fail(400,'Choose one of your albums.');
  const canAdd=`EXISTS(SELECT 1 FROM album_series_members m JOIN users u ON u.id=m.user_id AND u.disabled=0
    WHERE m.series_id=? AND m.user_id=? AND m.role IN ('OWNER','CONTRIBUTE')
    AND ${allowed('(SELECT COUNT(*) FROM album_series_members WHERE series_id=? AND user_id!=?)')})`;
  const access=[id,user,id,user,defaultLimit],before:Statement[]=[];
  if(create){
   const title=titleOf(input.title);
   before.push({sql:`INSERT INTO albums(id,owner,title,description,created,updated,hidden${hosted?',page_key':''})
    SELECT ?,?,?,'',?,?,0${hosted?',?':''} WHERE ${canAdd} AND ${guard.sql}`,
    args:[albumId,user,title,stamp,stamp,...(hosted?[await ctx.pageKey!()]:[]),...access,...guard.args]});
  }else if(!await db.get('SELECT 1 FROM albums WHERE id=? AND owner=? AND hidden=0 AND archived=0',[albumId,user])){
   throw fail(404,'Choose an active album you own.');
  }
  await write(`INSERT INTO album_series_items(album_id,series_id,added_by,outing_date,created)
   SELECT id,?,owner,?,? FROM albums WHERE id=? AND owner=? AND hidden=0 AND archived=0 AND ${canAdd}`,
   [id,date,stamp,albumId,user,...access],before);
  return {id:albumId};
 }
 throw fail(405,'Method not allowed.');
}

// Only the album owner sees the series audience in the individual sharing sheet.
// Standalone invitees and album managers get no series title, id or membership list.
export const seriesPeopleSQL=`SELECT r.id AS share_id,r.recipient,r.permission,r.allow_download,u.display_name,u.username
 FROM recipient_shares r JOIN users u ON u.id=r.recipient AND u.disabled=0
 WHERE r.album_id=? AND r.series_source IS NOT NULL AND r.owner=? ORDER BY u.display_name,u.username,r.id`;

// The album owner can see inherited recipients. Group before counting and limiting
// so a second invitation neither inflates the count nor consumes a preview slot.
export const albumAccountsSQL=`SELECT u.id,u.display_name,u.username,u.avatar_version,COUNT(*) OVER() AS total
 FROM recipient_shares r JOIN users u ON u.id=r.recipient AND u.disabled=0
 WHERE r.album_id=? AND (r.expires_at IS NULL OR r.expires_at>?) AND (r.series_source IS NULL OR r.owner=?)
 GROUP BY u.id ORDER BY MIN(r.created),MIN(r.id) LIMIT 5`;
export function albumAccountSummary(rows:Row[]){
 return {accounts:rows.map(({total,...person})=>person),accountCount:rows[0]?.total??0};
}

// A series-specific explanation is only for the album owner. Keep others on the
// missing-share response and let normal authorization handle direct invitations.
export function checkDirectShare(grant:Row|null|undefined,userId:string):asserts grant is Row{
 if(!grant||(grant.series_source&&grant.owner!==userId))throw fail(404,'Private share not found.');
 if(grant.series_source)throw fail(409,'Change this access in the album series.');
}
