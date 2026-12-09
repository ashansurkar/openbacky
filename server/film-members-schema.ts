// Album members watch the automatic highlight while its owner shares it (members), the owner can
// leave a starred photo out of it (album_film_exclusions), and the last playback decides which
// videos a full video cache drops first (played). Self-hosted v46 and hosted 0068 run this text.
const now="CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)";
const refresh=(album:string)=>`UPDATE album_films SET revision=revision+1,status='pending',attempts=0,lease=NULL,dispatched=0,due=${now}+10000 WHERE id=${album} AND automatic=1;`;

export const filmMembersSchema=`ALTER TABLE album_films ADD COLUMN members INTEGER NOT NULL DEFAULT 1;
ALTER TABLE album_films ADD COLUMN played INTEGER;
CREATE TABLE album_film_exclusions(album_id TEXT NOT NULL REFERENCES albums(id) ON DELETE CASCADE,entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,created INTEGER NOT NULL,PRIMARY KEY(album_id,entry_id));
CREATE INDEX album_film_eviction ON album_films(owner,status,played);
CREATE TRIGGER film_exclusion_insert AFTER INSERT ON album_film_exclusions BEGIN ${refresh('NEW.album_id')} END;
CREATE TRIGGER film_exclusion_delete AFTER DELETE ON album_film_exclusions BEGIN ${refresh('OLD.album_id')} END;
`;
