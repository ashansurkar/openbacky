// Only trusted SQL aliases are passed here. Personal stars count once per photo,
// and only while the person can access this particular album.
export function filmMember(user:string,hosted:boolean,contributor=false){
  const grant=contributor?" AND g.permission IN ('CONTRIBUTE','MANAGE')":'';
  const share=contributor?" AND r.permission IN ('CONTRIBUTE','MANAGE')":'';
  return `EXISTS(SELECT 1 FROM users v WHERE v.id=${user} AND v.disabled=0 AND v.must_change_password=0 AND
    (v.id=a.owner OR EXISTS(SELECT 1 FROM album_grants g WHERE g.album_id=a.id AND g.user_id=v.id${grant}${hosted?' AND v.household_id=a.household_id':''})
    OR EXISTS(SELECT 1 FROM recipient_shares r WHERE r.album_id=a.id AND r.owner=a.owner AND r.recipient=v.id${share}
      AND (r.expires_at IS NULL OR r.expires_at>CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)))))`;
}

export function sharedFilmSchema(hosted:boolean){
  const now="CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)";
  const refresh=(where:string)=>`INSERT INTO album_films(id,album_id,owner,automatic,title,created,due)
    SELECT a.id,a.id,a.owner,1,'Favourites highlight',${now},${now}+10000 FROM albums a WHERE a.archived=0 AND (${where})
    ON CONFLICT(id) DO UPDATE SET revision=revision+1,status='pending',attempts=0,lease=NULL,dispatched=0,due=excluded.due;`;
  const triggers:string[]=[];
  const trigger=(name:string,event:string,where:string)=>triggers.push(`CREATE TRIGGER ${name} AFTER ${event} BEGIN ${refresh(where)} END;`);
  for(const [op,ref] of [['INSERT','NEW'],['DELETE','OLD']]){
    const albumsForEntry=`a.id IN (SELECT album_id FROM album_items WHERE entry_id=${ref}.entry_id)`;
    trigger('film_star_'+op.toLowerCase(),op+' ON entry_favourites',`${albumsForEntry} AND ${filmMember(ref+'.user_id',hosted)}
      AND NOT EXISTS(SELECT 1 FROM entry_favourites f WHERE f.entry_id=${ref}.entry_id AND f.user_id<>${ref}.user_id AND ${filmMember('f.user_id',hosted)})`);
    trigger('film_member_'+op.toLowerCase(),op+' ON album_items',`a.id=${ref}.album_id AND EXISTS(SELECT 1 FROM entry_favourites f WHERE f.entry_id=${ref}.entry_id AND ${filmMember('f.user_id',hosted)})`);
  }
  trigger('film_member_update','UPDATE OF position ON album_items','a.id=NEW.album_id AND EXISTS(SELECT 1 FROM entry_favourites f WHERE f.entry_id=NEW.entry_id)');
  const sourceFields=['deleted_at','modified','size','version_id','connector_id','mime','object_key'];
  const sourceChanged=sourceFields.map(field=>'OLD.'+field+' IS NOT NEW.'+field).join(' OR ');
  trigger('film_source_changed','UPDATE OF '+sourceFields.join(',')+' ON entries WHEN '+sourceChanged,
    `a.id IN (SELECT album_id FROM album_items WHERE entry_id=NEW.id) AND EXISTS(SELECT 1 FROM entry_favourites f WHERE f.entry_id=NEW.id AND ${filmMember('f.user_id',hosted)})`);
  const hasStars='EXISTS(SELECT 1 FROM album_items i JOIN entry_favourites f ON f.entry_id=i.entry_id WHERE i.album_id=a.id AND '+filmMember('f.user_id',hosted)+')';
  trigger('film_album_restored','UPDATE OF archived ON albums','a.id=NEW.id AND '+hasStars);
  for(const table of ['album_grants','recipient_shares']){
    for(const [op,ref] of [['INSERT','NEW'],['UPDATE','NEW'],['DELETE','OLD']]){
      trigger('film_'+table+'_'+op.toLowerCase(),op+' ON '+table,`a.id=${ref}.album_id AND (EXISTS(SELECT 1 FROM album_films f WHERE f.id=a.id) OR ${hasStars})`);
    }
  }
  trigger('film_user_access','UPDATE OF disabled,must_change_password ON users WHEN OLD.disabled<>NEW.disabled OR OLD.must_change_password<>NEW.must_change_password',
    `a.owner=NEW.id AND ${hasStars} OR (a.id IN (SELECT album_id FROM album_grants WHERE user_id=NEW.id UNION SELECT album_id FROM recipient_shares WHERE recipient=NEW.id) AND EXISTS(SELECT 1 FROM album_items i JOIN entry_favourites f ON f.entry_id=i.entry_id WHERE i.album_id=a.id AND (f.user_id=NEW.id OR i.contributor=NEW.id)))`);
  return `CREATE TABLE album_film_parts(film_id TEXT NOT NULL REFERENCES album_films(id) ON DELETE CASCADE,position INTEGER NOT NULL,manifest TEXT NOT NULL,asset TEXT NOT NULL REFERENCES album_film_assets(id),PRIMARY KEY(film_id,position));
CREATE INDEX album_film_part_asset ON album_film_parts(asset);
`+
    ['film_star_insert','film_star_delete','film_member_insert','film_member_delete','film_member_update','film_source_changed','film_album_restored'].map(name=>'DROP TRIGGER '+name+';').join('\n')+'\n'+triggers.join('\n')+'\n'+refresh(hasStars);
}
