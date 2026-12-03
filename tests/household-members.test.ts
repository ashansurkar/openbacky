import {test,expect} from 'bun:test';
import {Database} from 'bun:sqlite';
import {createUsers,migrateUsers} from '../server/users';
import {migrateCore} from '../server/core';
import {migrateStorage} from '../server/storage';

test('self-hosted household seats recover after disable and enforce creation and re-enabling limits',async()=>{
 const db=new Database(':memory:');try{
  db.exec(`PRAGMA foreign_keys=ON;
   CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,password TEXT NOT NULL,created INTEGER NOT NULL);
   CREATE TABLE sessions(token TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires INTEGER NOT NULL);
   CREATE TABLE entries(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id),parent TEXT REFERENCES entries(id) ON DELETE CASCADE,name TEXT NOT NULL,kind TEXT NOT NULL,size INTEGER NOT NULL DEFAULT 0,mime TEXT,created INTEGER NOT NULL,modified INTEGER NOT NULL);
   CREATE UNIQUE INDEX sibling_names ON entries(owner,IFNULL(parent,''),name);
   CREATE TABLE shares(id TEXT PRIMARY KEY,token_hash TEXT UNIQUE NOT NULL,entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,owner TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL,created INTEGER NOT NULL);`);
  migrateStorage(db);migrateUsers(db);migrateCore(db);
  db.query("INSERT INTO users(id,email,password,created,role,disabled,must_change_password) VALUES('owner','owner@example.test','unused',1,'ADMIN',0,0)").run();
  const owner=db.query("SELECT * FROM users WHERE id='owner'").get() as any;
  const users=createUsers(db,{passwordHash:async()=> 'fixture-hash',passwordMatches:async()=>true,maxMembers:()=>2});
  const first=await users.create(owner,{email:'first@example.test',displayName:'First'});
  const member=users.get(first.id);
  await expect(users.create(member,{email:'forbidden@example.test'})).rejects.toMatchObject({status:403});
  await expect(users.create(owner,{email:'full@example.test'})).rejects.toMatchObject({status:409});
  db.query("INSERT INTO sessions(token,user_id,expires) VALUES('fixture',?,9999999999999)").run(first.id);
  users.update(owner,first.id,{role:'MEMBER',connectorIds:[]});expect(db.query('SELECT COUNT(*) n FROM sessions').get()).toEqual({n:1});
  users.update(owner,first.id,{disabled:true});expect(users.capacity()).toEqual({used:1,limit:2,available:1});expect(db.query('SELECT COUNT(*) n FROM sessions').get()).toEqual({n:0});
  const attempts=await Promise.allSettled(['replacement','other'].map(name=>users.create(owner,{email:name+'@example.test'})));
  expect(attempts.filter(item=>item.status==='fulfilled')).toHaveLength(1);expect(attempts.filter(item=>item.status==='rejected')).toHaveLength(1);
  expect(()=>users.update(owner,first.id,{disabled:false})).toThrow('Household member limit reached.');expect(users.get(first.id).disabled).toBe(1);
  expect(()=>users.update(owner,owner.id,{disabled:true})).toThrow('You cannot disable');expect(()=>users.update(owner,owner.id,{role:'MEMBER'})).toThrow('You cannot disable');
  const replacement=(attempts.find(item=>item.status==='fulfilled') as PromiseFulfilledResult<any>).value;
  users.update(owner,replacement.id,{disabled:true});users.update(owner,first.id,{disabled:false});expect(users.capacity()).toEqual({used:2,limit:2,available:0});
 }finally{db.close();}
});
