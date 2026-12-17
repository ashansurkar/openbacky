import {addressMatchSQL} from './share-management';
import { randomBytes,createHash } from 'node:crypto';
import { entryAvailable,entryAvailableSQL,permitsPublic } from './policy.ts';
import { page } from './core.ts';
import {albumArrivingSQL} from './album-arrivals.ts';
const hash=value=>createHash('sha256').update(value).digest('hex');
const fail=(status,message)=>Object.assign(Error(message),{status});
export function createSharing(db,{passwordMatches,json,body,download,mediaRequest,media,secure}){
  const attempts=new Map();let hashing=0,active=0;
  const accessible=entry=>entryAvailable(db,entry);
  // The link's share row and what it opens, or a 404 for expired, revoked and unavailable links.
  function lookup(token){
    const share=db.prepare(`SELECT * FROM shares WHERE ${addressMatchSQL} AND (expires=0 OR expires>?2)`).get(hash(token),Date.now());
    const album=share?.album_id?db.prepare('SELECT * FROM albums WHERE id=?').get(share.album_id):null;
    const root=album?{id:album.id,name:album.title,size:0,kind:'album',owner:album.owner,connector_id:null}:share&&db.prepare('SELECT * FROM entries WHERE id=?').get(share.entry_id);
    if(album&&(share.owner!==album.owner&&db.prepare('SELECT permission FROM album_grants WHERE album_id=? AND user_id=?').get(album.id,share.owner)?.permission!=='MANAGE'||!db.prepare('SELECT 1 FROM users WHERE id=? AND disabled=0').get(share.owner)))throw fail(404,'This share link was revoked.');
    if(!share||!accessible(root))throw fail(404,'This share link has expired or was revoked.');
    return {share,album,root};
  }
  // An album link's cover: a photo or video the link already lists, never anything else.
  function albumCover(album){
    const cover=db.prepare(`SELECT e.* FROM entries e JOIN album_items i ON i.entry_id=e.id WHERE i.album_id=? AND e.deleted_at IS NULL AND ${entryAvailableSQL('e')} AND (e.mime LIKE 'image/%' OR e.mime LIKE 'video/%') ORDER BY CASE WHEN e.id=? THEN 0 ELSE 1 END,i.created,e.id LIMIT 1`).get(album.id,album.cover_entry_id);
    return cover&&accessible(cover)&&['image','video'].includes(media.info(cover).kind)?cover:null;
  }
  /** Link-preview facts for an open, password-free link; null otherwise. Read-only: no sessions, counters or throttles. */
  function preview(token){
    let found;try{found=lookup(token);}catch{return null;}
    const {share,album,root}=found;
    if(share.password_hash||!permitsPublic({share,action:'view',passwordSatisfied:true,inResource:true,available:true}))return null;
    const cover=album?albumCover(album):['image','video'].includes(media.info(root).kind)?root:null;
    const sharedBy=db.prepare('SELECT display_name FROM users WHERE id=?').get(share.owner)?.display_name||null;
    return {kind:album?'album':root.kind==='folder'?'folder':'file',name:root.name,allowDownload:!!share.allow_download,coverId:cover?.id||null,sharedBy};
  }
  function safe(entry){const info=media.info(entry);return {id:entry.id,name:entry.name,size:entry.size,type:entry.kind,kind:info.kind,media_width:entry.media_width||null,media_height:entry.media_height||null,created:entry.created||null,capture_time:entry.capture_time||null};}
  return Object.assign(async function handle(req,res,url,match){
    if(active>=24)throw fail(429,'Shared content is busy. Try again shortly.');
    active++;let released=false;const release=()=>{if(!released){active--;released=true;}};res.once('close',release);res.once('finish',release);
    try{
      const token=match[1],action=match[2]||'';
      const {share,album,root}=lookup(token);
      if(action==='/unlock'&&req.method==='POST'){
        const key=share.id+':'+req.socket.remoteAddress,old=attempts.get(key);
        for(const [k,v] of attempts)if(v.until<Date.now())attempts.delete(k);
        if((old?.count>=5&&old.until>Date.now())||hashing>=4||attempts.size>=10000)throw fail(429,'Too many attempts. Try again in 15 minutes.');
        const data=await body(req);
        if(typeof data.password!=='string'||data.password.length>1024)throw fail(400,'Enter the link password.');
        hashing++;
        try {
          if(!share.password_hash||!await passwordMatches(data.password,share.password_hash)){
            attempts.set(key,{count:(old&&old.until>Date.now()?old.count:0)+1,until:Date.now()+900000});throw fail(401,'The link password is incorrect.');
          }
        }finally{hashing--;}
        const session=randomBytes(32).toString('base64url');
        db.prepare('DELETE FROM share_sessions WHERE expires<?').run(Date.now());
        // Recheck after hashing: another request may revoke the link or disable its owner.
        if(!db.prepare('SELECT 1 FROM shares WHERE id=? AND (expires=0 OR expires>?)').get(share.id,Date.now())||!accessible(root))throw fail(404,'This share link was revoked.');
        db.prepare('INSERT INTO share_sessions VALUES(?,?,?)').run(hash(session),share.id,Math.min(share.expires||Infinity,Date.now()+3600000));
        attempts.delete(key);
        return json(res,200,{ok:true},{'Set-Cookie':`openbacky_share_${share.id}=${session}; Path=/api/public/${token}; HttpOnly; SameSite=Strict; Max-Age=3600${(typeof secure==='function'?secure(req):secure)?'; Secure':''}`});
      }
      if(!['GET','HEAD'].includes(req.method))throw fail(405,'Method not allowed.');
      if(share.password_hash){
        const cookie=(req.headers.cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith('openbacky_share_'+share.id+'='))?.split('=')[1];
        if(!cookie||!db.prepare('SELECT 1 FROM share_sessions WHERE token_hash=? AND share_id=? AND expires>?').get(hash(cookie),share.id,Date.now()))throw fail(401,'This link requires a password.');
      }
      let entry=root;
      const selected=url.searchParams.get('entry');
      if(album&&selected&&selected!==root.id){entry=db.prepare('SELECT e.* FROM entries e JOIN album_items i ON i.entry_id=e.id WHERE i.album_id=? AND e.id=?').get(album.id,selected);if(!accessible(entry))throw fail(404,'This item is no longer shared.');}
      else if(selected&&selected!==root.id){
        // Walk upwards from exactly one item, with a hard depth bound. Never enumerate a whole tree.
        entry=db.prepare('SELECT * FROM entries WHERE id=?').get(selected);
        let current=entry,depth=0;
        while(current&&current.id!==root.id&&depth++<128){if(!accessible(current)||current.owner!==root.owner||current.connector_id!==root.connector_id)break;current=db.prepare('SELECT * FROM entries WHERE id=?').get(current.parent);}
        if(!current||current.id!==root.id||!accessible(entry))throw fail(404,'This item is no longer shared.');
      }
      if(!permitsPublic({share,action:action?action.slice(1):'view',passwordSatisfied:true,inResource:true,available:accessible(entry)}))throw fail(403,'This action is not allowed for this link.');
      if(action==='/download'){
        if(!share.allow_download)throw fail(403,'Downloads are disabled for this link.');
        if(entry.kind!=='file')throw fail(400,'Download individual files from this folder.');
        return await download(req,res,entry);
      }
      if(action)return await mediaRequest(req,res,url,entry,action,true);
      let listing={items:[],nextCursor:null};
      if(entry.kind==='album')listing=page(db,{table:'entries',where:'id IN (SELECT entry_id FROM album_items WHERE album_id=?) AND deleted_at IS NULL',params:[album.id],url,scope:'public-album:'+share.id});
      if(entry.kind==='folder')listing=page(db,{table:'entries',where:'parent=? AND owner=? AND connector_id IS ? AND deleted_at IS NULL',params:[entry.id,root.owner,root.connector_id],url,scope:'public:'+share.id+':'+entry.id});
      // An album link's cover, for the page's hero: a photo or video the link already lists, never anything else.
      const cover=entry.kind==='album'?albumCover(album):null;
      const heroCover=cover?{cover_entry_id:cover.id,cover_kind:media.info(cover).kind,cover_focal_x:cover.focal_x??null,cover_focal_y:cover.focal_y??null,cover_focal_manual:!!cover.focal_manual}:{};
      // A Send-as-link collection fills while people may already be looking; the page refreshes while this is true.
      const arriving=entry.kind==='album'?{arriving:!!db.prepare(albumArrivingSQL('upload_sessions')).get(album.id,Date.now(),album.hidden?1:0,album.created)?.arriving}:{};
      return json(res,200,{...safe(entry),...heroCover,...arriving,root:root.id,expires:share.expires,allowDownload:!!share.allow_download,entries:listing.items.filter(accessible).map(safe),nextCursor:listing.nextCursor});
    }catch(e){release();throw e;}
  },{preview,cover:albumId=>{const album=db.prepare('SELECT * FROM albums WHERE id=?').get(albumId);return album?albumCover(album):null;}});
}
