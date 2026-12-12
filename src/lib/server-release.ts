import {api} from './api';
import {releaseVersion,type AvailableUpdate,type ServerRelease} from './release-updates';

// Pages that show the version ask again once an answer is older than FRESH, so a long-lived tab
// picks up a server's first update check after a restart, a newer release, or the upgrade itself.
const FRESH=10*60_000;
let cached:{user:string;at:number;release:Promise<ServerRelease|null>}|null=null;

export function serverRelease(user:string,now=Date.now()){
  if(cached?.user!==user||now-cached.at>=FRESH){
    const request=api('/release').then(readRelease).catch(()=>null);
    cached={user,at:now,release:request};
  }
  return cached.release;
}

function readRelease(data:unknown):ServerRelease|null{
  const body=data as Record<string,unknown>|null;
  if(!body||(body.edition!=='hosted'&&body.edition!=='self-hosted')||typeof body.version!=='string'||!body.version||body.version.length>64)return null;
  const update=body.update as Record<string,unknown>|null|undefined;
  const version=update?releaseVersion(update.version):null;
  const url=typeof update?.url==='string'&&update.url.startsWith('https://')?update.url:null;
  return {edition:body.edition,version:body.version,update:version?{version,url,published:typeof update?.published==='string'?update.published:null} satisfies AvailableUpdate:null};
}
