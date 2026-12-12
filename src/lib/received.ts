import type {Entry} from './api';
export type SharePerson={id:string;display_name:string|null;username:string|null;avatar_version?:number};
export type ReceivedShare={id:string;name:string;type:'file'|'folder'|'album';kind?:string|null;size:number;permission:'VIEW'|'CONTRIBUTE'|'MANAGE';allow_download:boolean|number;expires_at:number|null;person:SharePerson};
export type ReceivedDetail={id:string;name:string;type:'file'|'folder'|'album';kind?:'image'|'video'|'pdf'|null;size:number;root:string;shareId:string;permission:ReceivedShare['permission'];allowDownload:boolean;expiresAt:number|null;person:SharePerson;breadcrumbs:{id:string;name:string}[];entries:any[];nextCursor:string|null};
export function sharePerson(person:SharePerson){return person.display_name|| (person.username?'@'+person.username:'openBacky member');}
export function shareRole(permission:string){return permission==='MANAGE'?'Can manage':permission==='CONTRIBUTE'?'Can contribute':'Can view';}
export function shareExpiry(expires:number|null){return expires===null?'Until revoked':'Expires '+new Date(expires).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});}
export function receivedEntry(item:any):Entry&{canRemove?:boolean}{return {...item,kind:item.type==='folder'?'folder':'file',preview_kind:item.kind||null,parent:item.parent??null,connector_id:item.connector_id??null,mime:item.mime||null,modified:item.modified||item.created||0,created:item.created||0};}
