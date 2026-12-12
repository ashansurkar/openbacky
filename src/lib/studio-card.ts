import {sha256Hex} from './sha256';

export const cardPartSize=8*1024*1024;
export const maxCardFiles=2000;
export type SourceFile={path:string;size:number;parts:string[]};
export type CardLinkDraft={requestId:string;photographer:string;label:string};
export type CardFile=SourceFile & {id:string;received:boolean;removed?:boolean};
export type StudioCard={id:string;photographer:string;label:string;expires:number;revoked:boolean;verified:number|null;total:number;received:number;key?:string};
export type Inventory={files:CardFile[];card:StudioCard};

export function validateInventory(value:unknown):SourceFile[]{
  if(!Array.isArray(value)||!value.length||value.length>maxCardFiles)throw Error('Choose a folder containing 1–2,000 files.');
  const paths=new Map<string,string>();
  const files=value.map(row=>{
    const {path,size,parts}=row??{};
    if(typeof path!=='string'||/[\uD800-\uDFFF]/u.test(path)||path.length>768||!Number.isSafeInteger(size)||size<0||!Array.isArray(parts)||parts.length!==Math.ceil(size/cardPartSize)||!parts.every(h=>typeof h==='string'&&/^[0-9a-f]{64}$/.test(h)))throw Error('Invalid card path, size or checksum.');
    let prefix='',spelling='';
    const segments=path.split('/');
    for(const [i,part] of segments.entries()){
      if(!part||part.length>240||part==='.'||part==='..'||/[. ]$|[\x00-\x1f\x7f\\:*?"<>|]/.test(part)||/^(con|nul|prn|aux|com[1-9]|lpt[1-9])(\.|$)/i.test(part))throw Error('A filename cannot be preserved safely: '+path);
      prefix+='/'+part.normalize('NFC').toLowerCase();
      spelling+='/'+part;
      const directory=i<segments.length-1;
      if(paths.has(prefix)&&(!directory||paths.get(prefix)!==spelling+'/'))throw Error('Two paths would collide on the destination drive: '+path);
      paths.set(prefix,spelling+(directory?'/':''));
    }
    return {path,size,parts:parts as string[]};
  });
  return files.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
}

export function folderFiles(files:FileList|File[]){
  return new Map(Array.from(files,file=>[file.webkitRelativePath.split('/').slice(1).join('/'),file]));
}
export async function readSource(path:string,file:File){
  const parts:string[]=[];
  for(let offset=0;offset<file.size;offset+=cardPartSize)parts.push(await sha256Hex(file.slice(offset,offset+cardPartSize)));
  return {path,size:file.size,parts};
}
export async function inventoryHash(files:SourceFile[]){
  return sha256Hex(new Blob([JSON.stringify(validateInventory(files).map(f=>[f.path,f.size,f.parts]))]));
}

export async function checkSavedCopy(source:SourceFile[],local:Map<string,File>,progress:(path:string)=>void){
  const issues:{path:string;reason:'Missing'|'Changed'}[]=[],matches:SourceFile[]=[];
  const normalized=new Map<string,File|null>();
  for(const [name,file] of local){const key=name.normalize('NFC');normalized.set(key,normalized.has(key)?null:file);}
  for(const expected of source){
    progress(expected.path);
    const file=normalized.get(expected.path.normalize('NFC'));
    if(!file){issues.push({path:expected.path,reason:'Missing'});continue;}
    if(file.size!==expected.size){issues.push({path:expected.path,reason:'Changed'});continue;}
    const actual=await readSource(expected.path,file);
    if(actual.parts.some((part,i)=>part!==expected.parts[i]))issues.push({path:expected.path,reason:'Changed'});
    else matches.push(actual);
  }
  return {issues,proof:issues.length?null:await inventoryHash(matches)};
}
