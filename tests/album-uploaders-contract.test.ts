import {test,expect} from 'bun:test';
import {albumUploaderFilters,uploaderColour} from '../src/lib/album-uploaders';
import {albumUploader,withoutUploader} from '../server/uploader';
import {api} from '../src/lib/api';

test('uploader filters are bounded, canonical and reject malformed identities',()=>{
  const key='account:00000000-0000-4000-8000-000000000001';
  expect(albumUploaderFilters(new URL('http://test/?uploader=unknown&uploader='+key+'&uploader=unknown'))).toEqual([key,'unknown']);
  expect(albumUploaderFilters(new URL('http://test/'))).toEqual([]);
  for(const value of ['','account:foreign','owner','guest:invite'])expect(()=>albumUploaderFilters(new URL('http://test/?uploader='+value))).toThrow();
  expect(()=>albumUploaderFilters(new URL('http://test/?'+Array(51).fill('uploader=guest').join('&')))).toThrow();
});

test('only explicit Album projection exposes uploader identity',()=>{
  const id='00000000-0000-4000-8000-000000000001',row={id:'file',uploader_kind:'account',uploader_user_id:id,uploader_key:'account:'+id,uploader_name:'A Person',uploader_username:'person',uploader_avatar_version:2};
  expect(withoutUploader({...row,guest_display_name:'Guest name'})).toEqual({id:'file'});
  expect(albumUploader(row,id)).toMatchObject({key:'account:'+id,name:'You',kind:'account'});
  expect(albumUploader(row,'other')).toMatchObject({name:'A Person',initials:'AP'});
  expect(albumUploader({uploader_kind:'account',uploader_user_id:id},'other')).toMatchObject({key:'unknown',name:'Unknown uploader'});
  expect(albumUploader({uploader_key:'guest'},id)).toMatchObject({kind:'guest',name:'Guest uploader',avatar_version:0});
});

test('uploader colour is stable and not an identity guarantee',()=>{
  expect(uploaderColour('account:one')).toBe(uploaderColour('account:one'));
  expect(uploaderColour('guest')).toBe(uploaderColour('unknown'));
  expect(new Set(Array.from({length:10},(_,i)=>uploaderColour('account:'+i))).size).toBeLessThanOrEqual(4);
});

test('API HTTP errors retain status even with non-JSON, empty or null bodies',async()=>{
  const fetch=globalThis.fetch;
  try{for(const status of [401,403,404])for(const body of ['Forbidden','','null','{"error":"No access"}']){
    globalThis.fetch=(async()=>new Response(body,{status})) as typeof fetch;
    await expect(api('/albums/test')).rejects.toMatchObject({status});
  }}finally{globalThis.fetch=fetch;}
});
