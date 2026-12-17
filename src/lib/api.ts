import {diagnosticId,newDiagnosticId} from './diagnostic-id';
import {requestFailure} from './frontend-errors';
import {captureFrontendError,frontendErrorScope} from './analytics';
import type {AlbumUploader} from './album-uploaders';
import {analyticsApiSuccess} from './analytics-api';

export type LibraryFileShare={id:string;downloadId:string;permission:'VIEW'|'CONTRIBUTE'|'MANAGE';allowDownload:boolean;person:{id:string;display_name?:string|null;username?:string|null;avatar_version?:number}};
export type Entry = {libraryShare?:LibraryFileShare; uploader?:AlbumUploader;album_contributor?:string;id:string; owner?:string; parent:string|null; name:string; kind:'file'|'folder'; size:number; mime:string|null; created:number; modified:number; connector_id:string|null; preview_kind?:'image'|'video'|'pdf'|null;thumbnail_status?:string|null;capture_time?:number|null;/** Album pages: the album owner starred it (shown to other members, as the Favourites highlight counts it). */owner_favourite?:boolean;media_width?:number|null;media_height?:number|null;focal_x?:number|null;focal_y?:number|null;focal_auto_x?:number|null;focal_auto_y?:number|null;focal_manual?:number|boolean;edited?:number|null;focal_refresh_pending?:boolean;thumbnail_uncropped?:number|boolean;duration_ms?:number|null;orientation?:number|null;codec?:string|null;container?:string|null;favourite?:boolean|number;reaction_summaries?:{reaction:string;count:number}[];folder_stats?:{total:number;media:number;other_files:number;total_size:number;cover_id?:string|null}};
export type User = {id:string;email:string;displayName:string|null;username:string|null;avatarVersion:number;hasAvatar?:boolean;role:'ADMIN'|'MEMBER';mustChangePassword:boolean;onboardingComplete?:boolean;isSuperadmin?:boolean};
export const hasAvatar=(user:User)=>user.hasAvatar??(user.avatarVersion>0);
export type Connector = {id:string;name:string;provider:'b2'|'aws'|'s3';bucket:string;prefix:string;region:string;endpoint:string|null;created:number;checked:number;last_error:string|null;files:number;used:number;spaceUsed?:number;entries:number;pending:number};
export type Share = {id:string;entry_id:string|null;album_id?:string|null;owner:string;owner_display_name?:string|null;owner_username?:string|null;kind:'file'|'folder'|'album';name:string;size:number;expires:number;created:number|null;updated?:number|null;protected:boolean|number;allow_download:boolean|number};
let currentSpace='';
export function setSpace(id:string){currentSpace=id;}
export function resource(path:string,space=currentSpace){return '/api'+path+(space?(path.includes('?')?'&':'?')+'space='+encodeURIComponent(space):'');}
export async function api(path:string, method='GET', data?:unknown) {
  if(typeof navigator!=='undefined'&&!navigator.onLine&&!['GET','HEAD'].includes(method))throw new Error('Reconnect before making changes. Nothing has been queued.');
  const correlationId=newDiagnosticId(),canReport=frontendErrorScope();
  const response = await fetch(resource(path), {method, headers: {'X-Openbacky':'1',...(correlationId?{'X-Correlation-ID':correlationId}:{}), ...(data ? {'Content-Type':'application/json'} : {})}, body: data ? JSON.stringify(data) : undefined}).catch(error=>{requestFailure(error,{correlationId,canReport});if(error?.name!=='AbortError')captureFrontendError(error,'api');throw error;});
  const requestId=response.headers.get('X-Request-ID'),responseCorrelation=response.headers.get('X-Correlation-ID'),joinedCorrelation=diagnosticId(responseCorrelation)?responseCorrelation:correlationId;
  const failure=(error:Error)=>{requestFailure(error,{canReport,correlationId:joinedCorrelation,...(diagnosticId(requestId)?{requestId}:{}),status:response.status});if(response.status>=500)captureFrontendError(error,'api');return error;};
  const value = await response.json().catch(reason=>{throw failure(!response.ok?Object.assign(new Error('Request failed.'),{status:response.status}):reason);});
  if (!response.ok) throw failure(Object.assign(new Error(value?.error || 'Request failed.'),{status:response.status,...(typeof value?.code==='string'?{code:value.code}:{})}));
  analyticsApiSuccess(path,method,value?.user?.id,response.status);
  return value;
}
export function trashEntry(id:string,permanent=false){return api('/entries/'+id,'DELETE',permanent?{permanent:true}:{});}
export function bytes(value:number,labels:'legacy'|'iec'='legacy') {
  if(!value)return '0 B';
  const i=Math.min(Math.floor(Math.log(value)/Math.log(1024)),4);
  const units=labels==='iec'?['B','KiB','MiB','GiB','TiB']:['B','KB','MB','GB','TB'];
  return `${(value/1024**i).toLocaleString(undefined,{maximumFractionDigits:i?1:0})} ${units[i]}`;
}
export function date(value:number) { return new Date(value).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}); }
/** Selectors need every destination, fetched through the same bounded pages. */
export async function allPages(path:string,key:string){let items:any[]=[],cursor:string|null=null;do{const value=await api(path+(cursor?(path.includes('?')?'&':'?')+'cursor='+encodeURIComponent(cursor):''));items.push(...value[key]);cursor=value.nextCursor;}while(cursor);return items;}
