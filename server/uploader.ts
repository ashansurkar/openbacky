import type {AlbumUploader} from '../src/lib/album-uploaders';

/** Provenance is internal; only an authorized Album projection may expose identity. */
export function withoutUploader<T extends Record<string,any>>(entry:T){
  // The edited version's storage location and recipe stay internal too; `edited` tells clients there is one.
  const {uploader_kind,uploader_user_id,guest_display_name,uploader_key,uploader_name,uploader_username,uploader_avatar_version,edit_key,edit_recipe,...safe}=entry;
  return safe;
}

export function albumUploader(row:Record<string,any>,actorId:string):AlbumUploader{
  const key=String(row.uploader_key||'unknown');
  if(key==='guest'){
    const name:string=row.guest_display_name||'',parts=name.split(' ');
    const first=(word:string)=>Array.from(word)[0]||'';
    const initials=name?(first(parts[0])+(parts.length>1?first(parts.at(-1)!):'')).toUpperCase():'G';
    return{key,kind:'guest',name:name||'Guest uploader',username:null,initials,avatar_version:0};
  }
  if(!key.startsWith('account:'))return{key:'unknown',kind:'unknown',name:'Unknown uploader',username:null,initials:'?',avatar_version:0};
  const id=key.slice(8),username=row.uploader_username||null,name=id===actorId?'You':row.uploader_name||username||'Uploader',parts=name.trim().split(/\s+/),initials=(parts.length>1?parts[0][0]+parts.at(-1)![0]:name.slice(0,2)).toUpperCase();
  return{key,kind:'account',name,username,initials,avatar_version:Number(row.uploader_avatar_version)||0,avatar_id:id};
}
