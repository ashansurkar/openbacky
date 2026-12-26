/** Discovery only: recipient cards open the existing received-share routes. */
export const receivedAlbumAccessSQL="EXISTS(SELECT 1 FROM recipient_shares r JOIN users o ON o.id=r.owner AND o.disabled=0 WHERE r.album_id=albums.id AND r.owner=albums.owner AND r.recipient=? AND (r.expires_at IS NULL OR r.expires_at>?))";
export function receivedAlbumCard(album:any,share:{id:string;permission?:string},person:{display_name:string|null;username:string|null}){
 const {id,owner,title,created,updated,archived,item_count,cover_entry_id,cover_kind,cover_focal_x,cover_focal_y,cover_focal_manual}=album;
 return{id,owner,title,created,updated,archived,item_count,cover_entry_id,cover_kind,cover_focal_x,cover_focal_y,cover_focal_manual,received_share_id:share.id,received_permission:share.permission,shared_by:person.display_name||(person.username?'@'+person.username:'openBacky member')};
}
/** Outside recipients learn who added or reacted only with Contribute or Manage on a visible album; View keeps people private. */
export const receivedAlbumIdentities=(permission:unknown,hidden:unknown)=>['CONTRIBUTE','MANAGE'].includes(String(permission))&&!hidden;
/** An outside account's current share of an album: Inbox album items open through it. Bind: album id, viewer id, now. */
export const receivedAlbumShareSQL="SELECT r.id,r.permission,a.title,a.owner,a.hidden FROM recipient_shares r JOIN albums a ON a.id=r.album_id AND a.owner=r.owner JOIN users o ON o.id=r.owner AND o.disabled=0 WHERE r.album_id=? AND r.recipient=? AND (r.expires_at IS NULL OR r.expires_at>?) ORDER BY r.series_source IS NOT NULL LIMIT 1";
/** An Inbox album target reached through that share. The album owner is always named (the card shows them). */
export function receivedAlbumTarget(share:{id:string;permission:string;title:string;owner:string;hidden:unknown}){
 return{title:share.title,path:'/received/'+share.id,people:{owner:share.owner,contributors:receivedAlbumIdentities(share.permission,share.hidden)}};
}
