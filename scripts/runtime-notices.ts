import {readdir,mkdir,readFile,writeFile,copyFile,realpath} from 'node:fs/promises';
import {join,resolve} from 'node:path';

// Collect from the exact build or runtime installation, following each real
// package once (including nested versions).
export async function runtimeNotices(modules:string,destination:string){
 const seen=new Set<string>(),inventory:{name:string;version:string;license:unknown;repository:unknown;notices:string[]}[]=[];
 await mkdir(destination,{recursive:true});
 async function visit(folder:string){
  let children;try{children=await readdir(folder,{withFileTypes:true});}catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return;throw error;}
  for(const child of children){
   if(child.name.startsWith('.'))continue;
   const candidate=join(folder,child.name);
   if(child.name.startsWith('@')){await visit(candidate);continue;}
   if(!child.isDirectory()&&!child.isSymbolicLink())continue;
   const directory=await realpath(candidate);if(seen.has(directory))continue;seen.add(directory);
   let pkg;try{pkg=JSON.parse(await readFile(join(directory,'package.json'),'utf8'));}catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')continue;throw error;}
   const target=String(inventory.length).padStart(4,'0'),notices:string[]=[];
   await mkdir(join(destination,target),{recursive:true});
   // Keep the manifest for provenance under a name image scanners do not treat as an installed package.
   await copyFile(join(directory,'package.json'),join(destination,target,'package.json.notice'));
   for(const file of await readdir(directory,{withFileTypes:true}))if(file.isFile()&&(/^(licen[cs]e|copying|notice|copyright|third[-_]party[-_]notices)([._-]|$)/i.test(file.name)||(pkg.name?.startsWith('@img/sharp-libvips-')&&/^readme([._-]|$)/i.test(file.name)))){
    await copyFile(join(directory,file.name),join(destination,target,file.name));notices.push(target+'/'+file.name);
   }
   inventory.push({name:pkg.name,version:pkg.version,license:pkg.license??pkg.licenses??null,repository:pkg.repository??null,notices});
   await visit(join(directory,'node_modules'));
  }
 }
 await visit(resolve(modules));
 await writeFile(join(destination,'inventory.json'),JSON.stringify(inventory.sort((a,b)=>a.name.localeCompare(b.name)||a.version.localeCompare(b.version)),null,2)+'\n');
 return inventory;
}
if(import.meta.main){const [modules,destination]=process.argv.slice(2);if(!modules||!destination)throw Error('Usage: bun scripts/runtime-notices.ts NODE_MODULES OUTPUT_DIRECTORY');console.log('Collected notices for '+(await runtimeNotices(modules,destination)).length+' packages.');}
