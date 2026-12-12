// Sharing an album straight from the Android share flow: add people, then send the album link to a chat.
// Access is given the way the album's Share sheet gives it; the link itself grants nothing (server/album-links.ts).
import {api} from './api';
import type {RecipientCandidate} from './recipient-picker';

export type AlbumRole='VIEW'|'CONTRIBUTE';
/** Here the person is sending the link to a chat on purpose, so the preview names the album and shows its cover. */
export const ALBUM_SEND_PREVIEW=true;

export type AlbumPerson={id:string;name:string;role:string;household:boolean;expired?:boolean};
type Access={grants?:{user_id:string;permission:string;display_name?:string|null;username?:string|null}[];recipients?:{recipient:string;permission:string;status?:string;display_name?:string|null;username?:string|null;email?:string|null}[]};

const label=(person:{display_name?:string|null;username?:string|null;email?:string|null})=>person.display_name||(person.username?'@'+person.username:'')||person.email||'An openBacky account';
/** Everyone the album is shared with: household grants and account shares, expired ones marked (GET /albums/<id>/grants). */
export function albumPeople(access:Access):AlbumPerson[]{
  return [
    ...(access.grants||[]).map(grant=>({id:grant.user_id,name:label(grant),role:grant.permission,household:true})),
    ...(access.recipients||[]).map(share=>({id:share.recipient,name:label(share),role:share.permission,household:false,...(share.status==='expired'?{expired:true}:{})})),
  ];
}
export const roleLabel=(role:string,expired=false)=>expired?'Access expired':role==='MANAGE'?'Can manage':role==='CONTRIBUTE'?'Can add photos':'Can view';

/**
 * Why someone cannot be added here, or '' when they can. People who already have access keep their role: adding
 * them again would overwrite it. Only the owner (or an administrator with access) shares outside the household.
 */
export function personUnavailable(person:RecipientCandidate,people:AlbumPerson[],{outside,ownerId}:{outside:boolean;ownerId:string}){
  if(person.kind!=='account')return 'No openBacky account. Invite email guests from the album’s Share sheet.';
  if(person.id===ownerId)return 'Owns this album.';
  const existing=people.find(item=>item.id===person.id);
  if(existing?.expired)return 'Access expired. Renew it in the album’s Share sheet.';
  if(existing)return 'Already has access.';
  if(!person.household&&!outside)return 'Only the album owner can add people outside your household.';
  return '';
}

/**
 * Gives one person access as approving an access request does: a household grant, or an account share outside the
 * household, with downloads on and no end date (the owner can change either in the album's Share sheet).
 */
export async function giveAlbumAccess(albumId:string,person:{id:string;household:boolean},permission:string){
  if(person.household)await api('/albums/'+albumId+'/grants','PUT',{userId:person.id,permission,allowDownload:true});
  else await api('/recipient-shares','POST',{albumId,recipientId:person.id,permission,allowDownload:true,hours:0});
}

/** Files counted toward this upload: the album's growth since the upload started, never more than were queued. */
export const arrivedSince=(before:number,now:number,expected:number)=>Math.min(expected,Math.max(0,now-before));
