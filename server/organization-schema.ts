/** Ordinary indexed tables keep D1 export and SQLite recovery compatible. */
export const organizationSchema=`
CREATE TABLE tags(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,album_id TEXT REFERENCES albums(id) ON DELETE CASCADE,name TEXT NOT NULL,normalized TEXT NOT NULL,created INTEGER NOT NULL);
CREATE UNIQUE INDEX tags_scope_name ON tags(owner,IFNULL(album_id,''),normalized);
CREATE TABLE entry_tags(tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,added_by TEXT NOT NULL REFERENCES users(id),created INTEGER NOT NULL,PRIMARY KEY(tag_id,entry_id));
CREATE INDEX entry_tags_entry ON entry_tags(entry_id,tag_id);
CREATE TABLE search_documents(kind TEXT NOT NULL CHECK(kind IN ('entry','album','tag')),resource_id TEXT NOT NULL,text TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 1,PRIMARY KEY(kind,resource_id));
CREATE TABLE search_terms(kind TEXT NOT NULL,resource_id TEXT NOT NULL,term TEXT NOT NULL,PRIMARY KEY(term,kind,resource_id),FOREIGN KEY(kind,resource_id) REFERENCES search_documents(kind,resource_id) ON DELETE CASCADE);
CREATE INDEX search_terms_document ON search_terms(kind,resource_id);
CREATE TRIGGER search_document_insert AFTER INSERT ON search_documents BEGIN
 INSERT OR IGNORE INTO search_terms(kind,resource_id,term) WITH RECURSIVE positions(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM positions WHERE n<MIN(length(NEW.text),4096)) SELECT NEW.kind,NEW.resource_id,substr(NEW.text,n,3) FROM positions WHERE length(substr(NEW.text,n,3))=3;
END;
CREATE TRIGGER tags_search_insert AFTER INSERT ON tags BEGIN INSERT INTO search_documents(kind,resource_id,text) VALUES('tag',NEW.id,lower(NEW.name)); END;
CREATE TRIGGER tags_search_update AFTER UPDATE OF name ON tags BEGIN DELETE FROM search_documents WHERE kind='tag' AND resource_id=OLD.id; INSERT INTO search_documents(kind,resource_id,text) VALUES('tag',NEW.id,lower(NEW.name)); END;
CREATE TRIGGER tags_search_delete AFTER DELETE ON tags BEGIN DELETE FROM search_documents WHERE kind='tag' AND resource_id=OLD.id; END;
`;
export const organizationSourceTriggers=`
CREATE TRIGGER entries_search_insert AFTER INSERT ON entries WHEN NEW.deleted_at IS NULL BEGIN INSERT INTO search_documents(kind,resource_id,text) VALUES('entry',NEW.id,lower(NEW.name||' '||IFNULL(NEW.codec,'')||' '||IFNULL(NEW.container,''))); END;
CREATE TRIGGER entries_search_update AFTER UPDATE OF name,codec,container,deleted_at ON entries BEGIN DELETE FROM search_documents WHERE kind='entry' AND resource_id=OLD.id; INSERT INTO search_documents(kind,resource_id,text) SELECT 'entry',NEW.id,lower(NEW.name||' '||IFNULL(NEW.codec,'')||' '||IFNULL(NEW.container,'')) WHERE NEW.deleted_at IS NULL; END;
CREATE TRIGGER entries_search_delete AFTER DELETE ON entries BEGIN DELETE FROM search_documents WHERE kind='entry' AND resource_id=OLD.id; END;
CREATE TRIGGER albums_search_insert AFTER INSERT ON albums BEGIN INSERT INTO search_documents(kind,resource_id,text) VALUES('album',NEW.id,lower(NEW.title)); END;
CREATE TRIGGER albums_search_update AFTER UPDATE OF title ON albums BEGIN DELETE FROM search_documents WHERE kind='album' AND resource_id=OLD.id; INSERT INTO search_documents(kind,resource_id,text) VALUES('album',NEW.id,lower(NEW.title)); END;
CREATE TRIGGER albums_search_delete AFTER DELETE ON albums BEGIN DELETE FROM search_documents WHERE kind='album' AND resource_id=OLD.id; END;
CREATE TRIGGER album_item_tags_removed AFTER DELETE ON album_items BEGIN DELETE FROM entry_tags WHERE entry_id=OLD.entry_id AND tag_id IN (SELECT id FROM tags WHERE album_id=OLD.album_id); END;
INSERT INTO search_documents(kind,resource_id,text) SELECT 'entry',id,lower(name||' '||IFNULL(codec,'')||' '||IFNULL(container,'')) FROM entries WHERE deleted_at IS NULL;
INSERT INTO search_documents(kind,resource_id,text) SELECT 'album',id,lower(title) FROM albums;
`;
