// Only metadata about the owner's own, new Library files. No shared/album sessions,
// storage keys, upload parts or content URLs are part of this projection.
export function pendingLibrarySQL(table:'uploads'|'upload_sessions'){
  return `SELECT id,name,parent,connector_id,size,mime,created FROM ${table}
    WHERE owner=? AND contributor IS NULL AND album_id IS NULL AND album_share_id IS NULL
    AND folder_share_id IS NULL AND replaces_id IS NULL AND status='pending' AND expires>?
    ORDER BY created DESC,id DESC LIMIT 100`;
}
// Upload reservations expire; use the session index instead of sorting the owner's whole Library on each poll.
export function latestLibraryUploadSQL(table:'uploads'|'upload_sessions'){
  return `SELECT id FROM ${table} WHERE album_id IS NULL AND contributor IS NULL AND status='complete'
    AND expires>? AND owner=? AND folder_share_id IS NULL AND album_share_id IS NULL ORDER BY expires DESC,id DESC LIMIT 1`;
}
