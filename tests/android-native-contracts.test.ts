import {describe,expect,test} from 'bun:test';
import {readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {
  ANDROID_APP_ID,ANDROID_COMPILE_SDK,ANDROID_MIN_SDK,ANDROID_TARGET_SDK,D1_DEVICE_SESSION_MIGRATION,D1_DEVICE_SESSION_SCHEMA,
  DEFAULT_SYNC_SETTINGS,DEVICE_ENROLLMENT_TTL_MS,DEVICE_SCOPES,DEVICE_SESSION_CAP,NATIVE_DEEP_LINKS,NATIVE_ERROR_CODES,
  ROOM_SCHEMA_VERSION,SERVER_CHOICE_PLUGIN_VERSION,SQLITE_DEVICE_SESSION_SCHEMA,UPLOAD_JOB_STATES,WEB_CAPABILITIES,WEB_APP_LOCK_STATUS,type NativeAppLockStatus,type ServerChoiceStatus,
} from '../src/lib/native-sync-contract.ts';

const dir=join(import.meta.dir,'fixtures/android-native'),root=join(import.meta.dir,'..');
function load(name:string){return JSON.parse(readFileSync(join(dir,name),'utf8'));}

describe('Android native Slice 0 contracts',()=>{
  test('shared import exposes opaque batch identity and keeps the chosen native destination',()=>{
    const fixture=load('plugin-responses.json').sharedImport;
    const pending:import('../src/lib/native-sync-contract').SharedImportPending=fixture.pending;
    const folder:Parameters<import('../src/lib/native-sync-contract').SharedImportPlugin['upload']>[0]=fixture.folderRequest;
    const album:Parameters<import('../src/lib/native-sync-contract').SharedImportPlugin['upload']>[0]=fixture.albumRequest;
    expect(album.alsoSaveToMyStorage).toBe(true);
    expect(pending.count).toBe(3);expect(folder.batchId).toBe(pending.batchId);expect(album.deviceSessionId).toBe(pending.deviceSessionId);
    expect(folder.destination.parentId).toBeTruthy();expect(album.destination.albumId).toBeTruthy();expect(album.destination.parentId).toBeNull();
    expect(JSON.stringify(fixture)).not.toMatch(/content:|file:|token|secret|objectKey/);
    expect(fixture.noPending).toEqual({pending:null});
  });
  test('the share sheet sends one plain-text link and returns nothing',()=>{
    const fixture=load('plugin-responses.json').shareSheet;
    const request:Parameters<import('../src/lib/native-sync-contract').ShareSheetPlugin['sendText']>[0]=fixture.request;
    expect(Object.keys(request).sort()).toEqual(['text','title']);
    expect(new URL(request.text).pathname).toMatch(/^\/s\/[A-Za-z0-9_-]{43}$/);
    expect(fixture.response).toEqual({});
    expect(JSON.stringify(fixture)).not.toMatch(/content:|file:|secret|objectKey|uri/i);
  });
  test('display status cache is additive and bound to browser account, server and device',()=>{
    const fixture=load('plugin-responses.json');
    const request:import('../src/lib/native-sync-contract').DeviceStatusCacheRequest=fixture.deviceStatusCacheRequest;
    const page:import('../src/lib/native-sync-contract').DeviceMediaPage=fixture.deviceMedia;
    expect(fixture.androidCapabilities.deviceStatusCache).toBe(true);
    expect(request.accountId).toBe('account-42');expect(request.origin).toBe(page.origin);expect(request.deviceSessionId).toBe(page.deviceSessionId);
    expect(page.items[0].cachedStatus).toEqual({state:'backed-up',entryId:'entry-42',checkedAt:1789718000000});
    expect(JSON.stringify(request)).not.toMatch(/content:|token|secret|objectKey/);
  });
  test('device browsing adds an optional native sort and an account-scoped folder status query',()=>{
    const fixture=load('plugin-responses.json');
    const sort:import('../src/lib/native-sync-contract').DeviceMediaQuery=fixture.deviceMediaSortQuery;
    const folders:import('../src/lib/native-sync-contract').LocalMediaFolderQuery=fixture.deviceFolderStatusQuery;
    const content:import('../src/lib/native-sync-contract').DeviceMediaQuery=fixture.deviceContentDateQuery;
    expect(content).toEqual({sort:'content',takenFromMs:Date.UTC(2025,0,1),takenUntilMs:Date.UTC(2026,0,1)});
    expect(fixture.androidCapabilities.deviceContentDates).toBe(true);
    expect(fixture.androidCapabilities.deviceMediaSort).toBe(true);
    expect(WEB_CAPABILITIES.deviceMediaSort).toBeUndefined();
    expect(sort).toEqual({sort:'largest',limit:50,folder:'external_primary:DCIM/Camera'});
    expect(folders).toEqual({cacheAccountId:fixture.deviceStatusCacheRequest.accountId,deviceSessionId:fixture.deviceMedia.deviceSessionId});
  });
  test('bulk matching fixtures use canonical versioned fingerprints and bounded opaque slots',()=>{
    const f=load('plugin-responses.json').matchingOptimization;
    const page:import('../src/lib/native-sync-contract').BackupMatchCatalog=f.catalogUnchanged;
    const request:{items:import('../src/lib/native-sync-contract').BackupMatchCheck[]}=f.checkRequest;
    const key=new Bun.CryptoHasher('sha256').update(f.algorithm+'\n'+f.size+'\n'+f.digests.join('\n')).digest('hex');
    expect(f.fingerprint).toBe(key);expect(page.unchanged).toBe(true);expect(page.entries).toEqual([]);expect(request.items[0].id).toBe('0');
    expect(JSON.stringify(request)).not.toMatch(/content:|name|secret|token|objectKey/);
  });
  test('background matching exposes scoped progress and keeps legacy capabilities optional',()=>{
    const fixture=load('plugin-responses.json');
    const status:import('../src/lib/native-sync-contract').SyncStatus=fixture.status;
    expect(fixture.androidCapabilities.backgroundMatching).toBe(true);
    expect(status.matching).toMatchObject({state:'complete',total:3776,checked:3776,matched:384,reused:3776});
    expect(status.matching!.deviceSessionId).toBe(status.deviceSessionId);expect(status.matching!.origin).toBe(status.origin);
    expect(JSON.stringify(status.matching)).not.toMatch(/content:|file:|secret|token|name|objectKey/);
    expect(WEB_CAPABILITIES.backgroundMatching).toBeUndefined();
  });
  test('status keeps queued bytes separate from the transfer counts',()=>{
    const status:import('../src/lib/native-sync-contract').SyncStatus=load('plugin-responses.json').status;
    expect(status.queuedBytes).toBe(25_165_824);
    expect(status.counts.queued).toBe(2);
    expect(status.counts).not.toHaveProperty('queuedBytes');
  });
  test('folder uploaded totals are optional for old apps and scoped to a destination and session',()=>{
    const fixture=load('plugin-responses.json');
    const folder:import('../src/lib/native-sync-contract').LocalMediaFolder=fixture.folderUploads.folder;
    expect(fixture.androidCapabilities.folderUploadCounts).toBe(true);
    expect(folder.uploaded).toEqual({images:1850,videos:0,documents:0});
    expect(fixture.folderUploads.request).toEqual({destination:{connectorId:null,parentId:'phone-folder'},deviceSessionId:'fixture-session'});
    expect(JSON.stringify(folder)).not.toMatch(/content:|token|objectKey/);
  });
  test('folder backup is capability gated and previews expose counts without source URIs',()=>{
    const fixture=load('plugin-responses.json');
    const preview:import('../src/lib/native-sync-contract').FolderUploadPreview=fixture.folderUploadPreview;
    const folder:import('../src/lib/native-sync-contract').LocalMediaFolder=fixture.instantDocumentFolder;
    expect(fixture.androidCapabilities.instantFolderBackup).toBe(true);expect(fixture.androidCapabilities.documentBackup).toBe(true);
    expect(preview.count).toBe(125);expect(preview.size).toBe(2500);expect(preview.revision).toMatch(/^[a-f0-9]{64}$/);
    expect(folder.documents).toBe(4);expect(Object.keys(preview).sort()).toEqual(['count','revision','size']);
  });
  test('app lock exposes only local availability and preference, including credential recovery',()=>{
    const states=load('plugin-responses.json').appLock as Record<string,NativeAppLockStatus>;
    expect(states.web).toEqual(WEB_APP_LOCK_STATUS);
    expect(states.androidRecovery).toEqual({enabled:true,available:false});
    for(const state of Object.values(states)){
      expect(Object.keys(state).sort()).toEqual(['available','enabled']);
      expect(state.available).toBeTypeOf('boolean');expect(state.enabled).toBeTypeOf('boolean');
    }
  });
  test('server choice exposes only the loaded origin, whether it is custom, and the plugin version',()=>{
    const states=load('plugin-responses.json').serverChoice as Record<string,ServerChoiceStatus>;
    expect(states.hosted).toEqual({origin:'https://app.openbacky.com',custom:false,version:SERVER_CHOICE_PLUGIN_VERSION});
    for(const state of Object.values(states)){
      expect(Object.keys(state).filter(key=>key!=='homeRoute').sort()).toEqual(['custom','origin','version']);
      if('homeRoute' in state){expect(state.custom).toBe(true);expect(new URL(state.homeRoute!).origin).toBe(state.homeRoute);}
      expect(new URL(state.origin).origin).toBe(state.origin);
      expect(state.version).toBe(SERVER_CHOICE_PLUGIN_VERSION);
    }
    const plugin=readFileSync(join(root,'android/app/src/main/java/app/openbacky/android/ServerChoicePlugin.kt'),'utf8');
    expect(plugin).toContain('@CapacitorPlugin(name = "ServerChoice")');
    expect(plugin).toContain(`const val VERSION = ${SERVER_CHOICE_PLUGIN_VERSION}`);
    for(const key of Object.keys(states.selfHostedAtHome))expect(plugin).toContain(`put("${key}"`);
    expect(plugin).not.toMatch(/token|cookie|credential|password/i);
  });
  test('overall progress includes confirmed bytes and a persistent batch identity',()=>{
    const progress:import('../src/lib/native-sync-contract').UploadBatchProgress=load('overall-upload-progress.json');
    expect(progress.batchId).toBe('fixture-batch');expect(progress.totalFiles).toBe(3);
    expect(progress.confirmedBytes).toBe(120);expect(progress.totalBytes).toBe(300);
    expect(Object.values(progress.counts).reduce((a,b)=>a+b,0)).toBe(progress.totalFiles);
    expect(JSON.stringify(progress)).not.toMatch(/content:|file:|token|secret|objectKey/);
  });
  test('fixtures exist and stay JSON objects',()=>{
    const files=readdirSync(dir).filter(name=>name.endsWith('.json')).sort();
    expect(files).toEqual([
      'destinations.json','device-auth-errors.json','device-enrollment.json','download-names.json','error-codes.json','google-sign-in.json','native-push.json',
      'overall-upload-progress.json','plugin-responses.json','room-state.json','upload-session.json','versions.json',
    ]);
    for(const file of files)expect(load(file)).toBeTypeOf('object');
  });

  test('pins versions, schema numbers and deep links',()=>{
    const versions=load('versions.json');
    expect(versions).toMatchObject({
      contractVersion:1,applicationId:ANDROID_APP_ID,minSdk:ANDROID_MIN_SDK,targetSdk:ANDROID_TARGET_SDK,compileSdk:ANDROID_COMPILE_SDK,
      capacitor:'8.0.0',androidGradlePlugin:'8.13.0',gradle:'8.14.3',kotlin:'2.2.20',room:'2.7.2',workManager:'2.12.0',
      sqliteDeviceSessionSchema:SQLITE_DEVICE_SESSION_SCHEMA,d1DeviceSessionMigration:D1_DEVICE_SESSION_MIGRATION,
      d1DeviceSessionSchema:D1_DEVICE_SESSION_SCHEMA,roomSchemaVersion:ROOM_SCHEMA_VERSION,enrollmentTtlMs:DEVICE_ENROLLMENT_TTL_MS,
      deviceSessionCap:DEVICE_SESSION_CAP,deepLinks:[...NATIVE_DEEP_LINKS],
    });
  });

  test('shares one error-code vocabulary',()=>{
    const codes=load('error-codes.json').codes as string[];
    expect(codes).toEqual([...NATIVE_ERROR_CODES]);
    for(const item of load('device-auth-errors.json').cases){
      expect(NATIVE_ERROR_CODES).toContain(item.body.code);
      expect(item.body.error).toBeTypeOf('string');
      expect(item.body.error.length).toBeGreaterThan(8);
    }
  });

  test('never stores or relists enrollment and device secrets',()=>{
    const fixture=load('device-enrollment.json');
    expect(fixture.activateRequest.cookies).toBeNull();
    expect(fixture.activateResponse.setCookie).toBeNull();
    expect(fixture.prepareResponse.body.enrollment.origin).toMatch(/^https:/);
    expect(fixture.activateResponse.body.deviceSession.scopes).toEqual([...DEVICE_SCOPES]);
    expect(fixture.activateResponse.body.deviceSession.accountId).toBe(fixture.storedEnrollmentRow.owner);
    expect(fixture.listResponse.body.deviceSessions[0].current).toBe(true);
    expect(JSON.stringify(fixture.storedEnrollmentRow)).not.toContain(fixture.prepareResponse.body.enrollment.token);
    expect(JSON.stringify(fixture.storedDeviceSessionRow)).not.toContain(fixture.activateResponse.body.deviceSession.secret);
    expect(JSON.stringify(fixture.listResponse)).not.toContain(fixture.activateResponse.body.deviceSession.secret);
    expect(JSON.stringify(fixture.listResponse)).not.toContain('token_hash');
  });

  test('keeps native push payloads generic and hosted-only by default',()=>{
    const fixture=load('native-push.json');
    expect(fixture.payload.data).toEqual({category:'inbox_changed',route:'/inbox'});
    expect(fixture.summaryPayload).toEqual({category:'inbox_changed',route:'/inbox',kind:'contribution',count:'20',media:'photos',target:'album'});
    for(const key of fixture.forbiddenPayloadKeys)expect(fixture.summaryPayload).not.toHaveProperty(key);
    const encoded=JSON.stringify(fixture.payload);
    for(const key of fixture.forbiddenPayloadKeys)expect(encoded).not.toContain(key);
    expect(JSON.stringify(fixture.storedPushRow)).not.toContain(fixture.registerRequest.body.token);
    expect(fixture.selfHostedAvailability.available).toBe(false);
    expect(fixture.hostedAvailability.mode).toBe('hosted-fcm');
  });

  test('reuses the existing upload session envelope',()=>{
    const completion: import('../src/lib/native-sync-contract').UploadCompletionInput=load('upload-session.json').completeRequest.body;
    expect(completion).toEqual({favourite:true});
    const session=load('upload-session.json').createResponse.body;
    expect(session.partSize).toBe(8*1024*1024);
    expect(session.transport).toBe('relay');
    expect(session.status).toBe('pending');
    expect(session).not.toHaveProperty('objectKey');
    expect(JSON.stringify(session)).not.toContain('signed');
  });

  test('locks plugin responses and Room transitions',()=>{
    const plugin=load('plugin-responses.json');
    const room=load('room-state.json');
    expect(plugin.webCapabilities).toEqual(WEB_CAPABILITIES);
    expect(plugin.defaultSettings).toEqual(DEFAULT_SYNC_SETTINGS);
    expect(plugin.status.stopped).toBe(false);
    expect(plugin.diagnostics.confirmedBytes).toBe(12582912);
    expect(JSON.stringify(plugin.diagnostics)).not.toContain('IMG_');
    expect(JSON.stringify(plugin.diagnostics)).not.toContain('content://');
    expect(plugin.status.counts).toEqual({queued:2,active:1,complete:4,waiting:0,blocked:0,failed:0});
    expect(room.states).toEqual([...UPLOAD_JOB_STATES]);
    expect(room.allowedTransitions.COMPLETE).toEqual([]);
    expect(room.allowedTransitions.CANCELLED).toEqual([]);
    expect(room.mediaIdentity.forbiddenIdentity).toEqual(['filesystemPath']);
  });

  test('download tracking is additive, local and exposes only safe summaries',()=>{
    const plugin=load('plugin-responses.json');expect(plugin.androidCapabilities.downloadTracking).toBe(true);
    expect(plugin.status.backupCounts.complete).toBeLessThan(plugin.status.counts.complete);
    for(const item of plugin.downloads.downloads)expect(Object.keys(item).sort()).toEqual(['createdAt','id','name','received','state','total']);
    const encoded=JSON.stringify(plugin.downloads);for(const key of ['content://','file://','cookie','url','secret','owner'])expect(encoded).not.toContain(key);
  });

  test('upload summaries expose the original filename without native paths or diagnostic leakage',()=>{
    const plugin=load('plugin-responses.json');
    const job: import('../src/lib/native-sync-contract').UploadJobSummary=plugin.jobPage.jobs[0];
    expect(job.name).toBe('IMG_20261018_10001.jpg');
    expect(job.sourceFolder).toEqual({id:'external:DCIM/Camera',name:'DCIM/Camera'});
    expect(job.updatedAt).toBe(1792569600000);
    for(const forbidden of ['content://','file://','uri','secret','token','objectKey'])expect(JSON.stringify(plugin.jobPage)).not.toContain(forbidden);
    expect(JSON.stringify(plugin.diagnostics)).not.toContain(job.name!);
  });

  test('device library exposes revisions and backup references without native URIs or secrets',()=>{
    const plugin=load('plugin-responses.json');expect(plugin.androidCapabilities.deviceLibrary).toBe(true);expect(plugin.androidCapabilities.deviceTrash).toBe(true);
    expect(plugin.androidCapabilities.deviceCleanup).toBe(true);
    const settings:import('../src/lib/native-sync-contract').DeviceCleanupSettings=plugin.deviceCleanupSettings;
    expect(settings).toEqual({retentionMonths:24,reminders:true});
    expect(plugin.deviceMedia.items[0].takenAt).toBe(1000);
    expect(plugin.deviceMedia.items[0].backups[0]).toMatchObject({state:'COMPLETE',entryId:'entry-42'});
    expect(plugin.deviceMedia.items[0].revision).toContain('\u001f');
    for(const forbidden of ['content://','file://','secret','token','objectKey'])expect(JSON.stringify(plugin.deviceMedia)).not.toContain(forbidden);
  });

  test('picked uploads report counts only, never sources, and target one album at most',()=>{
    const {pickUploads,androidCapabilities}=load('plugin-responses.json');
    expect(androidCapabilities.pickedUpload).toBe(true);
    expect(androidCapabilities.albumUpload).toBe(true);
    expect(androidCapabilities.albumPersonalCopy).toBe(true);
    expect(androidCapabilities.shareSheet).toBe(true);
    expect(pickUploads.albumRequest.alsoSaveToMyStorage).toBe(true);
    expect(androidCapabilities.folderBackup).toBe(true);
    expect(load('plugin-responses.json').localMediaFolders.folders[0]).toMatchObject({id:'external_primary:DCIM/Camera',images:24,videos:3});
    expect(WEB_CAPABILITIES.pickedUpload).toBe(false);
    expect(WEB_CAPABILITIES.albumUpload).toBe(false);
    expect(Object.keys(pickUploads.request.destination).sort()).toEqual(['connectorId','parentId']);
    const album=pickUploads.albumRequest.destination;
    expect(Object.keys(album).sort()).toEqual(['albumShareId','connectorId','parentId']);
    expect(album).toMatchObject({connectorId:null,parentId:null});
    expect(pickUploads.albumRequest.mimeTypes).toEqual(['image/*','video/*']);
    for(const key of ['queued','queuedWhilePaused','pickerCancelled','notEnrolled']){
      const result=pickUploads[key];
      expect(Object.keys(result).filter(name=>name!=='code').sort()).toEqual(['accepted','skipped','status']);
      if(result.code)expect(NATIVE_ERROR_CODES).toContain(result.code);
    }
    const {request:_request,albumRequest:_album,...results}=pickUploads,encoded=JSON.stringify(pickUploads);
    for(const forbidden of ['albumId','albumShareId'])expect(JSON.stringify(results)).not.toContain(forbidden);
    for(const forbidden of ['content://','folderShareId','guestInviteId','displayName'])expect(encoded).not.toContain(forbidden);
  });
});

test('local thumbnail pixel size is additive and keeps opaque identity/revision checks',()=>{
  const fixture=load('plugin-responses.json').deviceThumbnail;
  const request:import('../src/lib/native-sync-contract').DeviceThumbnailRequest=fixture.request;
  const legacy:import('../src/lib/native-sync-contract').DeviceThumbnailRequest=fixture.legacyRequest;
  expect(request.size).toBe(768);expect(legacy.size).toBeUndefined();expect(legacy.items).toEqual(request.items);
  expect(fixture.unavailable).toEqual({data:null});expect(JSON.stringify(request)).not.toMatch(/content:\/\/|token|objectKey/);
});

test('a device photo is selected by revision and returns only a one-use display ticket',()=>{
  const fixture=load('plugin-responses.json');
  const request:Parameters<import('../src/lib/native-sync-contract').NativeSyncPlugin['prepareDevicePhoto']>[0]=fixture.prepareDevicePhoto.request;
  const result:Awaited<ReturnType<import('../src/lib/native-sync-contract').NativeSyncPlugin['prepareDevicePhoto']>>=fixture.prepareDevicePhoto.response;
  const {id,revision,mime}=fixture.deviceMedia.items[0];
  expect(fixture.androidCapabilities.devicePhotoOriginal).toBe(true);expect(mime).toBe('image/jpeg');expect(request.items).toEqual([{id,revision}]);
  expect(Object.keys(result)).toEqual(['ticket']);expect(result.ticket).toMatch(/^[a-f0-9-]{36}$/);
  expect(fixture.prepareDevicePhoto.unavailable).toEqual({ticket:null});
});

test('video playback accepts a selected revision or an owned route and releases the display ticket',()=>{
  type Plugin=import('../src/lib/native-sync-contract').NativeSyncPlugin;
  const fixture=load('plugin-responses.json'),sample=fixture.prepareDeviceVideo;
  const inputs:Parameters<Plugin['prepareDeviceVideo']>[0][]=[sample.device,sample.stored];
  const result:Awaited<ReturnType<Plugin['prepareDeviceVideo']>>=sample.response;
  const release:Parameters<Plugin['releaseDeviceVideo']>[0]={ticket:result.ticket!};
  expect(fixture.androidCapabilities.deviceVideoPlayback).toBe(true);
  expect(inputs[0]).toEqual({items:[{id:'external_primary:43',revision:'fixture-video-revision'}]});
  expect(inputs[1]).toEqual({path:'/api/entries/11111111-1111-4111-8111-111111111111/viewer-local-original'});
  expect(release).toEqual(sample.response);expect(sample.unavailable).toEqual({ticket:null});
  expect(JSON.stringify(sample)).not.toMatch(/content:\/\/|objectKey|bearer/i);
});

test('Google bridge exchanges only a transient ID token for a server nonce',()=>{
 const fixture=load('google-sign-in.json');
 const request:Parameters<import('../src/lib/native-sync-contract').NativeGoogleSignInPlugin['signIn']>[0]=fixture.request;
 const result:Awaited<ReturnType<import('../src/lib/native-sync-contract').NativeGoogleSignInPlugin['signIn']>>=fixture.response;
 expect(request.nonce).toMatch(/^[A-Za-z0-9_-]{43}$/);expect(request.clientId).toEndWith('.apps.googleusercontent.com');
 expect(Object.keys(result)).toEqual(['credential']);expect(fixture.cancelCode).toBe('CANCELLED');
});
