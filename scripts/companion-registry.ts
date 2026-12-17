// Read-only registry checks. Never treat an authentication, rate limit or transport failure as a missing tag.
import {IMAGE_REPOSITORY} from './verify-release';
import {releaseVersion} from '../src/lib/release-updates';

export const sourceBase='sha256:0a32c1ac40f2f1c0d89f07d8268d97497aae10ad30f3e266ae5f34348f943218';
export const sourceLayer='sha256:0f8ea230f63f59884f2c750ed1a073e05238d5e43f88639292a8b46106b73736';
export const digest=(value:string)=>/^sha256:[a-f0-9]{64}$/.test(value);
export type Companion={revision:string;runtime:string;layer:string};
type Manifest={layers?:{digest:string}[];manifests?:{digest:string;platform?:{os:string;architecture:string}}[];config?:{digest:string}};

export function companionIdentity(version:string,manifest:Manifest,labels:Record<string,string>):Companion{
 const revision=labels['org.opencontainers.image.revision'],runtime=labels['io.openbacky.runtime.digest'],layer=labels['io.openbacky.sources.layer'];
 if(labels['org.opencontainers.image.version']!==version||!/^([0-9a-f]{40})$/.test(revision)||!digest(runtime)||!digest(layer)
    ||manifest.layers?.length!==2||manifest.layers[0].digest!==sourceLayer||manifest.layers[1].digest!==layer)
  throw Error('Unexpected source companion for '+version+'. Do not replace it automatically.');
 return {revision,runtime,layer};
}

export async function registryReader(){
 const auth=await fetch('https://auth.docker.io/token?service=registry.docker.io&scope=repository:'+IMAGE_REPOSITORY+':pull',{signal:AbortSignal.timeout(30000)});
 if(!auth.ok)throw Error('Docker Hub authentication failed');
 const {token}=await auth.json();
 const accept='application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json';
 return async function request(path:string,optional=false){
  const response=await fetch('https://registry-1.docker.io/v2/'+IMAGE_REPOSITORY+'/'+path,{headers:{authorization:'Bearer '+token,accept},signal:AbortSignal.timeout(30000)});
  if(optional&&response.status===404)return;
  if(!response.ok)throw Error('Docker Hub answered '+response.status+' for '+path);
  return response;
 };
}

// Source companions and per-architecture images are auxiliary tags, even when they parse as prereleases.
export function isRuntimeVersion(value:unknown):value is string{
 return typeof value==='string'&&releaseVersion(value)===value&&!/-(?:sources|amd64|arm64)$/.test(value);
}

export async function registryState(version:string){
 if(!isRuntimeVersion(version))throw Error('Invalid release version');
 const request=await registryReader();
 async function labels(manifest:Manifest){
  const id=manifest.config?.digest;
  if(!id||!digest(id))throw Error('Missing image config');
  const config=await (await request('blobs/'+id))!.json();
  return config.config?.Labels??{};
 }
 const source=await request('manifests/'+version+'-sources',true);
 let companion:Companion|undefined;
 if(source){
  const manifest=await source.json();
  companion=companionIdentity(version,manifest,await labels(manifest));
 }
 const response=await request('manifests/'+version,true);
 if(!response)return {companion,imageDigest:undefined,imageRevision:undefined};
 const imageDigest=response.headers.get('docker-content-digest');
 if(!imageDigest||!digest(imageDigest))throw Error('Missing runtime digest');
 const index:Manifest=await response.json();
 const entry=index.manifests?.find(item=>item.platform?.os==='linux'&&item.platform.architecture==='amd64');
 if(!entry||!digest(entry.digest))throw Error('Missing amd64 runtime');
 const manifest=await (await request('manifests/'+entry.digest))!.json();
 const imageRevision:string|null=(await labels(manifest))['org.opencontainers.image.revision']??null;
 if(companion&&(companion.runtime!==imageDigest||companion.revision!==imageRevision))
  throw Error('Published source companion does not match the runtime');
 return {companion,imageDigest,imageRevision};
}
