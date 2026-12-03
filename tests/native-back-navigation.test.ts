import {describe,expect,test} from 'bun:test';
import {readFileSync} from 'node:fs';
import {backTarget,closeTopBackLayer,hasBackLayer,isTabEntry,navigationHistoryState,navigationPhoneFolder,hasNavigationBack,registerBackLayer,type BackState} from '../src/lib/native-back-navigation';
import {dismissPreviewBack,registerPreviewBack} from '../src/lib/preview-back';

const album='0b5c3a8e-2f6d-4e1a-9c7b-1d2e3f4a5b6c',folder='1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d',parentFolder='2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e',share='3c4d5e6f-7a8b-4c9d-8e1f-2a3b4c5d6e7f';
const at=(address:string,state:Partial<BackState>={})=>{const url=new URL(address,'https://app.test');return backTarget({pathname:url.pathname,search:url.search,...state});};
const parentOf=(address:string,state?:Partial<BackState>)=>{const target=at(address,state);return target.kind==='parent'?target.path:target.kind;};
/** Presses Back until the app exits, following each target the way the page does. */
function chain(address:string){
  const steps=[address];
  for(let i=0;i<10;i++){const target=at(steps.at(-1)!);if(target.kind==='exit')return [...steps,'exit'];if(target.kind==='layer')throw Error('unexpected layer');steps.push(target.path);}
  throw Error('Back never exits: '+steps.join(' → '));
}

describe('backTarget: overlays and selection first',()=>{
  test('an open layer or selection closes before any page changes, even on Photos',()=>{
    for(const address of ['/library','/albums/'+album,'/you','/shared'])for(const state of [{layer:true},{selecting:true},{layer:true,selecting:true}])expect(at(address,state)).toEqual({kind:'layer'});
  });
  test('signed-out, public and guest pages exit, unless a layer is open',()=>{
    for(const address of ['/login','/s/abc','/guest/'+album,'/albums/'+album])expect(at(address,{signedIn:false})).toEqual({kind:'exit'});
    expect(at('/login',{signedIn:false,layer:true})).toEqual({kind:'layer'});
  });
});

describe('backTarget: Photos is the start destination',()=>{
  test('plain Photos exits',()=>{
    for(const address of ['/','/library','/library/','/library?mode=media'])expect(at(address)).toEqual({kind:'exit'});
  });
  test('Photos view preferences (sort, grouping, layout) still exit; they are how Photos looks, not a place',()=>{
    for(const address of ['/library?sort=uploaded','/library?sort=name&direction=asc','/library?group=day','/library?layout=list'])expect(at(address)).toEqual({kind:'exit'});
  });
  test('Photos with a filter, search, storage or household scope goes back to plain Photos first',()=>{
    for(const address of ['/library?favourite=1','/library?tag=beach','/library?from=2024-01-01','/library?filterName=x','/library?fileType=video','/library?q=cat','/library?storage=managed','/library?storage=all','/library?household=1','/recent'])expect([address,at(address)]).toEqual([address,{kind:'home',path:'/library'}]);
  });
});

describe('backTarget: tab roots go to Photos',()=>{
  test('Albums, Files, Shared, Backup and You roots go straight to Photos',()=>{
    for(const address of ['/albums','/albums?sort=name','/library?mode=files','/library?mode=documents','/library?mode=files&storage=managed','/shared','/shared?show=links','/shares','/device-backup','/you','/search?q=dog','/unknown-page'])expect([address,at(address)]).toEqual([address,{kind:'home',path:'/library'}]);
  });
});

describe('backTarget: up one level inside a tab',()=>{
  test('an album goes to the Albums list, carrying the list\'s own view back unprefixed',()=>{
    expect(parentOf('/albums/'+album)).toBe('/albums');
    expect(parentOf(`/albums/${album}?list.sort=name&list.archived=1&sort=oldest`)).toBe('/albums?sort=name&archived=1');
  });
  test('a received album or folder goes to the Shared root',()=>{
    expect(parentOf(`/albums/${album}?share=${share}`)).toBe('/shared');
    expect(parentOf(`/library?share=${share}`)).toBe('/shared');
    expect(parentOf(`/library/${folder}?mode=files&share=${share}`)).toBe('/shared');
    expect(parentOf(`/library/${folder}?mode=files&share=${share}`,{folderParent:parentFolder})).toBe(`/library/${parentFolder}?mode=files&share=${share}`);
    expect(parentOf('/received/'+share)).toBe('/shared');
  });
  test('a folder goes to its parent folder, then the Files root, keeping its storage and mode',()=>{
    expect(parentOf(`/library/${folder}?mode=files`,{folderParent:parentFolder})).toBe(`/library/${parentFolder}?mode=files`);
    expect(parentOf(`/library/${folder}?mode=documents&storage=managed&sort=name`,{folderParent:parentFolder})).toBe(`/library/${parentFolder}?mode=documents&storage=managed`);
    expect(parentOf(`/library/${folder}?mode=files`)).toBe('/library?mode=files');
    expect(parentOf(`/library/${folder}?mode=files`,{folderParent:null})).toBe('/library?mode=files');
    expect(parentOf(`/library/${folder}`)).toBe('/library?mode=files');
    expect(parentOf(`/library/${folder}?mode=documents&storage=${share}`)).toBe(`/library?mode=documents&storage=${share}`);
  });
  test('household folders keep their access inside the share and drop it at the Files root',()=>{
    expect(parentOf(`/library/${folder}?mode=files&household=1&folderShare=${share}`,{folderParent:parentFolder})).toBe(`/library/${parentFolder}?mode=files&household=1&folderShare=${share}`);
    expect(parentOf(`/library/${folder}?mode=files&household=1&folderShare=${share}`)).toBe('/library?mode=files');
  });
  test('an unusable folder parent falls back to the Files root',()=>{
    expect(parentOf(`/library/${folder}?mode=files`,{folderParent:'../admin'})).toBe('/library?mode=files');
  });
  test('a You section goes to You; Free up space goes to Storage, as its back arrow does',()=>{
    for(const address of ['/storage','/trash','/account','/billing','/inbox','/users','/activity','/operations','/config','/connectors','/storage/'])expect([address,parentOf(address)]).toEqual([address,'/you']);
    expect(parentOf('/storage/free-up-space')).toBe('/storage');
    expect(parentOf('/storage/free-up-space?location=managed')).toBe('/storage');
  });
  test('Backup sub-pages go to the Backup root, which follows its own origin',()=>{
    expect(parentOf('/device-backup?tab=phone')).toBe('/device-backup');
    expect(parentOf('/device-backup?tab=phone&task=gallery')).toBe('/device-backup?tab=phone');
    expect(parentOf('/device-backup?tab=phone&task=album')).toBe('/device-backup?tab=phone');
    expect(parentOf('/device-backup?from=you&tab=phone&task=gallery')).toBe('/device-backup?from=you&tab=phone');
    expect(parentOf('/device-backup?from=you&tab=phone')).toBe('/device-backup?from=you');
    expect(parentOf('/device-backup?from=you')).toBe('/you');
    expect(parentOf('/device-backup?from=storage')).toBe('/storage');
    expect(parentOf('/device-backup?from=free-up-space')).toBe('/storage/free-up-space');
    expect(parentOf('/device-backup?from=elsewhere')).toBe('home');
  });
  test('phone cleanup returns to where it was opened',()=>{
    expect(parentOf('/device-cleanup')).toBe('/device-backup');
    expect(parentOf('/device-cleanup?backup=you')).toBe('/device-backup?from=you');
    expect(parentOf('/device-cleanup?from=you')).toBe('/you');
    expect(parentOf('/device-cleanup?from=storage')).toBe('/storage/free-up-space');
  });
});

describe('backTarget: every path ends by exiting from Photos',()=>{
  test('deep links and notifications retrace their section root, then Photos, then exit',()=>{
    expect(chain('/albums/'+album)).toEqual(['/albums/'+album,'/albums','/library','exit']);
    expect(chain('/received/'+share)).toEqual(['/received/'+share,'/shared','/library','exit']);
    expect(chain(`/albums/${album}?share=${share}`)).toEqual([`/albums/${album}?share=${share}`,'/shared','/library','exit']);
    expect(chain('/inbox')).toEqual(['/inbox','/you','/library','exit']);
    expect(chain('/device-backup')).toEqual(['/device-backup','/library','exit']);
    expect(chain('/device-cleanup')).toEqual(['/device-cleanup','/device-backup','/library','exit']);
    expect(chain(`/library/${folder}?mode=files`)).toEqual([`/library/${folder}?mode=files`,'/library?mode=files','/library','exit']);
    expect(chain('/storage/free-up-space')).toEqual(['/storage/free-up-space','/storage','/you','/library','exit']);
    expect(chain('/device-cleanup?backup=you')).toEqual(['/device-cleanup?backup=you','/device-backup?from=you','/you','/library','exit']);
    expect(chain('/device-backup?from=you&tab=phone&task=gallery')).toEqual(['/device-backup?from=you&tab=phone&task=gallery','/device-backup?from=you&tab=phone','/device-backup?from=you','/you','/library','exit']);
  });
  test('Back never consults history, so a long visit still exits within a few presses',()=>{
    for(const address of ['/albums','/library?mode=files','/shared?show=links','/device-backup','/you','/library?favourite=1','/billing','/search?q=x'])expect(chain(address).length).toBeLessThanOrEqual(4);
  });
});

describe('web tab history',()=>{
  const scope='account:own';
  test('the entry a tab switch pushes from Photos stays marked through later tab replacements',()=>{
    const photos=navigationHistoryState(null,scope);
    const albums=navigationHistoryState(photos,scope,true,'',true);
    expect(isTabEntry(photos,scope)).toBe(false);
    expect(isTabEntry(albums,scope)).toBe(true);
    const files=navigationHistoryState(albums,scope);
    expect(isTabEntry(files,scope)).toBe(true);
    expect(hasNavigationBack(files,scope)).toBe(true);
  });
  test('drilling down inside a tab pushes an ordinary entry',()=>{
    const albums=navigationHistoryState(navigationHistoryState(null,scope),scope,true,'',true);
    const opened=navigationHistoryState(albums,scope,true);
    expect(isTabEntry(opened,scope)).toBe(false);
    expect(hasNavigationBack(opened,scope)).toBe(true);
  });
  test('a tab mark from another account or space, or without an entry beneath it, is ignored',()=>{
    const albums=navigationHistoryState(navigationHistoryState(null,scope),scope,true,'',true);
    expect(isTabEntry(albums,'account:household')).toBe(false);
    expect(isTabEntry({openbackyNavigation:{scope,depth:0,tab:true}},scope)).toBe(false);
    expect(isTabEntry({openbackyNavigation:{scope,depth:1,tab:'yes'}},scope)).toBe(false);
  });
});

describe('page wiring',()=>{
  test('the Android Back listener decides with backTarget and never walks browser history',()=>{
    const page=readFileSync('src/routes/+page.svelte','utf8');
    const handler=page.slice(page.indexOf('const nativeBack=()=>{'),page.indexOf("App.addListener('backButton',nativeBack)"));
    expect(handler).toContain('backTarget({');
    expect(handler).toContain('App.exitApp()');
    expect(handler).not.toContain('history.back(');
    expect(handler).toContain("history.replaceState(history.state,'',target.path)");
  });
  test('album and album-list selection are Back layers',()=>{
    const albums=readFileSync('src/lib/Albums.svelte','utf8');
    expect(albums).toContain('syncSelectionBack(effectiveSelection||selectingAlbums||selectedAlbums.size>0)');
    expect(albums).toContain('releaseSelectionBack=registerBackLayer(');
  });
});

describe('native back navigation',()=>{
  test('tracks app pushes while replacements preserve the same back destination',()=>{
    const root=navigationHistoryState({router:'preserved'},'account:own');
    expect(hasNavigationBack(root,'account:own')).toBe(false);
    const files=navigationHistoryState(root,'account:own',true),normalized=navigationHistoryState(files,'account:own');
    expect(normalized).toEqual(files);
    expect(normalized.router).toBe('preserved');
    expect(hasNavigationBack(normalized,'account:own')).toBe(true);
    expect(hasNavigationBack(root,'account:own')).toBe(false);
  });

  test('does not adopt login, another account or another space history',()=>{
    const visited=navigationHistoryState(navigationHistoryState(null,'account:own'),'account:own',true);
    for(const scope of ['other:own','account:household']){
      expect(hasNavigationBack(visited,scope)).toBe(false);
      expect(hasNavigationBack(navigationHistoryState(visited,scope,true),scope)).toBe(false);
    }
    expect(hasNavigationBack(navigationHistoryState(null,'account:own',true),'account:own')).toBe(false);
  });

  test('keeps the folder filter on its gallery history entry and within its scope',()=>{
    const scope='account:own',folder='external:DCIM/Camera';
    const upload=navigationHistoryState(null,scope);
    const gallery=navigationHistoryState(upload,scope,true,folder);
    expect(hasNavigationBack(gallery,scope)).toBe(true);
    expect(navigationPhoneFolder(gallery,scope)).toBe(folder);
    expect(navigationPhoneFolder(gallery,'other:own')).toBe('');
    expect(navigationPhoneFolder(gallery,'account:household')).toBe('');
    expect(navigationPhoneFolder(upload,scope)).toBe('');
    expect(navigationPhoneFolder(navigationHistoryState(gallery,scope,true),scope)).toBe('');
  });

  test('ignores malformed history metadata',()=>{
    for(const depth of [-1,1.5,Infinity,'1',null])expect(hasNavigationBack({openbackyNavigation:{scope:'account:own',depth}},'account:own')).toBe(false);
  });
});

describe('layered Back',()=>{
  test('closes only the topmost layer: a viewer sheet, then the viewer, then the page',()=>{
    const closed:string[]=[];
    const releaseViewer=registerBackLayer(()=>{closed.push('viewer');releaseViewer();});
    const releaseSheet=registerBackLayer(()=>{closed.push('details');releaseSheet();});
    try{
      expect(closeTopBackLayer()).toBe(true);
      expect(closed).toEqual(['details']);
      expect(hasBackLayer()).toBe(true);
      expect(closeTopBackLayer()).toBe(true);
      expect(closed).toEqual(['details','viewer']);
      expect(hasBackLayer()).toBe(false);
      expect(closeTopBackLayer()).toBe(false);
    }finally{releaseViewer();releaseSheet();}
  });

  test('a layer closed another way (its close button) leaves the stack, so Back reaches the one beneath',()=>{
    const closed:string[]=[];
    const releaseSearch=registerBackLayer(()=>{closed.push('search');releaseSearch();});
    const releaseAdd=registerBackLayer(()=>closed.push('add'));
    try{
      releaseAdd();releaseAdd();
      expect(closeTopBackLayer()).toBe(true);
      expect(closed).toEqual(['search']);
      expect(closeTopBackLayer()).toBe(false);
    }finally{releaseSearch();releaseAdd();}
  });

  test('the viewer’s original names share the same stack',()=>{
    const closed:string[]=[];
    const releaseViewer=registerPreviewBack(()=>{closed.push('viewer');releaseViewer();});
    const releaseSheet=registerBackLayer(()=>{closed.push('playback');releaseSheet();});
    try{
      expect(dismissPreviewBack()).toBe(true);
      expect(closeTopBackLayer()).toBe(true);
      expect(closed).toEqual(['playback','viewer']);
    }finally{releaseViewer();releaseSheet();}
  });

  test('the shell Sheet and the viewer sheets register as they open, so every sheet built on them inherits Back',()=>{
    const sheet=readFileSync('src/lib/shell/Sheet.svelte','utf8'),viewer=readFileSync('src/lib/viewer-sheet.ts','utf8');
    expect(sheet).toContain('registerBackLayer(close)');
    expect(sheet).toContain('drag(handle,');// touch capture is handled in drag() (see animation-gesture.test.ts)
    expect(sheet).toMatch(/class="shell-sheet-backdrop"[^>]*onclick=\{close\}/);
    expect(viewer).toContain('registerBackLayer(()=>options.onClose())');
    expect(viewer).toContain('drag(handle,');
  });
});
