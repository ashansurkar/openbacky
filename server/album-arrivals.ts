// Whether more files are still on their way into an album, so a shared link's page can say so and refresh.
// Incomplete uploads stay invisible; this only reveals that something is arriving, never what.

/** An upload started this recently and not yet complete counts as arriving. Abandoned sessions stop counting. */
export const ARRIVING_UPLOAD_MS=6*60*60*1000;
/** The gap between one finished file and the phone starting the next. */
export const ARRIVING_GAP_MS=2*60*1000;
/** A new, empty hidden collection (Send as link) before its first upload starts. */
export const ARRIVING_NEW_COLLECTION_MS=10*60*1000;

/**
 * One row with `arriving` 0 or 1. Bind: ?1 album id, ?2 now, ?3 album hidden (0/1), ?4 album created.
 * `uploads` is the hosted upload table and `upload_sessions` the self-hosted one; both have the same columns here.
 */
export function albumArrivingSQL(table:'uploads'|'upload_sessions'){
  return `SELECT (EXISTS(SELECT 1 FROM ${table} WHERE album_id=?1 AND status!='complete' AND expires>?2 AND created>?2-${ARRIVING_UPLOAD_MS})
    OR EXISTS(SELECT 1 FROM album_items WHERE album_id=?1 AND created>?2-${ARRIVING_GAP_MS})
    OR (?3=1 AND ?4>?2-${ARRIVING_NEW_COLLECTION_MS} AND NOT EXISTS(SELECT 1 FROM album_items WHERE album_id=?1))) AS arriving`;
}
