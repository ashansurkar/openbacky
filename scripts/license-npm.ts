import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';

type Resolution={integrity:string;scopes:string[]};
type Cache=Record<string,[string,string]>;
export type Lock={lockfileVersion:number;workspaces:Record<string,Record<string,unknown>>;overrides?:unknown;packages:Record<string,unknown[]>};
const cachePath='licenses/npm.json';
const coordinate=/^((?:@[\w.-]+\/)?[\w.-]+)@(\d[\w.+-]*)$/;

export function npmGraph(manifests:string[]){
 const graph=new Map<string,Resolution>();
 for(const file of manifests){
  const pkg=JSON.parse(readFileSync(file,'utf8')),lockPath=join(file,'..','bun.lock');
  const fields=['dependencies','devDependencies','optionalDependencies','peerDependencies'];
  if(!existsSync(lockPath)&&fields.every(field=>!Object.keys(pkg[field]??{}).length))continue;
  const lock=Bun.JSONC.parse(readFileSync(lockPath,'utf8')) as Lock;
  if(lock.lockfileVersion!==2||Object.keys(lock.workspaces).length!==1||!lock.workspaces['']||pkg.workspaces)
   throw Error('Unsupported lockfile or workspace in '+file);
  for(const field of [...fields,'overrides']){
   const locked=field==='overrides'?lock.overrides:lock.workspaces[''][field];
   if(!isDeepStrictEqual(pkg[field]??{},locked??{}))throw Error(file+' and '+lockPath+' disagree on '+field);
  }
  for(const name of fields.flatMap(field=>Object.keys(pkg[field]??{}))){
   if(!Object.hasOwn(lock.packages,name))throw Error(lockPath+' missing '+name);
  }
  // Every resolution, including nested duplicates, dev tools and optional binaries for other platforms.
  for(const entry of Object.values(lock.packages)){
   const [id,registry,,integrity]=entry;
   if(typeof id!=='string'||!coordinate.test(id)||registry!==''||typeof integrity!=='string'||!/^sha512-[A-Za-z0-9+/]{86}==$/.test(integrity))
    throw Error('Unsupported package source or integrity in '+lockPath);
   const item=graph.get(id)??{integrity,scopes:[]};
   if(item.integrity!==integrity)throw Error('Conflicting integrity for '+id);
   if(!item.scopes.includes(lockPath))item.scopes.push(lockPath);
   graph.set(id,item);
  }
 }
 if(!graph.size)throw Error('No locked packages');
 return graph;
}

async function registryLicense(id:string,integrity:string){
 const [,name,version]=coordinate.exec(id)!;
 const url='https://registry.npmjs.org/'+encodeURIComponent(name)+'/'+encodeURIComponent(version);
 for(let attempt=0;;attempt++){
  try{
   const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(15000)});
   if(!response.ok)throw Error('HTTP '+response.status);
   const pkg=await response.json();
   if(pkg.name!==name||pkg.version!==version||pkg.dist?.integrity!==integrity)throw Error('registry identity or integrity mismatch');
   return typeof pkg.license==='string'&&pkg.license.trim()?pkg.license.trim():'UNKNOWN';
  }catch(error){
   if(attempt>=3)throw Error('Cannot verify '+id+': '+String(error));
   await Bun.sleep(1000*2**attempt);
  }
 }
}

export async function npmInventory(manifests:string[],mode:'offline'|'verify'|'update'='offline'){
 const graph=npmGraph(manifests),cache:Cache=existsSync(cachePath)?JSON.parse(readFileSync(cachePath,'utf8')):{};
 const ids=[...graph.keys()].sort();
 const missing=ids.filter(id=>cache[id]?.[0]!==graph.get(id)!.integrity);
 if(mode!=='update'&&(missing.length||Object.keys(cache).length!==ids.length)){
  throw Error('Stale npm license inventory. Run bun run licenses:update. '+missing.slice(0,10).join(', '));
 }
 if(mode!=='offline'){
  const queue=ids.values();
  await Promise.all(Array.from({length:8},async()=>{
   for(const id of queue){
    const {integrity}=graph.get(id)!;
    const license=await registryLicense(id,integrity);
    if(mode==='verify'&&cache[id][1]!==license)throw Error('License declaration changed for '+id+'. Run bun run licenses:update and review the diff.');
    cache[id]=[integrity,license];
   }
  }));
 }
 if(mode==='update'){
  const rows=ids.map(id=>'  '+JSON.stringify(id)+': '+JSON.stringify(cache[id]));
  writeFileSync(cachePath,'{\n'+rows.join(',\n')+'\n}\n');
 }
 return ids.map(id=>({id,license:cache[id][1],scopes:graph.get(id)!.scopes.sort()}));
}
