import {createHash} from 'node:crypto';
import {filmMember} from './shared-film-schema';
import {receivedAlbumAvailableSQL} from './received-albums';
import {legacyFilmStyle,filmLayout,filmStyle,isFilmAssetId,type FilmStyle} from '../media-container/album-film-contract';

// The same album policy and durable job lifecycle run against SQLite and D1.
type Catalog={get:(sql:string,args?:any[])=>Promise<any>;all:(sql:string,args?:any[])=>Promise<any[]>;run:(sql:string,args?:any[])=>Promise<any>};
export class FilmDeferred extends Error{
  constructor(readonly retryAt:number){super('Album video waiting for encoder capacity.');}
}
export const filmLimit=15,filmBytes=12*1024*1024,filmCache=256*1024*1024;
// A story shows the album's first 200 highlight photos, four seconds each.
export const storyLimit=200,storySeconds=4;
// The owner's list of starred photos to leave out reaches further, since left-out photos are in it too.
const starredLimit=500;
export const highlightPath=/^\/api\/albums\/([a-f0-9-]{36})\/highlight$/;
export const filmPath=/^\/api\/albums\/([a-f0-9-]{36})\/videos(?:\/([a-f0-9-]{36})(\/retry|\/play|\/members|\/photos\/([a-f0-9-]{36}))?)?$/;
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const fail=(status:number,message:string)=>Object.assign(Error(message),{status});
const changed=(r:any)=>r.changes??r.meta?.changes;
const photoVersions=(rows:any[])=>rows.map(e=>[e.id,e.modified,e.size,e.object_key,e.version_id,e.connector_id,...(e.owner===e.album_owner?[]:[e.owner])]);
const snapshot=(rows:any[])=>JSON.stringify(photoVersions(rows));
// Automatic films and every chapter record the layout the server asked for. When an encoder still
// on an older image answers (a hosted rollout), its film is kept and also records the layout it
// actually has; opening the album's videos or changing favourites renders it again. Checkpoints
// from before layouts were recorded hold a bare photo list and are encoded again.
// An encoder newer than this server counts as current.
const withRendered=(rendered:number)=>rendered>=filmLayout?{}:{rendered};
const chapterManifest=(rows:any[],rendered=filmLayout)=>JSON.stringify({photos:photoVersions(rows),layout:filmLayout,...withRendered(rendered)});
/** The layout a reusable checkpoint holds for these photos, or 0 when it must be encoded again. */
function chapterLayout(saved:string,rows:any[]){
  const value=JSON.parse(saved);
  return !Array.isArray(value)&&value.layout===filmLayout&&JSON.stringify(value.photos)===snapshot(rows)?Math.min(value.rendered??filmLayout,filmLayout):0;
}
// A video's record of the photo versions it was made from. Chapters hold the individual versions.
function manifestFor(rows:any[]){
  if(rows.length>filmLimit)return JSON.stringify({count:rows.length,digest:createHash('sha256').update(snapshot(rows)).digest('hex')});
  return snapshot(rows);
}
function photoCount(manifest:string|null){
  if(!manifest)return 0;
  const saved=JSON.parse(manifest);
  return saved.count??(saved.photos??saved).length;
}
function publicFilm(r:any){
  const count=photoCount(r.manifest);
  return {id:r.id,title:r.title,automatic:!!r.automatic,status:r.status==='running'?'pending':r.status,photoCount:count,chapters:Math.max(1,Math.ceil(count/filmLimit)),
    ...(r.automatic?{members:r.members!==0}:{})};
}
const sqlNow="CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)";
// Played times are written at most every five minutes; ten quiet minutes make a video evictable.
const playedEvery=300000,evictableAfter=600000;

export function albumFilms(db:Catalog,hosted:boolean){
  const scope=hosted?' AND a.household_id=u.household_id':'';
  const eligibleSource=` AND ${receivedAlbumAvailableSQL(hosted)} AND (e.owner=a.owner OR (i.contributor=e.owner AND ${filmMember('e.owner',hosted,true)}))`;
  const starred=`EXISTS(SELECT 1 FROM entry_favourites f WHERE f.entry_id=e.id AND ${filmMember('f.user_id',hosted)})`;
  const excluded='EXISTS(SELECT 1 FROM album_film_exclusions x WHERE x.album_id=a.id AND x.entry_id=e.id)';
  const sharedBy=(person:any)=>person.display_name||(person.username?'@'+person.username:'openBacky member');
  async function album(actor:any,id:string){
    if(actor.kind==='device')throw fail(403,'Sign in to manage album videos.');
    const result=await db.get('SELECT a.* FROM albums a JOIN users u ON u.id=a.owner AND u.disabled=0 WHERE a.archived=0 AND a.id=? AND u.id=?'+scope+(hosted?' AND a.household_id=?':''),hosted?[id,actor.id,actor.household_id]:[id,actor.id]);
    if(!result)throw fail(404,'Album unavailable.');
    return result;
  }
  // Who may watch: the owner, or, while the owner shares the automatic highlight with members, anyone
  // the album is shared with in the app at any level (household grants and account shares). Email
  // guests, public links and hidden collections are not members here.
  async function viewer(actor:any,id:string){
    if(actor.kind==='device')throw fail(403,'Sign in to watch album videos.');
    const row=await db.get(`SELECT a.owner FROM albums a JOIN users u ON u.id=a.owner AND u.disabled=0
      WHERE a.id=?2 AND a.archived=0${scope} AND ((a.owner=?1${hosted?' AND a.household_id=?3':''}) OR (a.hidden=0 AND ${filmMember('?1',hosted)}))`,
      hosted?[actor.id,id,actor.household_id]:[actor.id,id]);
    if(!row)throw fail(404,'Album unavailable.');
    return {owner:row.owner as string,isOwner:row.owner===actor.id};
  }
  // `highlight` is the story's photos: starred and not left out by the owner. `starredPhotos` is the
  // owner's list to leave photos out from. Stories show server previews, so any photo type counts;
  // videos are rendered from the original, so they read only JPEG, PNG and WebP within 64 MiB.
  async function sources(id:string,selection:'all'|'favourites'|'highlight'|'starredPhotos'|string[],listOffset?:number){
    const chosen=Array.isArray(selection),story=selection==='highlight'||selection==='starredPhotos';
    if(chosen&&!selection.length)return [];
    const args:any[]=[id];
    let extra=selection==='favourites'||story?' AND '+starred:'';
    if(selection==='highlight')extra+=' AND NOT '+excluded;
    if(chosen){extra+=' AND e.id IN ('+selection.map(()=>'?').join(',')+')';args.push(...selection);}
    const kind=story?"e.mime LIKE 'image/%' AND e.size>0":"e.mime IN ('image/jpeg','image/png','image/webp') AND e.size BETWEEN 1 AND 67108864";
    const query=`SELECT e.id,e.owner,a.owner album_owner,${hosted?'e.household_id,':''}e.name,e.mime,e.size,e.modified,e.object_key,e.version_id,e.connector_id,i.position,
      e.focal_x,e.focal_y,e.media_width,e.media_height,${starred} favourite,${excluded} excluded FROM albums a JOIN users u ON u.id=a.owner AND u.disabled=0
      JOIN album_items i ON i.album_id=a.id JOIN entries e ON e.id=i.entry_id
      WHERE a.id=? AND a.archived=0 AND e.deleted_at IS NULL AND e.kind='file' AND ${kind}`+scope+eligibleSource+extra;
    if(listOffset!==undefined)return db.all(query+' ORDER BY i.position,e.id LIMIT 51 OFFSET ?',[...args,listOffset]);
    if(selection==='favourites'||story)return db.all(query+' ORDER BY i.position,e.id'+(story?' LIMIT '+((selection==='highlight'?storyLimit:starredLimit)+1):''),args);
    if(chosen){const rows=await db.all(query,args);return selection.map(id=>rows.find(e=>e.id===id)).filter(Boolean);}
    // Evenly sample the full ordered selection, including the first and last frame.
    return db.all(`WITH eligible AS (${query}), ranked AS (SELECT *,ROW_NUMBER() OVER(ORDER BY position,id)-1 n,COUNT(*) OVER() total FROM eligible)
      SELECT * FROM ranked WHERE total<=15 OR n=0 OR CAST(n*14/(total-1) AS INTEGER)>CAST((n-1)*14/(total-1) AS INTEGER) ORDER BY n`,args);
  }
  async function playChapter(f:any,part:number,touch=true){
    if(f.status!=='ready'||!f.asset)throw fail(409,'This video is being prepared.');
    const chapters=publicFilm(f).chapters;
    if(!Number.isSafeInteger(part)||part<0||part>=chapters)throw fail(404,'Video chapter unavailable.');
    const chapter=chapters>1?await db.get('SELECT asset,manifest FROM album_film_parts WHERE film_id=? AND position=?',[f.id,part]):f;
    if(!chapter||!isFilmAssetId(chapter.asset))throw fail(404,'Video chapter unavailable.');
    // Recheck borrowed photos whose bytes this request will return, including for HEAD and seeks.
    const saved=JSON.parse(chapter.manifest),frames:any[]=saved.photos??saved;
    const borrowed=frames.filter(frame=>frame.length>6);
    if(borrowed.length&&snapshot(await sources(f.album_id,borrowed.map(frame=>frame[0])))!==JSON.stringify(borrowed))throw fail(404,'Video unavailable.');
    const available=await db.get(`SELECT 1 FROM album_films f JOIN album_film_assets s ON s.owner=f.owner AND s.id=?
      WHERE f.id=? AND f.revision=? AND f.status='ready' AND f.asset=?`,[chapter.asset,f.id,f.revision,f.asset]);
    if(!available)throw fail(404,'Video chapter unavailable.');
    // Recent playback keeps a video when the owner's video cache needs room (see makeRoom).
    // Only a play from the start counts; seeks and HEAD requests do not write.
    if(touch){const now=Date.now();await db.run('UPDATE album_films SET played=? WHERE id=? AND (played IS NULL OR played<?)',[now,f.id,now-playedEvery]);}
    return {asset:chapter.asset,title:(f.automatic?f.title+' by openBacky':f.title)+(chapters>1?' · Part '+(part+1):'')};
  }
  // A video dropped to make room is made again when someone looks for it.
  const requeue=(id:string)=>db.run("UPDATE album_films SET status='pending',revision=revision+1,attempts=0,dispatched=0,due=0 WHERE id=? AND status='evicted'",[id]);
  // `touch` is false for byte-range seeks and HEAD requests, which do not count as a new play.
  async function route(actor:any,path:RegExpExecArray,method:string,input:any,offset=0,statusOnly=false,part=0,touch=method==='GET'){
    const [,id,key,action,photo]=path;
    // Videos are the owner's: highlights play as photo stories (`highlight`), so only custom videos
    // have files. The owner whose storage holds the file is returned to the runtime.
    if(key&&action==='/play'&&['GET','HEAD'].includes(method)){
      await album(actor,id);
      const f=await db.get('SELECT id,album_id,owner,automatic,status,title,revision,asset,manifest FROM album_films WHERE id=? AND album_id=? AND owner=?',[key,id,actor.id]);
      if(!f||f.automatic)throw fail(404,'Video unavailable.');
      // Trying to watch a video dropped to make room makes it again.
      if(f.status==='evicted'){await requeue(f.id);throw fail(409,'This video is being prepared.');}
      return {...await playChapter(f,part,touch&&method==='GET'),owner:f.owner as string,download:true};
    }
    await album(actor,id);
    if(!key&&method==='GET'){
      const rows=await db.all('SELECT * FROM album_films WHERE album_id=? AND owner=? ORDER BY automatic DESC,created DESC,id',[id,actor.id]);
      if(statusOnly)return {films:rows.map(publicFilm)};
      // `photos` feeds the video chooser (pages of 50); `starred` is the highlight's photos to leave out.
      const choices=await sources(id,'all',offset),starredRows=offset?[]:await sources(id,'starredPhotos');
      return {films:rows.map(publicFilm),photos:choices.slice(0,50).map(({id,name,favourite,excluded})=>({id,name,favourite:!!favourite,excluded:!!excluded})),more:choices.length>50,
        starred:starredRows.slice(0,starredLimit).map(({id,name,excluded})=>({id,name,excluded:!!excluded})),starredMore:starredRows.length>starredLimit};
    }
    if(!key&&method==='POST'){
      if(!input||typeof input!=='object')throw fail(400,'Supply a video selection.');
      const title=typeof input.title==='string'?input.title.trim():'',seconds=input.seconds??2,selection=input.selection;
      if(!uuid.test(input.requestId)||!title||title.length>100||![1,2,3].includes(seconds))throw fail(400,'Choose a title and a valid pace.');
      if(selection!=='favourites'&&selection!=='all'&&!(Array.isArray(selection)&&selection.length>0&&selection.length<=filmLimit&&new Set(selection).size===selection.length&&selection.every(k=>typeof k==='string'&&uuid.test(k))))throw fail(400,'Choose up to 15 photos.');
      const style=filmStyle(input);
      if(!style)throw fail(400,'Choose an available soundtrack and transition.');
      const recipe=JSON.stringify({selection,seconds,title,...style});
      function matchesRecipe(row:any){
        const saved=JSON.parse(row.selection).recipe;
        if(saved===recipe)return true;
        // A retry from a client that predates these controls can still recover its original cut.
        return saved===JSON.stringify({selection,seconds,title})&&
          (input.soundtrack===undefined||input.soundtrack==='none')&&(input.transition===undefined||input.transition==='cut');
      }
      const existing=await db.get('SELECT * FROM album_films WHERE album_id=? AND request_key=?',[id,input.requestId]);
      if(existing){if(existing.album_id!==id||existing.owner!==actor.id||existing.automatic||!matchesRecipe(existing))throw fail(409,'This request was already used.');return {film:publicFilm(existing)};}
      const rows=await sources(id,selection);
      if(!rows.length||Array.isArray(selection)&&selection.length!==rows.length)throw fail(400,'Choose available photos in this album.');
      const created=await db.run(`INSERT OR IGNORE INTO album_films(id,request_key,album_id,owner,title,seconds,selection,created)
        SELECT ?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM album_films WHERE album_id=? AND automatic=0)<20`,
        [crypto.randomUUID(),input.requestId,id,actor.id,title,seconds,JSON.stringify({recipe,frames:snapshot(rows)}),Date.now(),id]);
      const saved=await db.get('SELECT * FROM album_films WHERE request_key=? AND album_id=? AND owner=?',[input.requestId,id,actor.id]);
      if(!saved)throw fail(409,'This album can hold 20 custom videos.');
      if(!changed(created)&&!matchesRecipe(saved))throw fail(409,'This request was already used.');
      return {film:publicFilm(saved)};
    }
    if(!key)throw fail(405,'Method not allowed.');
    const f=await db.get('SELECT id,album_id,owner,automatic,status,title,revision,asset,manifest FROM album_films WHERE id=? AND owner=? AND album_id=?',[key,actor.id,id]);
    if(!f)throw fail(404,'Video unavailable.');
    if(action==='/retry'&&method==='POST'){await db.run("UPDATE album_films SET status='pending',attempts=0,dispatched=0,due=0 WHERE id=? AND status IN ('failed','evicted')",[key]);return {ok:true};}
    // The owner shares the automatic highlight with the album's members, or stops sharing it.
    if(action==='/members'&&method==='POST'&&f.automatic){
      if(typeof input?.shared!=='boolean')throw fail(400,'Choose whether album members can watch this highlight.');
      await db.run('UPDATE album_films SET members=? WHERE id=? AND owner=?',[input.shared?1:0,key,actor.id]);return {ok:true,members:input.shared};
    }
    // The owner leaves a photo out of the automatic highlight, or puts it back, without changing stars.
    if(photo&&method==='POST'&&f.automatic){
      if(typeof input?.excluded!=='boolean')throw fail(400,'Choose whether to leave this photo out.');
      if(!await db.get('SELECT 1 FROM album_items WHERE album_id=? AND entry_id=?',[id,photo]))throw fail(404,'Photo unavailable.');
      if(input.excluded)await db.run('INSERT OR IGNORE INTO album_film_exclusions(album_id,entry_id,created) VALUES(?,?,?)',[id,photo,Date.now()]);
      else await db.run('DELETE FROM album_film_exclusions WHERE album_id=? AND entry_id=?',[id,photo]);
      return {ok:true,excluded:input.excluded};
    }
    if(!action&&method==='DELETE'&&!f.automatic){await db.run('DELETE FROM album_films WHERE id=? AND album_id=? AND owner=?',[key,id,actor.id]);return {ok:true};}
    throw fail(405,'Method not allowed.');
  }
  async function playlist(actor:any,after:string|null,covers:string|null=null){
    if(actor.kind==='device')throw fail(403,'Sign in to watch highlights.');
    if(after&&!uuid.test(after))throw fail(400,'Invalid playlist cursor.');
    const ids=covers===null?[]:covers.split(',');
    if(covers!==null&&(ids.length>40||ids.some(id=>!uuid.test(id))))throw fail(400,'Invalid album selection.');
    // Numbered parameters: the actor appears in several clauses. ?1 actor, ?2 cursor, then the rest.
    const params:any[]=[actor.id,after||''],at=(value:unknown)=>{params.push(value);return '?'+params.length;};
    const household=hosted?at(actor.household_id):'';
    // Highlights only: custom videos are exports in the album's videos sheet.
    // A story is read live, so one already counted stays listed while a star change is re-counted.
    const filter=ids.length?`AND f.automatic=1 AND f.id IN (${ids.map(at).join(',')})`:"AND f.automatic=1 AND f.manifest IS NOT NULL AND f.status IN ('ready','pending','running')";
    // The album card's cover (server/albums.ts and the Worker's album summary): its chosen cover, else
    // the first photo, video or PDF added. Album cards poll by `covers` and never show it, so only the
    // playlist looks it up. SQLite and D1 accept the outer album only in a subquery's WHERE, so the
    // two choices are separate.
    const media=`FROM album_items i JOIN entries e ON e.id=i.entry_id WHERE i.album_id=f.album_id AND e.deleted_at IS NULL
      AND (e.mime LIKE 'image/%' OR e.mime LIKE 'video/%' OR e.mime='application/pdf') AND ${receivedAlbumAvailableSQL(hosted)}`;
    const cover=`COALESCE((SELECT e.id ${media} AND e.id=a.cover_entry_id LIMIT 1),(SELECT e.id ${media} ORDER BY i.created,e.id LIMIT 1))`;
    // Your own videos, plus the automatic highlight of every album shared with you while its owner shares
    // it with members. An account share's id lets the client reach covers through /received.
    const rows=await db.all(`SELECT f.id,f.album_id,f.owner,f.title,f.automatic,f.manifest,f.status,f.revision,a.title albumTitle,u.display_name,u.username,
      ${ids.length?'NULL':cover} cover,
      (SELECT r.id FROM recipient_shares r WHERE r.album_id=a.id AND r.owner=a.owner AND r.recipient=?1 AND (r.expires_at IS NULL OR r.expires_at>${sqlNow}) ORDER BY r.id LIMIT 1) share_id
      FROM album_films f JOIN albums a ON a.id=f.album_id AND a.owner=f.owner JOIN users u ON u.id=a.owner AND u.disabled=0
      WHERE f.id IN (SELECT id FROM album_films WHERE owner=?1 UNION SELECT album_id FROM album_grants WHERE user_id=?1 UNION SELECT album_id FROM recipient_shares WHERE recipient=?1)
      AND ((f.owner=?1${hosted?' AND a.household_id='+household:''}) OR (f.owner<>?1 AND f.automatic=1 AND f.members=1 AND ${filmMember('?1',hosted)}))
      ${filter} AND a.archived=0 AND a.hidden=0 ${scope} AND f.id>?2 ORDER BY f.id LIMIT 41`,params);
    const ready=rows.slice(0,40).filter(f=>f.status==='ready'||f.manifest&&(f.status==='pending'||f.status==='running')),coverIds=[...new Set(ready.map(f=>f.cover).filter(Boolean))];
    // The thumbnail route still checks each cover's access; this only adds its kind and focal point.
    const coverRows=new Map((coverIds.length?await db.all('SELECT id,mime,focal_x,focal_y FROM entries WHERE id IN ('+coverIds.map(()=>'?').join(',')+')',coverIds):[]).map(e=>[e.id,e]));
    const coverOf=(id:string|null)=>{const e=id&&coverRows.get(id);return e?{id:e.id,kind:e.mime==='application/pdf'?'pdf':String(e.mime).startsWith('video/')?'video':'image',focalX:e.focal_x??null,focalY:e.focal_y??null}:null;};
    return {...(ids.length?{preparing:rows.some(f=>f.status==='pending'||f.status==='running')}:{ }),videos:ready.map(f=>({id:f.id,albumId:f.album_id,title:f.title,albumTitle:f.albumTitle,automatic:!!f.automatic,revision:f.revision,photoCount:publicFilm(f).photoCount,cover:coverOf(f.cover),
      ...(f.owner===actor.id?{}:{sharedBy:sharedBy(f),...(f.share_id?{shareId:f.share_id}:{})})})),next:rows.length>40?rows[39].id:null};
  }
  // Makes room for one more render by dropping the owner's least recently played ready videos (never
  // the one being made, nor one played or made in the last ten minutes). It first works out how many
  // bytes must go and drops nothing unless that is enough; their files are released at once and their
  // records stay `evicted`, to be made again when someone looks for them.
  async function makeRoom(owner:string,keep:string,remove:(owner:string,key:string)=>Promise<void>){
    const used=Number((await db.get('SELECT COALESCE(SUM(size),0) used FROM album_film_assets WHERE owner=?',[owner]))?.used??0),needed=used+filmBytes-filmCache;
    if(needed<=0)return true;
    const candidates=await db.all(`SELECT f.id,f.asset,(SELECT COALESCE(SUM(s.size),0) FROM album_film_assets s WHERE s.owner=f.owner AND
        (s.id=f.asset OR s.id IN (SELECT p.asset FROM album_film_parts p WHERE p.film_id=f.id))) bytes
      FROM album_films f WHERE f.owner=? AND f.id<>? AND f.status='ready' AND f.asset IS NOT NULL AND COALESCE(f.played,f.created)<?
      ORDER BY COALESCE(f.played,f.created),f.id LIMIT 64`,[owner,keep,Date.now()-evictableAfter]);
    const victims:any[]=[];let freed=0;
    for(const candidate of candidates){if(freed>=needed)break;victims.push(candidate);freed+=Number(candidate.bytes);}
    if(freed<needed)return false;
    for(const victim of victims){
      const parts=await db.all('SELECT asset FROM album_film_parts WHERE film_id=?',[victim.id]);
      const claimed=await db.run("UPDATE album_films SET status='evicted',asset=NULL,manifest=NULL WHERE id=? AND status='ready' AND asset=?",[victim.id,victim.asset]);
      if(!changed(claimed))continue;
      await db.run('DELETE FROM album_film_parts WHERE film_id=?',[victim.id]);
      for(const asset of new Set<string>([victim.asset,...parts.map((part:any)=>part.asset)])){
        if(!isFilmAssetId(asset)||await db.get('SELECT 1 FROM album_films WHERE asset=? OR lease=? UNION ALL SELECT 1 FROM album_film_parts WHERE asset=?',[asset,asset,asset]))continue;
        // A failed removal keeps the row (cleanup retries it), so this render may still wait for space.
        try{await remove(owner,asset);await db.run('DELETE FROM album_film_assets WHERE id=?',[asset]);}
        catch{await db.run('UPDATE album_film_assets SET created=0 WHERE id=?',[asset]);}
      }
    }
    return true;
  }
  // One album's story: its highlight photos in album order, read live, for the owner and, while the
  // owner shares it, the album's members. An account share's id lets the client read photos through
  // /received; household members and the owner read them through the album.
  async function highlight(actor:any,id:string){
    const access=await viewer(actor,id);
    const f=await db.get('SELECT f.members,a.title FROM album_films f JOIN albums a ON a.id=f.album_id AND a.hidden=0 WHERE f.id=? AND f.album_id=? AND f.owner=? AND f.automatic=1',[id,id,access.owner]);
    if(!f||!access.isOwner&&f.members===0)throw fail(404,'Highlight unavailable.');
    const rows=await sources(id,'highlight');
    const person=access.isOwner?null:await db.get(`SELECT u.display_name,u.username,(SELECT r.id FROM recipient_shares r WHERE r.album_id=?2 AND r.owner=u.id AND r.recipient=?1
      AND (r.expires_at IS NULL OR r.expires_at>${sqlNow}) ORDER BY r.id LIMIT 1) share_id FROM users u WHERE u.id=?3`,[actor.id,id,access.owner]);
    return {albumId:id,albumTitle:f.title,seconds:storySeconds,...(person?{sharedBy:sharedBy(person),...(person.share_id?{shareId:person.share_id}:{})}:{}),
      photos:rows.slice(0,storyLimit).map(e=>({id:e.id,focalX:e.focal_x??null,focalY:e.focal_y??null,width:e.media_width??null,height:e.media_height??null})),more:rows.length>storyLimit};
  }
  const due=()=>db.all(`SELECT f.id FROM album_films f JOIN albums a ON a.id=f.album_id AND a.archived=0 JOIN users u ON u.id=f.owner AND u.disabled=0
    WHERE f.status IN ('pending','running') AND f.due<=? ORDER BY f.due,f.created LIMIT 4`,[Date.now()]);
  // A renderer returns the film's size, or its size and the layout its encoder reports.
  async function run(key:string,render:(frames:any[],seconds:number,owner:string,asset:string,style:FilmStyle)=>Promise<number|{size:number;layout:number}>,remove:(owner:string,key:string)=>Promise<void>){
    const lease=crypto.randomUUID(),now=Date.now();
    const claim=await db.run("UPDATE album_films SET status='running',lease=?,due=?,attempts=attempts+1 WHERE id=? AND status IN ('pending','running') AND due<=?",[lease,now+300000,key,now]);
    if(!changed(claim))return;
    const f=await db.get('SELECT * FROM album_films WHERE id=? AND lease=?',[key,lease]);if(!f)return;
    const update=(fields:string,args:any[]=[])=>db.run('UPDATE album_films SET '+fields+',lease=NULL WHERE id=? AND lease=? AND revision=?',[...args,key,lease,f.revision]);
    let held=false,published=false,deferred=false;
    try{
      const frames=async()=>{
        const expected=JSON.parse(JSON.parse(f.selection).frames),rows:any[]=[];
        for(let n=0;n<expected.length;n+=filmLimit)rows.push(...await sources(f.album_id,expected.slice(n,n+filmLimit).map((e:any[])=>e[0])));
        if(snapshot(rows)!==JSON.stringify(expected))throw Error('Selection changed');return rows;
      };
      const fence='EXISTS(SELECT 1 FROM album_films WHERE id=? AND lease=? AND revision=?)',guard=[key,lease,f.revision];
      if(f.automatic){
        // A highlight plays in the app as a timed photo story: nothing is rendered or stored. Releasing a
        // highlight video from before stories leaves its files to the cleanup of unreferenced assets.
        const rows=await sources(f.album_id,'highlight');
        await db.run('DELETE FROM album_film_parts WHERE film_id=? AND '+fence,[key,...guard]);
        if(!rows.length)await update("status='empty',asset=NULL,manifest=NULL");
        else await update("status='ready',asset=NULL,manifest=?,attempts=0",[JSON.stringify({count:Math.min(rows.length,storyLimit),story:true})]);
        return;
      }
      const rows=await frames(),manifest=manifestFor(rows),count=Math.ceil(rows.length/filmLimit);
      await db.run('DELETE FROM album_film_parts WHERE film_id=? AND position>=? AND '+fence,[key,count>1?count:0,...guard]);
      if(!rows.length){await update("status='empty',asset=NULL,manifest=NULL");return;}
      if(count===1&&f.asset&&manifest===f.manifest){await update("status='ready',attempts=0");return;}
      // Checkpoint each encoded chapter. A large album can span queue deliveries and hourly budgets.
      const parts=count>1?await db.all('SELECT position,asset,manifest FROM album_film_parts WHERE film_id=? ORDER BY position',[key]):[];
      let part=0;
      const chapter=(n:number)=>rows.slice(n*filmLimit,(n+1)*filmLimit);
      while(part<count&&parts[part]?.position===part&&chapterLayout(parts[part].manifest,chapter(part))>0)part++;
      if(part===count){
        const rendered=Math.min(...parts.slice(0,count).map((p,n)=>chapterLayout(p.manifest,chapter(n))));
        await update("status='ready',asset=?,manifest=?,attempts=0,played=?",[parts[0].asset,manifestFor(rows),Date.now()]);return;
      }
      const batch=rows.slice(part*filmLimit,(part+1)*filmLimit);
      // Reserve a bounded derivative budget before allocating any output bytes. Unpublished attempts are
      // collectible. A full cache drops the owner's least recently played videos first.
      const reserve=()=>db.run('INSERT INTO album_film_assets(id,owner,size,created) SELECT ?,?,?,? WHERE COALESCE((SELECT SUM(size) FROM album_film_assets WHERE owner=?),0)+?<=?',[lease,f.owner,filmBytes,now,f.owner,filmBytes,filmCache]);
      let hold=await reserve();
      if(!changed(hold)&&await makeRoom(f.owner,key,remove))hold=await reserve();
      if(!changed(hold))throw Error('Video budget reached');
      held=true;
      const style=filmStyle(JSON.parse(JSON.parse(f.selection).recipe),legacyFilmStyle);
      if(!style)throw Error('Invalid video style');
      const result=await render(batch,f.seconds,f.owner,lease,style);
      const size=typeof result==='number'?result:result.size,rendered=typeof result==='number'?filmLayout:result.layout;
      if(!Number.isSafeInteger(rendered)||rendered<1)throw Error('Invalid video layout');
      if(size<=0||size>filmBytes||manifestFor(await frames())!==manifest)throw Error('Video changed');
      await db.run('UPDATE album_film_assets SET size=? WHERE id=?',[size,lease]);
      if(count>1){
        const checkpoint=await db.run(`INSERT INTO album_film_parts(film_id,position,manifest,asset) SELECT ?,?,?,? WHERE ${fence}
          ON CONFLICT(film_id,position) DO UPDATE SET manifest=excluded.manifest,asset=excluded.asset`,[key,part,chapterManifest(batch,rendered),lease,...guard]);
        published=!!changed(checkpoint);
        if(published)await update("status='pending',due=0,dispatched=0,attempts=0,asset=NULL,manifest=NULL");
        return;
      }
      // A video just made counts as just played, so a full cache does not drop it straight away.
      published=!!changed(await update("status='ready',asset=?,manifest=?,attempts=0,played=?",[lease,manifestFor(rows),Date.now()]));
    }catch(error){
      deferred=error instanceof FilmDeferred;
      if(error instanceof FilmDeferred)await update("status='pending',due=?,dispatched=0,attempts=MAX(attempts-1,0)",[error.retryAt]);
      else await update("status=?,due=?",[f.attempts>=3?'failed':'pending',Date.now()+30000*f.attempts]);
    }
    finally{
      if(held&&!published&&!await db.get('SELECT 1 FROM album_films WHERE asset=?',[lease])){
        // A newer job may already have claimed this film while the old renderer was writing.
        try{if(!deferred)await remove(f.owner,lease);await db.run('DELETE FROM album_film_assets WHERE id=?',[lease]);}
        catch{await db.run('UPDATE album_film_assets SET created=0 WHERE id=?',[lease]);}
      }
    }
  }
  async function clean(remove:(owner:string,key:string)=>Promise<void>){
    // Highlights rendered before stories become stories; their old files are then unreferenced below.
    await db.run("UPDATE album_films SET status='pending',due=0,dispatched=0,attempts=0 WHERE automatic=1 AND status NOT IN ('pending','running') AND (asset IS NOT NULL OR status='evicted')");
    const rows=await db.all(`SELECT s.id,s.owner FROM album_film_assets s WHERE s.created<? AND NOT EXISTS(SELECT 1 FROM album_films f WHERE f.asset=s.id OR f.lease=s.id) AND NOT EXISTS(SELECT 1 FROM album_film_parts p WHERE p.asset=s.id) LIMIT 20`,[Date.now()-300000]);
    for(const row of rows){
      if(isFilmAssetId(row.id))await remove(row.owner,row.id);
      await db.run('DELETE FROM album_film_assets WHERE id=?',[row.id]);
    }
  }
  return {route,run,due,clean,playlist,highlight};
}

export async function filmResponse(range:string|null,head:boolean,download:boolean,size:number,read:(start:number,length:number)=>Promise<ReadableStream<Uint8Array>>,title='Album video'){
  const name=Array.from(title).slice(0,120).join('').replace(/[\u0000-\u001f\u007f/\\:*?"<>|]/g,' ').trim()||'Album video';
  const encoded=encodeURIComponent(name.toWellFormed()+'.mp4').replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16));
  const headers=new Headers({'Content-Type':'video/mp4','Cache-Control':'private, no-store','Accept-Ranges':'bytes','Content-Disposition':(download?'attachment':'inline')+'; filename="album-video.mp4"; filename*=UTF-8\'\''+encoded});
  let start=0,end=size-1;
  if(range){
    const match=/^bytes=(\d*)-(\d*)$/.exec(range);
    if(match){start=match[1]?Number(match[1]):Math.max(0,size-Number(match[2]));end=match[1]&&match[2]?Math.min(end,Number(match[2])):end;}
    if(!match||(!match[1]&&!match[2])||start>end||start>=size||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)){headers.set('Content-Range','bytes */'+size);return new Response(null,{status:416,headers});}
    headers.set('Content-Range','bytes '+start+'-'+end+'/'+size);
  }
  const length=end-start+1;headers.set('Content-Length',String(length));
  return new Response(head?null:await read(start,length),{status:range?206:200,headers});
}
