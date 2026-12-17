import {isRuntimeVersion,registryReader,registryState} from './companion-registry';
// Check the published tag convention independently of whether this checkout is ahead of production.
export function missingSources(tags:string[]){
 const versions=tags.filter(isRuntimeVersion);
 if(!versions.length)throw Error('No published release tags returned');
 return versions.filter(version=>!tags.includes(version+'-sources')).sort();
}

// Use the registry directly. Hub's UI count can lag the results after a successful publication.
export async function publicTags(read:(path:string)=>Promise<Response|undefined>){
 const tags=new Set<string>();
 let cursor='';
 for(let page=1;page<=100;page++){
  const response=await read('tags/list?n=100'+cursor);
  if(!response?.ok)throw Error('Cannot list Docker Hub tags');
  const {tags:results}=await response.json();
  if(!Array.isArray(results))throw Error('Invalid Docker Hub response');
  for(const tag of results){
   if(typeof tag!=='string'||!/^\w[\w.-]{0,127}$/.test(tag)||tags.has(tag))throw Error('Invalid or repeated Docker Hub tag');
   tags.add(tag);
  }
  if(!response.headers.has('link')&&results.length<100)return [...tags];
  if(!results.length)throw Error('Empty Docker Hub continuation page');
  cursor='&last='+encodeURIComponent(results.at(-1));
 }
 throw Error('Too many Docker Hub tag pages');
}

export async function auditSources(tags:string[],lookup=registryState){
 const missing=missingSources(tags);
 for(const version of missing)console.error('Missing '+version+'-sources on Docker Hub. Verify an alternative source offer or publish matching materials for '+version+'.');
 for(const tag of tags){
  // The first, standalone companion predates digest labels. It is the pinned base for subsequent releases.
  if(!isRuntimeVersion(tag)||tag==='0.3.0-rc.1'||missing.includes(tag))continue;
  const state=await lookup(tag);
  if(!state.companion||!state.imageDigest)throw Error('Missing companion or runtime for '+tag);
  console.log('Verified '+tag+' source layers and runtime digest '+state.imageDigest);
 }
 return missing;
}

if(import.meta.main){
 const missing=await auditSources(await publicTags(await registryReader()));
 if(missing.length)process.exitCode=1;
 else console.log('Source companion tags found. Review their contents against each architecture before relying on them.');
}
