import {test,expect} from 'bun:test';
import {Database} from 'bun:sqlite';
import {migrateCore} from '../server/core';
import {migrateStorage} from '../server/storage';
import {migrateUsers} from '../server/users';
import {folderPeople} from '../server/shared-folder';

test('self-hosted managers invite owner-controlled viewers and contributors with attribution and bounded authority',async()=>{
 const db=new Database(':memory:');db.exec(`PRAGMA foreign_keys=ON;CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,password TEXT NOT NULL,created INTEGER NOT NULL);CREATE TABLE sessions(token TEXT PRIMARY KEY,user_id TEXT NOT NULL,expires INTEGER NOT NULL);CREATE TABLE entries(id TEXT PRIMARY KEY,owner TEXT NOT NULL,parent TEXT,name TEXT NOT NULL,kind TEXT NOT NULL,size INTEGER NOT NULL DEFAULT 0,mime TEXT,created INTEGER NOT NULL,modified INTEGER NOT NULL);CREATE UNIQUE INDEX sibling_names ON entries(owner,IFNULL(parent,''),name);CREATE TABLE shares(id TEXT PRIMARY KEY,token_hash TEXT UNIQUE NOT NULL,entry_id TEXT NOT NULL,owner TEXT NOT NULL,expires INTEGER NOT NULL,created INTEGER NOT NULL);`);
 migrateStorage(db);migrateUsers(db);migrateCore(db);
 const ids=['owner','manager','other-manager','viewer','invitee'];for(const id of ids)db.query("INSERT INTO users(id,email,password,role,username,created) VALUES(?,?,'unused','MEMBER',?,1)").run(id,id+'@example.test',id);
 db.exec("INSERT INTO entries(id,owner,name,kind,created,modified) VALUES('folder','owner','Shared folder','folder',1,1),('private','owner','Private sibling','folder',1,1);INSERT INTO recipient_shares(id,owner,recipient,entry_id,permission,allow_download,created) VALUES('manager-share','owner','manager','folder','MANAGE',0,1),('other-share','owner','other-manager','folder','MANAGE',1,1),('view-share','owner','viewer','folder','VIEW',1,1)");
 const adapter={get:async(sql:string,args:any[]=[])=>db.query(sql).get(...args) as any,all:async(sql:string,args:any[]=[])=>db.query(sql).all(...args) as any,run:async(sql:string,args:any[]=[])=>db.query(sql).run(...args)};
 const call=(permission:string|null,username='invitee')=>folderPeople(adapter,{id:'manager'},'manager-share','PUT',{username,permission},100);
 try{
 await expect(call('MANAGE')).rejects.toMatchObject({status:403});await expect(call(null,'other-manager')).rejects.toMatchObject({status:403});
 await expect(folderPeople(adapter,{id:'viewer'},'view-share','PUT',{username:'invitee',permission:'VIEW'},100)).rejects.toMatchObject({status:403});
 const result=await call('CONTRIBUTE','invitee@example.test');expect(result.owner).toBe('owner');expect(result.folderName).toBe('Shared folder');expect(result.people.find(p=>p.username==='invitee')?.invited_by_username).toBe('manager');
 const grant=db.query("SELECT * FROM recipient_shares WHERE recipient='invitee'").get() as any;expect(grant).toMatchObject({owner:'owner',entry_id:'folder',permission:'CONTRIBUTE',allow_download:0,invited_by:'manager'});
 expect(db.query("SELECT COUNT(*) n FROM recipient_shares WHERE entry_id='private'").get()).toEqual({n:0});
 await call('VIEW');expect((db.query('SELECT permission FROM recipient_shares WHERE id=?').get(grant.id) as any).permission).toBe('VIEW');
 await call(null);expect(db.query('SELECT id FROM recipient_shares WHERE id=?').get(grant.id)).toBeNull();
 await expect(folderPeople(adapter,{id:'manager'},'manager-share','PUT',{username:'invitee',permission:'VIEW'},0)).rejects.toMatchObject({status:409});
 await call('VIEW');db.exec("UPDATE recipient_shares SET expires_at=1 WHERE id='manager-share'");await expect(call('CONTRIBUTE')).rejects.toMatchObject({status:404});
 db.exec("DELETE FROM recipient_shares WHERE id='manager-share'");expect(db.query("SELECT owner,invited_by FROM recipient_shares WHERE recipient='invitee'").get()).toEqual({owner:'owner',invited_by:'manager'});
 }finally{db.close();}
});
