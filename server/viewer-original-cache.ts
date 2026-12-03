import {createHash} from 'node:crypto';
import {privateOriginalPath} from '../src/lib/viewer-original';

// Called inside the existing authorized download handler, after checking the exact grant.
export function privateViewerRequest(url:URL,marker:unknown,range:unknown){
  return marker==='photo'&&!range&&privateOriginalPath(url);
}

export function originalCacheHeaders(entry:{id?:string;owner?:string;connector_id?:string;object_key?:string},revision:string|null):Record<string,string>{
  if(!revision)return {};
  const identity=JSON.stringify([entry.owner,entry.id,entry.connector_id,entry.object_key,revision]);
  return {'ETag':'"original-'+createHash('sha256').update(identity).digest('hex')+'"','X-Original-Cache':'private','Vary':'Cookie, X-Openbacky-Viewer'};
}
