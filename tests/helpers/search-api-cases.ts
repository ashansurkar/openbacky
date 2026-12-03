import {expect} from 'bun:test';
type Result={status:number;value:any;headers:Headers};
type Call=(path:string,options?:{method?:string;auth?:boolean})=>Promise<Result>;

/** Run through both real HTTP entry points, not just the shared router. */
export async function searchHttpCases(call:Call){
  for(const path of ['/search','/search/people']){
    expect((await call(path,{auth:false})).status).toBe(401);
    const result=await call(path);
    expect(result.status).toBe(200);
    expect(result.headers.get('cache-control')).toBe('no-store');
    expect(result.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(Object.keys(result.value).sort()).toEqual(path.endsWith('/people')?['members']:['indexVersion','nextCursor','results']);
    // Hono's automatic HEAD support must not change the existing API contract.
    expect((await call(path,{method:'HEAD'})).status).toBe(404);
    expect((await call(path,{method:'POST'})).status).toBe(404);
    expect((await call(path+'/')).status).toBe(404);
  }
  for(const query of ['q=ab','limit=101','from=2026-02-30','cursor=invalid','favourite=0']){
    const result=await call('/search?'+query);
    expect(result.status).toBe(400);
    expect(typeof result.value.error).toBe('string');
    expect(result.value.requestId).toMatch(/^[a-f0-9-]{36}$/);
    expect(result.headers.get('x-request-id')).toBe(result.value.requestId);
    expect(result.headers.get('cache-control')).toBe('no-store');
  }
  const page=await call('/search?limit=1');
  expect(page.status).toBe(200);expect(page.value.results.length).toBeLessThanOrEqual(1);
  if(page.value.nextCursor){
    const next=await call('/search?limit=1&cursor='+encodeURIComponent(page.value.nextCursor));
    expect(next.status).toBe(200);expect(next.value.results[0]?.id).not.toBe(page.value.results[0]?.id);
    expect((await call('/search?type=image&cursor='+encodeURIComponent(page.value.nextCursor))).status).toBe(400);
  }
  expect((await call('/search/unknown')).status).toBe(404);
  expect((await call('/%73earch')).status).toBe(404);
  // The router must not swallow unrelated endpoints.
  expect((await call('/auth/status')).status).toBe(200);
}
