import {describe,expect,test} from 'bun:test';
import {desktopQuery,phoneQuery,shellLayout,tabletQuery} from '../src/lib/shell-layout';
import {addressRoute,barTabs,shellTab} from '../src/lib/shell-routes';
import {opensInPlace,sidebarAccountIds,sidebarHref,sidebarSections,youDestinations,type DestinationContext} from '../src/lib/shell-destinations';
import {ignoreShortcut,sequenceTimeout,shortcutGroups,shortcutReader} from '../src/lib/shortcuts';
import {refusalNotice,carriesFiles,dragDepth,dropDecision,pageUploadDestination,type PageState} from '../src/lib/drop-upload';
import {uploadsDestination} from '../src/lib/upload-preference';

describe('shell layout breakpoints',()=>{
  test('phones up to 720px, tablets below 1024px, desktops from 1024px, with no gap between',()=>{
    expect(shellLayout(320)).toBe('phone');expect(shellLayout(720)).toBe('phone');
    expect(shellLayout(720.5)).toBe('tablet');expect(shellLayout(768)).toBe('tablet');expect(shellLayout(1023.9)).toBe('tablet');
    expect(shellLayout(1024)).toBe('desktop');expect(shellLayout(1920)).toBe('desktop');
  });
  test('the media queries name the same edges',()=>{
    expect(phoneQuery).toBe('(width <= 720px)');expect(tabletQuery).toBe('(720px < width < 1024px)');expect(desktopQuery).toBe('(width >= 1024px)');
  });
});

const contexts:Record<string,DestinationContext>={
  'self-hosted member':{role:'USER',isSuperadmin:false,authProvider:'native',nativePlatform:false,nativeSync:false},
  'self-hosted admin':{role:'ADMIN',isSuperadmin:false,authProvider:'native',nativePlatform:false,nativeSync:false},
  'hosted superadmin on the web':{role:'ADMIN',isSuperadmin:true,authProvider:'magic',nativePlatform:false,nativeSync:false},
  'hosted member on an Android tablet':{role:'USER',isSuperadmin:false,authProvider:'magic',nativePlatform:true,nativeSync:true},
};

describe('sidebar',()=>{
  for(const [name,context] of Object.entries(contexts))test(name+': the bar tabs plus every You destination except those behind the account button, each once, with You gating',()=>{
    const sections=sidebarSections(context),items=sections.flatMap(section=>section.items);
    expect(sections[0].label).toBe('Library');
    expect(sections[0].items.map(item=>item.tab)).toEqual(['photos','files']);
    const tabs=items.flatMap(item=>item.tab?[item.tab]:[]);
    expect(new Set(tabs)).toEqual(new Set(barTabs(false)));
    const you=youDestinations(context).flatMap(group=>group.items.map(item=>item.id)).filter(id=>!sidebarAccountIds.has(id));
    expect(new Set(items.flatMap(item=>item.destination?[item.destination]:[]))).toEqual(new Set(you));
    expect(sections[1].items.map(item=>item.key)).toEqual(['albums','shared','inbox']);
    for(const section of sections)expect(section.items.length).toBeGreaterThan(0);
    expect(new Set(items.map(item=>item.key)).size).toBe(items.length);
  });
  test('gated pages stay out for members and appear for administrators',()=>{
    const keys=(context:DestinationContext)=>sidebarSections(context).flatMap(section=>section.items.map(item=>item.key));
    expect(keys(contexts['self-hosted member'])).not.toContain('users');
    expect(keys(contexts['self-hosted member'])).not.toContain('config');
    expect(keys(contexts['self-hosted admin'])).toContain('users');
    expect(keys(contexts['hosted superadmin on the web'])).toContain('config');
    expect(keys(contexts['hosted superadmin on the web'])).toContain('billing');
    expect(keys(contexts['hosted member on an Android tablet'])).not.toContain('billing');
    expect(keys(contexts['hosted member on an Android tablet']).filter(key=>key==='device-backup')).toHaveLength(1);
  });
});

const field=(selector:string)=>({closest:(query:string)=>query.split(',').some(part=>part===selector)?{}:null});
describe('keyboard shortcuts',()=>{
  test('never take keys from fields, modifiers, compositions, repeats or open dialogs',()=>{
    expect(ignoreShortcut({key:'/',target:field('input') as unknown as EventTarget})).toBe(true);
    expect(ignoreShortcut({key:'/',target:field('textarea') as unknown as EventTarget})).toBe(true);
    expect(ignoreShortcut({key:'/',target:field('[role=combobox]') as unknown as EventTarget})).toBe(true);
    expect(ignoreShortcut({key:'/',target:field('[contenteditable=true]') as unknown as EventTarget})).toBe(true);
    expect(ignoreShortcut({key:'/',target:field('button') as unknown as EventTarget})).toBe(false);
    expect(ignoreShortcut({key:'g',ctrlKey:true})).toBe(true);expect(ignoreShortcut({key:'g',metaKey:true})).toBe(true);expect(ignoreShortcut({key:'g',altKey:true})).toBe(true);
    expect(ignoreShortcut({key:'g',isComposing:true})).toBe(true);expect(ignoreShortcut({key:'g',repeat:true})).toBe(true);
    expect(ignoreShortcut({key:'g',defaultPrevented:true})).toBe(true);
    expect(ignoreShortcut({key:'g'},true)).toBe(true);
  });
  test('single keys and g sequences',()=>{
    let time=0;const read=shortcutReader(()=>time);
    expect(read({key:'/'})).toEqual({kind:'search'});
    expect(read({key:'?'})).toEqual({kind:'help'});
    expect(read({key:'u'})).toEqual({kind:'add'});
    expect(read({key:'g'})).toBeNull();expect(read({key:'p'})).toEqual({kind:'tab',tab:'photos'});
    expect(read({key:'g'})).toBeNull();expect(read({key:'a'})).toEqual({kind:'tab',tab:'albums'});
    expect(read({key:'g'})).toBeNull();expect(read({key:'F'})).toEqual({kind:'tab',tab:'files'});
    expect(read({key:'g'})).toBeNull();expect(read({key:'s'})).toEqual({kind:'tab',tab:'shared'});
    expect(read({key:'g'})).toBeNull();expect(read({key:'i'})).toEqual({kind:'inbox'});
    expect(read({key:'g'})).toBeNull();expect(read({key:'y'})).toEqual({kind:'you'});
    // A plain p is nothing; an unknown second key ends the sequence.
    expect(read({key:'p'})).toBeNull();
    expect(read({key:'g'})).toBeNull();expect(read({key:'x'})).toBeNull();expect(read({key:'p'})).toBeNull();
  });
  test('a sequence expires and a field in between cancels it',()=>{
    let time=0;const read=shortcutReader(()=>time);
    read({key:'g'});time=sequenceTimeout+1;expect(read({key:'p'})).toBeNull();
    time=0;read({key:'g'});expect(read({key:'p',target:field('input') as unknown as EventTarget})).toBeNull();expect(read({key:'p'})).toBeNull();
  });
  test('the shortcut sheet documents every app action and the viewer keys',()=>{
    const rows=shortcutGroups.flatMap(group=>group.rows.map(row=>row.keys.join(' ')));
    for(const keys of ['/','?','u','g p','g f','g a','g s','g i','g y','← →','F','I','Delete','Esc'])expect(rows).toContain(keys);
  });
});

const page=(over:Partial<PageState>={}):PageState=>({view:'files',q:'',parent:null,libraryMode:'media',locationId:'root',aggregateLocation:false,...over});
describe('drop to upload',()=>{
  test('uses the Add sheet destination: open folder, Files location, then the Photos order',()=>{
    expect(pageUploadDestination(page({parent:'folder-1',libraryMode:'files'}),null)).toBe('folder-1');
    expect(pageUploadDestination(page({libraryMode:'files'}),null)).toBe('root:managed');
    expect(pageUploadDestination(page({libraryMode:'documents',locationId:'b2'}),null)).toBe('root:b2');
    // All storage in Files defers to the Photos order.
    expect(pageUploadDestination(page({libraryMode:'files',aggregateLocation:true}),null)).toBe(uploadsDestination);
    // Photos: the storage chip, then the last destination, then Uploads.
    expect(pageUploadDestination(page({locationId:'b2'}),{connector:'',folder:'trip'})).toBe('root:b2');
    expect(pageUploadDestination(page({locationId:''}),null)).toBe('root:managed');
    expect(pageUploadDestination(page(),{connector:'',folder:'trip'})).toBe('trip');
    expect(pageUploadDestination(page(),null)).toBe(uploadsDestination);
    // A search result page uses the Photos order with no chip.
    expect(pageUploadDestination(page({q:'beach',parent:'folder-1',locationId:'b2'}),null)).toBe(uploadsDestination);
  });
  const base={view:'files',albumPage:false,sharedLibrary:false,receivedShare:false,uploadUnavailable:false,busy:false,online:true,sharedFolderUpload:false};
  test('Photos, Files and your own folders take a drop through the Add sheet',()=>{
    expect(dropDecision(base)).toEqual({accept:true,via:'library'});
    expect(dropDecision({...base,uploadUnavailable:true}).accept).toBe(false);
    expect(dropDecision({...base,busy:true})).toEqual({accept:false,reason:''});
  });
  test('a shared folder takes a drop exactly where its Add files to folder works',()=>{
    // Contribute or manage access with a folder open: the folder's own upload.
    expect(dropDecision({...base,sharedLibrary:true,sharedFolderUpload:true})).toEqual({accept:true,via:'shared-folder'});
    expect(dropDecision({...base,receivedShare:true,uploadUnavailable:true,sharedFolderUpload:true})).toEqual({accept:true,via:'shared-folder'});
    // View-only shares, and the shared library's top level, have no Add.
    expect(dropDecision({...base,sharedLibrary:true}).accept).toBe(false);
    expect(dropDecision({...base,receivedShare:true}).accept).toBe(false);
    // Offline, the button still shows but the upload cannot start.
    expect(dropDecision({...base,sharedLibrary:true,sharedFolderUpload:true,online:false}).accept).toBe(false);
  });
  test('the Albums list, an album page, Shared and You refuse',()=>{
    for(const view of ['albums','received','shares','you','storage'])expect(dropDecision({...base,view}).accept).toBe(false);
    expect(dropDecision({...base,view:'albums',albumPage:true})).toEqual({accept:false,reason:'To add to this album, use its Add button.'});
    // Upload permission elsewhere never opens another page to drops.
    expect(dropDecision({...base,view:'albums',sharedFolderUpload:true}).accept).toBe(false);
  });
  test('only file drags show the target, and nested enters keep it',()=>{
    expect(carriesFiles(['Files'])).toBe(true);expect(carriesFiles(['text/plain','text/uri-list'])).toBe(false);expect(carriesFiles(null)).toBe(false);
    const depth=dragDepth();expect(depth.enter()).toBe(true);expect(depth.enter()).toBe(true);expect(depth.leave()).toBe(true);expect(depth.leave()).toBe(false);expect(depth.leave()).toBe(false);expect(depth.enter()).toBe(true);
  });
});

describe('sidebar rows are links (Phase 10b)',()=>{
  test('every row links to the address of the page it opens',()=>{
    for(const context of Object.values(contexts))for(const section of sidebarSections(context))for(const item of section.items){
      const href=new URL(sidebarHref(item),'https://app.test'),route=addressRoute(href.pathname,href.search);
      if(item.tab)expect(shellTab(route) ?? '').toBe(item.tab==='shared'?'shared':item.tab);
      else expect(route.view).toBe(item.destination==='received'||item.destination==='shares'?(item.destination==='shares'?'shares':'received'):item.destination!);
    }
  });
  test('only a plain primary click stays in the app',()=>{
    const click={button:0,metaKey:false,ctrlKey:false,shiftKey:false,altKey:false};
    expect(opensInPlace(click)).toBe(true);
    for(const change of [{button:1},{metaKey:true},{ctrlKey:true},{shiftKey:true},{altKey:true}])expect(opensInPlace({...click,...change})).toBe(false);
  });
});

describe('refused drops explain themselves once per drag (Phase 10b)',()=>{
  const refused={accept:false as const,reason:'Open Photos or Files to upload by dropping files.'},accepted={accept:true as const,via:'library' as const};
  test('a real drag over a refusing page shows the reason once, on entering',()=>{
    const notice=refusalNotice();
    expect(notice.enter(refused)).toBe(refused.reason);expect(notice.enter(refused)).toBe('');
    // The browser never fires drop here; leaving the window ends the drag.
    notice.end();expect(notice.enter(refused)).toBe(refused.reason);
  });
  test('a synthetic drop without an enter still explains, and never twice',()=>{
    const notice=refusalNotice();
    expect(notice.drop(refused)).toBe(refused.reason);
    expect(notice.enter(refused)).toBe(refused.reason);expect(notice.drop(refused)).toBe('');
    expect(notice.enter(refused)).toBe(refused.reason);
  });
  test('accepted drags and silent refusals show nothing',()=>{
    const notice=refusalNotice();
    expect(notice.enter(accepted)).toBe('');expect(notice.drop(accepted)).toBe('');
    expect(notice.enter({accept:false,reason:''})).toBe('');expect(notice.drop({accept:false,reason:''})).toBe('');
  });
});
