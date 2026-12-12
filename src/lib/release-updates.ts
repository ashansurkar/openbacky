// Release versions and the self-hosted "new version available" check. The public source and
// images are published from GitHub; a release is published there only after its image is on Docker Hub.
export const RELEASE_REPOSITORY='https://github.com/ashansurkar/openbacky';
export const LATEST_RELEASE_URL='https://api.github.com/repos/ashansurkar/openbacky/releases/latest';
export const RELEASE_CHECK_INTERVAL=12*60*60_000;

export type ServerRelease={edition:'hosted'|'self-hosted';version:string;update?:AvailableUpdate|null};
export type AvailableUpdate={version:string;url:string|null;published:string|null};

const PATTERN=/^v?(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/;

/** A plain release version such as 0.3.1 or 0.3.0-rc.1, without the tag's leading v. */
export function releaseVersion(value:unknown){
  if(typeof value!=='string'||value.length>64)return null;
  const match=PATTERN.exec(value);return match?value.replace(/^v/,'').replace(/\+.*$/,''):null;
}

/** Semantic version order: negative when a is older than b. Null when either is not a release version. */
export function compareVersions(a:string,b:string){
  const left=PATTERN.exec(a),right=PATTERN.exec(b);if(!left||!right)return null;
  for(let i=1;i<=3;i++){const diff=Number(left[i])-Number(right[i]);if(diff)return Math.sign(diff);}
  if(!left[4]||!right[4])return left[4]?-1:right[4]?1:0;
  const x=left[4].split('.'),y=right[4].split('.');
  for(let i=0;i<Math.max(x.length,y.length);i++){
    if(x[i]===undefined)return -1;if(y[i]===undefined)return 1;
    const xn=/^\d+$/.test(x[i]),yn=/^\d+$/.test(y[i]);
    if(xn&&yn){const diff=Number(x[i])-Number(y[i]);if(diff)return Math.sign(diff);continue;}
    if(xn!==yn)return xn?-1:1;
    if(x[i]!==y[i])return x[i]<y[i]?-1:1;
  }
  return 0;
}

/** Reads GitHub's latest-release answer. Drafts and pre-releases never count, and links must be https. */
export function parseLatestRelease(body:unknown):AvailableUpdate|null{
  if(!body||typeof body!=='object')return null;
  const release=body as Record<string,unknown>;
  if(release.draft===true||release.prerelease===true)return null;
  const version=releaseVersion(release.tag_name);if(!version)return null;
  let url:string|null=null;
  if(typeof release.html_url==='string'&&release.html_url.length<=300){try{const parsed=new URL(release.html_url);if(parsed.protocol==='https:'&&!parsed.username&&!parsed.password)url=parsed.href;}catch{}}
  const published=typeof release.published_at==='string'&&!Number.isNaN(Date.parse(release.published_at))?new Date(release.published_at).toISOString():null;
  return {version,url,published};
}

/** The newer release, or null when this server is current, ahead or cannot tell. */
export function availableUpdate(current:string,latest:AvailableUpdate|null){
  return latest&&compareVersions(current,latest.version)===-1?latest:null;
}

const MAX_ANSWER_BYTES=1_000_000;

export async function fetchLatestRelease(url:string,fetcher:typeof fetch=fetch,timeout=15_000){
  const response=await fetcher(url,{headers:{accept:'application/vnd.github+json','user-agent':'openBacky-update-check'},redirect:'follow',signal:AbortSignal.timeout(timeout)});
  if(!response.ok)throw Error(`release check answered ${response.status}`);
  // Read at most MAX_ANSWER_BYTES, so a misbehaving address cannot fill the server's memory.
  const chunks:Uint8Array[]=[];let size=0;
  if(response.body){const reader=response.body.getReader();
    for(;;){const next=await reader.read();if(next.done)break;size+=next.value.length;
      if(size>MAX_ANSWER_BYTES){await reader.cancel().catch(()=>{});throw Error('release check answer is too large');}chunks.push(next.value);}}
  const body=new Uint8Array(size);let offset=0;for(const chunk of chunks){body.set(chunk,offset);offset+=chunk.length;}
  return parseLatestRelease(JSON.parse(new TextDecoder().decode(body)));
}

export type BuildInfo={published:boolean;version:string;revision:string|null};

/**
 * The image's build-info.json, or the source checkout's package version. Only the release pipeline
 * marks an image as published (channel "release"); an image someone builds from source is not.
 */
export function readBuildInfo(text:string|null,packageVersion:string):BuildInfo{
  let info:Record<string,unknown>|null=null;
  try{const parsed=text===null?null:JSON.parse(text);info=parsed&&typeof parsed==='object'?parsed:null;}catch{}
  if(!info||typeof info.version!=='string'||!info.version||info.version.length>64)return {published:false,version:packageVersion,revision:null};
  const revision=typeof info.revision==='string'&&/^[0-9a-f]{7,40}$/.test(info.revision)?info.revision:null;
  return {published:info.channel==='release'&&releaseVersion(info.version)!==null,version:info.version,revision};
}

/** OPENBACKY_UPDATE_CHECK: 1 turns the check on, 0 turns it off, empty leaves it on for published images only. */
export function updateCheckEnabled(setting:string|undefined,published:boolean){
  const value=(setting||'').trim();
  if(/^(1|true|on|yes)$/i.test(value))return true;
  if(/^(0|false|off|no)$/i.test(value))return false;
  if(value)throw Error('OPENBACKY_UPDATE_CHECK must be 1 or 0.');
  return published;
}

/** OPENBACKY_RELEASES_URL must use https; plain http is allowed only on this machine, for a local mirror or test. */
export function releasesAddress(value:string|undefined){
  if(!value)return LATEST_RELEASE_URL;
  let url:URL;try{url=new URL(value);}catch{throw Error('OPENBACKY_RELEASES_URL must be an https address.');}
  const local=['127.0.0.1','localhost','[::1]'].includes(url.hostname);
  if(url.username||url.password||!(url.protocol==='https:'||(url.protocol==='http:'&&local)))throw Error('OPENBACKY_RELEASES_URL must be an https address without a user name or password.');
  return url.href;
}
