import {readLibraryViewState,writeLibraryViewState,type LibraryViewState} from './library-view-state';
import {addCollectionFilters} from './collection-query';

export type SharedLinksViewState=Omit<LibraryViewState,'grid'>&{all:boolean};
export function readSharedLinksViewState(params:URLSearchParams):SharedLinksViewState{
  const source=new URLSearchParams(params);if(!source.has('group'))source.set('group','none');
  const {grid:_grid,...state}=readLibraryViewState(source);
  return{...state,fileType:'',sort:state.sort==='name'?'name':'uploaded',all:source.get('all')==='1'};
}
export function writeSharedLinksViewState(params:URLSearchParams,state:SharedLinksViewState){
  writeLibraryViewState(params,{...state,grid:true});params.delete('layout');
  if(state.grouping==='none')params.delete('group');else params.set('group',state.grouping);
  if(state.all)params.set('all','1');return params;
}
export function sharedLinksQuery(state:SharedLinksViewState,admin=false){
  return '/shares?'+addCollectionFilters(new URLSearchParams({sort:state.sort,direction:state.direction,...(admin&&state.all?{all:'1'}:{})}),state);
}
