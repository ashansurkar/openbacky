import {receivedEntry} from '../src/lib/received';
import {describe,expect,test} from 'bun:test';
import {selectionShare,shareTitle} from '../src/lib/selection-share';
import {addButtonLabel,addingLabel,addSummary,addToAlbums,addableAlbums,albumAddPlan,albumSheetTitle,failedItems,pickerAddLabel,pickerItemState,skippedNote,transferButtonLabel,transferNote,transferSheetTitle,transferSummary} from '../src/lib/album-add';
import {albumNames,deleteAlbumWording} from '../src/lib/delete-wording';
import {guestRows,householdGrantRows,inheritedRows,linkRows,recipientRows,rowSummary} from '../src/lib/access-rows';

const photo=(id:string)=>({id,preview_kind:'image'}),video=(id:string)=>({id,preview_kind:'video'}),doc=(id:string)=>({id,preview_kind:'pdf'});

describe('selection share sheet',()=>{
  test('offers New shared album first, then Add to an album, Share just these and Send a link',()=>{
    const share=selectionShare([photo('a'),video('b')]);
    if(share.kind!=='sheet')throw Error('expected the sheet');
    expect(share.options.map(option=>option.id)).toEqual(['new-album','add-album','just-these','link']);
    expect(share.lead).toBe('new-album');expect(share.options.every(option=>option.available)).toBe(true);
  });
  test('a mixed selection makes albums unavailable and leads with Share just these',()=>{
    const share=selectionShare([photo('a'),doc('b'),doc('c')]);
    if(share.kind!=='sheet')throw Error('expected the sheet');
    expect(share.lead).toBe('just-these');expect([share.media,share.other]).toEqual([1,2]);
    expect(share.options.filter(option=>!option.available).map(option=>option.id)).toEqual(['new-album','add-album']);
    expect(share.options[0].reason).toBe('Albums hold photos and videos only.');
  });
  test('albums are unavailable when the selection can’t be added to albums',()=>{
    const share=selectionShare([photo('a'),photo('b')],{canAlbum:false});
    if(share.kind!=='sheet')throw Error('expected the sheet');
    expect(share.lead).toBe('just-these');expect(share.options[1].available).toBe(false);
  });
  test('one file keeps today’s file sharing',()=>{expect(selectionShare([doc('a')])).toEqual({kind:'file'});expect(selectionShare([photo('a')])).toEqual({kind:'file'});});
  test('default titles name photos or files',()=>{const day=new Date(2026,10,27);expect(shareTitle(12,true,day)).toStartWith('12 photos · ');expect(shareTitle(1,false,day)).toStartWith('1 file · ');});
});

describe('adding to albums',()=>{
  const albums=[{id:'1',title:'Old',owner:'me',updated:1},{id:'2',title:'Gran',owner:'me',updated:5},{id:'3',title:'Viewer only',owner:'them',permission:'VIEW',updated:9},{id:'4',title:'Shared add',owner:'them',received_share_id:'s',received_permission:'CONTRIBUTE',updated:3},{id:'5',title:'Archived',owner:'me',archived:1,updated:10}];
  test('lists albums the person can add to, most recently updated first, with search',()=>{
    expect(addableAlbums(albums,'me').map(album=>album.id)).toEqual(['2','4','1']);
    expect(addableAlbums(albums,'me','gr').map(album=>album.id)).toEqual(['2']);
  });
  test('albums hold photos and videos only; documents are counted as skipped',()=>{
    const plan=albumAddPlan([photo('a'),doc('b'),video('c')]);
    expect(plan.media.map(item=>item.id)).toEqual(['a','c']);expect(plan.skipped).toBe(1);
    expect(skippedNote(1)).toBe('Albums hold photos and videos only. 1 other file will be skipped.');expect(skippedNote(0)).toBe('');
    expect(albumSheetTitle(12)).toBe('Add 12 photos to an album');
  });
  test('the button counts every ticked album, including a new one',()=>{
    expect(addButtonLabel([albums[1]],false)).toBe('Add to Gran');
    expect(addButtonLabel([albums[0],albums[1]],false)).toBe('Add to 2 albums');
    expect(addButtonLabel([albums[0]],true)).toBe('Add to 2 albums');
    expect(addButtonLabel([],true)).toBe('Create and add');expect(addButtonLabel([],false)).toBe('Choose an album');
  });
  test('adds to several albums and keeps items that failed anywhere',async()=>{
    const calls:string[]=[];
    const results=await addToAlbums([albums[1],albums[3]],[photo('a'),photo('b')],async(path,id)=>{calls.push(path+' '+id);if(path.startsWith('/received/')&&id==='b')throw Error('already there');});
    expect(calls).toEqual(['/albums/2/items a','/albums/2/items b','/received/s/items a','/received/s/items b']);
    expect(results.map(result=>[result.album.id,result.added])).toEqual([['2',2],['4',1]]);
    expect(failedItems(results)).toEqual(['b']);
    expect(addSummary(results)).toBe('Added 2 photos to 2 albums. 1 photo could not be added everywhere and stay selected.');
    expect(addSummary([{album:albums[1],added:0,failed:['a']}])).toStartWith('None of the photos');
  });
  test('copy or move to another album names the verb, the target and what stays behind',()=>{
    expect(transferSheetTitle('copy',1)).toBe('Copy 1 photo to an album');expect(transferSheetTitle('move',3)).toBe('Move 3 photos to an album');
    expect(transferButtonLabel([albums[1]],false,'move')).toBe('Move to Gran');expect(transferButtonLabel([albums[0],albums[1]],false,'copy')).toBe('Copy to 2 albums');
    expect(transferButtonLabel([],true,'move')).toBe('Create and move');expect(transferButtonLabel([],false,'copy')).toBe('Choose an album');
    expect(transferNote(2,0,'copy')).toBe('Only your own photos can be copied or moved. 2 photos added by other people stay here.');
    expect(transferNote(0,1,'move')).toBe("1 photo can't be taken out of this album, so it is left out.");expect(transferNote(0,1,'copy')).toBe('');
    const added=[{album:albums[1],added:2,failed:['c']}];
    expect(transferSummary(added,'copy','Summer')).toBe('Copied 2 photos to Gran. 1 photo could not be copied and stays selected.');
    expect(transferSummary(added,'move','Summer',{removed:2,failed:0})).toBe('Moved 2 photos to Gran. 1 photo could not be moved and stays selected.');
    expect(transferSummary([{album:albums[1],added:2,failed:[]}],'move','Summer',{removed:1,failed:1})).toBe('Moved 1 photo to Gran. 1 photo is in Gran but still in Summer too.');
    expect(transferSummary([{album:albums[1],added:2,failed:[]}],'move','Summer',{removed:0,failed:2})).toBe('Added 2 photos to Gran, but they could not be taken out of Summer.');
    expect(transferSummary([{album:albums[1],added:0,failed:['a']}],'move','Summer')).toBe('None of the photos could be moved.');
  });
  test('photos already in the album are dimmed, marked and can’t be picked',()=>{
    expect(pickerItemState({in_album:true},true)).toEqual({inAlbum:true,dimmed:true,selectable:false,selected:false,mark:'In album'});
    expect(pickerItemState({in_album:false},true)).toMatchObject({dimmed:false,selectable:true,selected:true,mark:''});
    expect(pickerAddLabel(12,'Sunday at Gran’s')).toBe('Add 12 to Sunday at Gran’s');
  });
  test('adding counts each photo, then says the album is updating',()=>{
    expect(addingLabel(null)).toBe('Adding…');
    expect(addingLabel({done:0,total:1})).toBe('Adding…');
    expect(addingLabel({done:0,total:12})).toBe('Adding 1 of 12…');
    expect(addingLabel({done:11,total:12})).toBe('Adding 12 of 12…');
    expect(addingLabel({done:12,total:12})).toBe('Updating the album…');
    expect(addingLabel({done:2,total:6},'Moving','Finishing…')).toBe('Moving 3 of 6…');
    expect(addingLabel({done:6,total:6},'Copying','Finishing…')).toBe('Finishing…');
  });
});

describe('deletion wording',()=>{
  test('names the person’s own albums',()=>{
    expect(deleteAlbumWording({albums:[{id:'a',title:'Biscuit'}],inOtherAlbums:false})).toEqual(['It will leave your album “Biscuit”.']);
    expect(albumNames([{id:'a',title:'A'},{id:'b',title:'B'},{id:'c',title:'C'},{id:'d',title:'D'},{id:'a',title:'A'}])).toBe('“A”, “B”, “C” and 1 more');
    expect(deleteAlbumWording({albums:[{id:'a',title:'A'},{id:'b',title:'B'}],inOtherAlbums:false,count:3})).toEqual(['They will leave your albums “A” and “B”.']);
  });
  test('reports someone else’s album without naming or counting it',()=>{
    const lines=deleteAlbumWording({albums:[],inOtherAlbums:true});
    expect(lines).toEqual(['It is also in an album someone else owns, and will leave it.']);
    expect(lines.join(' ')).not.toMatch(/“|\d/);
  });
  test('folders don’t claim a complete list',()=>{expect(deleteAlbumWording({albums:[],inOtherAlbums:false,folders:true})).toEqual(['Photos inside will also leave any of your albums they are in.']);});
  test('says nothing when no album is involved',()=>{expect(deleteAlbumWording({albums:[],inOtherAlbums:false})).toEqual([]);});
});

describe('share sheet rows',()=>{
  test('album household grants never expire and only the owner appoints managers',()=>{
    const grants=[{user_id:'u1',display_name:'Jamie',username:'jamie',permission:'CONTRIBUTE',allow_download:1},{user_id:'u2',display_name:'Sam',username:'sam',permission:'MANAGE',allow_download:0}];
    const manager=householdGrantRows(grants,{canManage:true,canDelete:false});
    expect(manager[0]).toMatchObject({kind:'household',expiry:'Until removed',hours:null,roles:['VIEW','CONTRIBUTE'],downloadsEditable:true,revoke:'Remove'});
    expect(manager[1]).toMatchObject({roles:[],downloadsEditable:false,revoke:''});
    expect(householdGrantRows(grants,{canManage:true,canDelete:true})[0].roles).toEqual(['VIEW','CONTRIBUTE','MANAGE']);
    expect(rowSummary(manager[0])).toBe('Contribute · Until removed · Downloads & copies on');
  });
  test('file shares are view only; folder Manage is for household accounts',()=>{
    const people=[{id:'r1',recipient:'p1',username:'friend',permission:'CONTRIBUTE',expires_at:null,allow_download:0,household:false},{id:'r2',recipient:'p2',username:'kin',permission:'MANAGE',expires_at:null,allow_download:1,household:true}];
    expect(recipientRows(people,{viewOnly:true}).map(row=>[row.role,row.roles])).toEqual([['VIEW',[]],['VIEW',[]]]);
    expect(recipientRows(people).map(row=>row.roles)).toEqual([['VIEW','CONTRIBUTE'],['VIEW','CONTRIBUTE','MANAGE']]);
    expect(recipientRows(people)[0]).toMatchObject({hours:'0',expiry:'Until revoked',downloadsLabel:'Downloads & copies'});
  });
  test('email guests can’t have Until revoked and only download',()=>{
    const [row]=guestRows([{id:'g',email:'guest@example.test',permission:'VIEW',status:'expired',access_expires:1,duration_hours:24,allow_download:1}],{copyInvitation:true});
    expect(row.durations.some(option=>option.value==='0')).toBe(false);expect(row.downloadsLabel).toBe('Downloads');expect(row.actions).toEqual(['copy','resend','renew']);
  });
  test('household access to folders and files lasts until removed, like albums; older expiries stay editable',()=>{
    const later=Date.now()+86_400_000;
    const [lasting,expiring,outside]=recipientRows([{id:'a',household:true,permission:'VIEW',expires_at:null,allow_download:1},{id:'b',household:true,permission:'VIEW',expires_at:later,allow_download:1},{id:'c',household:false,permission:'VIEW',expires_at:null,allow_download:1}]);
    expect(lasting).toMatchObject({expiry:'Until removed',hours:null});
    expect(expiring.expiry).toMatch(/^Until /);expect(expiring.hours).not.toBeNull();
    expect(outside).toMatchObject({expiry:'Until revoked',hours:'0'});
  });
  test('links and inherited access are listed but not edited in place',()=>{
    const [link]=linkRows([{id:'l',expires:0,allow_download:0,status:'active'}],{replaceable:true});
    expect(link).toMatchObject({kind:'link',role:null,expiry:'Until revoked',actions:['replace'],revoke:'Revoke',downloadsEditable:false});
    const [inherited]=inheritedRows([{share_id:'s',recipient:'p',display_name:'Ana',folder_name:'Trips',permission:'MANAGE',expires_at:null,allow_download:1}]);
    expect(inherited).toMatchObject({detail:'Via Trips',roles:[],revoke:'',downloadsEditable:false});
  });
});

test('received album rows keep your own file’s folder for Reveal in Files',()=>{
  expect(receivedEntry({id:'a',type:'file',kind:'image',owner:'me',parent:'folder-1',connector_id:'c1'})).toMatchObject({parent:'folder-1',connector_id:'c1'});
  expect(receivedEntry({id:'b',type:'file',kind:'image'})).toMatchObject({parent:null,connector_id:null});
});
