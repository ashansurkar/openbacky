import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {IMAGE_REPOSITORY} from './verify-release';
import {registryState,digest,sourceBase} from './companion-registry';

const repository='docker.io/'+IMAGE_REPOSITORY;
function crane(...args:string[]){
 execFileSync('crane',args,{stdio:'inherit'});
}

export async function publishCompanion(version:string,revision:string,runtime:string,file:string,promote:boolean){
 if(!digest(runtime)||!/^([0-9a-f]{40})$/.test(revision))throw Error('Invalid release identity');
 let state=await registryState(version);
 if(!promote&&!state.imageDigest)throw Error('Backfill requires an existing runtime');
 if(state.imageDigest&&(state.imageDigest!==runtime||state.imageRevision!==revision))throw Error('Published runtime changed');
 let layer=state.companion?.layer;
 if(!state.companion){
  const data=JSON.parse(execFileSync('tar',['-xOzf',file,'release/release.json'],{encoding:'utf8'}));
  if(data.version!==version||data.runtime!==runtime||data.revision!==revision||data.sourceBase!==sourceBase)
   throw Error('Source package belongs to a different release');
  const hash=createHash('sha256');
  for await(const chunk of createReadStream(file))hash.update(chunk);
  layer='sha256:'+hash.digest('hex');
  crane('mutate',repository+'@'+sourceBase,'--append',file,
   '--label','org.opencontainers.image.title=openBacky '+version+' corresponding source',
   '--label','org.opencontainers.image.version='+version,'--label','org.opencontainers.image.revision='+revision,
   '--label','io.openbacky.runtime.digest='+runtime,'--label','io.openbacky.sources.layer='+layer,
   '--tag',repository+':'+version+'-sources');
  state=await registryState(version);
 }
 if(!state.companion||state.companion.runtime!==runtime||state.companion.revision!==revision||state.companion.layer!==layer)
  throw Error('Source companion verification failed');
 if(promote&&!state.imageDigest){
  // Tag this exact index. No rebuild between checking its inventory and making it visible.
  crane('tag',repository+'@'+runtime,version);
  state=await registryState(version);
 }
 if(state.imageDigest!==runtime||state.imageRevision!==revision||state.companion?.layer!==layer)
  throw Error('Source and runtime verification failed');
 console.log('Verified '+repository+':'+version+'-sources against '+runtime);
}

if(import.meta.main){
 const [action,version,revision,runtime,file]=process.argv.slice(2);
 if(!['backfill','promote'].includes(action))throw Error('Expected backfill or promote, version, revision, runtime digest and source layer path');
 await publishCompanion(version,revision,runtime,file,action==='promote');
}
