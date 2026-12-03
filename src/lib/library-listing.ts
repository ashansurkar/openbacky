import {fileTypeSQL} from './file-type-filter';
import {collectionFilters} from './collection-query';
import {documentFilesSQL} from './document-files';
import {imageNameSQL,videoNameSQL} from '../../media-container/media-types';

/** Same classification the self-hosted Library uses for media tabs and folder counts. */
export const libraryMediaSQL="kind='file' AND (mime LIKE 'image/%' OR mime LIKE 'video/%' OR "+imageNameSQL+' OR '+videoNameSQL+')';
/** Hosted Library media tabs classify by MIME only. */
export const hostedMediaSQL="kind='file' AND (mime LIKE 'image/%' OR mime LIKE 'video/%')";

export function usesReceivedLibraryListing(url:URL){
  return ['view','sort','filterName','favourite','from','to','fileType'].some(key=>url.searchParams.has(key));
}

/** Folder children visible through a grant. Tag filters stay with the owner. */
export function receivedFolderListing(url:URL,scope:{parent:string;owner:string;connectorId:string|null;viewerId:string;shareId:string},mediaSQL=libraryMediaSQL){
  const view=url.searchParams.get('view')||'files';
  if(!['files','media','documents'].includes(view))throw Object.assign(Error('Choose a Library view.'),{status:400});
  const filters=collectionFilters(url),where=['parent=?','owner=?','connector_id IS ?','deleted_at IS NULL'],params:unknown[]=[scope.parent,scope.owner,scope.connectorId];
  if(filters.fileType)where.push(fileTypeSQL(filters.fileType));
  if(view==='media')where.push(mediaSQL);
  if(view==='documents')where.push(documentFilesSQL);
  if(filters.name){where.push('instr(lower(name),lower(?))>0');params.push(filters.name);}
  if(filters.favourite){where.push('EXISTS(SELECT 1 FROM entry_favourites f WHERE f.user_id=? AND f.entry_id=entries.id)');params.push(scope.viewerId);}
  if(filters.from!==null){where.push('created>=?');params.push(filters.from);}
  if(filters.to!==null){where.push('created<?');params.push(filters.to+86400000);}
  return {where:where.join(' AND '),params,view,foldersFirst:view==='files',direction:view==='files'?'ASC' as const:'DESC' as const,scope:JSON.stringify(['received-folder',scope.shareId,scope.parent,scope.viewerId,view,filters.name,filters.favourite,filters.from,filters.to,...(filters.fileType?[filters.fileType]:[]),url.searchParams.get('sort'),url.searchParams.get('direction')])};
}
