import type {OrganizationDB} from './organization';
import {eventMediaName} from '../src/lib/event-album';

type Row=Record<string,any>;
const fail=(status:number,message:string)=>Object.assign(Error(message),{status});
const unavailable=()=>fail(404,'This guest gallery is unavailable.');

// A gallery belongs to one lifetime of a link. Extending the link never widens its audience.
export function gallerySettings(input:Row,previous:Row|null,now:number){
  const {sharedGallery,allowDownloads}=input;
  if((sharedGallery!==undefined&&typeof sharedGallery!=='boolean')||
    (allowDownloads!==undefined&&typeof allowDownloads!=='boolean')||allowDownloads&&!sharedGallery)
    throw fail(400,'Choose valid guest gallery settings.');
  if(previous&&previous.closes>now){
    if((sharedGallery!==undefined&&sharedGallery!==!!previous.gallery_id)||
      (allowDownloads!==undefined&&allowDownloads!==!!previous.gallery_downloads))
      throw fail(409,'Use Change visibility to update an active link.');
    return {id:previous.gallery_id,downloads:previous.gallery_downloads};
  }
  return {id:sharedGallery?crypto.randomUUID():null,downloads:allowDownloads?1:0};
}

// The stable collection identifies contributions. The revocable gallery identifies a viewing grant.
function gallerySource(hosted:boolean,active:string){
  const files=hosted?'wedding_filenames':'album_guest_files';
  return ` FROM (${active}) link
    JOIN ${files} f ON f.album_id=link.album_id AND f.collection_id=link.collection_id
    JOIN album_items i ON i.album_id=f.album_id AND i.entry_id=f.entry_id
    JOIN entries e ON e.id=f.entry_id AND e.owner=link.owner ${hosted?'AND e.household_id=link.household_id':''}
    WHERE e.deleted_at IS NULL AND e.kind='file' AND e.uploader_kind='guest'`;
}

export function galleryCountSql(hosted:boolean){
  return 'SELECT COUNT(*) n'+gallerySource(hosted,`SELECT a.id album_id,? collection_id,a.owner${hosted?',a.household_id':''}
    FROM albums a WHERE a.id=?`);
}

export const settingsChanged=()=>fail(409,'The link or its uploads changed. Review the latest settings and try again.');

export function galleryUpdate(hosted:boolean,album:string,input:Row,previous:Row){
  const {collectionId,previousGalleryId,sharedGallery,allowDownloads,confirmedCount}=input;
  if(typeof sharedGallery!=='boolean'||typeof allowDownloads!=='boolean'||typeof collectionId!=='string'||
    (previousGalleryId!==null&&typeof previousGalleryId!=='string'))throw fail(400,'Choose valid guest gallery settings.');
  if(previous.collection_id!==collectionId||previous.visibility_revision!==input.revision||previous.gallery_id!==previousGalleryId||previous.closes<=Date.now())throw settingsChanged();
  const closes=input.closes===undefined?previous.closes:input.closes;
  if(!Number.isSafeInteger(closes)||closes<=Date.now())throw fail(400,'Choose a future deadline.');
  if(input.closes!==undefined&&input.previousCloses!==previous.closes)throw settingsChanged();
  const visibilityChanged=sharedGallery!==!!previous.gallery_id||allowDownloads!==!!previous.gallery_downloads;
  const next=visibilityChanged?gallerySettings(input,null,Date.now()):{id:previous.gallery_id,downloads:previous.gallery_downloads};
  if(allowDownloads&&!sharedGallery)throw fail(400,'Choose valid guest gallery settings.');
  const wider=sharedGallery&&(!previousGalleryId||allowDownloads&&!previous.gallery_downloads);
  if(wider&&(!Number.isSafeInteger(confirmedCount)||confirmedCount<0))throw fail(400,'Confirm how many existing uploads to share.');
  // Check the displayed count and the current grant atomically, including on D1.
  const sql=`UPDATE ${hosted?'wedding_events':'album_upload_links'} SET gallery_id=?,gallery_downloads=?,visibility_revision=visibility_revision+?,closes=?,updated=?
    WHERE album_id=? AND collection_id=? AND gallery_id IS ? AND visibility_revision=? AND closes=? AND closes>CAST(unixepoch('subsec')*1000 AS INTEGER)`+
    (wider?' AND ('+galleryCountSql(hosted)+')=?':'');
  const args=[next.id,next.downloads,Number(visibilityChanged),closes,Date.now(),album,collectionId,previousGalleryId,input.revision,previous.closes,...(wider?[collectionId,album,confirmedCount]:[])];
  return {sql,args};
}

export function collectionInfo(link:Row){
  const gallery=link.gallery_id?{id:link.gallery_id,allowDownloads:!!link.gallery_downloads}:null;
  return {revision:link.visibility_revision,collectionId:link.collection_id,title:link.title,closes:link.closes,...(gallery?{gallery}:{})};
}

// A second tab may have replaced the album's cookie since this page showed the upload notice.
export function checkGalleryConsent(link:Row,input:Row){
  if((input.galleryId??null)!==link.gallery_id||(input.collectionId!==undefined&&input.collectionId!==link.collection_id)||
    (input.revision!==undefined&&input.revision!==link.visibility_revision))
    throw fail(409,'This link changed. Reopen it before uploading.');
  // Older clients can still finish a private collection, but they never acknowledged the gallery notice.
  if(!input.collectionId&&link.gallery_id)throw fail(409,'Reopen the link to see who can access your uploads.');
  return input.collectionId?link.collection_id:null;
}

export const galleryRoute=/^\/api\/(events|wedding)\/([0-9a-f-]{36})\/collect\/gallery\/([0-9a-f-]{36})(?:\/([0-9a-f-]{36})\/(thumbnail|download))?$/;

export async function readGuestGallery(db:OrganizationDB,hosted:boolean,match:RegExpExecArray,url:URL,
  cookie:string|undefined,digest:(key:string)=>string|Promise<string>){
  const [,namespace,album,gallery,entryId,action]=match;
  const session=/^([A-Za-z0-9_-]{43})\.[A-Za-z0-9_-]{43}$/.exec(cookie||'');
  if(!session||(!hosted&&namespace!=='events'))throw unavailable();
  const links=hosted?'wedding_events':'album_upload_links';
  const scope=` FROM ${links} l JOIN albums a ON a.id=l.album_id
    JOIN users u ON u.id=a.owner AND u.disabled=0 ${hosted?'AND u.household_id=a.household_id':''}
    WHERE l.album_id=? AND l.gallery_id=? AND l.${hosted?'collection_hash':'key_hash'}=?
    AND l.closes>? AND a.archived=0 AND a.hidden=0`;
  const args=[album,gallery,await digest(session[1]),Date.now()];
  const active=`SELECT l.album_id,l.collection_id,l.gallery_downloads,a.owner${hosted?',a.household_id':''}${scope}`;
  const source=gallerySource(hosted,active);
  if(entryId){
    const entry=await db.get('SELECT e.*'+(hosted?',f.guest_marker,f.guest_etag':'')+source+' AND e.id=?'+(action==='download'?' AND link.gallery_downloads=1':''),[...args,entryId]);
    if(!entry)throw unavailable();
    // An owner may have renamed the file since collection. Keep private library names out of the gallery.
    const suffix=eventMediaName(entry.name)?entry.name.slice(entry.name.lastIndexOf('.')):'';
    return {entry:{...entry,name:'guest-'+entryId+suffix},action};
  }
  if(!await db.get('SELECT 1'+scope,args))throw unavailable();
  const cursor=url.searchParams.get('before');
  const before=cursor?.match(/^(\d{1,16})\.([0-9a-f-]{36})$/);
  if(cursor&&(!before||!Number.isSafeInteger(Number(before[1]))))throw fail(400,'Invalid gallery page.');
  const rows=await db.all('SELECT e.id,e.mime,e.created'+source+(before?' AND (e.created,e.id)<(?,?)':'')+
    ' ORDER BY e.created DESC,e.id DESC LIMIT 37',before?[...args,Number(before[1]),before[2]]:args);
  const page=rows.slice(0,36),last=page.at(-1);
  return {page:{items:page.map(row=>({id:row.id,video:row.mime?.startsWith('video/')===true})),
    next:rows.length>page.length&&last?last.created+'.'+last.id:null}};
}
