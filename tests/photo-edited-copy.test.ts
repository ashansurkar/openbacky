import {expect,test} from 'bun:test';
import {savePhotoCopy} from '../media-container/photo-edit/library-copy';
import {original} from '../media-container/photo-edit/recipe';

const source={id:'test-photo',owner:'test-owner',name:'Photo.png',kind:'file',mime:'image/png',size:7,modified:1,connector_id:null};
const input={requestId:crypto.randomUUID(),modified:1,recipe:original()};

function fixture(){
  const bytes=new Uint8Array([1,2,3,4,5,6,7]);
  const parts:{offset:number;size:number;digest:string}[]=[];
  let offset=0,name='',completed=false,discarded=false;
  const ops={
    check:async()=>{},
    find:async()=>name?{name,status:completed?'complete':'pending'}:null,
    render:async()=>new Response(bytes,{headers:{'Content-Type':'image/png','Content-Length':String(bytes.length)}}),
    begin:async(data:{id:string;name:string})=>{name=data.name;return{id:data.id,name,offset,parts,partSize:3,status:'pending'};},
    part:async(_id:string,start:number,data:Uint8Array,hash:string)=>{
      expect(start).toBe(offset);expect(data).toEqual(bytes.slice(start,start+data.length));
      parts.push({offset:start,size:data.length,digest:hash});offset+=data.length;
    },
    complete:async(id:string)=>{expect(offset).toBe(bytes.length);completed=true;return id;},
    discard:async()=>{discarded=true;}
  };
  return {ops,bytes,parts,completed:()=>completed,discarded:()=>discarded};
}

test('resumes a partially written edited copy only when the rendered prefix matches',async()=>{
  const {ops,bytes,parts,completed}=fixture();
  const part=ops.part;
  ops.part=async(id,start,data,hash)=>{
    if(start===3)throw Error('Connection interrupted.');
    await part(id,start,data,hash);
  };
  await expect(savePhotoCopy(source,input,ops)).rejects.toThrow('Connection interrupted.');
  expect(parts.map(part=>part.offset)).toEqual([0]);expect(completed()).toBe(false);
  ops.part=part;
  bytes[0]=9;await expect(savePhotoCopy(source,input,ops)).rejects.toThrow('saved draft differs');
  expect(completed()).toBe(false);bytes[0]=1;
  const id=await savePhotoCopy(source,input,ops);
  expect(completed()).toBe(true);expect(parts.map(part=>part.offset)).toEqual([0,3,6]);
  expect(await savePhotoCopy(source,input,ops)).toBe(id);
});

test('discards the staged edit when source access changes before publication',async()=>{
  const {ops,completed,discarded}=fixture();
  let checks=0;
  ops.check=async()=>{if(++checks===3)throw Object.assign(Error('Source access changed.'),{status:403});};
  await expect(savePhotoCopy(source,input,ops)).rejects.toThrow('Source access changed.');
  expect(discarded()).toBe(true);expect(completed()).toBe(false);
});

test('a connector read deadline cancels an unfinished photo stream',async()=>{
  const {PassThrough}=await import('node:stream');
  const {mkdtemp,rm}=await import('node:fs/promises');
  const {tmpdir}=await import('node:os');
  const {join}=await import('node:path');
  const {readConnectorPhoto}=await import('../server/edit-photo');
  const dir=await mkdtemp(join(tmpdir(),'editor-deadline-'));
  const controller=new AbortController(),body=new PassThrough();
  try{
    const result=readConnectorPhoto({async get(_entry,_range,signal){expect(signal).toBe(controller.signal);return {Body:body};}},source,join(dir,'source'),controller.signal);
    body.write(Buffer.from([1]));
    setTimeout(()=>controller.abort(),10);
    await expect(result).rejects.toThrow();expect(body.destroyed).toBe(true);
  }finally{body.destroy();await rm(dir,{recursive:true,force:true});}
});
