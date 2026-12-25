// Batch IDs identify one user selection, never grant access to its album or sender.
export function notificationBatch(value:unknown){
  if(value===undefined||value===null)return null;
  if(typeof value!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value))throw Object.assign(Error('A valid notification batch ID is required.'),{status:400});
  return value;
}
export const notificationGroupColumns=`
ALTER TABLE notifications ADD COLUMN batch_key TEXT;
ALTER TABLE notifications ADD COLUMN item_count INTEGER NOT NULL DEFAULT 1;
ALTER TABLE notifications ADD COLUMN photo_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE notifications ADD COLUMN video_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE notifications ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;
ALTER TABLE notifications ADD COLUMN updated INTEGER;
UPDATE notifications SET updated=created;
CREATE INDEX notifications_batch ON notifications(recipient,actor,target_id,batch_key,created);
CREATE INDEX notifications_feed ON notifications(recipient,COALESCE(updated,created) DESC,id DESC);
ALTER TABLE album_items ADD COLUMN notification_batch TEXT;
`;
export const notificationGroupRetention=`
DROP TRIGGER IF EXISTS notifications_retention;
CREATE TRIGGER notifications_retention AFTER INSERT ON notifications BEGIN
  DELETE FROM notifications WHERE recipient=NEW.recipient AND
    (COALESCE(updated,created)<COALESCE(NEW.updated,NEW.created)-7776000000 OR id IN
      (SELECT id FROM notifications WHERE recipient=NEW.recipient ORDER BY COALESCE(updated,created) DESC,id DESC LIMIT -1 OFFSET 500));
END;
`;
// Explicit batches survive slow uploads/restarts. Older clients coalesce a two-minute burst.
export const notificationGroupTrigger=`
DROP TRIGGER IF EXISTS notify_album_item;
CREATE TRIGGER notify_album_item AFTER INSERT ON album_items BEGIN
  UPDATE notifications SET item_count=item_count+1,
    photo_count=photo_count+(SELECT CASE WHEN mime LIKE 'image/%' THEN 1 ELSE 0 END FROM entries WHERE id=NEW.entry_id),
    video_count=video_count+(SELECT CASE WHEN mime LIKE 'video/%' THEN 1 ELSE 0 END FROM entries WHERE id=NEW.entry_id),
    updated=NEW.created,revision=revision+1,read_at=NULL
  WHERE id IN (SELECT MAX(n.id) FROM notifications n JOIN users u ON u.id=n.recipient AND u.disabled=0
    WHERE n.actor=NEW.contributor AND n.kind='contribution' AND n.target_kind='album' AND n.target_id=NEW.album_id AND n.recipient!=NEW.contributor
    AND n.created>=NEW.created-604800000
    AND ((NEW.notification_batch IS NOT NULL AND n.batch_key=NEW.notification_batch) OR (NEW.notification_batch IS NULL AND n.batch_key IS NULL AND n.updated>=NEW.created-120000))
    AND (u.id IN (SELECT owner FROM albums WHERE id=NEW.album_id) OR u.id IN (SELECT user_id FROM album_grants WHERE album_id=NEW.album_id)) GROUP BY n.recipient);
  INSERT INTO notifications(recipient,actor,kind,target_kind,target_id,created,updated,batch_key,photo_count,video_count)
  SELECT u.id,NEW.contributor,'contribution','album',NEW.album_id,NEW.created,NEW.created,NEW.notification_batch,
    CASE WHEN e.mime LIKE 'image/%' THEN 1 ELSE 0 END,CASE WHEN e.mime LIKE 'video/%' THEN 1 ELSE 0 END
  FROM users u JOIN entries e ON e.id=NEW.entry_id WHERE u.disabled=0 AND u.id!=NEW.contributor
    AND (u.id IN (SELECT owner FROM albums WHERE id=NEW.album_id) OR u.id IN (SELECT user_id FROM album_grants WHERE album_id=NEW.album_id))
    AND NOT EXISTS(SELECT 1 FROM notifications n WHERE n.recipient=u.id AND n.actor=NEW.contributor AND n.kind='contribution' AND n.target_kind='album' AND n.target_id=NEW.album_id
      AND n.created>=NEW.created-604800000 AND ((NEW.notification_batch IS NOT NULL AND n.batch_key=NEW.notification_batch) OR (NEW.notification_batch IS NULL AND n.batch_key IS NULL AND n.updated>=NEW.created-120000)));
END;
`;
export function notificationGroupPush(table:string,column:string,registrations:string){return `
ALTER TABLE ${table} ADD COLUMN delivered INTEGER NOT NULL DEFAULT 0;
CREATE INDEX ${table}_delivery_due ON ${table}(delivered,next_attempt,lease_until);
CREATE TRIGGER ${table}_group_update AFTER UPDATE OF revision ON notifications WHEN NEW.kind='contribution' BEGIN
  INSERT OR IGNORE INTO ${table}(notification_id,${column},created,next_attempt) ${registrations};
  UPDATE ${table} SET next_attempt=MAX(next_attempt,NEW.updated+60000),created=NEW.updated WHERE notification_id=NEW.id AND delivered=0;
END;
CREATE TRIGGER ${table}_group_delay AFTER INSERT ON ${table} WHEN (SELECT kind FROM notifications WHERE id=NEW.notification_id)='contribution' BEGIN
  UPDATE ${table} SET next_attempt=MAX(next_attempt,NEW.created+60000) WHERE notification_id=NEW.notification_id AND ${column}=NEW.${column};
END;
`;}
export const browserGroupPush=notificationGroupPush('push_jobs','subscription_id','SELECT NEW.id,id,NEW.updated,NEW.updated+60000 FROM push_subscriptions WHERE owner=NEW.recipient');
export const nativeGroupPush=notificationGroupPush('device_push_jobs','device_session_id',`SELECT NEW.id,r.device_session_id,NEW.updated,NEW.updated+60000 FROM device_push_registrations r JOIN device_sessions d ON d.id=r.device_session_id AND d.revoked_at IS NULL AND d.owner=NEW.recipient WHERE r.owner=NEW.recipient`);
// An album's updated time follows its newest item, whichever path adds it (Add to album, upload, backup, guests).
export const albumActivityTrigger=`
DROP TRIGGER IF EXISTS album_items_touch_album;
CREATE TRIGGER album_items_touch_album AFTER INSERT ON album_items BEGIN
  UPDATE albums SET updated=NEW.created WHERE id=NEW.album_id AND COALESCE(updated,created,0)<NEW.created;
END;
`;
export const albumActivityBackfill=`
UPDATE albums SET updated=(SELECT MAX(created) FROM album_items WHERE album_id=albums.id)
  WHERE COALESCE(updated,created,0)<(SELECT MAX(created) FROM album_items WHERE album_id=albums.id);
`;
// Outside accounts reach an album through a current recipient share, not album_grants, so notify_album_item skips
// them. Their rows keep the album target and batch the same way; the Inbox opens them through the share.
const albumRecipient=(person:string)=>`${person} IN (SELECT r.recipient FROM recipient_shares r JOIN albums a ON a.id=r.album_id AND a.owner=r.owner
      WHERE r.album_id=NEW.album_id AND (r.expires_at IS NULL OR r.expires_at>NEW.created))
    AND ${person} NOT IN (SELECT owner FROM albums WHERE id=NEW.album_id) AND ${person} NOT IN (SELECT user_id FROM album_grants WHERE album_id=NEW.album_id)`;
export const albumRecipientTrigger=`
DROP TRIGGER IF EXISTS notify_album_item_recipients;
CREATE TRIGGER notify_album_item_recipients AFTER INSERT ON album_items BEGIN
  UPDATE notifications SET item_count=item_count+1,
    photo_count=photo_count+(SELECT CASE WHEN mime LIKE 'image/%' THEN 1 ELSE 0 END FROM entries WHERE id=NEW.entry_id),
    video_count=video_count+(SELECT CASE WHEN mime LIKE 'video/%' THEN 1 ELSE 0 END FROM entries WHERE id=NEW.entry_id),
    updated=NEW.created,revision=revision+1,read_at=NULL
  WHERE id IN (SELECT MAX(n.id) FROM notifications n JOIN users u ON u.id=n.recipient AND u.disabled=0
    WHERE n.actor=NEW.contributor AND n.kind='contribution' AND n.target_kind='album' AND n.target_id=NEW.album_id AND n.recipient!=NEW.contributor
    AND n.created>=NEW.created-604800000
    AND ((NEW.notification_batch IS NOT NULL AND n.batch_key=NEW.notification_batch) OR (NEW.notification_batch IS NULL AND n.batch_key IS NULL AND n.updated>=NEW.created-120000))
    AND ${albumRecipient('u.id')} GROUP BY n.recipient);
  INSERT INTO notifications(recipient,actor,kind,target_kind,target_id,created,updated,batch_key,photo_count,video_count)
  SELECT u.id,NEW.contributor,'contribution','album',NEW.album_id,NEW.created,NEW.created,NEW.notification_batch,
    CASE WHEN e.mime LIKE 'image/%' THEN 1 ELSE 0 END,CASE WHEN e.mime LIKE 'video/%' THEN 1 ELSE 0 END
  FROM users u JOIN entries e ON e.id=NEW.entry_id WHERE u.disabled=0 AND u.id!=NEW.contributor
    AND ${albumRecipient('u.id')}
    AND NOT EXISTS(SELECT 1 FROM notifications n WHERE n.recipient=u.id AND n.actor=NEW.contributor AND n.kind='contribution' AND n.target_kind='album' AND n.target_id=NEW.album_id
      AND n.created>=NEW.created-604800000 AND ((NEW.notification_batch IS NOT NULL AND n.batch_key=NEW.notification_batch) OR (NEW.notification_batch IS NULL AND n.batch_key IS NULL AND n.updated>=NEW.created-120000)));
END;
`;
