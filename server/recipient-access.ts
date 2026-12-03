export const RECIPIENT_ACCESS_HOURS=[1,24,168,720] as const;

// Parameters: file ID, owner ID, owner ID, owner ID, current time.
export const inheritedFileSharesSQL=`WITH RECURSIVE ancestors(id,parent,connector_id,depth) AS (
 SELECT id,parent,connector_id,0 FROM entries WHERE id=? AND owner=? AND kind='file' AND deleted_at IS NULL
 UNION ALL SELECT e.id,e.parent,e.connector_id,a.depth+1 FROM entries e JOIN ancestors a ON e.id=a.parent
 WHERE e.owner=? AND e.connector_id IS a.connector_id AND e.deleted_at IS NULL AND a.depth<128
)
SELECT r.id share_id,r.recipient,r.permission,r.allow_download,r.expires_at,
 e.id folder_id,e.name folder_name,a.depth,u.display_name,u.username,u.avatar_version
FROM ancestors a JOIN entries e ON e.id=a.id AND e.kind='folder'
JOIN recipient_shares r ON r.entry_id=e.id AND r.owner=? AND (r.expires_at IS NULL OR r.expires_at>?)
JOIN users u ON u.id=r.recipient AND u.disabled=0`;

export function recipientExpiry(hours:unknown,started=Date.now(),allowUntilRevoked=true){
  const value=Number(hours);
  if(allowUntilRevoked&&value===0)return null;
  if(!RECIPIENT_ACCESS_HOURS.includes(value as (typeof RECIPIENT_ACCESS_HOURS)[number]))throw Object.assign(new Error('Choose access for 1 hour, 1 day, 7 days, or 30 days.'),{status:400});
  return started+value*60*60*1000;
}
