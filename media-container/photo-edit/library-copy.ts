import type {PhotoRecipe} from './recipe';
import {validRecipe} from './validate';
import {supportsPhotoCopy,supportsPhotoEdit} from '../media-types';
export {supportsPhotoCopy,supportsPhotoEdit};

export const maxEditorBytes=256*1024*1024;
const error=(status:number,message:string)=>Object.assign(Error(message),{status});
type Source={id:string;owner:string;name:string;kind:string;mime:string|null;size:number;modified:number;connector_id:string|null};
type Session={id:string;name:string;offset:number;partSize:number;status:string;parts?:{offset:number;size:number;digest:string}[]};
type SaveOperations<T>={
  check:()=>Promise<void>;
  find:(id:string)=>Promise<{name:string;status:string}|null>;
  render:(recipe:PhotoRecipe,resuming:boolean)=>Promise<Response>;
  begin:(data:{id:string;name:string;mime:string;size:number;parent:null;connectorId:string|null})=>Promise<Session>;
  part:(id:string,offset:number,data:Uint8Array<ArrayBuffer>,digest:string)=>Promise<unknown>;
  complete:(id:string)=>Promise<T>;
  discard:(id:string)=>Promise<unknown>;
};
const hex=(array:ArrayBuffer)=>Array.from(new Uint8Array(array),v=>v.toString(16).padStart(2,'0')).join('');
const digest=async(bytes:Uint8Array<ArrayBuffer>)=>hex(await crypto.subtle.digest('SHA-256',bytes));


function copyName(name:string,suffix:string){
  let base=name.replace(/\.[^.]+$/,'')||'Photo';
  const encoder=new TextEncoder();
  while(encoder.encode(base+suffix).length>240)base=Array.from(base).slice(0,-1).join('');
  return base+suffix;
}

export async function savePhotoCopy<T>(source:Source,input:{requestId:string;modified:number;recipe:PhotoRecipe},ops:SaveOperations<T>){
  if(!input||!validRecipe(input.recipe)||!(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i).test(input.requestId))throw error(400,'Invalid photo edit.');
  if(source.kind!=='file'||!supportsPhotoCopy(source))throw error(415,'Choose a JPEG, PNG or RAW photo.');
  if(source.modified!==input.modified)throw error(409,'The original changed. Reopen it to edit the latest version.');
  if(source.size<=0||source.size>maxEditorBytes)throw error(413,'Choose a photo up to 256 MB.');
  const hash=await digest(new TextEncoder().encode(JSON.stringify([source.owner,source.id,input.modified,input.requestId,input.recipe])));
  const id=hash.slice(0,8)+'-'+hash.slice(8,12)+'-4'+hash.slice(13,16)+'-8'+hash.slice(17,20)+'-'+hash.slice(20,32);
  await ops.check();
  const prior=await ops.find(id);
  if(prior?.status==='complete')return ops.complete(id);
  const rendered=await ops.render(input.recipe,prior?.status==='pending');
  if(!rendered.ok||!rendered.body){await rendered.body?.cancel();throw error(rendered.status===422?422:503,rendered.status===422?'Could not edit this image.':'Photo processing is unavailable. Try again.');}
  const reader=rendered.body.getReader();
  try{
    const size=Number(rendered.headers.get('Content-Length')),mime=rendered.headers.get('Content-Type');
    if(!Number.isSafeInteger(size)||size<1||size>maxEditorBytes||!['image/png','image/jpeg'].includes(mime||''))throw error(422,'Invalid rendered photo.');
    await ops.check();
    const ext=mime==='image/png'?'.png':'.jpg';
    const create=(name:string)=>ops.begin({id,name,size,mime:mime!,parent:null,connectorId:source.connector_id});
    let session:Session;
    try{session=await create(prior?.name??copyName(source.name,'-edited'+ext));}
    catch(reason){
      const e=reason as Error&{status?:number;code?:string;details?:{code?:string}};
      if(prior||e.status!==409||!(e.code==='FILE_EXISTS'||e.details?.code==='FILE_EXISTS'||/name is already|name is reserved/i.test(e.message)))throw reason;
      session=await create(copyName(source.name,'-edited-'+id.slice(0,8)+ext));
    }
    // Read the container response incrementally. The Worker retains at most one upload part.
    let offset=0,used=0,part=new Uint8Array(Math.min(session.partSize,size));
    while(offset<size){
      const {done,value}=await reader.read();if(done)break;
      for(let i=0;i<value.length;){
        const n=Math.min(part.length-used,value.length-i);
        if(n<=0)throw error(422,'Invalid rendered photo length.');
        part.set(value.subarray(i,i+n),used);used+=n;i+=n;
        if(used===part.length){
          const checksum=await digest(part);
          if(offset<session.offset){
            if(!session.parts?.some(p=>p.offset===offset&&p.size===used&&p.digest===checksum))throw error(409,'The saved draft differs. Reopen the editor to make a new copy.');
          }else await ops.part(id,offset,part,checksum);
          offset+=used;used=0;part=new Uint8Array(Math.min(session.partSize,size-offset));
        }
      }
    }
    if(offset!==size||!(await reader.read()).done)throw error(422,'Incomplete rendered photo.');
    try{await ops.check();}catch(reason){
      if([401,403,404,409,410].includes((reason as {status:number}).status))await ops.discard(id).catch(()=>{});
      throw reason;
    }
    return await ops.complete(id);
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
