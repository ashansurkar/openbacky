import {expect} from 'bun:test';
type Api=(path:string,method?:string,body?:any,headers?:Record<string,string>)=>Promise<Response>;
export async function contentFingerprintCases(api:Api,inspect:(id:string)=>void|Promise<void>){
  const id=crypto.randomUUID(),bytes=new TextEncoder().encode('complete-photo-contents'),digest=new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
  expect((await api('/uploads','POST',{id,name:'fingerprint-'+id+'.jpg',size:bytes.length,mime:'image/jpeg'})).status).toBe(201);
  expect((await api('/entries/'+id+'/fingerprint')).status).toBe(404);
  expect((await api('/uploads/'+id,'PATCH',bytes,{'Upload-Offset':'0','Upload-Checksum':digest,'Content-Type':'application/octet-stream'})).status).toBe(200);
  expect((await api('/entries/'+id+'/fingerprint')).status).toBe(404);
  expect((await api('/uploads/'+id+'/complete','POST',{})).status).toBe(200);await inspect(id);
  const result=await api('/entries/'+id+'/fingerprint');expect(result.status).toBe(200);
  const fingerprint=await result.json();expect(fingerprint).toEqual({algorithm:'sha256-8m-v1',chunkSize:8*1024*1024,size:bytes.length,digests:[digest]});
  expect(JSON.stringify(fingerprint)).not.toContain('object_key');
  const folder=await(await api('/folders','POST',{name:'Fingerprint holiday '+id})).json();
  expect((await api('/entries/'+id,'PATCH',{name:'renamed.jpg',parent:folder.entry.id})).status).toBe(200);
  expect(await(await api('/entries/'+id+'/fingerprint')).json()).toEqual(fingerprint);
  expect((await api('/entries/'+id,'DELETE')).status).toBe(200);
  expect((await api('/entries/'+id+'/fingerprint')).status).toBe(404);
  return id;
}
