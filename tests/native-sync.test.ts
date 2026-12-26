import {describe,expect,test} from 'bun:test';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ANDROID_NATIVE_CONTRACT_VERSION,DEFAULT_SYNC_SETTINGS,WEB_CAPABILITIES} from '../src/lib/native-sync-contract.ts';
import {
  applyNativeSystemBars,deviceAutoConnectOptedOut,enrollNativeDevice,isNativeSyncAvailable,listenNativeSyncStatus,NATIVE_PLUGIN_MISSING,nativeDeepLinkPath,
  nativeContractCompatible,nativeErrorCode,nativeErrorMessage,nativePickedUploadReady,NativeSync,pickedUploadMessage,setDeviceAutoConnectOptOut,shouldAutoConnect,signOutNativeDevice,
} from '../src/lib/native-sync.ts';

describe('native sync web wrapper',()=>{
  test('returns web capabilities without native Capacitor globals',async ()=>{
    expect(typeof (globalThis as {androidBridge?:unknown}).androidBridge).toBe('undefined');
    expect(isNativeSyncAvailable()).toBe(false);
    expect(()=>applyNativeSystemBars()).not.toThrow();
    expect(await NativeSync.getCapabilities()).toEqual(WEB_CAPABILITIES);
    expect(await NativeSync.getSettings()).toEqual(DEFAULT_SYNC_SETTINGS);
    expect(await NativeSync.scanNow()).toEqual({status:'accepted',accepted:0});
    expect(await NativeSync.exportDiagnostics()).toMatchObject({stopped:false,confirmedBytes:0,requestIds:[]});
    expect(await NativeSync.enableCollaborationPush()).toMatchObject({ok:false,pushRegistered:false,code:'PUSH_UNAVAILABLE'});
    expect(await NativeSync.listJobs({})).toEqual({jobs:[],nextCursor:null});
    expect(await NativeSync.getStatus()).toMatchObject({enrolled:false,origin:null,deviceSessionId:null});
    expect(await NativeSync.pickUploads({destination:{connectorId:null,parentId:null}})).toEqual({status:'ignored',accepted:0,skipped:0});
    expect(await nativePickedUploadReady()).toBe(false);
  });

  test('describes picked uploads honestly',()=>{
    expect(pickedUploadMessage({status:'ignored',accepted:0,skipped:0})).toBe('');
    expect(pickedUploadMessage({status:'accepted',accepted:1,skipped:0})).toBe('1 file queued. Uploads continue in the background, even if you leave the app.');
    expect(pickedUploadMessage({status:'accepted',accepted:3,skipped:2,code:'SYNC_PAUSED'})).toBe(
      '3 files queued. Uploads continue in the background, even if you leave the app. Device backup is paused, so they start when you resume it. 2 files could not be queued. Choose them again.',
    );
    expect(pickedUploadMessage({status:'accepted',accepted:0,skipped:1})).toBe('1 file could not be queued. Choose it again.');
    expect(pickedUploadMessage({status:'ignored',accepted:0,skipped:0,code:'SYNC_STOPPED'})).toContain('Device backup stopped on this phone.');
  });

  test('parses locked inbox and device-backup deep links',()=>{
    expect(nativeDeepLinkPath('openbacky://app/device-cleanup')).toBe('/device-cleanup');
    expect(nativeDeepLinkPath('openbacky://app/inbox')).toBe('/inbox');
    expect(nativeDeepLinkPath('https://localhost/device-backup')).toBe('/device-backup');
    expect(nativeDeepLinkPath('https://example.com/library')).toBeNull();
  });

  test('refuses enrollment when the native plugin is missing',async ()=>{
    await expect(enrollNativeDevice('This device')).rejects.toMatchObject({message:NATIVE_PLUGIN_MISSING});
    expect(await signOutNativeDevice()).toEqual({status:'accepted',accepted:0});
  });

  test('auto-connects only when disconnected, not stopped, and not opted out',()=>{
    const picked={pickedUpload:true,pluginVersion:ANDROID_NATIVE_CONTRACT_VERSION}, off={enrolled:false,stopped:false};
    expect(shouldAutoConnect(picked,off,false)).toBe(true);
    expect(shouldAutoConnect(picked,{enrolled:true,stopped:false},false)).toBe(false);
    expect(shouldAutoConnect(picked,{enrolled:false,stopped:true},false)).toBe(false);
    expect(shouldAutoConnect(picked,off,true)).toBe(false);
    expect(shouldAutoConnect({...picked,pickedUpload:false},off,false)).toBe(false);
  });

  test('phone backup needs an app inside the server contract range; the rest of the app keeps working',()=>{
    const off={enrolled:false,stopped:false};
    expect(nativeContractCompatible(ANDROID_NATIVE_CONTRACT_VERSION)).toBe(true);
    for(const version of [ANDROID_NATIVE_CONTRACT_VERSION-1,ANDROID_NATIVE_CONTRACT_VERSION+1]){
      expect(nativeContractCompatible(version)).toBe(false);
      expect(shouldAutoConnect({pickedUpload:true,pluginVersion:version},off,false)).toBe(false);
    }
  });

  test('remembers an explicit device disconnect until the next manual connect',()=>{
    const store=new Map<string,string>();
    const storage={getItem:(key:string)=>store.get(key)??null,setItem:(key:string,value:string)=>{store.set(key,value);},removeItem:(key:string)=>{store.delete(key);}} as unknown as Storage;
    expect(deviceAutoConnectOptedOut(storage)).toBe(false);
    setDeviceAutoConnectOptOut(true,storage);
    expect(deviceAutoConnectOptedOut(storage)).toBe(true);
    setDeviceAutoConnectOptOut(false,storage);
    expect(deviceAutoConnectOptedOut(storage)).toBe(false);
  });

  test('only a revoking sign-out opts the phone out of auto-connect',async ()=>{
    const store=new Map<string,string>();
    const storage={getItem:(key:string)=>store.get(key)??null,setItem:(key:string,value:string)=>{store.set(key,value);},removeItem:(key:string)=>{store.delete(key);}} as unknown as Storage;
    Object.defineProperty(globalThis,'localStorage',{value:storage,configurable:true,writable:true});
    expect(await signOutNativeDevice()).toEqual({status:'accepted',accepted:0});
    expect(deviceAutoConnectOptedOut()).toBe(false);
    expect(await signOutNativeDevice({forget:true})).toEqual({status:'accepted',accepted:0});
    expect(deviceAutoConnectOptedOut()).toBe(true);
  });

  test('maps native error codes to distinct recovery copy',()=>{
    expect(nativeErrorCode({code:'SYNC_NEEDS_DESTINATION'})).toBe('SYNC_NEEDS_DESTINATION');
    expect(nativeErrorCode({code:'not-a-code'})).toBeNull();
    expect(nativeErrorMessage('SYNC_BLOCKED_PERMISSION')).toContain('photos and videos');
    expect(nativeErrorMessage('DEVICE_AUTH_REVOKED')).toContain('no longer connected');
    expect(nativeErrorMessage('UPLOAD_QUOTA_EXCEEDED')).toContain('allowance is full');
    expect(nativeErrorMessage('SYNC_NEEDS_DESTINATION')).toContain('will not pick another location');
    expect(nativeErrorMessage('MEDIA_UNAVAILABLE')).toContain('no longer available');
    expect(nativeErrorMessage('UPLOAD_PROVIDER_UNCONFIRMED')).toContain('Retry');
    expect(nativeErrorMessage('SYNC_STOPPED')).toContain('were not deleted');
  });

  test('status listener delivers the web snapshot without native events',async ()=>{
    const seen:unknown[]=[];
    const stop=listenNativeSyncStatus(status=>seen.push(status));
    for(let i=0;i<8&&!seen.length;i++)await Promise.resolve();
    expect(seen[0]).toMatchObject({enrolled:false,origin:null,deviceSessionId:null});
    stop();
  });
});

describe('Android Gradle module graph',()=>{
  const root=join(import.meta.dir,'..');
  test('keeps sync-core free of Capacitor',()=>{
    const gradle=readFileSync(join(root,'android/sync-core/build.gradle.kts'),'utf8');
    const source=readFileSync(join(root,'android/sync-core/src/main/kotlin/app/openbacky/sync/SyncCore.kt'),'utf8');
    expect(gradle.toLowerCase()).not.toContain('capacitor');
    expect(source).not.toMatch(/capacitor/i);
    expect(source).toContain('CONTRACT_VERSION = 1');
  });

  test('wires plugin onto sync-core and Capacitor, and app onto the plugin',()=>{
    const settings=readFileSync(join(root,'android/settings.gradle.kts'),'utf8');
    const plugin=readFileSync(join(root,'android/capacitor-sync-plugin/build.gradle.kts'),'utf8');
    const app=readFileSync(join(root,'android/app/build.gradle.kts'),'utf8');
    expect(settings).toContain('include(":app")');
    expect(settings).toContain('include(":sync-core")');
    expect(settings).toContain('include(":capacitor-sync-plugin")');
    expect(plugin).toContain('implementation(project(":sync-core"))');
    expect(plugin).toContain('implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android');
    const pluginSource=readFileSync(join(root,'android/capacitor-sync-plugin/src/main/kotlin/app/openbacky/plugin/NativeSyncPlugin.kt'),'utf8');
    expect(pluginSource).toContain('/api/device-sessions/$id/activate');
    expect(pluginSource).toContain('postDelayed');
    expect(pluginSource).toContain('250');
    expect(pluginSource).toContain('includeExisting = true');
    // Sign-out and switching servers share one teardown, so neither can leave the other's state behind.
    expect(pluginSource).toContain('NativeSignOut.run(context, call.getBoolean("keepBackup") == true)');
    const signOut=readFileSync(join(root,'android/sync-core/src/main/kotlin/app/openbacky/sync/server/NativeSignOut.kt'),'utf8');
    for(const step of ['backupResume.signOut(keepBackup)','clearOnLogout()','scheduler.cancelAll()','backupMatching.stop()','DeviceCleanup(runtime).stop()','DownloadTracker(context).clear()','clearControlledState()'])expect(signOut).toContain(step);
    // Kept Auto Backup choices are read before the teardown wipes them; the server picker passes no account, so it forgets them.
    expect(signOut.indexOf('backupResume.signOut(')).toBeLessThan(signOut.indexOf('clearControlledState()'));
    expect(signOut).toContain('kotlinx.coroutines.runBlocking { run(context) }');
    // The owner comes from the server's activation answer, never from the page; only the Device backup screen opts out.
    expect(pluginSource).toMatch(/runtime\.repository\.enroll\([\s\S]*?session\.optString\("accountId"\)[\s\S]*?backupResume\.enrolled\(sessionId, sessionOrigin, accountId\)[\s\S]*?backupResume\.restore\(sessionOrigin, accountId, call\.getBoolean\("restoreBackup"\) != false\)/);
    expect(pluginSource).toContain('backupRestored = restored,');
    expect(pluginSource).toContain('enableCollaborationPush');
    expect(pluginSource).toContain('exportDiagnostics');
  });
});
