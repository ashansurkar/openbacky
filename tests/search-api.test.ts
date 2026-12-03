import {expect,test} from 'bun:test';
import {searchResponse} from '../server/search-api';
import type {OrganizationDB} from '../server/organization';

test('search routing returns control without touching the DB for other paths and methods',async()=>{
  const db={all:async()=>{throw Error('Unexpected database access');}} as unknown as OrganizationDB;
  for(const [method,path] of [['HEAD','/api/search'],['POST','/api/search'],['GET','/api/search/'],['GET','/api/upload'],['PATCH','/api/uploads/anything']]){
    expect(searchResponse(new URL('https://example.test'+path),method,db,{id:'owner'})).toBeNull();
  }
});
test('Hono preserves domain and unexpected errors for the runtime JSON error handler',async()=>{
  const url=new URL('https://example.test/api/search'),failure=Error('Database detail must stay private');
  const db={all:async()=>{throw failure;}} as unknown as OrganizationDB;
  await expect(searchResponse(new URL(url+'?q=ab'),'GET',db,{id:'owner'})).rejects.toMatchObject({status:400});
  await expect(searchResponse(url,'GET',db,{id:'owner'})).rejects.toBe(failure);
});
test('concurrent requests keep actor and DB bindings local to their request',async()=>{
  const url=new URL('https://example.test/api/search/people');
  const call=async(id:string)=>{
    const db={all:async(_sql:string,args:any[])=>{await Promise.resolve();expect(args).toEqual([id,id]);return[{id}];}} as unknown as OrganizationDB;
    const result=await searchResponse(url,'GET',db,{id});return result!.json();
  };
  expect(await Promise.all(['owner','other'].map(call))).toEqual([{members:[{id:'owner'}]},{members:[{id:'other'}]}]);
});
