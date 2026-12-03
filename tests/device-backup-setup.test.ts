import {describe,expect,test} from 'bun:test';
import {backupDestinationPath,backupFolderError,missingMediaAccess,selectedMediaCount} from '../src/lib/device-backup-setup';

describe('backup setup access',()=>{
  test('document folders count independently of Android photo permissions',()=>{
    expect(missingMediaAccess(null,['document'])).toEqual([]);
    expect(selectedMediaCount([{id:'documents:Notes',name:'Notes',path:'Notes',images:2,videos:1,documents:4}],null,['document'])).toBe(4);
  });
  const permission={images:'none',videos:'full',notifications:'granted',limitedAccess:false} as const;
  test('access to videos does not permit a photos-only backup',()=>{
    expect(missingMediaAccess(permission,['image'])).toEqual(['image']);
    expect(missingMediaAccess(permission,['image','video'])).toEqual(['image']);
    expect(missingMediaAccess(permission,['video'])).toEqual([]);
    expect(missingMediaAccess({...permission,images:'full',videos:'none'},['video'])).toEqual(['video']);
  });
  test('selected-photo access is usable without promising full access',()=>{
    expect(missingMediaAccess({...permission,images:'selected',videos:'none',limitedAccess:true},['image'])).toEqual([]);
    expect(missingMediaAccess(null,['image','video'])).toEqual(['image','video']);
  });
});
describe('backup folder names',()=>{
  test('rejects invalid server names before creating a destination',()=>{
    for(const name of ['','  ','Phone/Backup','Phone\\Backup','.','..','Phone\u0000','Phone\u007f'])expect(backupFolderError(name)).not.toBe('');
    expect(backupFolderError(" Alex's phone ")).toBe('');
  });
  test('counts UTF-8 bytes rather than characters',()=>{
    expect(backupFolderError('é'.repeat(120))).toBe('');
    expect(backupFolderError('é'.repeat(121))).toBe('Use a shorter folder name.');
    expect(backupFolderError('📷'.repeat(61))).not.toBe('');
  });
});
describe('backup destination preview',()=>{
  const folders=[{id:'photos',name:'Photos',parent:null},{id:'family',name:'Family',parent:'photos'}];
  const locations=[{id:'managed',name:'OpenBacky storage'},{id:'drive',name:'My drive'}];
  test('includes storage and every selected ancestor',()=>{
    expect(backupDestinationPath({connectorId:null,parentId:'family'},folders,locations,'Storage')).toBe('OpenBacky storage / Photos / Family');
    expect(backupDestinationPath({connectorId:'drive',parentId:'family'},folders,locations,'Storage')).toBe('My drive / Photos / Family');
    expect(backupDestinationPath({connectorId:null,parentId:null},folders,locations,'Storage')).toBe('OpenBacky storage');
  });
  test('handles stale folders and cycles without hanging',()=>{
    expect(backupDestinationPath({connectorId:null,parentId:'missing'},folders,locations,'Storage')).toBe('OpenBacky storage / Saved folder');
    expect(backupDestinationPath({connectorId:null,parentId:'a'},[{id:'a',name:'A',parent:'b'},{id:'b',name:'B',parent:'a'}],locations,'Storage')).toBe('OpenBacky storage / B / A');
  });
});

import {uploadedMediaCount} from '../src/lib/device-backup-setup';
test('uploaded folder counts stay unknown on older bridges and follow selected types',()=>{
  const folder={id:'camera',name:'Camera',path:'Camera',images:10,videos:2,documents:3};
  expect(uploadedMediaCount(folder,['image'])).toBeNull();
  const counted={...folder,uploaded:{images:8,videos:1,documents:2}};
  expect(uploadedMediaCount(counted,['image','video'])).toBe(9);
  expect(uploadedMediaCount(counted,['document'])).toBe(2);
  expect(uploadedMediaCount({...counted,uploaded:{images:NaN,videos:1,documents:2}},['image'])).toBeNull();
});
