/** Discovery only: recipient cards open the existing received-share routes. */
export const receivedAlbumAccessSQL="EXISTS(SELECT 1 FROM recipient_shares r JOIN users o ON o.id=r.owner AND o.disabled=0 WHERE r.album_id=albums.id AND r.owner=albums.owner AND r.recipient=? AND (r.expires_at IS NULL OR r.expires_at>?))";
export function receivedAlbumCard(album:any,share:{id:string;permission?:string},person:{display_name:string|null;username:string|null}){
 const {id,owner,title,created,updated,archived,item_count,cover_entry_id,cover_kind,cover_focal_x,cover_focal_y,cover_focal_manual}=album;
 return{id,owner,title,created,updated,archived,item_count,cover_entry_id,cover_kind,cover_focal_x,cover_focal_y,cover_focal_manual,received_share_id:share.id,received_permission:share.permission,shared_by:person.display_name||(person.username?'@'+person.username:'openBacky member')};
}
