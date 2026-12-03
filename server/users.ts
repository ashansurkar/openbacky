import { randomBytes, randomUUID } from 'node:crypto';
import {displayName,username,suggestedUsername} from './identity.ts';
const fail=(status,message)=>Object.assign(new Error(message),{status});
export function migrateUsers(db) {
  if(db.prepare('PRAGMA user_version').get().user_version>=3)return;
  db.exec(`BEGIN IMMEDIATE;
    ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'ADMIN' CHECK(role IN ('ADMIN','MEMBER'));
    ALTER TABLE users ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;
    CREATE TABLE connector_access(connector_id TEXT NOT NULL REFERENCES connectors(id) ON DELETE CASCADE,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,PRIMARY KEY(connector_id,user_id));
    CREATE TABLE media_jobs(entry_id TEXT PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,status TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,next_attempt INTEGER NOT NULL DEFAULT 0,error TEXT,accessed INTEGER NOT NULL DEFAULT 0);
    PRAGMA user_version=3;COMMIT;`);
}
export function createUsers(db,{passwordHash,passwordMatches,maxMembers=()=>Number.MAX_SAFE_INTEGER}) {
  migrateUsers(db);
  function admin(actor){if(actor.role!=='ADMIN')throw fail(403,'Administrator access is required.');}
  function get(id){const user=db.prepare('SELECT * FROM users WHERE id=?').get(id);if(!user)throw fail(404,'User not found.');return user;}
  function active(id){const user=get(id);if(user.disabled)throw fail(403,'This account is disabled.');return user;}
  function role(value){if(!['ADMIN','MEMBER'].includes(value))throw fail(400,'Choose ADMIN or MEMBER.');return value;}
  function connectorIds(values){if(!Array.isArray(values)||values.length>100||values.some(id=>typeof id!=='string'||!db.prepare('SELECT id FROM connectors WHERE id=?').get(id)))throw fail(400,'Choose existing storage connections.');return [...new Set(values)];}
  function assign(id,ids){db.prepare('DELETE FROM connector_access WHERE user_id=?').run(id);for(const connector of ids)db.prepare('INSERT INTO connector_access VALUES(?,?)').run(connector,id);}
  function capacity(){const used=db.prepare('SELECT COUNT(*) n FROM users WHERE disabled=0').get().n,limit=maxMembers();return{used,limit,available:Math.max(0,limit-used)};}
  function requireSeat(){if(!capacity().available)throw fail(409,'Household member limit reached. Disable an enabled account to free a place.');}
  return {
    admin,get,active,capacity,
    list(actor,ids=null){admin(actor);return db.prepare(`SELECT u.id,u.email,u.display_name,u.username,u.avatar_version,u.role,u.disabled,u.must_change_password,u.created,
      (SELECT COUNT(*) FROM entries e WHERE e.owner=u.id AND e.kind='file') AS files,
      (SELECT COALESCE(SUM(e.size),0) FROM entries e WHERE e.owner=u.id) AS used FROM users u ${ids?'WHERE u.id IN (SELECT value FROM json_each(?))':''} ORDER BY u.created,u.id`).all(...(ids?[JSON.stringify(ids)]:[])).map(user=>({...user,connectorIds:db.prepare('SELECT connector_id FROM connector_access WHERE user_id=?').all(user.id).map(row=>row.connector_id)}));},
    async create(actor,data){
      admin(actor);const email=String(data.email||'').trim().toLowerCase();
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)throw fail(400,'Enter a valid email address.');
      const selectedRole=role(data.role||'MEMBER'),ids=connectorIds(data.connectorIds||[]);
      const temporaryPassword=randomBytes(18).toString('base64url'),stored=await passwordHash(temporaryPassword),id=randomUUID(),name=displayName(data.displayName||email.split('@')[0]),handle=data.username?username(data.username):suggestedUsername(email,id);
      admin(active(actor.id));
      db.exec('BEGIN IMMEDIATE');
      try{requireSeat();db.prepare('INSERT INTO users(id,email,password,created,role,disabled,must_change_password,display_name,username) VALUES(?,?,?,?,?,0,1,?,?)').run(id,email,stored,Date.now(),selectedRole,name,handle);assign(id,ids);db.exec('COMMIT');}catch(err){db.exec('ROLLBACK');if(String(err).includes('users_username_unique'))throw fail(409,'That username is already taken.');throw err;}
      return {id,email,displayName:name,username:handle,temporaryPassword};
    },
    updateProfile(actor,data){
      const name=displayName(data.displayName),handle=username(data.username),latest=active(actor.id);
      try{db.prepare('UPDATE users SET display_name=?,username=? WHERE id=?').run(name,handle,latest.id);}catch(err){if(String(err).includes('users_username_unique'))throw fail(409,'That username is already taken.');throw err;}
      return get(actor.id);
    },
    update(actor,id,data){
      admin(actor);const target=get(id),nextRole=data.role===undefined?target.role:role(data.role);
      if(data.disabled!==undefined&&typeof data.disabled!=='boolean')throw fail(400,'Disabled must be true or false.');
      const disabled=data.disabled===undefined?target.disabled:Number(data.disabled);
      if(id===actor.id&&(disabled||nextRole!=='ADMIN'))throw fail(400,'You cannot disable or demote your own administrator account.');
      if(target.role==='ADMIN'&&!target.disabled&&(disabled||nextRole!=='ADMIN')&&db.prepare("SELECT COUNT(*) AS n FROM users WHERE role='ADMIN' AND disabled=0").get().n<=1)throw fail(400,'Keep at least one active administrator.');
      const ids=data.connectorIds===undefined?null:connectorIds(data.connectorIds);
      db.exec('BEGIN IMMEDIATE');
      try {
        if(target.disabled&&!disabled)requireSeat();
        db.prepare('UPDATE users SET role=?,disabled=? WHERE id=?').run(nextRole,disabled,id);
        if(ids)assign(id,ids);
        if(disabled||target.role!==nextRole)db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
        if(disabled){db.prepare('DELETE FROM shares WHERE owner=?').run(id);db.prepare('DELETE FROM recipient_shares WHERE owner=? OR recipient=?').run(id,id);}
        if(nextRole==='MEMBER')db.prepare('DELETE FROM shares WHERE owner=? AND entry_id IN (SELECT id FROM entries WHERE connector_id IS NOT NULL AND connector_id NOT IN (SELECT connector_id FROM connector_access WHERE user_id=?))').run(id,id);
        db.exec('COMMIT');
      }catch(err){db.exec('ROLLBACK');throw err;}
      return {ok:true};
    },
    async reset(actor,id){
      admin(actor);if(id===actor.id)throw fail(400,'Use Change password for your own account.');get(id);
      const temporaryPassword=randomBytes(18).toString('base64url'),stored=await passwordHash(temporaryPassword);admin(active(actor.id));get(id);
      db.exec('BEGIN IMMEDIATE');try{db.prepare('UPDATE users SET password=?,must_change_password=1 WHERE id=?').run(stored,id);db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);db.exec('COMMIT');}catch(err){db.exec('ROLLBACK');throw err;}
      return {temporaryPassword};
    },
    async changePassword(actor,data){
      if(typeof data.currentPassword!=='string'||data.currentPassword.length>1024||typeof data.newPassword!=='string'||data.newPassword.length<12||data.newPassword.length>1024)throw fail(400,'Use a new password of 12–1024 characters.');
      if(!await passwordMatches(data.currentPassword,actor.password))throw fail(400,'Current password is incorrect.');
      const stored=await passwordHash(data.newPassword);const latest=active(actor.id);
      if(latest.password!==actor.password)throw fail(409,'Your password changed during this request. Sign in again.');
      db.exec('BEGIN IMMEDIATE');try{db.prepare('UPDATE users SET password=?,must_change_password=0 WHERE id=?').run(stored,actor.id);db.prepare('DELETE FROM sessions WHERE user_id=?').run(actor.id);db.exec('COMMIT');}catch(err){db.exec('ROLLBACK');throw err;}
      return get(actor.id);
    },
    remove(actor,id){
      admin(actor);if(id===actor.id)throw fail(400,'You cannot delete your own account.');const target=get(id);
      if(!target.disabled)throw fail(400,'Disable this account before deleting it.');
      if(db.prepare('SELECT id FROM entries WHERE owner=? LIMIT 1').get(id)||db.prepare('SELECT id FROM connectors WHERE owner=? LIMIT 1').get(id))throw fail(409,'Remove the user’s files and owned storage locations before deleting the account.');
      db.prepare('DELETE FROM users WHERE id=?').run(id);return {ok:true};
    }
  };
}
