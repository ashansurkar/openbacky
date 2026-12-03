export function albumAvatarInitials(name:string|null|undefined,email:string){
 const parts=(name||'').trim().split(/\s+/).filter(Boolean);
 if(parts.length>1)return (parts[0][0]+parts.at(-1)![0]).toUpperCase();
 return [...(parts[0]||email.split('@')[0]||'?')].slice(0,2).join('').toUpperCase();
}

export const albumAvatarAccessSQL=`SELECT 1 FROM albums a WHERE a.archived=0
 AND (a.owner=? OR EXISTS(SELECT 1 FROM album_grants g WHERE g.album_id=a.id AND g.user_id=?)
  OR EXISTS(SELECT 1 FROM recipient_shares r WHERE r.album_id=a.id AND r.owner=a.owner AND r.recipient=? AND (r.expires_at IS NULL OR r.expires_at>?)))
 AND (a.owner=? OR EXISTS(SELECT 1 FROM album_grants g WHERE g.album_id=a.id AND g.user_id=? AND g.permission IN ('CONTRIBUTE','MANAGE'))
  OR EXISTS(SELECT 1 FROM recipient_shares r WHERE r.album_id=a.id AND r.owner=a.owner AND r.recipient=? AND r.permission IN ('CONTRIBUTE','MANAGE') AND (r.expires_at IS NULL OR r.expires_at>?))) LIMIT 1`;
