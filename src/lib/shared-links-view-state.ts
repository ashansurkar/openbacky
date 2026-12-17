import {readLibraryViewState,writeLibraryViewState,type LibraryViewState} from './library-view-state';
import {groupEntries,type DateGroup} from './media-presentation';
import {addCollectionFilters} from './collection-query';

export type SharedLinksViewState=Omit<LibraryViewState,'grid'>&{all:boolean};
export function readSharedLinksViewState(params:URLSearchParams):SharedLinksViewState{
  const source=new URLSearchParams(params);if(!source.has('group'))source.set('group','none');
  const {grid:_grid,...state}=readLibraryViewState(source);
  const sort=source.get('sort');
  return{...state,fileType:'',sort:sort==='name'?'name':sort==='created'||sort==='uploaded'?'created':'updated',all:source.get('all')==='1'};
}
export function writeSharedLinksViewState(params:URLSearchParams,state:SharedLinksViewState){
  writeLibraryViewState(params,{...state,grid:true});params.delete('layout');
  if(state.sort==='updated')params.delete('sort');else params.set('sort',state.sort);
  if(state.grouping==='none')params.delete('group');else params.set('group',state.grouping);
  if(state.all)params.set('all','1');return params;
}
export function sharedLinksQuery(state:SharedLinksViewState,admin=false){
  return '/shares?'+addCollectionFilters(new URLSearchParams({include:'guest-uploads',sort:state.sort,direction:state.direction,...(admin&&state.all?{all:'1'}:{})}),state);
}

type LinkDates={created:number|null;updated?:number|null};
export function linkDate(link:LinkDates,sort:SharedLinksViewState['sort']){
  return sort==='updated'?link.updated??link.created:link.created;
}
export function groupLinks<T extends LinkDates>(links:T[],state:SharedLinksViewState):DateGroup<T>[]{
  if(state.grouping==='none'||state.sort==='name')return [{key:'all',label:'All links',stamp:0,entries:links}];
  const dated:{created:number;link:T}[]=[],unknown:T[]=[];
  for(const link of links){
    const created=linkDate(link,state.sort);
    if(created===null)unknown.push(link);else dated.push({created,link});
  }
  const groups=groupEntries(dated,state.grouping,state.direction).map(group=>({...group,entries:group.entries.map(item=>item.link)}));
  if(unknown.length)groups.push({key:'unknown',label:'Date unavailable',stamp:0,entries:unknown});
  return groups;
}
