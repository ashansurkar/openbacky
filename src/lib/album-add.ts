// Adding to albums in both directions (plan "Adding to albums"): what a selection
// can add, the wording of the sheets, the albums offered and the result of adding
// to several albums at once. Adding never copies; removing never deletes.
type Item={id:string;preview_kind?:string|null};
export type AlbumChoice={id:string;title:string;owner?:string;permission?:string;received_share_id?:string;received_permission?:string;archived?:number|boolean;updated?:number;created?:number;item_count?:number};

const isMedia=(entry:Item)=>entry.preview_kind==='image'||entry.preview_kind==='video';
const plural=(count:number,one:string,many:string)=>`${count} ${count===1?one:many}`;

/** Photos and videos go into albums; anything else is skipped and reported. */
export function albumAddPlan<T extends Item>(items:T[]){
  const media=items.filter(isMedia);
  return{media,skipped:items.length-media.length};
}

/** "Add 12 photos to an album": photos and videos are both called photos, as on the Photos tab. */
export const albumSheetTitle=(count:number)=>`Add ${plural(count,'photo','photos')} to an album`;
export const skippedNote=(skipped:number)=>skipped?`Albums hold photos and videos only. ${plural(skipped,'other file','other files')} will be skipped.`:'';
/** The add button: "Add to Biscuit", "Add to 2 albums", "Create and add". */
export function addButtonLabel(chosen:AlbumChoice[],creating:boolean){
  if(creating&&!chosen.length)return 'Create and add';
  const total=chosen.length+(creating?1:0);
  if(total===1&&chosen[0])return 'Add to '+chosen[0].title;
  return total?`Add to ${total} albums`:'Choose an album';
}
/** While photos go in one by one: "Adding 3 of 12…", then "Updating the album…" once they are all in. */
export function addingLabel(progress:{done:number;total:number}|null|undefined,verb='Adding',finishing='Updating the album…'){
  if(!progress?.total)return verb+'…';
  if(progress.done>=progress.total)return finishing;
  return progress.total>1?`${verb} ${progress.done+1} of ${progress.total}…`:verb+'…';
}
/** The picker's bottom bar: "Add 12 to Sunday at Gran's". */
export const pickerAddLabel=(count:number,album:string)=>count?`Add ${count} to ${album}`:'Choose photos';

/** Albums the person can add to, most recently updated first, narrowed by a search. */
export function addableAlbums(albums:AlbumChoice[],userId:string,query=''){
  const needle=query.trim().toLowerCase();
  return albums.filter(album=>!album.archived&&(album.owner===userId||['OWNER','CONTRIBUTE','MANAGE'].includes(album.received_share_id?album.received_permission||'':album.permission||''))&&(!needle||album.title.toLowerCase().includes(needle)))
    .sort((a,b)=>(b.updated||b.created||0)-(a.updated||a.created||0)||a.title.localeCompare(b.title));
}
export const albumItemsPath=(album:AlbumChoice)=>album.received_share_id?'/received/'+album.received_share_id+'/items':'/albums/'+album.id+'/items';

export type AlbumAddResult={album:AlbumChoice;added:number;failed:string[]};
/** Adds each item to each album in turn. One album's failure never stops the others. */
export async function addToAlbums(albums:AlbumChoice[],items:Item[],post:(path:string,entryId:string)=>Promise<unknown>):Promise<AlbumAddResult[]>{
  const results:AlbumAddResult[]=[];
  for(const album of albums){
    const result:AlbumAddResult={album,added:0,failed:[]};
    for(const item of items){try{await post(albumItemsPath(album),item.id);result.added++;}catch{result.failed.push(item.id);}}
    results.push(result);
  }
  return results;
}
/** Items that could not be added to at least one album stay selected. */
export const failedItems=(results:AlbumAddResult[])=>[...new Set(results.flatMap(result=>result.failed))];
export function addSummary(results:AlbumAddResult[]){
  const done=results.filter(result=>result.added);
  if(!done.length)return 'None of the photos could be added. They may already be in the album.';
  const names=done.length===1?done[0].album.title:plural(done.length,'album','albums');
  const added=Math.max(...done.map(result=>result.added));
  const failed=failedItems(results).length;
  return `Added ${plural(added,'photo','photos')} to ${names}.${failed?` ${plural(failed,'photo','photos')} could not be added everywhere and stay selected.`:''}`;
}

/** In the library picker, photos already in the album stay in place, dimmed and marked, and can't be picked. */
export function pickerItemState(entry:{in_album?:boolean},selected:boolean){
  const inAlbum=!!entry.in_album;
  return{inAlbum,dimmed:inAlbum,selectable:!inAlbum,selected:selected&&!inAlbum,mark:inAlbum?'In album':''};
}

// Copy or move between albums (album page selection): your own photos only. Copy keeps them in
// this album too; Move adds them to the other album first and then takes them out of this one.
// Neither duplicates nor deletes a file.
export type TransferMode='copy'|'move';
export type AlbumTransfer={from:{id:string;title:string};movable:string[];others:number;onMoved:(ids:string[])=>Promise<{removed:string[];failed:number}>};
export const transferSheetTitle=(mode:TransferMode,count:number)=>`${mode==='move'?'Move':'Copy'} ${plural(count,'photo','photos')} to an album`;
/** "Copy to Biscuit", "Move to Biscuit", "Create and copy", "Copy to 2 albums". */
export function transferButtonLabel(chosen:AlbumChoice[],creating:boolean,mode:TransferMode){
  const verb=mode==='move'?'Move':'Copy';
  if(creating&&!chosen.length)return 'Create and '+verb.toLowerCase();
  const total=chosen.length+(creating?1:0);
  if(total===1&&chosen[0])return verb+' to '+chosen[0].title;
  return total?`${verb} to ${total} albums`:'Choose an album';
}
/** Notes for what stays behind: other people's photos, and your own that this album won't let you take out. */
export function transferNote(others:number,unmovable:number,mode:TransferMode){
  const notes=[];
  if(others)notes.push(`Only your own photos can be copied or moved. ${plural(others,'photo','photos')} added by other people ${others===1?'stays':'stay'} here.`);
  if(mode==='move'&&unmovable)notes.push(`${plural(unmovable,'photo','photos')} can't be taken out of this album, so ${unmovable===1?'it is':'they are'} left out.`);
  return notes.join(' ');
}
export function transferSummary(results:AlbumAddResult[],mode:TransferMode,from:string,moved:{removed:number;failed:number}|null=null){
  const done=results.filter(result=>result.added);
  if(!done.length)return `None of the photos could be ${mode==='move'?'moved':'copied'}.`;
  const names=done.length===1?done[0].album.title:plural(done.length,'album','albums'),added=Math.max(...done.map(result=>result.added)),failed=failedItems(results).length;
  const missed=failed?` ${plural(failed,'photo','photos')} could not be ${mode==='move'?'moved':'copied'} and ${failed===1?'stays':'stay'} selected.`:'';
  if(mode==='copy')return `Copied ${plural(added,'photo','photos')} to ${names}.`+missed;
  const removed=moved?.removed??0,kept=moved?.failed??0;
  if(!removed)return `Added ${plural(added,'photo','photos')} to ${names}, but ${added===1?'it':'they'} could not be taken out of ${from}.`+missed;
  return `Moved ${plural(removed,'photo','photos')} to ${names}.`+(kept?` ${plural(kept,'photo','photos')} ${kept===1?'is':'are'} in ${names} but still in ${from} too.`:'')+missed;
}
