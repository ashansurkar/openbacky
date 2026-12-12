// Checks that a published Docker Hub release matches the GitHub source with the same version:
// bun scripts/verify-release.ts 0.3.1
// For each platform image it reads the version labels and build-info.json, then hashes every source file
// the image copies from the repository and compares it with the GitHub tag, without saving the image.
// The prebuilt web app (build/), dependencies and gathered dependency licenses are not compared.
import {createHash} from 'node:crypto';
import {releaseVersion} from '../src/lib/release-updates';

export const IMAGE_REPOSITORY='ashishansurkar/openbacky',GITHUB_REPOSITORY='ashansurkar/openbacky';
export const PLATFORMS=['amd64','arm64'];
const GENERATED=/^(build|node_modules)\//;
// The Dockerfile copies server/package.json to the image root as package.json.
const SOURCE_ALIASES:Record<string,string>={'package.json':'server/package.json'};

export const gitBlob=(data:Uint8Array)=>createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex');

/** Reads bytes from a stream without copying what it has already read. */
function byteReader(stream:ReadableStream<Uint8Array>){
  const reader=stream.getReader(),chunks:Uint8Array[]=[];let available=0,done=false;
  const fill=async(size:number)=>{while(available<size&&!done){const next=await reader.read();if(next.done)done=true;else{chunks.push(next.value);available+=next.value.length;}}return available>=size;};
  const consume=(size:number,keep:boolean)=>{const out=keep?new Uint8Array(size):null;let offset=0;
    while(offset<size){const chunk=chunks[0],part=Math.min(chunk.length,size-offset);out?.set(chunk.subarray(0,part),offset);offset+=part;
      if(part===chunk.length)chunks.shift();else chunks[0]=chunk.subarray(part);}
    available-=size;return out;};
  return {
    has:fill,
    async take(size:number){if(!await fill(size))throw Error('The image layer ended early.');return consume(size,true)!;},
    // Skips large files in steps, so they never sit in memory whole.
    async skip(size:number){while(size>0){const step=Math.min(size,1<<20);if(!await fill(step))throw Error('The image layer ended early.');consume(step,false);size-=step;}},
    close:()=>reader.cancel().catch(()=>{}),
  };
}

const field=(bytes:Uint8Array)=>new TextDecoder().decode(bytes).replace(/\0.*$/s,'');

/** PAX records are "<length> <key>=<value>\n"; values may hold any bytes, so lengths decide where each ends. */
export function paxPath(body:Uint8Array){
  let offset=0,path:string|null=null;
  while(offset<body.length){
    let space=offset;while(space<body.length&&body[space]!==32)space++;
    const length=Number(new TextDecoder().decode(body.subarray(offset,space)));
    if(!Number.isSafeInteger(length)||length<=space-offset||offset+length>body.length)break;
    const record=new TextDecoder().decode(body.subarray(space+1,offset+length-1));
    if(record.startsWith('path='))path=record.slice(5);
    offset+=length;
  }
  return path;
}

/**
 * Reads one image layer and applies it to `files` (paths under prefix, mapped to Git blob hashes).
 * Whiteouts in a layer hide files from earlier layers only, so they apply before its own files.
 */
export async function readTarLayer(stream:ReadableStream<Uint8Array>,prefix:string,files:Map<string,string>){
  const tar=byteReader(stream),added=new Map<string,string>(),hidden:string[]=[],opaque:string[]=[];
  let longName:string|null=null;
  try{
    while(await tar.has(512)){
      const header=await tar.take(512);if(header.every(byte=>byte===0))break;
      const size=parseInt(field(header.subarray(124,136)).trim()||'0',8),type=String.fromCharCode(header[156]||48);
      if(!Number.isSafeInteger(size)||size<0)throw Error('The image layer has a malformed header.');
      const padded=Math.ceil(size/512)*512;
      // Only POSIX ustar headers use bytes 345-500 as a name prefix; GNU headers keep times there.
      const ustar=field(header.subarray(257,263))==='ustar'&&header[262]===0;
      const prefixField=ustar?field(header.subarray(345,500)):'';
      let name=longName??((prefixField?prefixField+'/':'')+field(header.subarray(0,100)));longName=null;
      if(type==='x'||type==='L'){const body=(await tar.take(padded)).subarray(0,size);longName=type==='L'?field(body):paxPath(body);continue;}
      name=name.replace(/^\.\//,'');
      const base=name.split('/').at(-1)||'',dir=name.slice(0,name.length-base.length);
      if(base==='.wh..wh..opq')opaque.push(dir);
      else if(base.startsWith('.wh.'))hidden.push(dir+base.slice(4));
      if((type==='0'||type==='7')&&name.startsWith(prefix)&&!base.startsWith('.wh.')){
        const relative=name.slice(prefix.length);
        if(GENERATED.test(relative)){await tar.skip(padded);continue;}
        const data=(await tar.take(padded)).subarray(0,size);added.set(relative,relative==='build-info.json'?'json:'+new TextDecoder().decode(data):gitBlob(data));continue;
      }
      await tar.skip(padded);
    }
  }finally{await tar.close();}
  const root=prefix.replace(/\/$/,'');
  for(const key of [...files.keys()]){
    const path=prefix+key;
    // An opaque directory hides everything earlier beneath it, including the whole prefix when it sits above it.
    if(opaque.some(dir=>path.startsWith(dir))||hidden.some(gone=>gone===root||path===gone||path.startsWith(gone+'/')))files.delete(key);
  }
  for(const [key,value] of added)files.set(key,value);
}

/**
 * GitHub allows 60 anonymous API requests an hour per address, which a shared CI runner can use up.
 * GITHUB_READ_TOKEN, when set, is sent to api.github.com only.
 */
export function githubHeaders(token=process.env.GITHUB_READ_TOKEN):Record<string,string>{
  return {'user-agent':'openBacky-release-check',accept:'application/vnd.github+json',...(token?{authorization:`Bearer ${token}`}:{})};
}

const limited=(status:number)=>status===403||status===429?' (GitHub may be rate limiting this address; set GITHUB_READ_TOKEN)':'';

async function json(url:string,headers:Record<string,string>={}){
  const github=new URL(url).host==='api.github.com';
  const response=await fetch(url,{headers:{'user-agent':'openBacky-release-check',...(github?githubHeaders():{}),...headers}});
  if(!response.ok)throw Error(`${new URL(url).host} answered ${response.status} for ${new URL(url).pathname}${github?limited(response.status):''}`);
  return response.json() as Promise<any>;
}

export async function verifyRelease(version:string,log=console.log){
  const problems:string[]=[];
  const tag=`v${version}`,api=`https://api.github.com/repos/${GITHUB_REPOSITORY}`;
  const ref=await json(`${api}/git/ref/tags/${tag}`);
  let commit=ref.object.sha;if(ref.object.type==='tag')commit=(await json(`${api}/git/tags/${commit}`)).object.sha;
  const tree=await json(`${api}/git/trees/${commit}?recursive=1`);if(tree.truncated)throw Error('GitHub truncated the source tree.');
  const source=new Map<string,string>(tree.tree.filter((item:any)=>item.type==='blob').map((item:any)=>[item.path,item.sha]));
  log(`GitHub ${tag}: commit ${commit.slice(0,12)}, ${source.size} files`);
  const release=await fetch(`${api}/releases/tags/${tag}`,{headers:githubHeaders()}).then(r=>r.ok?r.json() as Promise<any>:null);
  if(!release)log(`Note: ${tag} has no published GitHub release yet. Servers announce it once it is published, not as a pre-release.`);
  else if(release.draft||release.prerelease)log(`Note: the GitHub release is marked ${release.draft?'draft':'pre-release'}, so servers will not announce it.`);

  const token=(await json(`https://auth.docker.io/token?service=registry.docker.io&scope=repository:${IMAGE_REPOSITORY}:pull`)).token;
  const registry=(path:string,accept:string)=>json(`https://registry-1.docker.io/v2/${IMAGE_REPOSITORY}/${path}`,{authorization:`Bearer ${token}`,accept});
  const index=await registry(`manifests/${version}`,'application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json');
  for(const architecture of PLATFORMS){
    const entry=index.manifests?.find((item:any)=>item.platform?.os==='linux'&&item.platform?.architecture===architecture);
    if(!entry){problems.push(`Docker Hub ${version} has no linux/${architecture} image.`);continue;}
    const manifest=await registry(`manifests/${entry.digest}`,'application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json');
    const config=await registry(`blobs/${manifest.config.digest}`,'*/*');
    const labels=config.config?.Labels??{},files=new Map<string,string>();
    if(labels['org.opencontainers.image.version']!==version)problems.push(`linux/${architecture} is labelled ${labels['org.opencontainers.image.version']??'without a version'}.`);
    for(const layer of manifest.layers){
      if(!/tar\+gzip|tar\.gzip/.test(layer.mediaType))throw Error(`Unsupported layer type ${layer.mediaType}.`);
      const response=await fetch(`https://registry-1.docker.io/v2/${IMAGE_REPOSITORY}/blobs/${layer.digest}`,{headers:{authorization:`Bearer ${token}`}});
      if(!response.ok||!response.body)throw Error(`Docker Hub answered ${response.status} for a layer.`);
      await readTarLayer(response.body.pipeThrough(new DecompressionStream('gzip')),'app/',files);
    }
    const info=files.get('build-info.json');files.delete('build-info.json');
    const compared=[...files].filter(([path])=>source.has(SOURCE_ALIASES[path]??path));
    const different=compared.filter(([path,sha])=>source.get(SOURCE_ALIASES[path]??path)!==sha).map(([path])=>path);
    // Dependency license texts are gathered during the build; the rest of the image must come from the tag.
    const unknown=[...files.keys()].filter(path=>!source.has(SOURCE_ALIASES[path]??path)&&!path.startsWith('licenses/'));
    let built:any=null;try{built=JSON.parse((info??'').replace(/^json:/,''));}catch{}
    if(built?.version!==version)problems.push(`linux/${architecture} build-info.json reports ${built?.version??'no version'}.`);
    if(different.length)problems.push(`linux/${architecture} files differ from GitHub: ${different.slice(0,20).join(', ')}`);
    if(unknown.length)problems.push(`linux/${architecture} files are not in the GitHub tag: ${unknown.slice(0,20).join(', ')}`);
    log(`Docker Hub ${version} linux/${architecture}: revision ${(labels['org.opencontainers.image.revision']||'unknown').slice(0,12)}, ${compared.length-different.length} of ${compared.length} source files match GitHub`);
  }
  return problems;
}

if(import.meta.main){
  const version=releaseVersion(process.argv[2]);
  if(!version)throw Error('Usage: bun scripts/verify-release.ts <version>, for example 0.3.1');
  const problems=await verifyRelease(version);
  for(const problem of problems)console.error('Problem: '+problem);
  console.log(problems.length?`${version} does not match.`:`${version}: Docker Hub matches GitHub.`);
  process.exit(problems.length?1:0);
}
