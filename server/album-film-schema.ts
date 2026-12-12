export const albumFilmSchema=`
CREATE TABLE album_films(
  id TEXT PRIMARY KEY, album_id TEXT NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
  owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, automatic INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL, request_key TEXT, selection TEXT NOT NULL DEFAULT '[]', seconds INTEGER NOT NULL DEFAULT 2,
  revision INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'pending',
  due INTEGER NOT NULL DEFAULT 0, dispatched INTEGER NOT NULL DEFAULT 0, lease TEXT, attempts INTEGER NOT NULL DEFAULT 0,
  asset TEXT, manifest TEXT, created INTEGER NOT NULL
);
CREATE UNIQUE INDEX album_film_automatic ON album_films(album_id) WHERE automatic=1;
CREATE UNIQUE INDEX album_film_request ON album_films(album_id,request_key) WHERE request_key IS NOT NULL;
CREATE INDEX album_film_jobs ON album_films(status,due);
CREATE INDEX album_film_published_asset ON album_films(asset) WHERE asset IS NOT NULL;
CREATE INDEX album_film_active_lease ON album_films(lease) WHERE lease IS NOT NULL;
CREATE INDEX album_film_owner ON album_films(owner,album_id);
CREATE TABLE album_film_assets(id TEXT PRIMARY KEY, owner TEXT NOT NULL, size INTEGER NOT NULL, created INTEGER NOT NULL);
CREATE INDEX album_film_asset_created ON album_film_assets(created);
CREATE INDEX album_film_asset_budget ON album_film_assets(owner);
CREATE INDEX album_film_membership ON album_items(entry_id,album_id);
CREATE TRIGGER film_star_insert AFTER INSERT ON entry_favourites BEGIN
INSERT INTO album_films(id,album_id,owner,automatic,title,created,due)
 SELECT a.id,a.id,a.owner,1,'Favourites highlight',(CAST(strftime('%s','now') AS INTEGER)*1000),(CAST(strftime('%s','now') AS INTEGER)*1000)+10000 FROM albums a
 WHERE a.archived=0 AND (a.owner=NEW.user_id AND EXISTS(SELECT 1 FROM album_items i JOIN entries e ON e.id=i.entry_id WHERE i.album_id=a.id AND i.entry_id=NEW.entry_id AND e.owner=a.owner AND e.mime IN ('image/jpeg','image/png','image/webp')))
 ON CONFLICT(id) DO UPDATE SET revision=revision+1,status='pending',attempts=0,lease=NULL,dispatched=0,due=excluded.due;
END;
CREATE TRIGGER film_star_delete AFTER DELETE ON entry_favourites BEGIN
INSERT INTO album_films(id,album_id,owner,automatic,title,created,due)
 SELECT a.id,a.id,a.owner,1,'Favourites highlight',(CAST(strftime('%s','now') AS INTEGER)*1000),(CAST(strftime('%s','now') AS INTEGER)*1000)+10000 FROM albums a
 WHERE a.archived=0 AND (a.owner=OLD.user_id AND EXISTS(SELECT 1 FROM album_items i JOIN entries e ON e.id=i.entry_id WHERE i.album_id=a.id AND i.entry_id=OLD.entry_id AND e.owner=a.owner AND e.mime IN ('image/jpeg','image/png','image/webp')))
 ON CONFLICT(id) DO UPDATE SET revision=revision+1,status='pending',attempts=0,lease=NULL,dispatched=0,due=excluded.due;
END;
CREATE TRIGGER film_member_insert AFTER INSERT ON album_items BEGIN
INSERT INTO album_films(id,album_id,owner,automatic,title,created,due)
 SELECT a.id,a.id,a.owner,1,'Favourites highlight',(CAST(strftime('%s','now') AS INTEGER)*1000),(CAST(strftime('%s','now') AS INTEGER)*1000)+10000 FROM albums a
 WHERE a.archived=0 AND (a.id=NEW.album_id AND EXISTS(SELECT 1 FROM entry_favourites f WHERE f.entry_id=NEW.entry_id AND f.user_id=a.owner))
 ON CONFLICT(id) DO UPDATE SET revision=revision+1,status='pending',attempts=0,lease=NULL,dispatched=0,due=excluded.due;
END;
CREATE TRIGGER film_member_delete AFTER DELETE ON album_items BEGIN
INSERT INTO album_films(id,album_id,owner,automatic,title,created,due)
 SELECT a.id,a.id,a.owner,1,'Favourites highlight',(CAST(strftime('%s','now') AS INTEGER)*1000),(CAST(strftime('%s','now') AS INTEGER)*1000)+10000 FROM albums a
 WHERE a.archived=0 AND (a.id=OLD.album_id AND EXISTS(SELECT 1 FROM entry_favourites f WHERE f.entry_id=OLD.entry_id AND f.user_id=a.owner))
 ON CONFLICT(id) DO UPDATE SET revision=revision+1,status='pending',attempts=0,lease=NULL,dispatched=0,due=excluded.due;
END;
CREATE TRIGGER film_member_update AFTER UPDATE OF position ON album_items BEGIN
INSERT INTO album_films(id,album_id,owner,automatic,title,created,due)
 SELECT a.id,a.id,a.owner,1,'Favourites highlight',(CAST(strftime('%s','now') AS INTEGER)*1000),(CAST(strftime('%s','now') AS INTEGER)*1000)+10000 FROM albums a
 WHERE a.archived=0 AND (a.id=NEW.album_id AND EXISTS(SELECT 1 FROM entry_favourites f WHERE f.entry_id=NEW.entry_id AND f.user_id=a.owner))
 ON CONFLICT(id) DO UPDATE SET revision=revision+1,status='pending',attempts=0,lease=NULL,dispatched=0,due=excluded.due;
END;
CREATE TRIGGER film_source_changed AFTER UPDATE OF deleted_at,modified,size,version_id,connector_id,mime ON entries
WHEN OLD.deleted_at IS NOT NEW.deleted_at OR OLD.modified IS NOT NEW.modified OR OLD.size IS NOT NEW.size OR OLD.version_id IS NOT NEW.version_id OR OLD.connector_id IS NOT NEW.connector_id OR OLD.mime IS NOT NEW.mime BEGIN
INSERT INTO album_films(id,album_id,owner,automatic,title,created,due)
 SELECT a.id,a.id,a.owner,1,'Favourites highlight',(CAST(strftime('%s','now') AS INTEGER)*1000),(CAST(strftime('%s','now') AS INTEGER)*1000)+10000 FROM albums a
 WHERE a.archived=0 AND (a.owner=NEW.owner AND EXISTS(SELECT 1 FROM album_items i JOIN entry_favourites f ON f.entry_id=i.entry_id WHERE i.album_id=a.id AND i.entry_id=NEW.id AND f.user_id=a.owner))
 ON CONFLICT(id) DO UPDATE SET revision=revision+1,status='pending',attempts=0,lease=NULL,dispatched=0,due=excluded.due;
END;
CREATE TRIGGER film_album_restored AFTER UPDATE OF archived ON albums WHEN NEW.archived=0 BEGIN
INSERT INTO album_films(id,album_id,owner,automatic,title,created,due)
 SELECT a.id,a.id,a.owner,1,'Favourites highlight',(CAST(strftime('%s','now') AS INTEGER)*1000),(CAST(strftime('%s','now') AS INTEGER)*1000)+10000 FROM albums a
 WHERE a.archived=0 AND (a.id=NEW.id AND EXISTS(SELECT 1 FROM entry_favourites f JOIN album_items i ON i.entry_id=f.entry_id WHERE f.user_id=a.owner AND i.album_id=a.id))
 ON CONFLICT(id) DO UPDATE SET revision=revision+1,status='pending',attempts=0,lease=NULL,dispatched=0,due=excluded.due;
END;
INSERT INTO album_films(id,album_id,owner,automatic,title,created,due)
 SELECT a.id,a.id,a.owner,1,'Favourites highlight',(CAST(strftime('%s','now') AS INTEGER)*1000),(CAST(strftime('%s','now') AS INTEGER)*1000)+10000 FROM albums a
 WHERE a.archived=0 AND (EXISTS(SELECT 1 FROM album_items i JOIN entry_favourites f ON f.entry_id=i.entry_id JOIN entries e ON e.id=i.entry_id WHERE i.album_id=a.id AND f.user_id=a.owner AND e.owner=a.owner AND e.deleted_at IS NULL AND e.mime IN ('image/jpeg','image/png','image/webp')))
 ON CONFLICT(id) DO UPDATE SET revision=revision+1,status='pending',attempts=0,lease=NULL,dispatched=0,due=excluded.due;
`;
