import {expect,test} from 'bun:test';
import {automaticOriginal,canFetchAutomaticOriginal,originalDiffers,privateOriginalPath,showOriginalToggle} from '../src/lib/viewer-original';

test('background cloud reads respect format, size and reported or unknown mobile networks',()=>{
  expect(automaticOriginal('image/jpeg')).toBe(true);expect(automaticOriginal('image/heic')).toBe(false);
  expect(canFetchAutomaticOriginal(16*1024*1024,{type:'wifi'},true)).toBe(true);
  expect(canFetchAutomaticOriginal(16*1024*1024+1)).toBe(false);expect(canFetchAutomaticOriginal(0)).toBe(false);
  for(const connection of [{type:'cellular',effectiveType:'4g'},{saveData:true},{effectiveType:'3g'}])expect(canFetchAutomaticOriginal(1024,connection)).toBe(false);
  expect(canFetchAutomaticOriginal(1024,undefined,true)).toBe(false);expect(canFetchAutomaticOriginal(1024)).toBe(true);
  const eligible=(path:string)=>privateOriginalPath(new URL(path,'https://example.test'));
  for(const path of ['/api/entries/a/download?space=b','/api/albums/a/items/b/download','/api/received/a/download?entry=b'])expect(eligible(path)).toBe(true);
  for(const path of ['/api/entries/a/download?quality=preview','/api/public/a/download','/api/guest/a/download','/api/folder-guest/a/download'])expect(eligible(path)).toBe(false);
});

test('an original larger than the 1440px preview differs',()=>{
  expect(originalDiffers({mime:'image/jpeg',width:4032,height:3024})).toBe(true);
  expect(originalDiffers({mime:'image/png',width:1000,height:1441})).toBe(true);
});

test('a small photo a browser shows as it is looks the same as its preview',()=>{
  expect(originalDiffers({mime:'image/jpeg',width:1200,height:900})).toBe(false);
  expect(originalDiffers({mime:'image/webp',width:1440,height:1440})).toBe(false);
  expect(originalDiffers({mime:'IMAGE/PNG; charset=binary',width:640,height:480})).toBe(false);
});

test('formats the preview converts differ at any size',()=>{
  for(const mime of ['image/heic','image/heif','image/x-adobe-dng','image/tiff','image/gif','image/x-canon-cr2'])expect(originalDiffers({mime,width:800,height:600})).toBe(true);
});

test('unknown dimensions or type may differ, so the toggle shows',()=>{
  expect(originalDiffers({mime:'image/jpeg'})).toBe(true);
  expect(originalDiffers({mime:'image/jpeg',width:0,height:600})).toBe(true);
  expect(originalDiffers({mime:null,width:800,height:600})).toBe(true);
});

test('the toggle is for photos whose original can be downloaded',()=>{
  const large={mime:'image/jpeg',width:4032,height:3024};
  expect(showOriginalToggle({kind:'image',allowDownload:true,...large})).toBe(true);
  expect(showOriginalToggle({kind:'image',allowDownload:false,...large})).toBe(false);
  expect(showOriginalToggle({kind:'video',allowDownload:true,mime:'video/mp4',width:3840,height:2160})).toBe(false);
  expect(showOriginalToggle({kind:'pdf',allowDownload:true,mime:'application/pdf'})).toBe(false);
  expect(showOriginalToggle({kind:'image',allowDownload:true,mime:'image/jpeg',width:1200,height:900})).toBe(false);
});
