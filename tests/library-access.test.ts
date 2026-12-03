import {describe,expect,test} from 'bun:test';
import {entryPaths,fromReceivedEntry,grantAccess,ownerAccess,receivedItemAccess,selectionAccess} from '../src/lib/library-access';
import {receivedFolderListing,usesReceivedLibraryListing} from '../src/lib/library-listing';

const entry=(kind:'file'|'folder',extra:Record<string,unknown>={})=>({id:'file-1',kind,...extra});

describe('Library access',()=>{
  test('mixed selections have no synthetic grant and retain each file permission',()=>{
    const owned=entry('file'),managed=entry('file',{id:'shared-1',canRemove:true,libraryShare:{id:'grant-1',permission:'MANAGE',allowDownload:false}}),viewed=entry('file',{id:'shared-2',canRemove:false,libraryShare:{id:'grant-2',permission:'VIEW',allowDownload:false}});
    const mixed=selectionAccess([owned,managed] as any,ownerAccess());
    expect(mixed).toMatchObject({shareId:'',mixed:true,move:false,copy:false,share:false,download:false,saveCopy:false});
    expect(mixed.remove(owned)).toBe(true);expect(mixed.remove(managed)).toBe(true);
    const restricted=selectionAccess([owned,viewed] as any,ownerAccess());expect(restricted.remove(viewed)).toBe(false);
    expect(selectionAccess([managed] as any,ownerAccess())).toMatchObject({shareId:'grant-1',mixed:false});
  });
  test('owners keep Library management and members stay inside the grant',()=>{
    const owner=ownerAccess();
    expect(owner.rename(entry('folder'))).toBe(true);
    expect(owner).toMatchObject({upload:true,move:true,copy:true,album:true,share:true,download:true,newFolder:true,details:true,tags:true,saveCopy:false,managePeople:false});
    const view=grantAccess({id:'share-1',permission:'VIEW',allowDownload:false});
    expect(view).toMatchObject({upload:false,download:false,saveCopy:false,managePeople:false,move:false,newFolder:false,tags:false});
    expect(view.rename(entry('file',{canRename:false}))).toBe(false);
    expect(view.remove(entry('file',{canRemove:false}))).toBe(false);
    const contribute=grantAccess({id:'share-1',permission:'CONTRIBUTE',allowDownload:true});
    expect(contribute).toMatchObject({upload:true,download:true,saveCopy:true,managePeople:false});
    expect(contribute.rename(entry('file',{canRename:false}))).toBe(false);
    expect(contribute.remove(entry('file',{canRemove:true}))).toBe(true);
    expect(contribute.remove(entry('folder',{canRemove:true}))).toBe(false);
    const manage=grantAccess({id:'share-1',permission:'MANAGE',allowDownload:false});
    expect(manage).toMatchObject({upload:true,managePeople:true,download:false,move:false,album:false,share:false,details:false});
    expect(manage.rename(entry('file',{canRename:true}))).toBe(true);
    expect(manage.rename(entry('folder',{canRename:true}))).toBe(false);
    expect(manage.remove(entry('file',{canRemove:true}))).toBe(true);
  });
  test('removal and rename follow the existing contribution rules',()=>{
    const grant={permission:'CONTRIBUTE',entry_id:'root'};
    expect(receivedItemAccess({kind:'file',contributed_by:'member',contribution_root:'root'},grant,'member','folder')).toEqual({canRemove:true,canRename:false});
    expect(receivedItemAccess({kind:'file',contributed_by:'owner',contribution_root:'root'},grant,'member','folder')).toEqual({canRemove:false,canRename:false});
    expect(receivedItemAccess({kind:'file',contributed_by:'member',contribution_root:'other'},grant,'member','folder')).toEqual({canRemove:false,canRename:false});
    expect(receivedItemAccess({kind:'file'},{permission:'MANAGE',entry_id:'root'},'member','folder')).toEqual({canRemove:true,canRename:true});
    expect(receivedItemAccess({kind:'folder'},{permission:'MANAGE',entry_id:'root'},'member','folder')).toEqual({canRemove:false,canRename:false});
    expect(receivedItemAccess({kind:'file',contributed_by:'member'},{permission:'CONTRIBUTE',entry_id:null},'member','album')).toEqual({canRemove:true,canRename:false});
    expect(receivedItemAccess({kind:'file',contributed_by:'member'},{permission:'VIEW',entry_id:null},'member','album')).toEqual({canRemove:false,canRename:false});
  });
  test('shared paths stay on the grant and owner paths stay on the entry',()=>{
    const shared=entryPaths({id:'file-1'},grantAccess({id:'share-1',permission:'VIEW',allowDownload:true}),'download-share');
    expect(shared.thumbnail).toBe('/received/download-share/thumbnail?entry=file-1');
    expect(shared.download).toBe('/received/download-share/download?entry=file-1');
    expect(shared.favourite).toBe('/received/share-1/favourite?entry=file-1');
    expect(shared.query).toBe('entry=file-1');
    expect(entryPaths({id:'file-1'},ownerAccess()).download).toBe('/entries/file-1/download');
  });
  test('received rows become Library entries without inventing access',()=>{
    const mapped=fromReceivedEntry({id:'file-1',name:'notes.txt',type:'file',kind:'pdf',size:4,mime:'application/pdf',created:2,modified:3,parent:'folder-1',connector_id:'storage-1',favourite:1,canRemove:false,canRename:true,folder_stats:{total:1,media:0,other_files:1,total_size:4,cover_id:null}});
    expect(mapped).toMatchObject({kind:'file',preview_kind:'pdf',favourite:true,canRemove:false,canRename:true,parent:'folder-1',connector_id:'storage-1'});
    expect(fromReceivedEntry({id:'folder-1',name:'Photos',type:'folder',kind:null,size:0}).kind).toBe('folder');
  });
  test('shared folder listings stay on the granted parent and the viewer favourites',()=>{
    expect(usesReceivedLibraryListing(new URL('https://example.test/api/received/share'))).toBe(false);
    const url=new URL('https://example.test/api/received/share?entry=folder&view=media&sort=name&direction=asc&favourite=1&filterName=holiday&tag=12345678-1234-1234-1234-123456789abc');
    const listing=receivedFolderListing(url,{parent:'folder',owner:'owner',connectorId:'storage',viewerId:'member',shareId:'share'});
    expect(listing.where).toContain('parent=?');
    expect(listing.where).toContain('owner=?');
    expect(listing.where).toContain("kind='file'");
    expect(listing.where).not.toContain('entry_tags');
    expect(listing.params.slice(0,5)).toEqual(['folder','owner','storage','holiday','member']);
    expect(listing.params).toContain('holiday');
    expect(listing.foldersFirst).toBe(false);
    expect(()=>receivedFolderListing(new URL('https://example.test/?view=recent'),{parent:'folder',owner:'owner',connectorId:null,viewerId:'member',shareId:'share'})).toThrow('Choose a Library view.');
  });
});
