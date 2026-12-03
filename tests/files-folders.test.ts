import {describe,expect,test} from 'bun:test';
import {canPin,crumbDirection,keepOutCopy,keepOutGate,moveDestinations,orderPinned,pinnedForLocation,withPinned,withShareOwners,withoutPinned,type PinnedFolder} from '../src/lib/folder-preferences';
import {sharedLibraryFolders,type LibraryShare} from '../src/lib/library-shares';

const owner={id:'me',display_name:'Alex',username:'alex'};
const pin=(id:string,pinned:number,extra:Partial<PinnedFolder>={}):PinnedFolder=>({id,name:id,parent:null,connector_id:null,pinned,owner,shared:false,libraryShare:null,...extra});

describe('pinned folders',()=>{
  test('list the most recently pinned first, once each',()=>{
    expect(orderPinned([pin('a',1),pin('b',3),pin('c',2),pin('b',0)]).map(folder=>folder.id)).toEqual(['b','c','a']);
  });
  test('a new pin goes to the front at once, and unpinning removes it',()=>{
    const list=orderPinned([pin('a',5),pin('b',4)]);
    expect(withPinned(list,pin('c',0)).map(folder=>folder.id)).toEqual(['c','a','b']);
    // Pinning again moves it to the front without a duplicate.
    expect(withPinned(list,pin('b',0)).map(folder=>folder.id)).toEqual(['b','a']);
    expect(withoutPinned(list,'a').map(folder=>folder.id)).toEqual(['b']);
  });
  test('follow the storage chip',()=>{
    const list=[pin('home',2),pin('cloud',1,{connector_id:'b2'})];
    expect(pinnedForLocation(list,'root').length).toBe(2);
    expect(pinnedForLocation(list,'all').length).toBe(2);
    expect(pinnedForLocation(list,'').map(folder=>folder.id)).toEqual(['home']);
    expect(pinnedForLocation(list,'b2').map(folder=>folder.id)).toEqual(['cloud']);
  });
  test('belong to the person, not an administrator browsing a space',()=>{
    expect(canPin('me')).toBe(true);expect(canPin('me','me')).toBe(true);expect(canPin('admin','member')).toBe(false);
  });
});

describe('keep out of Photos',()=>{
  const mine={id:'f',name:'Receipts',connector_id:null,owner:'me',shared:false};
  test('only the owner can switch it',()=>{
    expect(keepOutGate({folder:mine,userId:'me',state:{keepOutOfPhotos:false,inherited:false}})).toEqual({visible:true,enabled:true,checked:false,reason:''});
    expect(keepOutGate({folder:mine,userId:'me',state:{keepOutOfPhotos:true,inherited:false}}).checked).toBe(true);
    // Before the server answers, the switch shows but waits.
    expect(keepOutGate({folder:mine,userId:'me'}).enabled).toBe(false);
  });
  test('a shared folder shows it locked and names the owner',()=>{
    const gate=keepOutGate({folder:{...mine,owner:'jamie',shared:true,ownerName:'Jamie'},userId:'me',state:{keepOutOfPhotos:true,inherited:false}});
    expect(gate).toMatchObject({visible:true,enabled:false,checked:false});
    expect(gate.reason).toBe('Only Jamie can change this.');
    expect(keepOutGate({folder:{...mine,owner:'jamie'},userId:'me'}).reason).toContain('folder’s owner');
  });
  test('a folder inside a kept-out folder is on and locked',()=>{
    const gate=keepOutGate({folder:mine,userId:'me',state:{keepOutOfPhotos:false,inherited:true}});
    expect(gate).toMatchObject({enabled:false,checked:true});expect(gate.reason).toContain('folder above');
  });
  test('an administrator browsing another space does not see it',()=>{
    expect(keepOutGate({folder:{...mine,owner:'member'},userId:'admin',spaceId:'member'}).visible).toBe(false);
  });
  test('the copy says what is hidden, for whom, and what is unaffected',()=>{
    expect(keepOutCopy.description).toContain('Photos and Recently added');
    expect(keepOutCopy.description).toContain('everyone who sees the folder');
    expect(keepOutCopy.description).toContain('subfolders');
    for(const place of ['Favourites','Search','Albums','Files'])expect(keepOutCopy.unaffected).toContain(place);
  });
});

describe('move to folder',()=>{
  test('lists pinned folders first, only where the tree allows, then the tree',()=>{
    const tree=[{id:'a'},{id:'b'},{id:'c'}];
    const result=moveDestinations([pin('c',3),pin('gone',2),pin('a',1),pin('shared',4,{shared:true})],tree);
    expect(result.pinned.map(folder=>folder.id)).toEqual(['c','a']);
    expect(result.tree).toBe(tree);
  });
  test('a folder blocked from the tree (itself or another storage) is not offered pinned',()=>{
    expect(moveDestinations([pin('self',1)],[{id:'other'}]).pinned).toEqual([]);
  });
});

describe('breadcrumb direction',()=>{
  test('deeper is forward, an ancestor is back, a jump is sideways',()=>{
    expect(crumbDirection([],['a'])).toBe('forward');
    expect(crumbDirection(['a'],['a','b'])).toBe('forward');
    expect(crumbDirection(['a','b','c'],['a'])).toBe('back');
    expect(crumbDirection(['a','b'],[])).toBe('back');
    expect(crumbDirection(['a','b'],['a','x'])).toBe('sideways');
    expect(crumbDirection(['a'],['x','y'])).toBe('sideways');
    expect(crumbDirection(['a','b'],['a','b'])).toBe('none');
  });
});

describe('folders shared with you',()=>{
  test('carry the owner from the received list, joined by share ID',()=>{
    const share:LibraryShare={id:'s1',entryId:'f1',location:{id:'',name:'openBacky storage'},path:[{id:'f1',name:'Garden'}],permission:'CONTRIBUTE',allowDownload:true};
    const [joined]=withShareOwners([share],[{id:'s1',person:{id:'jamie',display_name:'Jamie',username:'jamie'},expires_at:null},{id:'other',person:null}]);
    expect(joined.person?.display_name).toBe('Jamie');
    const [folder]=sharedLibraryFolders([joined],'root',null);
    expect(folder).toMatchObject({id:'f1',householdShared:true,sharedPermission:'CONTRIBUTE'});
    expect(folder.sharedBy?.display_name).toBe('Jamie');
    expect(withShareOwners([share],[])[0].person).toBeNull();
  });
});
