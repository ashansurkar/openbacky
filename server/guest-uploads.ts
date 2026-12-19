// The browser uses the hosted collection protocol. Self-hosted implements only its upload link.
import {createHash,randomBytes} from 'node:crypto';
import {guestDisplayName} from '../src/lib/guest-name';
import {gallerySettings,collectionInfo,checkGalleryConsent,galleryCountSql,galleryUpdate,settingsChanged} from './guest-gallery';
import {eventMediaName} from '../src/lib/event-album';
import {mimeForName,mimeEssence} from '../media-container/media-types';

const fail=(status:number,message:string)=>Object.assign(Error(message),{status});
const unavailable=()=>fail(404,'This upload link is unavailable.');
const tokenPattern=/^[A-Za-z0-9_-]{43}$/;
const random=()=>randomBytes(32).toString('base64url');
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
const activeAlbum='FROM albums a JOIN users u ON u.id=a.owner AND u.disabled=0';
const eligibleAlbum='a.id=? AND a.hidden=0 AND a.archived=0';

export function createGuestLinks(db,vault,publicOrigin?:string){
  const origin=publicOrigin&&/^https?:\/\//.test(publicOrigin)&&URL.canParse(publicOrigin)?new URL(publicOrigin).origin:null;
  function active(id,key){
    if(typeof key!=='string'||!tokenPattern.test(key))throw unavailable();
    const album=db.prepare(`SELECT a.id,a.owner,a.upload_parent_id,a.upload_connector_id,l.title,l.closes,l.visibility_revision,l.collection_id,l.gallery_id,l.gallery_downloads
      ${activeAlbum} JOIN album_upload_links l ON l.album_id=a.id WHERE ${eligibleAlbum} AND l.key_hash=? AND l.closes>?`).get(id,hash(key),Date.now());
    if(!album)throw unavailable();
    return album;
  }
  function manage(id,actor,input){
    if(!actor||actor.kind==='device'||!db.prepare(`SELECT 1 ${activeAlbum} WHERE ${eligibleAlbum} AND a.owner=?`).get(id,actor.id))throw unavailable();
    const previous=db.prepare('SELECT * FROM album_upload_links WHERE album_id=?').get(id),now=Date.now();
    const replace=input?.action==='replace';
    if(replace&&(!previous||previous.closes<=now||input.collectionId!==previous.collection_id))throw settingsChanged();
    if(input?.action==='setup'&&input.createOnly&&previous?.closes>now)throw settingsChanged();
    if(input?.action==='setup'||input?.action==='extend'||replace){
      if(input.action==='extend'&&(!previous||previous.closes<=now||input.collectionId!==previous.collection_id))throw settingsChanged();
      const {title,closes}=input;
      if(typeof title!=='string'||!title.trim()||title.length>160||!Number.isSafeInteger(closes)||closes<=now)throw fail(400,'Enter an album name and a future deadline.');
      const gallery=gallerySettings(input,replace?null:previous,now);
      if(!replace&&previous&&previous.closes>now)db.transaction(()=>{
        db.prepare('UPDATE album_upload_links SET title=?,closes=?,updated=? WHERE album_id=?').run(title.trim(),closes,now,id);
        db.prepare("UPDATE upload_sessions SET expires=MIN(created+604800000,?) WHERE album_id=? AND guest_key IS NOT NULL AND status!='complete' AND expires>?").run(closes,id,now);
      })();
      else {
        const key=random();
        db.transaction(()=>{
          if(replace)db.prepare("UPDATE upload_sessions SET expires=0 WHERE album_id=? AND guest_key IS NOT NULL AND status!='complete'").run(id);
          db.prepare('INSERT OR REPLACE INTO album_upload_links(album_id,title,closes,key_hash,key_cipher,collection_id,gallery_id,gallery_downloads,created) VALUES(?,?,?,?,?,?,?,?,?)')
            .run(id,title.trim(),closes,hash(key),vault.seal(key,'guest-upload-'+id),crypto.randomUUID(),gallery.id,gallery.downloads,now);
        })();
      }
    }else if(input?.action==='gallery'&&previous){
      const {sql,args}=galleryUpdate(false,id,input,previous);
      db.transaction(()=>{
        if(!db.prepare(sql).run(...args).changes)throw settingsChanged();
        if(input.closes!==undefined)db.prepare("UPDATE upload_sessions SET expires=MIN(created+604800000,?) WHERE album_id=? AND guest_key IS NOT NULL AND status!='complete' AND expires>?").run(input.closes,id,now);
      })();
    }else if(input?.action==='close'&&previous){
      if(input.collectionId!==undefined&&input.collectionId!==previous.collection_id)throw settingsChanged();
      db.transaction(()=>{
        db.prepare('UPDATE album_upload_links SET closes=?,updated=? WHERE album_id=?').run(now,now,id);
        db.prepare("UPDATE upload_sessions SET expires=0 WHERE album_id=? AND guest_key IS NOT NULL AND status!='complete'").run(id);
      })();
    }else if(input)throw fail(400,'Unknown upload link action.');
    const current=db.prepare('SELECT title,closes,key_cipher,visibility_revision,collection_id,gallery_id,gallery_downloads FROM album_upload_links WHERE album_id=?').get(id);
    if(!current)return {event:null};
    const {closes}=current,count=db.prepare('SELECT COUNT(*) n FROM album_items i JOIN entries e ON e.id=i.entry_id WHERE i.album_id=? AND e.deleted_at IS NULL').get(id).n;
    const uploadCount=db.prepare(galleryCountSql(false)).get(current.collection_id,id).n;
    return {event:{...collectionInfo(current),uploadCount,count,origin,collectKey:closes>Date.now()?vault.open(current.key_cipher,'guest-upload-'+id):null}};
  }
  return {manage,active};
}

export const guestRoute=/^\/api\/events\/([0-9a-f-]{36})\/collect(?:\/(join|uploads)(?:\/([0-9a-f-]{36})(\/complete)?)?)?$/;
export async function guestVisitor(req,res,match,{links,uploads,body,json,cookie,validateName}){
  if(req.headers.authorization)throw unavailable();
  const [,id,action,uploadId,complete]=match,method=req.method;
  const stored=/(?:^|;\s*)event_collect=([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]{43})(?:;|$)/.exec(req.headers.cookie||'');
  if(action==='join'&&!uploadId&&method==='POST'){
    const {key}=await body(req),link=links.active(id,key);
    const browser=stored&&stored[1]===key?stored[2]:random();
    const scoped=cookie(key+'.'+browser,60*86400,res.secureCookie,'event_collect').replace('Path=/','Path=/api/events/'+id+'/collect');
    return json(res,200,collectionInfo(link),{'Set-Cookie':scoped});
  }
  if(!stored)throw unavailable();
  const key=stored[1],guest=hash(id+':'+key+':'+stored[2]);
  const album=links.active(id,key);
  if(!action&&method==='GET')return json(res,200,collectionInfo(album));
  if(action!=='uploads')throw unavailable();
  // Match attribution without returning names. Older browsers only upload anonymously.
  const pending=(link,displayName)=>json(res,200,{uploads:uploads.guestList(id,guest,displayName),
    collectionId:link.collection_id,...(link.gallery_id?{galleryId:link.gallery_id}:{})});
  if(!uploadId&&method==='GET')return pending(album,null);
  if(!uploadId&&method==='POST'){
    const input=await body(req),current=links.active(id,key);
    if(input.action==='resume')return pending(current,guestDisplayName(input.guestName));
    const collectionId=checkGalleryConsent(current,input);
    const name=validateName(input.name);
    const supplied=typeof input.mime==='string'?mimeEssence(input.mime):'';
    const generic=!supplied||supplied==='application/octet-stream'||supplied==='binary/octet-stream';
    const mime=mimeForName(name)||(/\.bmp$/i.test(name)?'image/bmp':null);
    if(!mime||!name.isWellFormed()||!eventMediaName(name)||!generic&&!/^(image|video)\//.test(supplied))throw fail(400,'Choose a camera photo or video.');
    if(input.overwrite||input.alsoSaveToMyStorage)throw fail(400,'Guests can only add new files.');
    const data={id:input.id,name,size:input.size,mime,albumId:id,contributor:current.owner,parent:current.upload_parent_id,connectorId:current.upload_connector_id};
    const session=await uploads.create(current.owner,current.owner,data,null,{key:guest,closes:current.closes,collectionId,displayName:guestDisplayName(input.guestName)});
    return json(res,201,session);
  }
  if(!uploadId||!(complete?method==='POST':['GET','PATCH','DELETE'].includes(method)))throw fail(405,'Method not allowed.');
  if(complete)await body(req);
  // Called again after reading a part or waiting on connector I/O, and synchronously at publication.
  const authorize=value=>{
    const current=links.active(id,key);
    if(value.guest_key!==guest||value.album_id!==id||value.owner!==current.owner||value.expires<=Date.now())throw unavailable();
    if(value.status!=='complete'&&(value.parent!==current.upload_parent_id||value.connector_id!==current.upload_connector_id))throw fail(409,'The album upload destination changed. Start a new upload.');
  };
  return json(res,200,await uploads.handle(req,uploadId,album.owner,complete,null,{key:guest,authorize}));
}
