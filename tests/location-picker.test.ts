import {describe,expect,test} from 'bun:test';
import {childrenOf,countLabel,createRequest,createSuggestion,createTarget,crumbsFor,destinationPathLabel,parentPlace,pathLabel,pickerIndex,pinnedChoices,recentChoices,resolvePlace,searchFolders,type PickerFolder} from '../src/lib/location-picker';
import {loadRecentDestinations,readRecentDestinations,recentDestinationLimit,recentDestinationsKey,rememberRecentDestination,setRecentScope,uploadsDestination,withRecentDestination} from '../src/lib/upload-preference';

const folder=(id:string,name:string,parent:string|null=null,connector_id:string|null=null):PickerFolder=>({id,name,parent,connector_id});
const locations=[{id:'managed',name:'openBacky storage'},{id:'b2',name:'Family cloud'}];
const folders=[
  folder('imm','Immigration'),folder('pass','Passport','imm'),folder('visa','Visa application','imm'),
  folder('fam','Family archive'),folder('y2026','2026','fam'),folder('gran',"Sunday at Gran's",'y2026'),folder('y2025','2025','fam'),
  folder('scans','Scans',null,'b2'),folder('b2026','2026','scans','b2'),
];
const index=pickerIndex(locations,folders);

describe('location picker navigation',()=>{
  test('children are sorted by name and counted',()=>{
    expect(childrenOf(index,'root:managed').map(item=>item.name)).toEqual(['Family archive','Immigration']);
    expect(childrenOf(index,'fam').map(item=>item.name)).toEqual(['2025','2026']);
    expect(countLabel(childrenOf(index,'imm').length)).toBe('2 folders');
    expect(countLabel(1)).toBe('1 folder');expect(countLabel(0)).toBe('No folders');
  });
  test('breadcrumbs run from the storage down to the open folder',()=>{
    expect(crumbsFor(index,'gran')).toEqual([{value:'root:managed',name:'openBacky storage'},{value:'fam',name:'Family archive'},{value:'y2026',name:'2026'},{value:'gran',name:"Sunday at Gran's"}]);
    expect(crumbsFor(index,'root:b2')).toEqual([{value:'root:b2',name:'Family cloud'}]);
    expect(crumbsFor(index,'')).toEqual([]);
    expect(pathLabel(index,'b2026')).toBe('Family cloud / Scans / 2026');
  });
  test('back goes to the parent, then the storage, then the starting view',()=>{
    expect(parentPlace(index,'y2026')).toBe('fam');expect(parentPlace(index,'fam')).toBe('root:managed');expect(parentPlace(index,'root:managed')).toBe('');
  });
  test('unknown values open the starting view without being offered',()=>{
    expect(resolvePlace(index,uploadsDestination)).toBe('');expect(resolvePlace(index,'missing')).toBe('');expect(resolvePlace(index,'root:removed')).toBe('');
    expect(resolvePlace(index,'pass')).toBe('pass');expect(resolvePlace(index,'root:b2')).toBe('root:b2');
  });
  test('only the host’s storages and reachable folders are offered',()=>{
    const managedOnly=pickerIndex([locations[0]],[...folders,folder('orphan','Orphan','gone'),folder('cross','Cross','scans')]);
    expect(resolvePlace(managedOnly,'scans')).toBe('');expect(resolvePlace(managedOnly,'orphan')).toBe('');expect(resolvePlace(managedOnly,'cross')).toBe('');
    expect(searchFolders(managedOnly,'2026').map(result=>result.place)).toEqual(['y2026']);
  });
  test('a parent cycle does not hang or show',()=>{
    const looped=pickerIndex(locations,[folder('a','A','b'),folder('b','B','a')]);
    expect(resolvePlace(looped,'a')).toBe('');expect(crumbsFor(looped,'a')).toEqual([]);
  });
  test('hosts can label their button with the path',()=>{
    expect(destinationPathLabel('visa',{locations,folders})).toBe('openBacky storage / Immigration / Visa application');
    expect(destinationPathLabel('',{locations,folders})).toBe('');
  });
});

describe('location picker search',()=>{
  test('finds folders by name across storages with their paths, starts-with first',()=>{
    expect(searchFolders(index,'20').map(result=>[result.folder.name,result.path])).toEqual([['2025','openBacky storage / Family archive'],['2026','openBacky storage / Family archive'],['2026','Family cloud / Scans']]);
    expect(searchFolders(index,'  PASS ').map(result=>result.place)).toEqual(['pass']);
    expect(searchFolders(index,'app').map(result=>result.place)).toEqual(['visa']);
    expect(searchFolders(index,'').length).toBe(0);
  });
  test('offers Create in the open place unless that place already has the name',()=>{
    expect(createSuggestion(index,'imm','Residence')).toEqual({name:'Residence',place:'imm',label:'Immigration',path:'openBacky storage / Immigration'});
    expect(createSuggestion(index,'imm',' passport ')).toBeNull();
    // The same name elsewhere still allows a new one here; the match shows as a result.
    expect(createSuggestion(index,'scans','2025')?.place).toBe('scans');
    expect(createSuggestion(index,'imm','   ')).toBeNull();
  });
  test('the starting view creates only when there is a single storage',()=>{
    expect(createTarget(index,'')).toBeNull();expect(createSuggestion(index,'','Taxes')).toBeNull();
    const single=pickerIndex([locations[0]],folders);
    expect(createTarget(single,'')).toEqual({place:'root:managed',label:'openBacky storage',path:'openBacky storage'});
  });
  test('creates with today’s folder request',()=>{
    expect(createRequest('root:managed','Taxes')).toEqual({name:'Taxes',parent:null,connectorId:null});
    expect(createRequest('root:b2','Taxes')).toEqual({name:'Taxes',parent:null,connectorId:'b2'});
    expect(createRequest('imm','Taxes')).toEqual({name:'Taxes',parent:'imm'});
  });
});

describe('pinned and recent',()=>{
  test('pinned keeps only folders the host offers, in pinned order',()=>{
    expect(pinnedChoices(index,[{id:'gran'},{id:'shared-elsewhere'},{id:'imm'},{id:'gran'}]).map(item=>item.id)).toEqual(['gran','imm']);
    expect(pinnedChoices(pickerIndex([locations[0]],folders),[{id:'scans'},{id:'imm'}]).map(item=>item.id)).toEqual(['imm']);
  });
  test('recent shows up to five valid places, newest first',()=>{
    expect(recentChoices(index,['gran','gone','root:b2','gran','imm','pass','visa','fam','scans'])).toEqual(['gran','root:b2','imm','pass','visa']);
    expect(recentChoices(pickerIndex([locations[0]],folders),['scans','root:b2','imm'])).toEqual(['imm']);
  });
  test('the device list moves a used place to the front and ignores junk',()=>{
    let list:string[]=[];
    for(const place of ['a','b','c','a',uploadsDestination,''])list=withRecentDestination(list,place);
    expect(list).toEqual(['a','c','b']);
    expect(readRecentDestinations(JSON.stringify(['x',1,'x',null,'y']))).toEqual(['x','y']);
    expect(readRecentDestinations('{bad')).toEqual([]);expect(readRecentDestinations(null)).toEqual([]);
    expect(recentDestinationLimit).toBe(5);
  });
  test('each signed-in user has their own list, and none is kept while signed out',()=>{
    const store=new Map<string,string>(),previous=(globalThis as any).localStorage;
    (globalThis as any).localStorage={getItem:(key:string)=>store.get(key)??null,setItem:(key:string,value:string)=>void store.set(key,value)};
    try{
      setRecentScope('');rememberRecentDestination('imm');expect(store.size).toBe(0);expect(loadRecentDestinations()).toEqual([]);
      setRecentScope('alice');rememberRecentDestination('imm');rememberRecentDestination('gran');
      setRecentScope('bob');expect(loadRecentDestinations()).toEqual([]);rememberRecentDestination('scans');
      setRecentScope('alice');expect(loadRecentDestinations()).toEqual(['gran','imm']);
      expect(recentDestinationsKey('alice')).not.toBe(recentDestinationsKey('bob'));
    }finally{setRecentScope('');(globalThis as any).localStorage=previous;}
  });
});
