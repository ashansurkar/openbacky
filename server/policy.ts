/** One decision for authenticated resources. Unknown actions always fail closed. */
export function permits({actor, space, entry, album, grant, action, connectorAllowed=true, moderation=false, exportAllowed=true}) {
  if (!actor || actor.disabled || actor.must_change_password || !connectorAllowed) return false;
  if (entry?.deleted_at && !['restore','purge','trash'].includes(action)) return false;
  if (album) {
    const owner=album.owner===actor.id,level=owner?'MANAGE':grant;
    if (moderation && actor.role==='ADMIN') return ['moderate','manage-grants','delete-album'].includes(action);
    if(album.archived&&['contribute','remove-item'].includes(action))return false;
    if (['download','copy'].includes(action)) return ['VIEW','CONTRIBUTE','MANAGE'].includes(level)&&!!exportAllowed;
    if (['view','thumbnail','stream'].includes(action)) return ['VIEW','CONTRIBUTE','MANAGE'].includes(level);
    if (['contribute','comment','react'].includes(action)) return ['CONTRIBUTE','MANAGE'].includes(level);
    if (action==='remove-item') return level==='MANAGE'||(level==='CONTRIBUTE'&&(entry?.album_contributor??entry?.owner)===actor.id);
    if(action==='delete-album')return owner;
    const external=owner||(actor.role==='ADMIN'&&['VIEW','CONTRIBUTE','MANAGE'].includes(level));
    if(action==='share-external')return external;
    if(action==='read-grants')return level==='MANAGE'||external;
    return ['manage-grants','edit-album','share'].includes(action)&&level==='MANAGE';
  }
  return ['view','thumbnail','stream','download','write','share','trash','restore','purge'].includes(action)
    && (space===actor.id||actor.role==='ADMIN') && (!entry||entry.owner===space);
}
export function authorize(input) {
  if (!permits(input)) throw Object.assign(new Error('You do not have access to this action.'),{status:403});
}

/** Trusted SQL aliases only; apply before pagination on self-hosted listings. */
export const entryAvailableSQL=(entry='e',owner=entry+'.owner')=>`EXISTS(SELECT 1 FROM users available_owner WHERE available_owner.id=${owner} AND available_owner.disabled=0 AND (${entry}.connector_id IS NULL OR (EXISTS(SELECT 1 FROM connectors WHERE id=${entry}.connector_id) AND (available_owner.role='ADMIN' OR EXISTS(SELECT 1 FROM connector_access WHERE user_id=available_owner.id AND connector_id=${entry}.connector_id)))))`;

/** Shared availability boundary for album items and public content. */
export function entryAvailable(db,entry) {
  return !!entry&&!entry.deleted_at&&!!db.prepare(`SELECT id FROM users WHERE id=? AND disabled=0 AND (? IS NULL OR (EXISTS(SELECT 1 FROM connectors WHERE id=?) AND (role='ADMIN' OR EXISTS(SELECT 1 FROM connector_access WHERE user_id=users.id AND connector_id=?))))`).get(entry.owner,entry.connector_id,entry.connector_id,entry.connector_id);
}
export function permitsPublic({share,action,passwordSatisfied,inResource,available}) {
  if(!share||(share.expires!==0&&share.expires<=Date.now())||!passwordSatisfied||!inResource||!available)return false;
  if(action==='download')return !!share.allow_download;
  return ['view','thumbnail','media','stream','playback'].includes(action);
}
