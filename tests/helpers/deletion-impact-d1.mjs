import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import assert from 'node:assert/strict';
import {deletionImpact,entryAudience} from '../../server/deletion-impact.ts';
const mf=new Miniflare(convertV4MiniflareOptions({modules:true,script:'export default {fetch(){return new Response("ok")}}',d1Databases:['DB','AUDIENCE'],compatibilityDate:'2026-09-10'}));
try{
const db=await mf.getD1Database('DB');
for(const sql of [
'CREATE TABLE entries(id TEXT,owner TEXT,deleted_at INTEGER,parent TEXT,connector_id TEXT)',
'CREATE TABLE albums(id TEXT,owner TEXT)',
'CREATE TABLE album_items(album_id TEXT,entry_id TEXT)',
'CREATE TABLE users(id TEXT,display_name TEXT,username TEXT,disabled INTEGER)',
'CREATE TABLE recipient_shares(owner TEXT,recipient TEXT,expires_at INTEGER,entry_id TEXT,album_id TEXT)',
'CREATE TABLE album_grants(album_id TEXT,user_id TEXT)',
'CREATE TABLE shares(id TEXT,owner TEXT,expires INTEGER,entry_id TEXT,album_id TEXT)',
'CREATE TABLE folder_guest_invites(owner TEXT,email TEXT,access_expires INTEGER,entry_id TEXT)',
'CREATE TABLE album_guest_invites(owner TEXT,email TEXT,access_expires INTEGER,album_id TEXT)'])await db.prepare(sql).run();
const adapter={all:async(sql,args)=>(await db.prepare(sql).bind(...args).all()).results};
assert.deepEqual(await deletionImpact(adapter,{id:'test',owner:'owner'},true),{people:[],linkIds:[]});
await db.prepare("INSERT INTO entries VALUES('test','owner',NULL,NULL,NULL)").run();
await db.prepare("INSERT INTO albums VALUES('album','other')").run();
await db.prepare("INSERT INTO album_items VALUES('album','test')").run();
await db.prepare("INSERT INTO users VALUES('other','Private owner','private',0)").run();
assert.deepEqual(await deletionImpact(adapter,{id:'test',owner:'owner'},true),{people:[],linkIds:[],inOtherAlbums:true});
await db.prepare("INSERT INTO folder_guest_invites VALUES('owner','guest@example.test',9999999999999,'test')").run();
await db.prepare("INSERT INTO shares VALUES('link','owner',0,'test',NULL)").run();
assert.deepEqual(await deletionImpact(adapter,{id:'test',owner:'owner'},true),{people:[{id:'guest:guest@example.test',name:'guest@example.test'}],linkIds:['link'],inOtherAlbums:true});
let calls=0;
await assert.rejects(()=>deletionImpact({all:async(sql,args)=>{if(++calls===2)throw new Error('probe failed');return adapter.all(sql,args)}},{id:'test',owner:'owner'},true),/probe failed/);
// The audience view selects more columns; give it full-width tables of its own.
const view=await mf.getD1Database('AUDIENCE'),viewAdapter={all:async(sql,args)=>(await view.prepare(sql).bind(...args).all()).results},future=Date.now()+100000;
for(const sql of [
'CREATE TABLE entries(id TEXT,owner TEXT,name TEXT,deleted_at INTEGER,parent TEXT,connector_id TEXT)',
'CREATE TABLE albums(id TEXT,owner TEXT,title TEXT,hidden INTEGER)',
'CREATE TABLE album_items(album_id TEXT,entry_id TEXT)',
'CREATE TABLE users(id TEXT,display_name TEXT,username TEXT,disabled INTEGER)',
'CREATE TABLE recipient_shares(owner TEXT,recipient TEXT,expires_at INTEGER,entry_id TEXT,album_id TEXT,permission TEXT,allow_download INTEGER)',
'CREATE TABLE album_grants(album_id TEXT,user_id TEXT,permission TEXT,allow_download INTEGER)',
'CREATE TABLE shares(id TEXT,owner TEXT,expires INTEGER,entry_id TEXT,album_id TEXT,allow_download INTEGER,token_hash TEXT)',
'CREATE TABLE folder_guest_invites(owner TEXT,email TEXT,access_expires INTEGER,entry_id TEXT,permission TEXT,allow_download INTEGER,token_hash TEXT)',
'CREATE TABLE album_guest_invites(email TEXT,access_expires INTEGER,album_id TEXT,permission TEXT,allow_download INTEGER,token_hash TEXT)',
"INSERT INTO entries VALUES('folder','owner','Family',NULL,NULL,NULL),('photo','owner','Photo',NULL,'folder',NULL)",
"INSERT INTO albums VALUES('album','owner','Grandparents',0),('other','friend','Private',0)",
"INSERT INTO album_items VALUES('album','photo'),('other','photo')",
"INSERT INTO users VALUES('friend','Friend','friend',0),('kai','Kai','kai',0)",
`INSERT INTO recipient_shares VALUES('owner','kai',NULL,'folder',NULL,'CONTRIBUTE',1),('owner','kai',${future},NULL,'album','VIEW',0),('owner','friend',1,'photo',NULL,'VIEW',1)`,
"INSERT INTO album_grants VALUES('album','friend','MANAGE',1)",
`INSERT INTO shares VALUES('link','owner',${future},'photo',NULL,0,'secret-link'),('gone','owner',1,'photo',NULL,1,'secret-gone')`,
`INSERT INTO folder_guest_invites VALUES('owner','guest@example.test',${future},'folder','VIEW',0,'secret-guest')`,
`INSERT INTO album_guest_invites VALUES('guest@example.test',${future},'album','CONTRIBUTE',1,'secret-guest')`])await view.prepare(sql).run();
const audience=await entryAudience(viewAdapter,{id:'photo',owner:'owner'},true);
assert.deepEqual(audience,{
 albums:[{id:'album',title:'Grandparents'}],inOtherAlbums:true,
 people:[
  {id:'friend',name:'Friend',username:'friend',access:[{route:'album-member',source:{id:'album',name:'Grandparents'},permission:'MANAGE',expiresAt:null,allowDownload:true}]},
  {id:'kai',name:'Kai',username:'kai',access:[{route:'album',source:{id:'album',name:'Grandparents'},permission:'VIEW',expiresAt:future,allowDownload:false},{route:'folder',source:{id:'folder',name:'Family'},permission:'CONTRIBUTE',expiresAt:null,allowDownload:true}]}],
 guests:[{email:'guest@example.test',access:[{route:'album',source:{id:'album',name:'Grandparents'},permission:'CONTRIBUTE',expiresAt:future,allowDownload:true},{route:'folder',source:{id:'folder',name:'Family'},permission:'VIEW',expiresAt:future,allowDownload:false}]}],
 links:[{id:'link',route:'direct',source:null,permission:null,expiresAt:future,allowDownload:false}]});
assert.ok(!JSON.stringify(audience).includes('secret-'));
console.log('D1 deletion-impact regression passed');
}finally{await mf.dispose()}
