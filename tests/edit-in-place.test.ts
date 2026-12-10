import {test,beforeAll as before,afterAll as after,expect} from 'bun:test';
import {spawn} from 'node:child_process';
import {existsSync,mkdtempSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {Database} from 'bun:sqlite';
import sharp from 'sharp';
import {saveInPlace} from '../server/edit-photo';

// Edit in place on the self-hosted server: the original file never changes, the edit is served by
// default, the original on request, and reverting removes the edited version.
const data=mkdtempSync(join(tmpdir(),'openbacky-edits-'));
let child:any,base='',cookie='',logs='';
async function request(path:string,{method='GET',body,headers={},raw=false,auth=true}:{method?:string;body?:any;headers?:Record<string,string>;raw?:boolean;auth?:boolean|string}={}){
  const response=await fetch(base+'/api'+path,{method,headers:{'X-Openbacky':'1',...(auth?{Cookie:typeof auth==='string'?auth:cookie}:{}),...(body!==undefined&&!raw?{'Content-Type':'application/json'}:{}),...headers},body:body===undefined?undefined:raw?body:JSON.stringify(body)});
  const bytes=new Uint8Array(await response.arrayBuffer());let value:any;try{value=JSON.parse(new TextDecoder().decode(bytes));}catch{value=null;}
  return {status:response.status,value,bytes,headers:response.headers};
}
before(async()=>{
  child=spawn(process.execPath,['server/index.ts'],{env:{...process.env,PORT:'0',HOST:'127.0.0.1',DATA_DIR:data,SETUP_TOKEN:'edit-in-place-setup-key-long',MAX_UPLOAD_BYTES:String(4*1024*1024),STORAGE_QUOTA_BYTES:String(64*1024*1024)},stdio:['ignore','pipe','pipe']});
  await new Promise<void>((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Server startup timeout: '+logs)),10000);
    child.stderr.on('data',(d:Buffer)=>logs+=d);
    child.stdout.on('data',(d:Buffer)=>{logs+=d;const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){base='http://127.0.0.1:'+match[1];clearTimeout(timer);resolve();}});
    child.once('exit',(code:number)=>{clearTimeout(timer);reject(Error('Server exited '+code+': '+logs));});
  });
  const setup=await fetch(base+'/api/auth/setup',{method:'POST',headers:{'X-Openbacky':'1','Content-Type':'application/json'},body:JSON.stringify({email:'edits@example.test',password:'edit-in-place-password',setupToken:'edit-in-place-setup-key-long'})});
  cookie=setup.headers.get('set-cookie')!.split(';')[0];
});
after(async()=>{if(child?.exitCode===null)await new Promise(resolve=>{child.once('exit',resolve);child.kill('SIGTERM');});rmSync(data,{recursive:true,force:true});});

async function photo(width=120,height=80){
  const raw=Buffer.alloc(width*height*3);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=(y*width+x)*3;raw[i]=60+x;raw[i+1]=40+y;raw[i+2]=90;}
  return sharp(raw,{raw:{width,height,channels:3}}).jpeg({quality:92}).withExif({IFD0:{DateTime:'2019:05:06 07:08:09'}}).toBuffer();
}
const edits=(id:string)=>existsSync(join(data,'edits',id))?readdirSync(join(data,'edits',id)):[];
async function settled(id:string){
  for(let i=0;i<100;i++){const response=await request('/entries/'+id+'/thumbnail?variant=library');if(response.status===200)return;await Bun.sleep(100);}
  throw Error('Preview did not settle: '+logs.slice(-400));
}

test('saving in place serves the edit, keeps the original and its date, and reverting restores it',async()=>{
  const bytes=await photo(),id=randomUUID();
  const upload=await request('/upload?name=Beach.jpg',{method:'PUT',raw:true,body:bytes,headers:{'X-Upload-Id':id,'Content-Type':'image/jpeg'}});
  expect(upload.status).toBe(201);await settled(id);
  const entry=(await request('/entries/'+id+'/edit')).value;expect(entry).toEqual({recipe:null,edited:null});
  const before=(await request('/entries?q=Beach')).value.entries.find((item:any)=>item.id===id);
  expect(before.capture_time).toBeGreaterThan(0);
  const fingerprint=(await request('/entries/'+id+'/fingerprint')).value;
  const recipe={version:1,turns:1,crop:{x:0,y:0,width:.5,height:1},look:{name:'Mono',amount:100}};
  // A stale photo, a bad recipe and someone else's photo are refused.
  expect((await request('/entries/'+id+'/edit',{method:'PUT',body:{requestId:randomUUID(),modified:1,recipe}})).status).toBe(409);
  expect((await request('/entries/'+id+'/edit',{method:'PUT',body:{requestId:randomUUID(),modified:upload.value.entry.modified,recipe:{...recipe,turns:5}}})).status).toBe(400);
  const saved=await request('/entries/'+id+'/edit',{method:'PUT',body:{requestId:randomUUID(),modified:upload.value.entry.modified,recipe}});
  expect(saved.status).toBe(200);expect(saved.value.entry.edited).toBeGreaterThan(0);
  expect(saved.value.entry.edit_key).toBeUndefined();expect(saved.value.entry.edit_recipe).toBeUndefined();
  expect(edits(id)).toHaveLength(1);
  // Download serves the edited version (turned and cropped: 40 × 120) unless the original is asked for.
  const edited=await request('/entries/'+id+'/download');expect(edited.status).toBe(200);expect(edited.headers.get('x-openbacky-edited')).toBe('1');
  const meta=await sharp(edited.bytes).metadata();expect([meta.width,meta.height]).toEqual([40,120]);
  const stats=await sharp(edited.bytes).stats();expect(stats.isOpaque).toBe(true);expect(Math.abs(stats.channels[0].mean-stats.channels[2].mean)).toBeLessThan(3);
  const range=await request('/entries/'+id+'/download',{headers:{Range:'bytes=0-9'}});expect(range.status).toBe(206);expect(range.bytes).toEqual(edited.bytes.subarray(0,10));
  expect((await request('/entries/'+id+'/download?original=1')).bytes).toEqual(new Uint8Array(bytes));
  // The original is untouched: phone backup matching still sees the same file.
  expect((await request('/entries/'+id+'/fingerprint')).value).toEqual(fingerprint);
  // Reopening gives the saved recipe; saving the same recipe again changes nothing.
  expect((await request('/entries/'+id+'/edit')).value.recipe).toEqual(recipe);
  const again=await request('/entries/'+id+'/edit',{method:'PUT',body:{requestId:randomUUID(),modified:upload.value.entry.modified,recipe}});
  expect(again.value.entry.edited).toBe(saved.value.entry.edited);expect(edits(id)).toHaveLength(1);
  // Previews are rebuilt from the edit; the photo keeps its original date.
  await settled(id);
  const after=(await request('/entries?q=Beach')).value.entries.find((item:any)=>item.id===id);
  expect(after.capture_time).toBe(before.capture_time);expect([after.media_width,after.media_height]).toEqual([40,120]);
  // A copy carries what people see: the edited version.
  const folder=(await request('/folders',{method:'POST',body:{name:'Copies'}})).value.entry.id;
  const copy=await request('/entries/'+id+'/copy',{method:'POST',body:{parent:folder}});
  expect(copy.value?.error??copy.status).toBe(201);
  const copied=await request('/entries/'+copy.value.entry.id+'/download');expect(copied.bytes).toEqual(edited.bytes);
  // A lost edited version is rebuilt from the original and the recipe on the next download.
  rmSync(join(data,'edits',id),{recursive:true,force:true});
  const rebuilt=await request('/entries/'+id+'/download');expect(rebuilt.status).toBe(200);
  const rebuiltMeta=await sharp(rebuilt.bytes).metadata();expect([rebuiltMeta.width,rebuiltMeta.height]).toEqual([40,120]);expect(edits(id)).toHaveLength(1);
  // Reverting removes the edited version and serves the original again.
  const reverted=await request('/entries/'+id+'/edit',{method:'DELETE'});
  expect(reverted.status).toBe(200);expect(reverted.value.entry.edited).toBeNull();expect(edits(id)).toEqual([]);
  const restored=await request('/entries/'+id+'/download');expect(restored.headers.get('x-openbacky-edited')).toBeNull();expect(restored.bytes).toEqual(new Uint8Array(bytes));
  // Deleting a photo for good removes its edited version too.
  const second=await request('/entries/'+id+'/edit',{method:'PUT',body:{requestId:randomUUID(),modified:upload.value.entry.modified,recipe}});
  expect(second.status).toBe(200);expect(edits(id)).toHaveLength(1);
  expect((await request('/entries/'+id,{method:'DELETE'})).status).toBe(200);
  expect((await request('/trash/'+id,{method:'DELETE'})).status).toBeLessThan(300);
  expect(existsSync(join(data,'edits',id))).toBe(false);
});

test('edits count towards storage, and only the owner can edit',async()=>{
  const bytes=await photo(200,140),id=randomUUID();
  const upload=await request('/upload?name=Quota.jpg',{method:'PUT',raw:true,body:bytes,headers:{'X-Upload-Id':id,'Content-Type':'image/jpeg'}});
  expect(upload.status).toBe(201);
  const recipe={version:1,turns:0,crop:{x:0,y:0,width:1,height:1},look:{name:'Film',amount:80}};
  const limits=(await request('/entitlements')).value.entitlements;
  const db=new Database(join(data,'openbacky.sqlite'));
  try{
    const used=(db.query('SELECT COALESCE(SUM(size),0)+COALESCE(SUM(edit_size),0) n FROM entries').get() as {n:number}).n;
    expect((await request('/entitlements',{method:'PATCH',body:{...limits,maxStorageBytes:used+10}})).status).toBe(200);
    const denied=await request('/entries/'+id+'/edit',{method:'PUT',body:{requestId:randomUUID(),modified:upload.value.entry.modified,recipe}});
    expect(denied.status).toBe(413);expect(edits(id)).toEqual([]);
    expect((await request('/entitlements',{method:'PATCH',body:limits})).status).toBe(200);
    const saved=await request('/entries/'+id+'/edit',{method:'PUT',body:{requestId:randomUUID(),modified:upload.value.entry.modified,recipe}});
    expect(saved.status).toBe(200);
    const row=db.query('SELECT edit_size FROM entries WHERE id=?').get(id) as {edit_size:number};expect(row.edit_size).toBeGreaterThan(0);
    const reserve=(size:number)=>request('/uploads',{method:'POST',body:{id:randomUUID(),name:'reserved.bin',size,mime:'application/octet-stream'}});
    try{
      expect((await request('/entitlements',{method:'PATCH',body:{...limits,maxStorageBytes:used+row.edit_size+8}})).status).toBe(200);
      expect((await reserve(9)).status).toBe(413);
      expect((await reserve(8)).status).toBe(201);
    }finally{await request('/entitlements',{method:'PATCH',body:limits});}
    // Another account cannot read or change the edit.
    const viewer=randomUUID(),token=randomUUID();
    db.query("INSERT INTO users(id,email,password,role,created) VALUES(?,'edit-viewer@example.test','unused','MEMBER',1)").run(viewer);
    db.query('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)').run(new Bun.CryptoHasher('sha256').update(token).digest('hex'),viewer,Date.now()+100000);
    const other='openbacky_session='+token;
    expect((await request('/entries/'+id+'/edit',{auth:other})).status).toBe(404);
    expect((await request('/entries/'+id+'/edit',{method:'DELETE',auth:other})).status).toBe(404);
    expect(edits(id)).toHaveLength(1);
  }finally{db.close();}
});

test('resetting an edit requires current access and the same stored revision',async()=>{
  const bytes=await photo(),id=randomUUID(),path='/entries/'+id+'/edit';
  const upload=await request('/upload?name=Revision.jpg',{method:'PUT',raw:true,body:bytes,headers:{'X-Upload-Id':id,'Content-Type':'image/jpeg'}});
  expect(upload.status).toBe(201);
  const modified=upload.value.entry.modified;
  const original={version:1,turns:0,crop:{x:0,y:0,width:1,height:1}};
  const update=(recipe:object)=>({method:'PUT',body:{requestId:randomUUID(),modified,recipe}});
  expect((await request(path,update({...original,turns:1}))).status).toBe(200);
  const db=new Database(join(data,'openbacky.sqlite'));
  try{
    const read=()=>db.query('SELECT * FROM entries WHERE id=?').get(id) as Record<string,any>;
    const first=read();
    const reset=(entry:Record<string,any>,check:()=>void)=>saveInPlace({
      entry,data:update(original).body,db,edits:join(data,'edits'),check,blobs:join(data,'blobs'),storage:null,
      refresh:()=>{throw Error('Unexpected preview refresh');},quota:()=>{throw Error('Unexpected quota charge');}
    });
    await expect(reset(first,()=>{throw Object.assign(Error('Session changed'),{status:401});})).rejects.toMatchObject({status:401});
    expect(read().edit_key).toBe(first.edit_key);
    expect((await request(path,update({...original,turns:2}))).status).toBe(200);
    const second=read();expect(second.edit_key).not.toBe(first.edit_key);
    await expect(reset(first,()=>{})).rejects.toMatchObject({status:409});
    expect(read().edit_key).toBe(second.edit_key);
    expect(existsSync(join(data,'edits',second.edit_key))).toBe(true);
    expect((await request(path,update(original))).status).toBe(200);
    expect(read().edit_key).toBeNull();
  }finally{db.close();}
});
