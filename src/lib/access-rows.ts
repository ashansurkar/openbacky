// One list of everyone with access, for the shared share sheet (albums, files and
// folders): household grants, accounts, email guests, links and inherited folder
// access, each with its role, expiry and a separate downloads setting. The builders
// only describe rows; each sheet keeps its own API calls and permission rules.
import {date} from './api';

export type Role='VIEW'|'CONTRIBUTE'|'MANAGE';
export type RowAction='copy'|'resend'|'renew'|'replace';
export type AccessRow={
  copyEndpoint?:string;
  key:string;copyLink?:boolean;kind:'household'|'account'|'guest'|'link'|'inherited';
  name:string;detail:string;person:{id:string;kind:'account'|'guest';display_name?:string|null;username?:string|null;email?:string;avatar_path?:string|null;hasAccount:boolean;key:string};
  role:Role|null;roles:Role[];expiry:string;hours:string|null;durations:{value:string;label:string}[];
  downloads:boolean;downloadsEditable:boolean;downloadsLabel:string;actions:RowAction[];revoke:string;note:string;source:any;
};

/** Who an album is shared with, for its page header. */
export type AccessSummary={household:any[];accounts:any[];householdCount?:number;accountCount?:number;emailCount:number;linkCount:number;requestCount?:number};

export const roleLabel=(role:string|null|undefined)=>role==='MANAGE'?'Manage':role==='CONTRIBUTE'?'Contribute':'View';
export const roleHint=(role:string|null|undefined)=>role==='MANAGE'?'Can organise and share':role==='CONTRIBUTE'?'Can add photos':'Can view';
export const durations=[{value:'1',label:'1 hour'},{value:'24',label:'1 day'},{value:'168',label:'7 days'},{value:'720',label:'30 days'}];
export const untilRevoked={value:'0',label:'Until revoked'};
/** Link lifetimes in minutes, the same for albums, folders and files (server/link-rules.ts). */
export const linkDurations=[{value:'5',label:'5 minutes'},{value:'10',label:'10 minutes'},{value:'15',label:'15 minutes'},{value:'30',label:'30 minutes'},{value:'60',label:'1 hour'},{value:'1440',label:'1 day'},{value:'10080',label:'7 days'},{value:'43200',label:'30 days'},untilRevoked];
/** The nearest duration choice for an expiry, so a select shows something sensible. */
export function durationFor(expires:number|null,now=Date.now()){if(expires===null)return'0';const hours=Math.max(0,expires-now)/3_600_000;return String([1,24,168,720].find(value=>hours<=value)??720);}
export function expiryLabel(expires:number|null,status?:string,now=Date.now()){
  if(status==='pending')return'Waiting for verification';
  if(expires===null)return'Until revoked';
  return expires<=now||status==='expired'?'Expired '+date(expires):'Until '+date(expires);
}
const personName=(row:any)=>row.display_name||row.username||'openBacky account';
const accountPerson=(row:any)=>({id:row.recipient||row.user_id||row.id,kind:'account' as const,display_name:row.display_name,username:row.username,avatar_path:row.avatar_path??null,hasAccount:true,key:'account:'+(row.recipient||row.user_id||row.id)});

/** Album household grants: no expiry ("until removed"); only the owner appoints managers. */
export function householdGrantRows(grants:any[],{canManage,canDelete}:{canManage:boolean;canDelete:boolean}):AccessRow[]{
  return grants.map(grant=>{const locked=!canManage||(!canDelete&&grant.permission==='MANAGE');return{
    key:'grant:'+grant.user_id,kind:'household',name:personName(grant),detail:grant.username?'@'+grant.username+' · Household':'Household',person:accountPerson({...grant,id:grant.user_id}),
    role:grant.permission,roles:locked?[]:(canDelete||grant.permission==='MANAGE'?['VIEW','CONTRIBUTE','MANAGE']:['VIEW','CONTRIBUTE']),expiry:'Until removed',hours:null,durations:[],
    downloads:!!grant.allow_download,downloadsEditable:!locked,downloadsLabel:'Downloads & copies',actions:[],revoke:locked?'':'Remove',note:'',source:grant};});
}

/**
 * Accounts shared with directly. Household accounts may manage folders; files are view only. Household access
 * follows the album model: it lasts until removed. Older household shares keep their expiry, which stays editable.
 */
export function recipientRows(recipients:any[],{viewOnly=false,editable=true}:{viewOnly?:boolean;editable?:boolean}={}):AccessRow[]{
  return recipients.map(row=>{const household=!!row.household;return{
    key:'account:'+row.id,kind:household?'household':'account',name:personName(row),detail:[row.username?'@'+row.username:'',household?'Household':'openBacky account',row.invited_by_username?'Invited by '+(row.invited_by_name||row.invited_by_username):''].filter(Boolean).join(' · '),person:accountPerson(row),
    role:viewOnly?'VIEW':row.permission,roles:viewOnly||!editable?[]:household?['VIEW','CONTRIBUTE','MANAGE']:['VIEW','CONTRIBUTE'],expiry:household&&row.expires_at===null?'Until removed':expiryLabel(row.expires_at,row.status),hours:editable&&!(household&&row.expires_at===null)?durationFor(row.expires_at):null,durations:[...durations,untilRevoked],
    downloads:!!row.allow_download,downloadsEditable:editable,downloadsLabel:'Downloads & copies',actions:[],revoke:editable?'Revoke':'',note:'',source:row};});
}

/** Email guests verify first, can't be given Until revoked, and only download (no account copies). */
export function guestRows(guests:any[],{copyInvitation=false,editable=true}:{copyInvitation?:boolean;editable?:boolean}={}):AccessRow[]{
  return guests.map(row=>({
    key:'guest:'+row.id,kind:'guest',name:row.email,detail:row.has_account?'Email guest · An openBacky account is now available for this email':'Email guest',person:{id:'guest:'+row.id,kind:'guest',email:row.email,hasAccount:false,key:'guest:'+row.id},
    role:row.permission,roles:editable?['VIEW','CONTRIBUTE']:[],expiry:expiryLabel(row.access_expires??null,row.status),hours:editable?String(row.duration_hours||durationFor(row.access_expires??null)):null,durations,
    downloads:!!row.allow_download,downloadsEditable:editable,downloadsLabel:'Downloads',actions:editable?[...(copyInvitation?['copy' as const]:[]),'resend' as const,...(row.status==='expired'?['renew' as const]:[])]:[],revoke:editable?'Revoke':'',note:row.invited_by_username?'Invited by '+(row.invited_by_name||row.invited_by_username):'',source:row}));
}

/** Links: anyone with the address. Active links can be copied (same address); album links can also be replaced. */
export function linkRows(links:any[],{replaceable=false,canCopy=true,copyEndpoint,shownId='',now=Date.now()}:{replaceable?:boolean;canCopy?:boolean;copyEndpoint?:(link:any)=>string;shownId?:string;now?:number}={}):AccessRow[]{
  return links.map(link=>{const expired=link.status==='expired'||(!!link.expires&&link.expires<=now);return{
    key:'link:'+link.id,kind:'link',copyLink:canCopy&&!expired&&link.id!==shownId,copyEndpoint:copyEndpoint?.(link),name:expired?'Expired link':'Link',detail:[link.allow_download?'View and download':'View only',link.protected?'Password protected':''].filter(Boolean).join(' · '),person:{id:'link:'+link.id,kind:'account',display_name:'Link',hasAccount:false,key:'link:'+link.id},
    role:null,roles:[],expiry:!link.expires?'Until revoked':(expired?'Expired ':'Until ')+date(link.expires),hours:null,durations:[],
    downloads:!!link.allow_download,downloadsEditable:false,downloadsLabel:'Downloads',actions:replaceable&&!expired?['replace']:[],revoke:expired?'Remove':'Revoke',note:'',source:link};});
}

/** Access through a shared folder above a file: shown, changed only on the folder. */
export function inheritedRows(shares:any[]):AccessRow[]{
  return shares.map(row=>({
    key:'inherited:'+row.share_id,kind:'inherited',name:personName(row),detail:'Via '+(row.folder_name||'a shared folder'),person:accountPerson({...row,id:row.recipient}),
    role:row.permission,roles:[],expiry:expiryLabel(row.expires_at??null),hours:null,durations:[],
    downloads:!!row.allow_download,downloadsEditable:false,downloadsLabel:'Downloads & copies',actions:[],revoke:'',note:'Change this on the shared folder.',source:row}));
}

export const rowSummary=(row:AccessRow)=>[row.role?roleLabel(row.role):'',row.expiry,row.downloads?(row.kind==='guest'||row.kind==='link'?'Downloads on':'Downloads & copies on'):'Downloads off'].filter(Boolean).join(' · ');
