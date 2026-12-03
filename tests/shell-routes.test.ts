import {describe,expect,test} from 'bun:test';
import {addressRoute,backupBack,backupOrigin,cleanupOrigin,readBackupOrigins,writeBackupOrigins,barTabs,canonicalAddress,recentAddress,isNativeHome,nativeHomePath,nativeHomeTab,sharedAddress,sharedSideOf,shellTab,tabDirection,tabForAddress,youSections} from '../src/lib/shell-routes';
import {allowed,barDestinationIds,drawerDestinations,drawerIds,youDestinations,type DestinationContext} from '../src/lib/shell-destinations';

const folder='0f4f5f2e-8f0c-4a6b-9a55-6d7e4c3b2a10';

describe('shell route table',()=>{
  test('every address lands on its tab',()=>{
    const table:[string,string,string|null][]=[
      ['/','',' photos'],['/library','','photos'],['/library','?mode=media','photos'],['/library/','?storage=managed','photos'],
      ['/library','?mode=documents','files'],['/library','?mode=files','files'],['/library/'+folder,'','files'],['/library/'+folder,'?mode=documents','files'],
      ['/recent','','photos'],
      ['/albums','','albums'],['/albums/'+folder,'','albums'],
      ['/shared','','shared'],['/shared','?show=links','shared'],['/received','','shared'],['/received/'+folder,'','shared'],['/shares','?sort=name','shared'],
      ['/you','',null],['/storage','',null],['/storage/free-up-space','',null],['/trash','',null],['/users','',null],['/billing','',null],['/activity','',null],['/operations','',null],['/account','',null],['/config','',null],['/inbox','',null],['/search','',null],
      ['/device-backup','',null],['/device-cleanup','',null],
    ];
    for(const [path,search,tab] of table)expect([path,search,tabForAddress(path,search)]).toEqual([path,search,tab?.trim()??null]);
  });

  test('Backup is a tab only where native backup runs',()=>{
    expect(tabForAddress('/device-backup','',true)).toBe('backup');
    expect(tabForAddress('/device-cleanup','',true)).toBe('backup');
    expect(tabForAddress('/device-backup','',false)).toBeNull();
    expect(barTabs(false)).toEqual(['photos','albums','files','shared']);
    expect(barTabs(true)).toEqual(['photos','albums','files','shared','backup']);
  });

  test('old addresses move to their new homes and keep their view state',()=>{
    expect(canonicalAddress('/received')).toBe('/shared');
    expect(canonicalAddress('/received/')).toBe('/shared');
    expect(canonicalAddress('/shares')).toBe('/shared?show=links');
    expect(canonicalAddress('/shares','?sort=name&direction=asc')).toBe('/shared?show=links&sort=name&direction=asc');
    expect(canonicalAddress('/library/'+folder)).toBe('/library/'+folder+'?mode=files');
    expect(canonicalAddress('/library/'+folder,'?storage=managed')).toBe('/library/'+folder+'?storage=managed&mode=files');
    for(const [path,search] of [['/received/'+folder,''],['/shared',''],['/library',''],['/library/'+folder,'?mode=documents'],['/albums',''],['/storage',''],['/you','']])
      expect([path,canonicalAddress(path,search)]).toEqual([path,null]);
  });

  test('Recent is Photos with Recently added on',()=>{
    expect(addressRoute('/recent')).toEqual({view:'files',libraryMode:'media',parent:null});
    expect(canonicalAddress('/recent')).toBe('/library?sort=uploaded');
    expect(canonicalAddress('/recent/','?storage=managed&direction=asc&mode=files')).toBe('/library?storage=managed&sort=uploaded');
    expect(recentAddress()).toBe('/library?sort=uploaded');
    expect(shellTab({view:'recent'})).toBeNull();
  });

  test('the Shared sides read and write one parameter',()=>{
    expect(sharedSideOf(new URLSearchParams())).toBe('received');
    expect(sharedSideOf(new URLSearchParams('show=links'))).toBe('links');
    expect(sharedAddress('links',new URLSearchParams('show=links&sort=name'))).toBe('/shared?show=links&sort=name');
    expect(sharedAddress('received',new URLSearchParams('show=links'))).toBe('/shared');
    expect(addressRoute('/shared','?show=links').view).toBe('shares');
    expect(addressRoute('/shared').view).toBe('received');
  });

  test('a folder always opens in Files',()=>{
    expect(addressRoute('/library/'+folder)).toEqual({view:'files',libraryMode:'files',parent:folder});
    expect(shellTab({view:'files',libraryMode:'media',parent:folder})).toBe('files');
  });

  test('tab changes move by bar order',()=>{
    expect(tabDirection('photos','files')).toBe('forward');
    expect(tabDirection('shared','albums')).toBe('back');
    expect(tabDirection('photos','photos')).toBe('sideways');
    expect(tabDirection(null,'albums')).toBe('sideways');
  });

  test('the native home is Photos, defined once',()=>{
    expect(nativeHomePath).toBe('/library');
    expect(tabForAddress(nativeHomePath)).toBe(nativeHomeTab);
    expect(isNativeHome('/library')).toBe(true);expect(isNativeHome('/')).toBe(true);expect(isNativeHome('/library','?mode=media')).toBe(true);
    expect(isNativeHome('/library','?mode=files')).toBe(false);expect(isNativeHome('/library','?storage=managed')).toBe(false);expect(isNativeHome('/albums')).toBe(false);
    expect(youSections.has('storage')).toBe(true);
  });
});

const contexts:Record<string,DestinationContext>={
  'self-hosted member':{role:'USER',isSuperadmin:false,authProvider:'native',nativePlatform:false,nativeSync:false},
  'self-hosted admin':{role:'ADMIN',isSuperadmin:false,authProvider:'native',nativePlatform:false,nativeSync:false},
  'hosted member on the web':{role:'USER',isSuperadmin:false,authProvider:'magic',nativePlatform:false,nativeSync:false},
  'hosted superadmin on the web':{role:'ADMIN',isSuperadmin:true,authProvider:'magic',nativePlatform:false,nativeSync:false},
  'hosted member on Android':{role:'USER',isSuperadmin:false,authProvider:'magic',nativePlatform:true,nativeSync:true},
  'hosted admin on Android':{role:'ADMIN',isSuperadmin:false,authProvider:'magic',nativePlatform:true,nativeSync:true},
};

describe('You page reachability',()=>{
  for(const [name,context] of Object.entries(contexts))test(name+': every drawer destination is on You or in the bar, with the drawer gating',()=>{
    const you=new Set(youDestinations(context).flatMap(group=>group.items.map(item=>item.id)));
    const drawer=drawerDestinations(context).map(item=>item.id);
    for(const id of drawer)expect([id,you.has(id)||barDestinationIds.has(id)]).toEqual([id,true]);
    // Nothing gated out of the drawer appears on You.
    for(const id of drawerIds)if(!drawer.includes(id))expect([id,you.has(id)]).toEqual([id,false]);
  });

  test('gating matches the drawer rules',()=>{
    const {['self-hosted member']:member,['self-hosted admin']:admin,['hosted superadmin on the web']:superadmin,['hosted member on Android']:android,['hosted member on the web']:hostedWeb}=contexts;
    expect(allowed('users',member)).toBe(false);expect(allowed('users',admin)).toBe(true);
    expect(allowed('operations',member)).toBe(false);expect(allowed('operations',admin)).toBe(true);
    expect(allowed('config',admin)).toBe(false);expect(allowed('config',superadmin)).toBe(true);
    expect(allowed('billing',member)).toBe(false);expect(allowed('billing',hostedWeb)).toBe(true);expect(allowed('billing',android)).toBe(false);
    expect(allowed('device-backup',hostedWeb)).toBe(false);expect(allowed('device-backup',android)).toBe(true);
    for(const id of ['inbox','storage','trash','activity','account'] as const)for(const context of Object.values(contexts))expect(allowed(id,context)).toBe(true);
  });
});

describe('Backup back arrow',()=>{
  test('the Backup tab has no back arrow; You and Storage lead back there',()=>{
    expect(backupBack('device-backup','tab')).toBeNull();
    expect(backupBack('device-backup','you')).toEqual({label:'Back to You',to:'you'});
    expect(backupBack('device-backup','storage')).toEqual({label:'Back to Storage',to:'storage'});
    for(const from of ['tab','you','storage'] as const)expect(backupBack('device-backup',from,true)).toEqual({label:'Back to On this phone',to:'phone'});
  });
  test('phone cleanup returns to where it was opened',()=>{
    expect(backupBack('device-cleanup','free-up-space')).toEqual({label:'Back to Free up space',to:'free-up-space'});
    expect(backupBack('device-cleanup','you')).toEqual({label:'Back to You',to:'you'});
    expect(backupBack('device-cleanup','storage')).toEqual({label:'Back to Storage',to:'storage'});
    expect(backupBack('device-cleanup','tab')).toEqual({label:'Back to Backup',to:'device-backup'});
  });
  test('origins outside the known pages count as the tab',()=>{
    for(const from of ['you','storage','free-up-space'])expect(backupOrigin(from)).toBe(from as never);
    for(const from of ['files','albums','device-backup','',"you'"])expect(backupOrigin(from)).toBe('tab');
  });
  const address=(view:string,origins:Parameters<typeof writeBackupOrigins>[1])=>{const params=new URLSearchParams();writeBackupOrigins(view,origins,params);return params.toString();};
  test('origins survive a reload through the address',()=>{
    for(const backup of ['tab','you','storage','free-up-space'] as const)for(const cleanup of ['free-up-space','you','device-backup'] as const)for(const view of ['device-backup','device-cleanup']){
      const read=readBackupOrigins(view,new URLSearchParams(address(view,{backup,cleanup})));
      if(view==='device-backup')expect(read.backup).toBe(backup);
      else{expect(read.cleanup).toBe(cleanup);if(cleanup==='device-backup')expect(read.backup).toBe(backup);}
    }
    expect(address('device-backup',{backup:'tab',cleanup:'device-backup'})).toBe('');
    expect(address('device-backup',{backup:'you',cleanup:'device-backup'})).toBe('from=you');
    // Free up space keeps its older spelling, so existing addresses still work.
    expect(address('device-cleanup',{backup:'tab',cleanup:'free-up-space'})).toBe('from=storage');
    expect(address('device-cleanup',{backup:'you',cleanup:'device-backup'})).toBe('backup=you');
    expect(address('files',{backup:'you',cleanup:'you'})).toBe('');
  });
  test('Backup, then cleanup, then back keeps the arrow to You',()=>{
    const cleanup=readBackupOrigins('device-cleanup',new URLSearchParams(address('device-cleanup',{backup:'you',cleanup:cleanupOrigin('device-backup')})));
    expect(backupBack('device-cleanup',cleanup.cleanup==='device-backup'?'tab':cleanup.cleanup)).toEqual({label:'Back to Backup',to:'device-backup'});
    expect(backupBack('device-backup',readBackupOrigins('device-backup',new URLSearchParams(address('device-backup',cleanup))).backup)).toEqual({label:'Back to You',to:'you'});
  });
  test('unknown or hostile origins read as the Backup tab',()=>{
    for(const value of ['https://example.test','//evil','files','tab','STORAGE',''])for(const key of ['from','backup']){
      const params=new URLSearchParams({[key]:value});
      expect(readBackupOrigins('device-backup',params).backup).toBe('tab');
      expect(readBackupOrigins('device-cleanup',params)).toEqual({backup:'tab',cleanup:'device-backup'});
    }
    expect(cleanupOrigin('free-up-space')).toBe('free-up-space');expect(cleanupOrigin('you')).toBe('you');expect(cleanupOrigin('albums')).toBe('device-backup');
  });
});
