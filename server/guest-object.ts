import {createHash} from 'node:crypto';

// This metadata binds the server-generated connector key to the guest's original
// entry even after the resumable session or its album has been removed.
export function guestObjectMarker(id:string,key:string|null){
  if(!key||!/\/guest-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(key))return null;
  return createHash('sha256').update(key+'|'+id).digest('hex');
}

export function matchesGuestMarker(object,marker:string|null){
  return !!marker&&object?.Metadata?.['openbacky-reservation']===marker;
}
