export function folderSchema(uploadTable:string){return `
ALTER TABLE recipient_shares ADD COLUMN permission TEXT NOT NULL DEFAULT 'VIEW' CHECK(permission IN ('VIEW','CONTRIBUTE','MANAGE'));
ALTER TABLE ${uploadTable} ADD COLUMN folder_share_id TEXT;
ALTER TABLE ${uploadTable} ADD COLUMN contribution_root TEXT;
ALTER TABLE entries ADD COLUMN contributed_by TEXT REFERENCES users(id);
ALTER TABLE entries ADD COLUMN contribution_root TEXT;
CREATE TRIGGER folder_share_upload_revoke AFTER DELETE ON recipient_shares BEGIN UPDATE ${uploadTable} SET expires=0 WHERE folder_share_id=OLD.id AND status!='complete'; END;
CREATE TRIGGER folder_share_upload_downgrade AFTER UPDATE OF permission ON recipient_shares WHEN NEW.permission='VIEW' BEGIN UPDATE ${uploadTable} SET expires=0 WHERE folder_share_id=OLD.id AND status!='complete'; END;
CREATE TRIGGER folder_upload_commit BEFORE UPDATE OF status ON ${uploadTable} WHEN NEW.status='complete' AND NEW.folder_share_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM recipient_shares r JOIN users u ON u.id=r.recipient AND u.disabled=0 JOIN users o ON o.id=r.owner AND o.disabled=0 JOIN entries e ON e.id=r.entry_id AND e.deleted_at IS NULL AND e.kind='folder' WHERE r.id=NEW.folder_share_id AND r.recipient=NEW.contributor AND r.owner=NEW.owner AND r.entry_id=NEW.contribution_root AND r.permission IN ('CONTRIBUTE','MANAGE') AND NEW.expires>CAST(strftime('%s','now') AS INTEGER)*1000 AND EXISTS(WITH RECURSIVE ancestors(id,parent,depth) AS (SELECT id,parent,0 FROM entries WHERE id=NEW.parent AND owner=NEW.owner AND connector_id IS NEW.connector_id AND deleted_at IS NULL UNION ALL SELECT p.id,p.parent,a.depth+1 FROM entries p JOIN ancestors a ON p.id=a.parent WHERE p.owner=NEW.owner AND p.connector_id IS NEW.connector_id AND p.deleted_at IS NULL AND a.depth<128) SELECT 1 FROM ancestors WHERE id=r.entry_id)) BEGIN SELECT RAISE(ABORT,'Folder contribution access was revoked'); END;
CREATE TRIGGER notify_folder_upload AFTER INSERT ON entries WHEN NEW.contribution_root IS NOT NULL AND NEW.contributed_by IS NOT NULL BEGIN
 INSERT INTO notifications(recipient,actor,kind,target_kind,target_id,created) SELECT NEW.owner,NEW.contributed_by,'contribution','folder',NEW.contribution_root,NEW.created WHERE NEW.owner!=NEW.contributed_by;
 INSERT INTO notifications(recipient,actor,kind,target_kind,target_id,created) SELECT r.recipient,NEW.contributed_by,'contribution','recipient-share',r.id,NEW.created FROM recipient_shares r JOIN users u ON u.id=r.recipient AND u.disabled=0 WHERE r.entry_id=NEW.contribution_root AND r.owner=NEW.owner AND r.recipient!=NEW.contributed_by;
END;
CREATE TRIGGER notify_folder_role AFTER UPDATE OF permission ON recipient_shares WHEN OLD.permission!=NEW.permission BEGIN INSERT INTO notifications(recipient,actor,kind,target_kind,target_id,created) VALUES(NEW.recipient,NEW.owner,'private-share','recipient-share',NEW.id,CAST(unixepoch('subsec')*1000 AS INTEGER)); END;
`}
