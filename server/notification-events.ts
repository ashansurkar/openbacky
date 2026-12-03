// Snapshot the event's permission; later changes must not rewrite notification history.
export const notificationPermissionColumn='ALTER TABLE notifications ADD COLUMN access_permission TEXT';
export const albumSharedTrigger=`DROP TRIGGER IF EXISTS notify_album_grant;
CREATE TRIGGER notify_album_grant AFTER INSERT ON album_grants BEGIN
 INSERT INTO notifications(recipient,actor,kind,target_kind,target_id,created,access_permission)
 SELECT NEW.user_id,a.owner,'album-shared','album',a.id,CAST(unixepoch('subsec')*1000 AS INTEGER),NEW.permission FROM albums a WHERE a.id=NEW.album_id;
END;`;
export const albumAccessTrigger=`DROP TRIGGER IF EXISTS notify_album_grant_update;
CREATE TRIGGER notify_album_grant_update AFTER UPDATE OF permission ON album_grants WHEN OLD.permission!=NEW.permission BEGIN
 INSERT INTO notifications(recipient,actor,kind,target_kind,target_id,created,access_permission)
 SELECT NEW.user_id,a.owner,'album-access','album',a.id,CAST(unixepoch('subsec')*1000 AS INTEGER),NEW.permission FROM albums a WHERE a.id=NEW.album_id;
END;`;
export const folderAccessTrigger=`DROP TRIGGER IF EXISTS notify_folder_role;
CREATE TRIGGER notify_folder_role AFTER UPDATE OF permission ON recipient_shares WHEN OLD.permission!=NEW.permission BEGIN
 INSERT INTO notifications(recipient,actor,kind,target_kind,target_id,created,access_permission)
 VALUES(NEW.recipient,NEW.owner,CASE WHEN NEW.album_id IS NOT NULL THEN 'album-access' ELSE 'share-access' END,'recipient-share',NEW.id,CAST(unixepoch('subsec')*1000 AS INTEGER),NEW.permission);
END;`;
