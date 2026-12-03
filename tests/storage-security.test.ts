import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { Database } from 'bun:sqlite';
import { mkdtempSync, rmSync, statSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createVault } from '../server/credential-vault.ts';
import { migrateUsers } from '../server/users.ts';
import { migrateStorage } from '../server/storage.ts';
import { discoverCredentials, createRemoteStore } from '../server/connector-provider.ts';
import { isPrivateAddress,validateEndpoint } from '../server/endpoint-policy.ts';

test('v1 migration preserves existing file metadata and shares',()=>{
  const db=new Database(':memory:');
  db.exec(`PRAGMA foreign_keys=ON;CREATE TABLE users(id TEXT PRIMARY KEY);INSERT INTO users VALUES('owner');
    CREATE TABLE entries(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id),parent TEXT REFERENCES entries(id) ON DELETE CASCADE,name TEXT NOT NULL,kind TEXT NOT NULL,size INTEGER NOT NULL,mime TEXT,created INTEGER NOT NULL,modified INTEGER NOT NULL);
    CREATE UNIQUE INDEX sibling_names ON entries(owner,IFNULL(parent,''),name);
    CREATE TABLE shares(id TEXT PRIMARY KEY,entry_id TEXT REFERENCES entries(id));
    INSERT INTO entries VALUES('file','owner',NULL,'legacy.txt','file',123,'text/plain',1,1);INSERT INTO shares VALUES('share','file');PRAGMA user_version=1;`);
  migrateStorage(db);migrateStorage(db);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,2);
  const entry=db.prepare('SELECT * FROM entries').get();assert.equal(entry.name,'legacy.txt');assert.equal(entry.connector_id,null);
  assert.equal(db.prepare('SELECT entry_id FROM shares').get().entry_id,'file');
  migrateUsers(db);migrateUsers(db);assert.equal(db.prepare('PRAGMA user_version').get().user_version,3);
  assert.equal(db.prepare('SELECT role FROM users').get().role,'ADMIN');
  assert.equal(db.prepare('SELECT name FROM entries').get().name,'legacy.txt');db.close();
});
test('credential encryption binds records to their owner and fails with a missing or wrong key',()=>{
  const directory=mkdtempSync(join(tmpdir(),'openbacky-vault-'));
  try{
    const vault=createVault(directory,false),secret={accessKeyId:'id',secretAccessKey:'top-secret'};
    const sealed=vault.seal(secret,'owner:connection');assert.ok(!sealed.includes('top-secret'));assert.deepEqual(vault.open(sealed,'owner:connection'),secret);
    assert.throws(()=>vault.open(sealed,'another:connection'),/cannot be decrypted/);
    assert.equal(statSync(join(directory,'connector-key')).mode&0o777,0o600);
    assert.equal(readFileSync(join(directory,'connector-key'),'utf8').length,64);
    rmSync(join(directory,'connector-key'));assert.throws(()=>createVault(directory,true),/missing/);
  }finally{rmSync(directory,{recursive:true,force:true});}
});
test('endpoint policy rejects metadata, loopback, reserved and mapped IPv6 addresses',()=>{
  for(const ip of ['127.0.0.1','169.254.169.254','10.1.2.3','192.168.1.4','100.100.100.200','::1','::ffff:127.0.0.1','fe80::1'])assert.equal(isPrivateAddress(ip),true,ip);
  assert.equal(isPrivateAddress('8.8.8.8'),false);
  for(const endpoint of ['http://example.com','https://localhost','https://169.254.169.254','https://example.com/path','https://user:secret@example.com'])assert.throws(()=>validateEndpoint(endpoint));
});
test('B2 v4 discovery accepts bucket-scoped writeBuckets and rejects broad keys',async()=>{
  const data={provider:'b2',accessKeyId:'restricted',secretAccessKey:'application-secret'};
  const response={apiInfo:{storageApi:{allowed:{buckets:[{id:'bucket-id',name:'my-bucket'}],capabilities:['listFiles','readFiles','writeFiles','deleteFiles','writeBuckets'],namePrefix:'personal/'},s3ApiUrl:'https://s3.us-west-001.backblazeb2.com'}}};
  const fetchImpl=async(url,options)=>{assert.equal(url,'https://api.backblazeb2.com/b2api/v4/b2_authorize_account');assert.match(options.headers.Authorization,/^Basic /);return {ok:true,json:async()=>response};};
  const result=await discoverCredentials(data,{fetchImpl});assert.equal(result.config.region,'us-west-001');assert.equal(result.suggestedPrefix,'personal/openbacky/');assert.equal(result.manualAllowed,false);assert.deepEqual(result.buckets,[{name:'my-bucket'}]);
  response.apiInfo.storageApi.allowed.buckets=null;await assert.rejects(discoverCredentials(data,{fetchImpl}),/restricted/);
});

test('B2 v4 discovery rejects account-wide key management capabilities',async()=>{
  const data={provider:'b2',accessKeyId:'restricted',secretAccessKey:'application-secret'};
  const response={apiInfo:{storageApi:{allowed:{buckets:[{id:'bucket-id',name:'my-bucket'}],capabilities:['listFiles','readFiles','writeFiles','deleteFiles','writeKeys'],namePrefix:null},s3ApiUrl:'https://s3.us-west-001.backblazeb2.com'}}};
  await assert.rejects(discoverCredentials(data,{fetchImpl:async()=>({ok:true,json:async()=>response})}),/account-wide key or bucket deletion permissions/);
});

test('private playback signs the exact version with bounded expiry and inline MIME',async()=>{
  const remote=createRemoteStore({provider:'aws',region:'us-east-1',accessKeyId:'fixture-access',secretAccessKey:'fixture-secret'},'fixture-bucket','openbacky/');
  try {
    const signed=await remote.playback('openbacky/video','version-123','video/mp4',300);
    const url=new URL(signed);
    assert.equal(url.searchParams.get('versionId'),'version-123');
    assert.equal(url.searchParams.get('X-Amz-Expires'),'300');
    assert.equal(url.searchParams.get('response-content-type'),'video/mp4');
    assert.equal(url.searchParams.get('response-content-disposition'),'inline');
    assert.ok(url.searchParams.get('X-Amz-Signature'));assert.ok(!signed.includes('fixture-secret'));
  }finally{remote.close();}
});
