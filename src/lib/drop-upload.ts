// Dropping files onto Photos, Files or an open folder (Phase 9, checklist row 24). A drop
// uploads where that page's Add would and through the same pipeline; anywhere Add is not
// offered, a drop is refused rather than guessed.
import {photosUploadDestination,type RememberedUpload,type UploadDestination} from './upload-preference';

/** True only for a drag that carries files, not a dragged tile, link or text. */
export const carriesFiles=(types:Iterable<string>|null|undefined)=>!!types&&Array.from(types).includes('Files');

export type PageState={view:string;q:string;parent:string|null;libraryMode:'media'|'documents'|'files';locationId:string;aggregateLocation:boolean};

/** The Add sheet's destination: the open folder, then a Files location, then the Photos order. */
export function pageUploadDestination(page:PageState,remembered:RememberedUpload|null):UploadDestination{
  const files=page.view==='files'&&!page.q,chosen=!['all','root'].includes(page.locationId);
  if(files&&page.parent)return page.parent;
  if(files&&page.libraryMode!=='media'&&!page.aggregateLocation)return 'root:'+((chosen?page.locationId:'')||'managed');
  // The storage chip: '' is openBacky storage, null is All storage.
  return photosUploadDestination(files&&chosen?page.locationId:null,remembered);
}

export type DropState={
  view:string;albumPage:boolean;sharedLibrary:boolean;receivedShare:boolean;uploadUnavailable:boolean;busy:boolean;online:boolean;
  /** A folder shared with you that offers Add files to folder (CollectionUpload): its share allows uploads and a folder is open. */
  sharedFolderUpload:boolean;
};
export type DropDecision={accept:true;via:'library'|'shared-folder'}|{accept:false;reason:string};

/**
 * Whether a drop uploads here, and through which Add. Photos, Files and your own folders use
 * the Add sheet's destination; a folder shared with you uses its own Add files to folder, so
 * the share's permission decides. Everywhere Add is unavailable, the drop is refused.
 */
export function dropDecision(state:DropState):DropDecision{
  if(state.busy)return {accept:false,reason:''};
  if(state.view==='albums'&&state.albumPage)return {accept:false,reason:'To add to this album, use its Add button.'};
  if(state.view!=='files')return {accept:false,reason:'Open Photos or Files to upload by dropping files.'};
  if(state.sharedFolderUpload)return state.online?{accept:true,via:'shared-folder'}:{accept:false,reason:'Reconnect to upload to this shared folder.'};
  if(state.sharedLibrary||state.receivedShare)return {accept:false,reason:'This shared folder doesn’t let you add files.'};
  if(state.uploadUnavailable)return {accept:false,reason:'Uploads are unavailable right now.'};
  return {accept:true,via:'library'};
}

/**
 * Browsers never fire drop where dropEffect is none, so a real file drag over a page that
 * refuses it would only show a not-allowed cursor. The reason is shown once as the drag
 * enters instead; a drop that does arrive (a synthetic one) shows it only if entering did not.
 */
export function refusalNotice(){
  let shown=false;
  return{
    enter(decision:DropDecision){if(shown||decision.accept||!decision.reason)return '';shown=true;return decision.reason;},
    drop(decision:DropDecision){const reason=!decision.accept&&!shown?decision.reason:'';shown=false;return reason;},
    end(){shown=false;},
  };
}

/** Counts nested dragenter and dragleave events, so moving over child elements keeps the target. */
export function dragDepth(){
  let depth=0;
  return{enter(){depth++;return depth>0;},leave(){depth=Math.max(0,depth-1);return depth>0;},reset(){depth=0;}};
}
