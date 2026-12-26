// Each inherited share has its own lifetime. Never replace a direct album invitation,
// even when the same account can open the album both ways.
export function albumSeriesSchema(hosted:boolean){return `
CREATE TABLE album_series(
 id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,title TEXT NOT NULL,created INTEGER NOT NULL
);
CREATE TABLE album_series_members(
 series_id TEXT NOT NULL REFERENCES album_series(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 role TEXT NOT NULL CHECK(role IN ('OWNER','VIEW','CONTRIBUTE')),
 allow_download INTEGER NOT NULL CHECK(allow_download IN (0,1)),
 created INTEGER NOT NULL,PRIMARY KEY(series_id,user_id)
);
CREATE INDEX series_by_member ON album_series_members(user_id,series_id);
CREATE TRIGGER series_owner AFTER INSERT ON album_series BEGIN
 INSERT INTO album_series_members VALUES(NEW.id,NEW.owner,'OWNER',0,NEW.created);
END;
CREATE TABLE album_series_items(
 album_id TEXT PRIMARY KEY REFERENCES albums(id) ON DELETE CASCADE,
 series_id TEXT NOT NULL,added_by TEXT NOT NULL,outing_date TEXT NOT NULL,created INTEGER NOT NULL,
 UNIQUE(series_id,album_id),
 FOREIGN KEY(series_id,added_by) REFERENCES album_series_members(series_id,user_id) ON DELETE CASCADE
);
CREATE INDEX series_chronology ON album_series_items(series_id,outing_date,created);
CREATE TRIGGER series_album_owner BEFORE INSERT ON album_series_items WHEN NOT EXISTS(
 SELECT 1 FROM albums a JOIN album_series_members m ON m.series_id=NEW.series_id AND m.user_id=a.owner
 JOIN users u ON u.id=a.owner AND u.disabled=0
 WHERE a.id=NEW.album_id AND a.owner=NEW.added_by AND a.hidden=0 AND a.archived=0 AND m.role IN ('OWNER','CONTRIBUTE')
) BEGIN SELECT RAISE(ABORT,'invalid series album'); END;

-- One edge per album and invitee. Deleting either parent removes just these
-- recipient shares and fires the normal upload revocation and notification triggers.
CREATE TABLE album_series_access(
 id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-8'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
 series_id TEXT NOT NULL,album_id TEXT NOT NULL,recipient TEXT NOT NULL,
 UNIQUE(album_id,recipient),
 FOREIGN KEY(series_id,album_id) REFERENCES album_series_items(series_id,album_id) ON DELETE CASCADE,
 FOREIGN KEY(series_id,recipient) REFERENCES album_series_members(series_id,user_id) ON DELETE CASCADE
);
CREATE INDEX series_access_member ON album_series_access(series_id,recipient);
ALTER TABLE recipient_shares ADD COLUMN series_source TEXT REFERENCES album_series_access(id) ON DELETE CASCADE;
-- An automatic grant is not a contact chosen by the album owner.
DROP TRIGGER IF EXISTS remember_recipient_contact;
CREATE TRIGGER remember_recipient_contact AFTER INSERT ON recipient_shares WHEN NEW.series_source IS NULL BEGIN
 INSERT INTO account_contacts(owner,recipient,created,last_used) VALUES(NEW.owner,NEW.recipient,NEW.created,NEW.created)
 ON CONFLICT(owner,recipient) DO UPDATE SET last_used=MAX(account_contacts.last_used,excluded.last_used);
END;
DROP INDEX IF EXISTS recipient_share_target;
CREATE UNIQUE INDEX recipient_share_target ON recipient_shares(recipient,IFNULL(entry_id,''),IFNULL(album_id,'')) WHERE series_source IS NULL;
CREATE UNIQUE INDEX inherited_album_share ON recipient_shares(series_source) WHERE series_source IS NOT NULL;
CREATE TRIGGER series_invited AFTER INSERT ON album_series_members BEGIN
 INSERT INTO album_series_access(series_id,album_id,recipient)
 SELECT series_id,album_id,NEW.user_id FROM album_series_items WHERE series_id=NEW.series_id AND added_by!=NEW.user_id;
END;
CREATE TRIGGER series_added AFTER INSERT ON album_series_items BEGIN
 INSERT INTO album_series_access(series_id,album_id,recipient)
 SELECT series_id,NEW.album_id,user_id FROM album_series_members WHERE series_id=NEW.series_id AND user_id!=NEW.added_by;
END;
CREATE TRIGGER series_share AFTER INSERT ON album_series_access BEGIN
 ${hosted?'INSERT INTO page_sequence(id) VALUES(NULL);':''}
 INSERT INTO recipient_shares(id,series_source,owner,album_id,recipient,permission,allow_download,created,page_key)
 SELECT NEW.id,NEW.id,i.added_by,NEW.album_id,NEW.recipient,CASE WHEN m.role='OWNER' THEN 'CONTRIBUTE' ELSE m.role END,
 m.allow_download,max(i.created,m.created),${hosted?'last_insert_rowid()':'max(i.created,m.created,COALESCE((SELECT MAX(page_key)+1 FROM recipient_shares WHERE recipient=m.user_id),0))'}
 FROM album_series_members m JOIN album_series_items i ON i.series_id=m.series_id
 WHERE i.album_id=NEW.album_id AND m.user_id=NEW.recipient;
END;
CREATE TRIGGER series_change AFTER UPDATE OF role,allow_download ON album_series_members BEGIN
 UPDATE recipient_shares SET permission=NEW.role,allow_download=NEW.allow_download
 WHERE series_source IN (SELECT id FROM album_series_access WHERE series_id=NEW.series_id AND recipient=NEW.user_id);
END;
CREATE TRIGGER series_disabled AFTER UPDATE OF disabled ON users WHEN NEW.disabled=1 BEGIN
 DELETE FROM album_series_members WHERE role!='OWNER' AND (user_id=NEW.id OR series_id IN (SELECT id FROM album_series WHERE owner=NEW.id));
END;
`;}
