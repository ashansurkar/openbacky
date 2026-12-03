import { unlinkSync } from 'node:fs';
import { join } from 'node:path';
export function createTrash(db,data,storage,media){
  const retentionDays=Number(process.env.TRASH_RETENTION_DAYS||30);
  if(!Number.isInteger(retentionDays)||retentionDays<1||retentionDays>365)throw Error('TRASH_RETENTION_DAYS must be between 1 and 365.');
  function purge(entry){
    if(!entry.deleted_at)throw Object.assign(Error('Move this item to trash first.'),{status:409});
    const items=db.prepare('WITH RECURSIVE tree AS (SELECT * FROM entries WHERE id=? UNION ALL SELECT e.* FROM entries e JOIN tree t ON e.parent=t.id) SELECT * FROM tree').all(entry.id);
    db.transaction(()=>{
      for(const item of items)if(item.kind==='file'){
        if(item.connector_id)storage.queueDelete(item);
        else db.prepare('INSERT OR IGNORE INTO local_cleanup(id) VALUES(?)').run(item.id);
      }
      db.prepare('DELETE FROM entries WHERE id=?').run(entry.id);
    })();
    for(const item of items)media.remove(item.id);
    cleanup();void storage.cleanup();
  }
  function cleanup(){
    for(const item of db.prepare('SELECT * FROM local_cleanup WHERE attempts<10 LIMIT 50').all()){
      try{try{unlinkSync(join(data,'blobs',item.id));}catch(e){if(e.code!=='ENOENT')throw e;}db.prepare('DELETE FROM local_cleanup WHERE id=?').run(item.id);}
      catch{db.prepare("UPDATE local_cleanup SET attempts=attempts+1,error='Local file could not be removed' WHERE id=?").run(item.id);}
    }
  }
  function expire(){for(const entry of db.prepare('SELECT * FROM entries WHERE id=trash_root AND deleted_at<? LIMIT 20').all(Date.now()-retentionDays*86400000))purge(entry);cleanup();}
  const timer=setInterval(expire,60000);timer.unref();
  return {retentionDays,purge,cleanup,close(){clearInterval(timer);},
    remove(entry){
      db.transaction(()=>{
        // Existing independently trashed descendants retain their own restore boundary.
        db.prepare(`WITH RECURSIVE tree AS (SELECT id FROM entries WHERE id=? UNION ALL SELECT e.id FROM entries e JOIN tree t ON e.parent=t.id) UPDATE entries SET deleted_at=?,trash_root=? WHERE id IN (SELECT id FROM tree) AND deleted_at IS NULL`).run(entry.id,Date.now(),entry.id);
        db.prepare('DELETE FROM shares WHERE entry_id IN (SELECT id FROM entries WHERE deleted_at IS NOT NULL)').run();
      })();
    },
    restore(entry){
      if(!entry.deleted_at||entry.id!==entry.trash_root)throw Object.assign(Error('Restore the containing folder first.'),{status:409});
      if(entry.parent&&!db.prepare('SELECT id FROM entries WHERE id=? AND deleted_at IS NULL').get(entry.parent))throw Object.assign(Error('Restore the parent folder first.'),{status:409});
      const files=db.prepare("SELECT * FROM entries WHERE trash_root=? AND owner=? AND kind='file'").all(entry.id,entry.owner);
      db.prepare('UPDATE entries SET deleted_at=NULL,trash_root=NULL WHERE trash_root=? AND owner=?').run(entry.id,entry.owner);
      // Wake the polling worker without resetting existing previews or retry limits.
      for(const file of files)media.enqueue(file);
    }
  };
}
