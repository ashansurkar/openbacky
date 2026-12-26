// Album links ("people with access") and access requests, shared by both runtimes.
// An album link grants nothing: it opens the album for people who already have access, and lets
// signed-in people without access ask for it. Callers check the album permission ('share-external')
// before any owner-side call; visitor-side calls reveal the title only when the owner opted in.
import type {OrganizationDB} from './organization';

type Row=Record<string,any>;
type Vault={seal:(token:string,id:string)=>string|Promise<string>;open:(cipher:string,id:string)=>string|Promise<string>};
export type AlbumLinkDeps={db:OrganizationDB;vault:Vault;digest:(token:string)=>string|Promise<string>;random:()=>string;now:()=>number;
  /** SQL that is 1 when user `u` is in album `a`'s household (hosted), or always 1 (self-hosted). */
  sameHouseholdSQL:string};

export const ALBUM_LINK_PATH=/^\/a\/([A-Za-z0-9_-]{43})\/?$/;
const TOKEN=/^[A-Za-z0-9_-]{43}$/;
const REQUESTS_PER_DAY=20,ASK_AGAIN_MS=7*86_400_000;
const fail=(status:number,message:string)=>Object.assign(Error(message),{status});
const sealKey=(albumId:string)=>'album-link-'+albumId;
const staleLink=()=>fail(409,'This link changed. Reopen its settings.');
const changed=(result:any)=>Number(result?.changes??result?.meta?.changes??0);
const flag=(value:unknown,name:string)=>{if(value!==undefined&&typeof value!=='boolean')throw fail(400,'Choose whether to '+name+'.');return value;};

async function linkView(deps:AlbumLinkDeps,albumId:string){
  const link=await deps.db.get('SELECT * FROM album_member_links WHERE album_id=?',[albumId]);
  if(!link)return {link:null};
  return {link:{path:'/a/'+await deps.vault.open(link.cipher,sealKey(albumId)),preview:!!link.preview,requests:!!link.requests,created:link.created,updated:link.updated}};
}

/** The album's link and its settings, or null when it has none. */
export const albumLinkState=(deps:AlbumLinkDeps,album:Row)=>linkView(deps,album.id);

type WriteDeps=AlbumLinkDeps&{writeGuard:()=>{sql:string;args:any[]}};

// Evaluate the authorization guard after all asynchronous work, including sealing the address.
// SQLite checks the live session synchronously here. D1 checks it inside the statement.
async function writeMemberLink(deps:WriteDeps,sql:string,args:any[],suffix=''){
  const guard=deps.writeGuard();
  const result=await deps.db.run(sql+' ('+guard.sql+')'+suffix,[...args,...guard.args]);
  if(!changed(result)&&!await deps.db.get('SELECT 1 WHERE '+guard.sql,guard.args))
    throw fail(403,'Album sharing access changed. Refresh and try again.');
  return result;
}

/** Creates the link if needed and applies `preview` (title and cover in chat previews) and `requests`. */
export async function saveAlbumLink(deps:WriteDeps,album:Row,input:Row){
  const preview=flag(input.preview,'show the title and cover in previews'),requests=flag(input.requests,'let people ask for access'),stamp=deps.now();
  if(input.previousUpdated!==undefined&&!Number.isSafeInteger(input.previousUpdated))throw staleLink();
  const existing=await deps.db.get('SELECT album_id FROM album_member_links WHERE album_id=?',[album.id]);
  if((input.createOnly&&existing)||(input.previousUpdated!==undefined&&!existing))throw staleLink();
  if(existing){
    const saved=await writeMemberLink(deps,'UPDATE album_member_links SET preview=COALESCE(?,preview),requests=COALESCE(?,requests),updated=MAX(updated+1,?) WHERE album_id=? AND (? IS NULL OR updated=?) AND',
      [preview===undefined?null:Number(preview),requests===undefined?null:Number(requests),stamp,album.id,input.previousUpdated??null,input.previousUpdated??null]);
    if(!changed(saved))throw staleLink();
  }
  else{
    const token=deps.random();
    const saved=await writeMemberLink(deps,'INSERT INTO album_member_links(album_id,token_hash,cipher,preview,requests,created,updated) SELECT ?,?,?,?,?,?,? WHERE',
      [album.id,await deps.digest(token),await deps.vault.seal(token,sealKey(album.id)),Number(preview??false),Number(requests??true),stamp,stamp],' ON CONFLICT(album_id) DO NOTHING');
    if(input.createOnly&&!changed(saved))throw staleLink();
  }
  return linkView(deps,album.id);
}

/** A new address; the previous one stops working. Settings and requests stay. */
export async function replaceAlbumLink(deps:WriteDeps,album:Row,previousUpdated?:number){
  if(previousUpdated!==undefined&&!Number.isSafeInteger(previousUpdated))throw staleLink();
  const token=deps.random();
  const result=await writeMemberLink(deps,'UPDATE album_member_links SET token_hash=?,cipher=?,updated=MAX(updated+1,?) WHERE album_id=? AND (? IS NULL OR updated=?) AND',[await deps.digest(token),await deps.vault.seal(token,sealKey(album.id)),deps.now(),album.id,previousUpdated??null,previousUpdated??null]);
  if(!changed(result)&&previousUpdated!==undefined)throw staleLink();
  if(!changed(result))throw fail(404,'This album has no link.');
  return linkView(deps,album.id);
}

/** Turns the link off; its address stops working and no new requests arrive. */
export async function removeAlbumLink(deps:WriteDeps,album:Row){
  await writeMemberLink(deps,'DELETE FROM album_member_links WHERE album_id=? AND',[album.id]);
  return {link:null};
}

/** Pending requests, newest first, with who asked and whether they are in the album's household. */
export async function accessRequests(deps:AlbumLinkDeps,album:Row){
  const rows=await deps.db.all(`SELECT r.id,r.created,u.id user_id,u.display_name,u.username,COALESCE(u.avatar_version,0) avatar_version,(${deps.sameHouseholdSQL}) household
    FROM album_access_requests r JOIN albums a ON a.id=r.album_id JOIN users u ON u.id=r.requester AND u.disabled=0
    WHERE r.album_id=? AND r.status='pending' ORDER BY r.created DESC,r.id LIMIT 100`,[album.id]);
  return {requests:rows.map(row=>({id:row.id,created:row.created,household:!!row.household,person:{id:row.user_id,display_name:row.display_name,username:row.username,avatar_version:row.avatar_version}}))};
}

const accessOf=async(db:OrganizationDB,albumId:string,userId:string,stamp:number)=>{
  const album=await db.get('SELECT a.owner FROM albums a WHERE a.id=?',[albumId]);
  if(album?.owner===userId)return {access:'owner' as const};
  if(await db.get('SELECT 1 FROM album_grants WHERE album_id=? AND user_id=?',[albumId,userId]))return {access:'member' as const};
  const share=await db.get('SELECT r.id FROM recipient_shares r WHERE r.album_id=? AND r.recipient=? AND (r.expires_at IS NULL OR r.expires_at>?) ORDER BY r.series_source IS NOT NULL LIMIT 1',[albumId,userId,stamp]);
  return share?{access:'recipient' as const,receivedId:share.id as string}:null;
};

/**
 * Records the owner's answer. Approving does not grant anything here: the owner first gives access with the
 * sheet's own household or account sharing, and the request is marked approved only once that access exists.
 */
export async function decideAccessRequest(deps:AlbumLinkDeps,album:Row,requestId:string,input:Row){
  if(input.status!=='approved'&&input.status!=='declined')throw fail(400,'Approve or decline the request.');
  const request=await deps.db.get("SELECT * FROM album_access_requests WHERE id=? AND album_id=? AND status='pending'",[requestId,album.id]);
  if(!request)throw fail(404,'This request was already answered.');
  if(input.status==='approved'&&!await accessOf(deps.db,album.id,request.requester,deps.now()))throw fail(409,'Give them access first, then approve.');
  await deps.db.run("UPDATE album_access_requests SET status=?,decided=? WHERE id=? AND status='pending'",[input.status,deps.now(),requestId]);
  return {ok:true};
}

async function linkFor(deps:AlbumLinkDeps,token:string){
  if(!TOKEN.test(token))return null;
  return deps.db.get('SELECT l.*,a.title,a.owner FROM album_member_links l JOIN albums a ON a.id=l.album_id JOIN users o ON o.id=a.owner AND o.disabled=0 WHERE l.token_hash=?',[await deps.digest(token)]);
}

/** For chat previews: the album's title, only when the owner chose to show it. Read-only. */
export async function albumLinkPreview(deps:AlbumLinkDeps,token:string){
  const link=await linkFor(deps,token);
  return link?.preview?{albumId:link.album_id as string,title:link.title as string}:null;
}

/**
 * What an album link means for this visitor: where to open the album, or (without access) whether they can ask.
 * People without access learn nothing about the album unless the owner chose to show its title in previews.
 */
export async function openAlbumLink(deps:AlbumLinkDeps,token:string,viewer:Row|null){
  const link=await linkFor(deps,token);
  if(!link)throw fail(404,'This album link was turned off or replaced.');
  const title=link.preview?link.title:null,canRequest=!!link.requests;
  if(!viewer)return {signedIn:false,title,canRequest};
  const access=await accessOf(deps.db,link.album_id,viewer.id,deps.now());
  if(access)return {signedIn:true,albumId:link.album_id,...access};
  const request=await deps.db.get('SELECT status,decided FROM album_access_requests WHERE album_id=? AND requester=?',[link.album_id,viewer.id]);
  return {signedIn:true,access:'none',title,canRequest,request:request?.status??null};
}

/** A signed-in person without access asks the owner. One request per person and album; limited per day. */
export async function requestAlbumAccess(deps:AlbumLinkDeps,token:string,viewer:Row){
  const link=await linkFor(deps,token);
  if(!link)throw fail(404,'This album link was turned off or replaced.');
  if(!link.requests)throw fail(403,'This album is not taking access requests.');
  const stamp=deps.now();
  if(await accessOf(deps.db,link.album_id,viewer.id,stamp))throw fail(409,'You already have access to this album.');
  const existing=await deps.db.get('SELECT * FROM album_access_requests WHERE album_id=? AND requester=?',[link.album_id,viewer.id]);
  if(existing?.status==='pending')return {request:'pending'};
  if(existing?.status==='declined'&&existing.decided&&stamp-existing.decided<ASK_AGAIN_MS)throw fail(409,'The owner declined your request. You can ask again after a week.');
  const recent=Number((await deps.db.get('SELECT COUNT(*) n FROM album_access_requests WHERE requester=? AND created>?',[viewer.id,stamp-86_400_000]))?.n||0);
  if(recent>=REQUESTS_PER_DAY)throw fail(429,'Too many access requests today. Try again tomorrow.');
  if(existing)await deps.db.run("UPDATE album_access_requests SET status='pending',created=?,decided=NULL WHERE id=?",[stamp,existing.id]);
  else await deps.db.run("INSERT INTO album_access_requests(id,album_id,requester,status,created) VALUES(?,?,?,'pending',?) ON CONFLICT(album_id,requester) DO NOTHING",[crypto.randomUUID(),link.album_id,viewer.id,stamp]);
  return {request:'pending'};
}
