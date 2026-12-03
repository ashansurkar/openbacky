import type {Entry} from './api';
import {matchesFileType,type FileTypeFilter} from './file-type-filter';
import {isDocumentFile} from './document-files';
import {compareEntries,type MediaSort,type SortDirection} from './media-presentation';

export type PendingUpload=Pick<Entry,'id'|'name'|'size'|'mime'|'created'|'parent'|'connector_id'>;
export type LibrarySlot=Entry & {pendingUpload?:true};
export function librarySlots(entries:Entry[],pending:PendingUpload[],scope:{mode:string;parent:string|null;location:string;feed:boolean;name:string;fileType?:FileTypeFilter;from:string;to:string;sort:MediaSort;direction:SortDirection;more:boolean}):LibrarySlot[]{
  if(!pending.length)return entries;
  const ids=new Set(entries.map(e=>e.id)),result:LibrarySlot[]=[...entries];
  const compare=compareEntries(scope.sort,scope.direction,scope.mode==='files');
  const from=scope.from?Date.parse(scope.from+'T00:00:00Z'):-Infinity,to=scope.to?Date.parse(scope.to+'T00:00:00Z')+86400000:Infinity;
  for(const upload of pending){
    if(ids.has(upload.id)||!scope.feed&&upload.parent!==scope.parent)continue;
    if(!['root','all'].includes(scope.location)&&(upload.connector_id||'')!==scope.location)continue;
    if(!upload.name.toLowerCase().includes(scope.name.trim().toLowerCase())||upload.created<from||upload.created>=to)continue;
    const preview_kind=upload.mime?.startsWith('image/')?'image':upload.mime?.startsWith('video/')?'video':null;
    const slot:LibrarySlot={...upload,kind:'file',modified:upload.created,preview_kind,pendingUpload:true};
    if(scope.fileType&&!matchesFileType(slot,scope.fileType)||scope.mode==='media'&&!preview_kind||scope.mode==='documents'&&!isDocumentFile(slot))continue;
    const index=result.findIndex(entry=>compare(slot,entry)<0);
    if(index>=0)result.splice(index,0,slot);else if(!scope.more)result.push(slot);
    ids.add(slot.id);
  }
  return result;
}
