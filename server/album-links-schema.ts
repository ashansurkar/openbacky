// Album links ("people with access") and access requests. One link per album; it grants nothing by itself.
// Kept identical to cloudflare/migrations/0073_album_member_links.sql (tests/album-links.test.ts checks).
export const albumLinksSchema=`CREATE TABLE album_member_links(
  album_id TEXT PRIMARY KEY REFERENCES albums(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  cipher TEXT NOT NULL,
  preview INTEGER NOT NULL DEFAULT 0 CHECK(preview IN (0,1)),
  requests INTEGER NOT NULL DEFAULT 1 CHECK(requests IN (0,1)),
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL
);
CREATE TABLE album_access_requests(
  id TEXT PRIMARY KEY,
  album_id TEXT NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
  requester TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','declined')),
  created INTEGER NOT NULL,
  decided INTEGER,
  UNIQUE(album_id,requester)
);
CREATE INDEX album_access_requests_album ON album_access_requests(album_id,status,created);
CREATE INDEX album_access_requests_requester ON album_access_requests(requester,created);
CREATE TRIGGER notify_access_request AFTER INSERT ON album_access_requests BEGIN
  INSERT INTO notifications(recipient,actor,kind,target_kind,target_id,created)
  SELECT a.owner,NEW.requester,'access-request','album',a.id,NEW.created FROM albums a WHERE a.id=NEW.album_id AND a.owner!=NEW.requester;
END;
CREATE TRIGGER notify_access_request_again AFTER UPDATE OF status ON album_access_requests WHEN NEW.status='pending' AND OLD.status!='pending' BEGIN
  INSERT INTO notifications(recipient,actor,kind,target_kind,target_id,created)
  SELECT a.owner,NEW.requester,'access-request','album',a.id,NEW.created FROM albums a WHERE a.id=NEW.album_id AND a.owner!=NEW.requester;
END;`;
