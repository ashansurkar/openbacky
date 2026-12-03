export type SearchViewState={q:string;type:'all'|'image'|'video'|'pdf'|'documents';favourite:boolean;dateMode:'any'|'day'|'range';day:string;from:string;to:string;album:string;tag:string;contributor:string};
const keys=['q','type','favourite','dateMode','day','from','to','album','tag','contributor'];
export function readSearchViewState(params:URLSearchParams):SearchViewState{
 const day=(key:string)=>{const value=params.get(key)||'',stamp=Date.parse(value+'T00:00:00Z');return /^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(stamp)&&new Date(stamp).toISOString().slice(0,10)===value?value:'';};
 const id=(key:string)=>{const value=params.get(key)||'';return /^[0-9a-f-]{36}$/.test(value)?value:'';};
 const from=day('from'),to=day('to');
 return{q:(params.get('q')||'').trim().slice(0,100),type:params.get('type')==='documents'?'documents':params.get('type')==='image'?'image':params.get('type')==='video'?'video':params.get('type')==='pdf'?'pdf':'all',favourite:params.get('favourite')==='1',dateMode:params.get('dateMode')==='day'?'day':params.get('dateMode')==='range'?'range':'any',day:day('day'),from,to:from&&to&&from>to?'':to,album:id('album'),tag:id('tag'),contributor:id('contributor')};
}
export function writeSearchViewState(params:URLSearchParams,state:SearchViewState){
 for(const key of keys)params.delete(key);
 if(state.q.trim())params.set('q',state.q.trim());
 if(state.type!=='all')params.set('type',state.type);
 if(state.favourite)params.set('favourite','1');
 if(state.dateMode!=='any'){params.set('dateMode',state.dateMode);if(state.dateMode==='day'&&state.day)params.set('day',state.day);if(state.dateMode==='range'){if(state.from)params.set('from',state.from);if(state.to)params.set('to',state.to);}}
 for(const key of ['album','tag','contributor'] as const)if(state[key])params.set(key,state[key]);
 return params;
}

const recentPrefix='openbacky-recent-search-v1:',recentLimit=6;
type RecentStore=Pick<Storage,'getItem'|'setItem'|'removeItem'|'key'|'length'>;
const session=():RecentStore|null=>{try{return typeof sessionStorage==='undefined'?null:sessionStorage;}catch{return null;}};
const meaningful=(state:SearchViewState)=>state.q.trim().length>=3||writeSearchViewState(new URLSearchParams(),{...state,q:''}).toString()!=='';
/**
 * Recent searches stay in this tab's session, per account, and sign-out clears them with the
 * offline snapshots. Each one is read back through readSearchViewState, so a stored value can
 * never become an unchecked filter.
 */
export function recentSearches(scope:string,store=session()):SearchViewState[]{
 if(!scope||!store)return[];
 try{const list=JSON.parse(store.getItem(recentPrefix+scope)||'[]');return Array.isArray(list)?list.filter((item):item is string=>typeof item==='string').slice(0,recentLimit).map(item=>readSearchViewState(new URLSearchParams(item))).filter(meaningful):[];}catch{return[];}
}
export function rememberSearch(scope:string,state:SearchViewState,store=session()){
 if(!scope||!store||!meaningful(state))return;
 const value=writeSearchViewState(new URLSearchParams(),state).toString();
 const kept=recentSearches(scope,store).map(item=>writeSearchViewState(new URLSearchParams(),item).toString()).filter(item=>item!==value);
 try{store.setItem(recentPrefix+scope,JSON.stringify([value,...kept].slice(0,recentLimit)));}catch{/* Storage refusal only loses the shortcut. */}
}
export function clearRecentSearches(scope='',store=session()){
 if(!store)return;
 try{const keys:string[]=[];for(let index=0;index<store.length;index++){const key=store.key(index);if(key?.startsWith(recentPrefix+scope))keys.push(key);}for(const key of keys)store.removeItem(key);}catch{/* Storage may be unavailable. */}
}
const typeLabels:Record<SearchViewState['type'],string>={all:'',image:'Photos',video:'Videos',pdf:'PDFs',documents:'Documents'};
/** A short name for a recent search: its text, then the kinds of filter it used. */
export function searchLabel(state:SearchViewState){
 return [state.q.trim()?'“'+state.q.trim()+'”':'',typeLabels[state.type],state.favourite?'Favourites':'',state.dateMode!=='any'?'Dated':'',state.album?'One album':'',state.tag?'Tagged':'',state.contributor?'One person':''].filter(Boolean).join(' · ');
}
