import {readLibraryViewState,writeLibraryViewState,type LibraryViewState} from './library-view-state';

export type AlbumViewState=Omit<LibraryViewState,'grid'>&{archived:boolean};
export function readAlbumViewState(params:URLSearchParams,detail=false,prefix=''):AlbumViewState{
  const source=new URLSearchParams();for(const [key,value] of params)if(key.startsWith(prefix))source.set(key.slice(prefix.length),value);
  if(!detail&&!source.has('group'))source.set('group','none');
  const {grid:_grid,...state}=readLibraryViewState(source);
  const kind=source.get('kind');
  // Date taken narrows an album page; empty strings keep the controls' bindings defined.
  return {...state,takenFrom:detail?state.takenFrom||'':'',takenTo:detail?state.takenTo||'':'',sort:!detail&&['type','size'].includes(state.sort)?'uploaded':state.sort,archived:source.get('archived')==='1',
    fileType:detail?(state.fileType||(kind==='image'||kind==='video'?kind:'')):''};
}
export function writeAlbumViewState(params:URLSearchParams,state:AlbumViewState,detail=false,prefix=''){
  const value=writeLibraryViewState(new URLSearchParams(),{...state,grid:true});
  if(!detail){if(state.grouping==='none')value.delete('group');else value.set('group',state.grouping);if(state.archived)value.set('archived','1');}
  if(detail&&(state.fileType==='image'||state.fileType==='video')){value.delete('fileType');value.set('kind',state.fileType);}
  for(const [key,item] of value)params.set(prefix+key,item);return params;
}
const albumDefaults=readAlbumViewState(new URLSearchParams(),true);
/** True when an album page's sort, grouping or filters differ from the defaults; View options then carries a dot. People are shown by the avatars instead. */
export function albumViewChanged(state:Pick<AlbumViewState,'sort'|'direction'|'grouping'|'favourite'|'tag'|'from'|'to'|'name'|'fileType'|'takenFrom'|'takenTo'>){
  return (['sort','direction','grouping','favourite','tag','from','to','fileType'] as const).some(key=>state[key]!==albumDefaults[key])||!!state.name.trim()||!!state.takenFrom||!!state.takenTo;
}
