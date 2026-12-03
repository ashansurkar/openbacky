import {describe,expect,test} from 'bun:test';
import {destinationPath,ensureUploadsFolder,findUploadsFolder,keptOutOfPhotos,photosUploadDestination,readUploadPreference,uploadPreferenceKey,uploadsDestination,validUploadDestination,writeUploadPreference,type UploadFolder} from '../src/lib/upload-preference';

const folder=(id:string,name:string,parent:string|null=null,connector_id:string|null=null,keep_out_of_photos=0):UploadFolder=>({id,name,parent,connector_id,keep_out_of_photos});

describe('upload destination preference',()=>{
  test('is isolated by signed-in user',()=>{expect(uploadPreferenceKey('alice')).not.toBe(uploadPreferenceKey('bob'));});
  test('retains managed and current connectors but rejects removed connectors',()=>{
    expect(validUploadDestination('',[])).toBe('');expect(validUploadDestination('current',['current'])).toBe('current');expect(validUploadDestination('removed',['current'])).toBe('');
  });

  test('reads the old connector-only value as a top-level choice',()=>{
    expect(readUploadPreference(null,[])).toBeNull();
    expect(readUploadPreference('',[])).toEqual({connector:'',folder:null});
    expect(readUploadPreference('b2',['b2'])).toEqual({connector:'b2',folder:null});
    expect(readUploadPreference('removed',['b2'])).toEqual({connector:'',folder:null});
  });

  test('remembers the last folder and drops one that is gone',()=>{
    const folders=[folder('trip','Trip'),folder('remote','Remote',null,'b2')];
    expect(readUploadPreference(writeUploadPreference({connector:'',folder:'trip'}),['b2'],folders)).toEqual({connector:'',folder:'trip'});
    expect(readUploadPreference(writeUploadPreference({connector:'',folder:'deleted'}),['b2'],folders)).toEqual({connector:'',folder:null});
    // A folder must still be in the remembered storage.
    expect(readUploadPreference(writeUploadPreference({connector:'',folder:'remote'}),['b2'],folders)).toEqual({connector:'',folder:null});
    expect(readUploadPreference(writeUploadPreference({connector:'gone',folder:'trip'}),['b2'],folders)).toEqual({connector:'',folder:null});
    expect(readUploadPreference('{broken',[])).toBeNull();
  });

  test('Photos uses the storage chip, then the last destination, then Uploads',()=>{
    expect(photosUploadDestination('b2',{connector:'',folder:'trip'})).toBe('root:b2');
    expect(photosUploadDestination('',null)).toBe('root:managed');
    expect(photosUploadDestination(null,{connector:'',folder:'trip'})).toBe('trip');
    expect(photosUploadDestination(null,{connector:'b2',folder:null})).toBe('root:b2');
    expect(photosUploadDestination(null,{connector:'',folder:null})).toBe('root:managed');
    expect(photosUploadDestination(null,null)).toBe(uploadsDestination);
  });
});

describe('the Uploads folder',()=>{
  test('reuses an existing top-level folder in openBacky storage only',()=>{
    expect(findUploadsFolder([folder('a','Uploads','parent'),folder('b','Uploads',null,'b2')])).toBeNull();
    expect(findUploadsFolder([folder('c','uploads'),folder('d','Uploads')])?.id).toBe('d');
    expect(findUploadsFolder([folder('c','uploads')])?.id).toBe('c');
  });

  test('two quick uploads create it once',async()=>{
    let creates=0,lists=0;
    const made=folder('new','Uploads'),api={list:async()=>{lists++;return [] as UploadFolder[];},create:async()=>{creates++;await Bun.sleep(5);return made;}};
    const [first,second]=await Promise.all([ensureUploadsFolder('user',api),ensureUploadsFolder('user',api)]);
    expect([first.id,second.id,creates,lists]).toEqual(['new','new',1,1]);
  });

  test('reuses the folder another tab created first',async()=>{
    let listed=0;const raced=folder('other','Uploads');
    const result=await ensureUploadsFolder('user',{list:async()=>listed++?[raced]:[],create:async()=>{throw Error('A file or folder with this name already exists.');}});
    expect(result.id).toBe('other');
    await expect(ensureUploadsFolder('user',{list:async()=>[],create:async()=>{throw Error('offline');}})).rejects.toThrow('offline');
  });
});

test('keep out of Photos applies to subfolders',()=>{
  const folders=[folder('private','Private',null,null,1),folder('inner','Inner','private'),folder('open','Open')];
  expect(keptOutOfPhotos('inner',folders)).toBe(true);
  expect(keptOutOfPhotos('open',folders)).toBe(false);
  expect(keptOutOfPhotos(null,folders)).toBe(false);
});

test('names a destination as a path',()=>{
  const context={managedName:'openBacky storage',locations:[{id:'b2',name:'Backblaze'}],folders:[folder('trip','Trip'),folder('beach','Beach','trip'),folder('remote','Remote',null,'b2')]};
  expect(destinationPath(uploadsDestination,context)).toBe('openBacky storage / Uploads');
  expect(destinationPath('root:managed',context)).toBe('openBacky storage');
  expect(destinationPath('root:b2',context)).toBe('Backblaze');
  expect(destinationPath('beach',context)).toBe('openBacky storage / Trip / Beach');
  expect(destinationPath('remote',context)).toBe('Backblaze / Remote');
});
