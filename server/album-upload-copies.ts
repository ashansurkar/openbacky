import {receivedAlbumAvailableSQL} from './received-albums';

type Statement={sql:string;args:(string|number|null)[]};
export type AlbumCopyClaim={batchId:string;entryId:string;claimedAt:number};

export function wantsAlbumCopy(value:unknown,albumId:unknown,owner:string,actor:string,overwrite?:unknown){
  if(value===undefined||value===false)return false;
  if(value!==true||!albumId||owner===actor||overwrite)throw Object.assign(Error('A personal copy is available when uploading to someone else’s album.'),{status:400});
  return true;
}

export function albumCopyVisibility(row:Record<string,any>,actorId?:string){
  if(!row.personal_copy_batch)return {};
  return actorId&&actorId!==row.contributor?{canResume:false}:{alsoSaveToMyStorage:true};
}

// Queue the private copy in the same transaction as the album entry. The normal
// copy worker checks the contributor's quota separately, so the album can finish.
export function queueAlbumCopy(upload:Record<string,any>,stamp:number,hosted=false):Statement[]{
  if(!upload.personal_copy_batch)return [];
  return [
    {sql:`INSERT INTO batch_operations(id,owner,${hosted?'household_id,':''}kind,source_album_id,source_share,status,total,created,updated)
      SELECT ?,u.id,${hosted?'u.household_id,':''}'copy',?,?,'pending',1,?,? FROM users u WHERE u.id=?`,
      args:[upload.personal_copy_batch,upload.album_id,upload.album_share_id,stamp,stamp,upload.contributor]},
    {sql:`INSERT INTO batch_items(batch_id,entry_id,source_modified,status,position,updated,requested_name)
      SELECT ?,id,modified,'pending',0,?,name FROM entries WHERE id=?`,args:[upload.personal_copy_batch,stamp,upload.id]},
  ];
}

// Only this contributor's newly uploaded original is eligible. Selecting another
// album member's file, or merely referencing an existing Library file, grants no copy.
export function albumCopySource(hosted:boolean){
  return `SELECT e.* FROM batch_items item JOIN batch_operations b ON b.id=item.batch_id
    JOIN albums a ON a.id=b.source_album_id AND a.archived=0
    JOIN album_items i ON i.album_id=a.id AND i.entry_id=item.entry_id AND i.contributor=b.owner
    JOIN entries e ON e.id=i.entry_id AND e.owner=a.owner AND e.contributed_by=b.owner AND e.contribution_root IS NULL
    JOIN users u ON u.id=b.owner AND u.disabled=0 AND u.must_change_password=0
    WHERE b.id=? AND item.entry_id=? AND item.status='processing' AND item.updated=?
      AND b.kind='copy' AND b.destination_connector IS NULL AND b.destination_parent IS NULL
      AND b.cancel_requested=0 AND b.status IN ('pending','running') AND e.owner<>u.id
      AND e.kind='file' AND e.deleted_at IS NULL AND e.modified=item.source_modified AND ${receivedAlbumAvailableSQL(hosted)}
      ${hosted?'AND e.household_id=a.household_id AND u.household_id=b.household_id':''}
      AND ((b.source_share IS NULL ${hosted?'AND u.household_id=a.household_id':''} AND EXISTS(
        SELECT 1 FROM album_grants g WHERE g.album_id=a.id AND g.user_id=u.id AND g.permission IN ('CONTRIBUTE','MANAGE')
      )) OR EXISTS(SELECT 1 FROM recipient_shares r WHERE r.id=b.source_share AND r.album_id=a.id AND r.owner=a.owner
        AND r.recipient=u.id AND r.permission IN ('CONTRIBUTE','MANAGE')
        AND (r.expires_at IS NULL OR r.expires_at>CAST((julianday('now')-2440587.5)*86400000 AS INTEGER))))`;
}

// The guarded entry insert and these two updates share one transaction.
export function finishAlbumCopy(claim:AlbumCopyClaim,copyId:string):Statement[]{
  const stamp=Date.now();
  return [
    {sql:"UPDATE batch_items SET status='completed',result_entry_id=?,error=NULL,updated=? WHERE batch_id=? AND entry_id=?",
      args:[copyId,stamp,claim.batchId,claim.entryId]},
    {sql:"UPDATE batch_operations SET status='completed',completed=1,failed=0,reserved_bytes=0,updated=? WHERE id=?",args:[stamp,claim.batchId]},
  ];
}

// Select the name inside the publishing transaction. Concurrent copies and
// resumable personal uploads keep their names. A lost claim or revoked grant
// fails the non-null entry name constraint before any copy becomes visible.
export function albumCopyName(owner:string,name:string,copyId:string,claim:AlbumCopyClaim,hosted=false):Statement{
  const encoder=new TextEncoder(),dot=name.lastIndexOf('.');
  const extension=dot>0&&encoder.encode(name.slice(dot)).length<=32?name.slice(dot):'';
  const suffix=' ('+copyId.slice(0,8)+')'+extension;
  const stem=Array.from(extension?name.slice(0,dot):name);
  while(encoder.encode(stem.join('')+suffix).length>240)stem.pop();
  return {sql:`CASE WHEN NOT EXISTS(${albumCopySource(hosted)}) THEN NULL WHEN EXISTS(SELECT 1 FROM entries WHERE owner=? AND parent IS NULL AND connector_id IS NULL AND deleted_at IS NULL AND name=?
    UNION ALL SELECT 1 FROM ${hosted?'uploads':'upload_sessions'} WHERE owner=? AND parent IS NULL AND connector_id IS NULL AND status!='complete' AND expires>? AND name=?)
    THEN ? ELSE ? END`,args:[claim.batchId,claim.entryId,claim.claimedAt,owner,name,owner,Date.now(),name,stem.join('')+suffix,name]};
}

export function personalCopyFailure(error:unknown){
  const status=(error as {status?:number})?.status;
  if(status===413)return 'Your storage is full. Free up space and retry the personal copy.';
  if(status===403||(error instanceof Error&&error.message.includes('NOT NULL constraint failed: entries.name')))return 'The album upload is no longer available to copy.';
  return 'Your album upload was saved. Retry the personal copy.';
}

// Keep actionable work reachable even after a large multi-file upload.
export function listFileOperations(hosted=false){
  return `SELECT b.*,(SELECT i.requested_name FROM batch_items i WHERE b.source_album_id IS NOT NULL AND i.batch_id=b.id LIMIT 1) personal_copy_name
    FROM batch_operations b WHERE b.owner=? ${hosted?'AND b.total>0':''}
    ORDER BY b.status IN ('pending','running') DESC,b.status='completed_with_errors' DESC,b.created DESC,b.id LIMIT 10`;
}
