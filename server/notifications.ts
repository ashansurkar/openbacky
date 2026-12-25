import type {OrganizationDB} from './organization';
const fail=(status:number,message:string)=>Object.assign(Error(message),{status});
const messages:Record<string,string>={'access-request':'asked to see your album','album-access':'changed your album permissions','album-shared':'shared an album with you','share-access':'changed your shared-folder permissions','access-removed':'Access was removed',reaction:'reacted to an album item','album-updated':'Album details changed','private-share':'shared something with you'};
function contribution(row:any){const count=row.item_count||1,photos=row.photo_count||0,videos=row.video_count||0;return 'added '+(photos===count?count+' photo'+(count===1?'':'s'):videos===count?count+' video'+(count===1?'':'s'):count+' item'+(count===1?'':'s'));}
/** `people` is set when an outside share opens the target: only the owner, and contributors it may see, are named. */
export type NotificationTarget={title:string;path:string;people?:{owner:string;contributors:boolean}};
export async function notifications(db:OrganizationDB,url:URL,method:string,actor:{id:string;household_id?:string},resolve:(kind:string,id:string)=>Promise<NotificationTarget|null>){
  const cutoff=Date.now()-90*86400000;
  const unread=async()=>Number((await db.get('SELECT COUNT(*) n FROM notifications WHERE recipient=? AND created>=? AND read_at IS NULL',[actor.id,cutoff]))!.n);
  const match=/^\/api\/notifications\/([0-9]+)\/read$/.exec(url.pathname);
  if(method==='POST'&&(url.pathname==='/api/notifications/read'||match)){
    let condition='',args:any[]=[];
    if(match){const revision=url.searchParams.get('revision');if(revision!==null&&(!Number.isSafeInteger(Number(revision))||Number(revision)<1))throw fail(400,'Refresh this notification before marking it read.');condition='id=?'+(revision===null?'':' AND revision=?');args=[Number(match[1]),...(revision===null?[]:[Number(revision)])];}
    else if(url.searchParams.has('items')){
      const pairs=url.searchParams.get('items')!.split(',');
      if(!pairs.length||pairs.length>40||pairs.some(pair=>!/^\d+:\d+$/.test(pair)||pair.split(':').some(value=>!Number.isSafeInteger(Number(value))||Number(value)<1)))throw fail(400,'Choose visible notifications to mark read.');
      condition='('+pairs.map(()=>'(id=? AND revision=?)').join(' OR ')+')';args=pairs.flatMap(pair=>pair.split(':').map(Number));
    }else{const before=Number(url.searchParams.get('through'));if(!Number.isSafeInteger(before)||before<1)throw fail(400,'Choose the latest displayed notification.');condition='id<=?';args=[before];}
    const marked=await db.all('UPDATE notifications SET read_at=? WHERE recipient=? AND read_at IS NULL AND '+condition+' RETURNING id',[Date.now(),actor.id,...args]);
    return{ok:true,readIds:marked.map(row=>row.id),unread:await unread()};
  }
  if(url.pathname!=='/api/notifications'||method!=='GET')throw fail(405,'Method not allowed.');
  const cursor=url.searchParams.get('cursor'),limit=Number(url.searchParams.get('limit')||30),parts=cursor?.split(':').map(Number);
  if(!Number.isInteger(limit)||limit<1||limit>100||parts&&(!/^\d+(?::\d+)?$/.test(cursor!)||parts.some(value=>!Number.isSafeInteger(value)||value<1)))throw fail(400,'This notification page is invalid. Refresh the inbox.');
  const legacy=parts?.length===1,where=parts?(legacy?' AND id<?':' AND (COALESCE(updated,created)<? OR (COALESCE(updated,created)=? AND id<?))'):'';
  const args=parts?(legacy?[parts[0]]:[parts[0],parts[0],parts[1]]):[];
  const rows=await db.all('SELECT id,actor,CASE WHEN kind=\'private-share\' AND target_kind=\'recipient-share\' AND EXISTS(SELECT 1 FROM recipient_shares r WHERE r.id=notifications.target_id AND r.album_id IS NOT NULL) THEN \'album-shared\' ELSE kind END kind,target_kind,target_id,created,updated,read_at,item_count,photo_count,video_count,revision,access_permission FROM notifications WHERE recipient=? AND created>=?'+where+' ORDER BY '+(legacy?'id DESC':'COALESCE(updated,created) DESC,id DESC')+' LIMIT ?',[actor.id,cutoff,...args,limit+1]),items=[];
  // An album shared with an outside account is stored as a private share; it reads as an album share.
  for(const row of rows.slice(0,limit)){
    const target=row.target_id?await resolve(row.target_kind,row.target_id):null;
    const named=!target?.people||row.actor===target.people.owner||(row.kind==='contribution'&&target.people.contributors);
    const person=target&&row.actor&&named?await db.get('SELECT display_name FROM users WHERE id=? AND disabled=0',[row.actor]):null;
    const name=person?.display_name||null,action=row.kind==='contribution'?contribution(row):messages[row.kind]||'Activity update';
    const hasActor=['contribution','reaction','private-share','album-access','album-shared','share-access','access-request'].includes(row.kind);
    const permission=['album-access','album-shared','share-access'].includes(row.kind)?({VIEW:'Access granted: view only.',CONTRIBUTE:'Access granted: view and add files.',MANAGE:'Access granted: view, add and manage files.'} as Record<string,string>)[row.access_permission]:null;
    items.push({id:row.id,kind:row.kind,target:row.target_kind==='album'?'album':row.kind==='contribution'?'folder':undefined,count:row.item_count,media:row.photo_count===row.item_count?'photos':row.video_count===row.item_count?'videos':'items',revision:row.revision,actorName:name,message:(hasActor?(name||'Someone')+' '+action:action)+(permission?'. '+permission:''),created:row.updated??row.created,read:row.read_at!==null,title:target?.title||'This content is no longer available to you',path:target?.path||null});
  }
  return{notifications:items,unread:await unread(),nextCursor:rows.length>limit?(legacy?String(rows[limit-1].id):(rows[limit-1].updated??rows[limit-1].created)+':'+rows[limit-1].id):null,retentionDays:90};
}
