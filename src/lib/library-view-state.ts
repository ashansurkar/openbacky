import {addCollectionFilters} from './collection-query';
import {readFileType,type FileTypeFilter} from './file-type-filter';
import {isDateSort,type DateGrouping,type MediaSort,type SortDirection} from './media-presentation';

export type LibraryViewState={sort:MediaSort;direction:SortDirection;grouping:DateGrouping;favourite:boolean;tag:string;from:string;to:string;takenFrom?:string;takenTo?:string;name:string;fileType:FileTypeFilter;grid:boolean};
export type LibraryMode='media'|'documents'|'files';
export function readLibraryMode(params:URLSearchParams):LibraryMode{return params.get('mode')==='documents'?'documents':params.get('mode')==='files'?'files':'media';}
export function readLibraryViewState(params:URLSearchParams):LibraryViewState{
  const sort=(['uploaded','created','name','type','size'].includes(params.get('sort')||'')?params.get('sort'):'created') as MediaSort;
  const defaultGrouping=readLibraryMode(params)==='media'?'month':'day';
  const grouping=(['none','day','week','month','year'].includes(params.get('group')||'')?params.get('group'):defaultGrouping) as DateGrouping;
  const day=(key:string)=>{const value=params.get(key)||'',stamp=Date.parse(value+'T00:00:00Z');return /^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(stamp)&&new Date(stamp).toISOString().slice(0,10)===value?value:'';};
  const from=day('from'),to=day('to'),tag=params.get('tag')||'';
  const takenFrom=day('takenFrom'),takenTo=day('takenTo');
  return{...(readLibraryMode(params)==='media'&&(takenFrom||takenTo)?{takenFrom,takenTo:takenFrom&&takenTo<takenFrom?'':takenTo}:{}),sort,direction:params.get('direction')==='asc'?'asc':'desc',grouping:isDateSort(sort)?grouping:'none',favourite:params.get('favourite')==='1',tag:/^[0-9a-f-]{36}$/.test(tag)?tag:'',from,to:from&&to&&from>to?'':to,name:(params.get('filterName')||'').trim().slice(0,200),fileType:readFileType(params.get('fileType')),grid:params.get('layout')==='grid'||params.get('layout')!=='list'&&readLibraryMode(params)!=='documents'};
}
export function writeLibraryViewState(params:URLSearchParams,state:LibraryViewState){
  if(state.sort!=='created')params.set('sort',state.sort);else params.delete('sort');
  if(state.direction!=='desc')params.set('direction',state.direction);
  if(state.grouping!==(readLibraryMode(params)==='media'?'month':'day'))params.set('group',state.grouping);
  if(state.grid!==(readLibraryMode(params)!=='documents'))params.set('layout',state.grid?'grid':'list');else params.delete('layout');
  return addCollectionFilters(params,state);
}
