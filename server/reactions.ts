const legacy:Record<string,string>={love:'❤️',like:'👍',celebrate:'🎉'};
/** The final write rechecks grants; a revoked request cannot commit after an await. */
export const reactionAccessSQL=`SELECT 1 FROM albums a JOIN users owner ON owner.id=a.owner AND owner.disabled=0 JOIN users actor ON actor.id=? AND actor.disabled=0 WHERE a.id=? AND (a.owner=actor.id OR EXISTS(SELECT 1 FROM album_grants g WHERE g.album_id=a.id AND g.user_id=actor.id AND g.permission IN ('CONTRIBUTE','MANAGE'))) AND (?='' OR EXISTS(SELECT 1 FROM album_items i JOIN entries e ON e.id=i.entry_id JOIN users u ON u.id=e.owner AND u.disabled=0 WHERE i.album_id=a.id AND i.entry_id=? AND e.deleted_at IS NULL))`;
export const reactionSummarySQL=`SELECT r.reaction,COUNT(*) count,MAX(CASE WHEN r.user_id=? THEN 1 ELSE 0 END) mine FROM album_reactions r JOIN users u ON u.id=r.user_id AND u.disabled=0 JOIN albums a ON a.id=r.album_id WHERE r.album_id=? AND r.target=? AND (r.user_id=a.owner OR EXISTS(SELECT 1 FROM album_grants g WHERE g.album_id=a.id AND g.user_id=r.user_id) OR EXISTS(SELECT 1 FROM recipient_shares s WHERE s.album_id=a.id AND s.recipient=r.user_id AND (s.expires_at IS NULL OR s.expires_at>CAST(unixepoch('subsec')*1000 AS INTEGER)))) GROUP BY r.reaction`;
export function reactionValue(input:unknown){
  const value=typeof input==='string'?(legacy[input]||input.trim()):'';
  const segments=value?[...new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(value)]:[];
  const emoji=/[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u.test(value);
  if(segments.length!==1||!emoji||new TextEncoder().encode(value).length>64)throw Object.assign(Error('Choose one emoji reaction.'),{status:400});
  return value;
}
