// The location picker's rules (docs/UI_UPGRADE_PLAN.md, "Library model" and Phase 5):
// browse one level at a time, the open location is the value, search across storages,
// and create inside the open location. A place is `root:<location id>` for a storage's
// top level or a folder ID; '' is the starting view with Pinned, Recent and Storage.
export type PickerLocation={id:string;name:string};
export type PickerFolder={id:string;parent:string|null;name:string;connector_id:string|null};
export type PickerCrumb={value:string;name:string};
export type PickerIndex={locations:PickerLocation[];byId:Map<string,PickerFolder>;children:Map<string,PickerFolder[]>};

const collator=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'});
export const locationOf=(folder:PickerFolder)=>folder.connector_id||'managed';
const fold=(text:string)=>text.trim().toLocaleLowerCase();

/**
 * One pass over the host's folders: only those in an allowed location, children sorted by
 * name. A folder whose parent is missing (or in another location) is left out, so the
 * picker never offers a place the host did not.
 */
export function pickerIndex(locations:PickerLocation[],folders:PickerFolder[]):PickerIndex{
  const allowed=new Set(locations.map(location=>location.id)),byId=new Map<string,PickerFolder>();
  for(const folder of folders)if(allowed.has(locationOf(folder))&&!byId.has(folder.id))byId.set(folder.id,folder);
  const children=new Map<string,PickerFolder[]>();
  for(const folder of byId.values()){
    const parent=folder.parent?byId.get(folder.parent):undefined;
    if(folder.parent&&(!parent||locationOf(parent)!==locationOf(folder)))continue;
    const key=parent?parent.id:'root:'+locationOf(folder);
    const list=children.get(key);list?list.push(folder):children.set(key,[folder]);
  }
  for(const list of children.values())list.sort((a,b)=>collator.compare(a.name,b.name));
  // Drop folders whose ancestry does not reach a storage (a cycle or an orphaned branch).
  const reachable=new Set<string>(),visit=(key:string)=>{for(const folder of children.get(key)||[])if(!reachable.has(folder.id)){reachable.add(folder.id);visit(folder.id);}};
  for(const location of locations)visit('root:'+location.id);
  for(const id of [...byId.keys()])if(!reachable.has(id))byId.delete(id);
  return{locations,byId,children};
}

/** The place itself when the picker can open it, else ''. */
export function resolvePlace(index:PickerIndex,value:string){
  if(value.startsWith('root:'))return index.locations.some(location=>location.id===value.slice(5))?value:'';
  return index.byId.has(value)?value:'';
}

/** Storage first, then each folder down to the place. Empty for the starting view or an unknown place. */
export function crumbsFor(index:PickerIndex,value:string):PickerCrumb[]{
  const place=resolvePlace(index,value);if(!place)return [];
  const folders:PickerFolder[]=[];
  for(let folder=index.byId.get(place),depth=0;folder&&depth<256;folder=folder.parent?index.byId.get(folder.parent):undefined,depth++)folders.unshift(folder);
  const locationId=place.startsWith('root:')?place.slice(5):locationOf(folders[0]),location=index.locations.find(item=>item.id===locationId);
  return location?[{value:'root:'+location.id,name:location.name},...folders.map(folder=>({value:folder.id,name:folder.name}))]:[];
}
/** One level up: a folder's parent or storage, a storage's top level goes to the starting view. */
export function parentPlace(index:PickerIndex,value:string){const crumbs=crumbsFor(index,value);return crumbs.length>1?crumbs.at(-2)!.value:'';}

/** "openBacky storage / Holiday / Beach", or '' when the place is not one the picker offers. */
export function pathLabel(index:PickerIndex,value:string,separator=' / '){return crumbsFor(index,value).map(crumb=>crumb.name).join(separator);}
/** For hosts: the path of a picker value, using the same folders and locations as the picker. */
export const destinationPathLabel=(value:string,{locations,folders}:{locations:PickerLocation[];folders:PickerFolder[]})=>pathLabel(pickerIndex(locations,folders),value);

export const childrenOf=(index:PickerIndex,value:string)=>resolvePlace(index,value)?index.children.get(value)||[]:[];
export const countLabel=(count:number)=>count?count+(count===1?' folder':' folders'):'No folders';

export type SearchResult={folder:PickerFolder;path:string;place:string};
/**
 * Folders whose name contains the query, across every allowed storage: names that start
 * with it first, then by name. `path` is where the folder is (its storage and parents).
 */
export function searchFolders(index:PickerIndex,query:string,limit=40):SearchResult[]{
  const needle=fold(query);if(!needle)return [];
  const found:{folder:PickerFolder;starts:boolean}[]=[];
  for(const folder of index.byId.values()){const name=fold(folder.name),at=name.indexOf(needle);if(at>=0)found.push({folder,starts:at===0});}
  found.sort((a,b)=>Number(b.starts)-Number(a.starts)||collator.compare(a.folder.name,b.folder.name));
  return found.slice(0,limit).map(({folder})=>({folder,place:folder.id,path:pathLabel(index,folder.parent||'root:'+locationOf(folder))}));
}

/**
 * Where "+ New" and the search row create a folder: the open place, or at the starting
 * view the only storage when there is just one. With several storages and none open there
 * is no target, so nothing is offered there.
 */
export function createTarget(index:PickerIndex,value:string){
  const place=resolvePlace(index,value)||(index.locations.length===1?'root:'+index.locations[0].id:'');
  return place?{place,label:crumbsFor(index,place).at(-1)!.name,path:pathLabel(index,place)}:null;
}
/**
 * The search row's offer: create the typed name in the create target unless that place
 * already has a folder with the same name. The same name elsewhere does not block it, so
 * "2026" can be made under a second parent; that match still shows as a result.
 */
export function createSuggestion(index:PickerIndex,value:string,query:string){
  const name=query.trim(),target=createTarget(index,value);
  if(!name||!target||childrenOf(index,target.place).some(folder=>fold(folder.name)===fold(name)))return null;
  return{name,...target};
}
/** Today's `/folders` request: a storage's top level names its connector; a folder names only its parent. */
export function createRequest(place:string,name:string){
  if(place.startsWith('root:')){const id=place.slice(5);return{name,parent:null,connectorId:id==='managed'?null:id};}
  return{name,parent:place};
}

/** Pinned folders the host offers here (its folders and locations), in pinned order. */
export function pinnedChoices(index:PickerIndex,pinned:{id:string}[]){const seen=new Set<string>();return pinned.filter(folder=>index.byId.has(folder.id)&&!seen.has(folder.id)&&!!seen.add(folder.id)).map(folder=>index.byId.get(folder.id)!);}
/** Recent places the host offers here, newest first, at most `limit`. */
export function recentChoices(index:PickerIndex,recent:string[],limit=5){return [...new Set(recent)].filter(place=>!!resolvePlace(index,place)).slice(0,limit);}
