import {afterEach,expect,test} from 'bun:test';
import {setPreviewAccount} from '../src/lib/preview-cache';
import {createViewerPreviewSession} from '../src/lib/viewer-preview-session';

const address=(id:string,space='one')=>'/api/entries/'+id+'/thumbnail?space='+space;
const blob=new Blob(['viewed preview']);
afterEach(()=>setPreviewAccount(''));
function session(){setPreviewAccount('fixture');return createViewerPreviewSession();}

test('viewer retention separates endpoints and spaces and is discarded on close',()=>{
  const viewed=session();viewed.remember(address('first'),blob,true);
  expect(viewed.get(address('first'))?.blob).toBe(blob);
  expect(viewed.get(address('first','two'))).toBeUndefined();
  expect(viewed.get('/api/albums/album/items/first/thumbnail?space=one')).toBeUndefined();
  viewed.clear();expect(viewed.get(address('first'))).toBeUndefined();
  viewed.remember(address('first'),blob,true);expect(viewed.get(address('first'))).toBeUndefined();
});
test('account changes clear retained bytes and reject late results from the old viewer',()=>{
  const viewed=session();viewed.remember(address('first'),blob,true);setPreviewAccount('other');
  expect(viewed.get(address('first'))).toBeUndefined();
  viewed.remember(address('late'),blob,true);expect(viewed.get(address('late'))).toBeUndefined();
});
test('revocation forgets a previously displayed preview',()=>{
  const viewed=session();viewed.remember(address('first'),blob,true);viewed.forget(address('first'));
  expect(viewed.get(address('first'))).toBeUndefined();
});
test('public, guest, download and signed-out resources are never retained',()=>{
  const viewed=session();for(const path of ['/api/public/token/thumbnail','/api/received/grant/thumbnail','/api/guest/album/thumbnail','/api/entries/first/download']){viewed.remember(path,blob,true);expect(viewed.get(path)).toBeUndefined();}
  setPreviewAccount('');const anonymous=createViewerPreviewSession();anonymous.remember(address('first'),blob,true);expect(anonymous.get(address('first'))).toBeUndefined();
});
test('retention evicts least recently viewed images after twelve items',()=>{
  const viewed=session();for(let i=0;i<12;i++)viewed.remember(address(String(i)),blob,true);
  viewed.get(address('0'));viewed.remember(address('12'),blob,true);
  expect(viewed.get(address('1'))).toBeUndefined();expect(viewed.get(address('0'))?.blob).toBe(blob);
});
test('retention enforces sixteen MiB even when replacing or rejecting a large image',()=>{
  const viewed=session(),large=new Blob([new Uint8Array(9*1024*1024)]);
  viewed.remember(address('first'),large,true);viewed.remember(address('second'),large,true);
  expect(viewed.get(address('first'))).toBeUndefined();expect(viewed.get(address('second'))?.blob).toBe(large);
  viewed.remember(address('second'),blob,true);viewed.remember(address('third'),large,true);
  expect(viewed.get(address('second'))?.blob).toBe(blob);
  viewed.remember(address('third'),new Blob([new Uint8Array(17*1024*1024)]),true);
  expect(viewed.get(address('third'))).toBeUndefined();
});
