import {expect,test} from 'bun:test';
import {readFileSync} from 'node:fs';
import {readSearchViewState,writeSearchViewState} from '../src/lib/search-view-state';
test('search URL restores query and all filters without changing unrelated parameters',()=>{
 const state={...readSearchViewState(new URLSearchParams()),q:'Holiday & family',type:'image' as const,favourite:true,dateMode:'range' as const,from:'2026-01-01',to:'2026-10-14',album:'11111111-1111-4111-8111-111111111111',tag:'22222222-2222-4222-8222-222222222222',contributor:'33333333-3333-4333-8333-333333333333'};
 const params=writeSearchViewState(new URLSearchParams('storage=managed&day=2026-10-01'),state);
 expect(readSearchViewState(params)).toEqual(state);expect(params.get('storage')).toBe('managed');expect(params.has('day')).toBe(false);
 const cleared=readSearchViewState(new URLSearchParams());writeSearchViewState(params,cleared);expect(params.toString()).toBe('storage=managed');
});
test('malformed URL values and invalid date ranges cannot become API filters',()=>{
 const state=readSearchViewState(new URLSearchParams('type=unknown&favourite=yes&dateMode=invalid&day=2026-02-30&from=2026-10-01&to=2026-01-01&album=bad&tag=bad&contributor=bad&q='+ 'x'.repeat(200)));
 expect(state).toEqual({q:'x'.repeat(100),type:'all',favourite:false,dateMode:'any',day:'',from:'2026-10-01',to:'',album:'',tag:'',contributor:''});
});
test('document-family search URLs preserve Documents and existing PDF-only links',()=>{
 for(const type of ['documents','pdf'] as const){const state=readSearchViewState(new URLSearchParams('q=report&type='+type));expect(state.type).toBe(type);expect(readSearchViewState(writeSearchViewState(new URLSearchParams(),state))).toEqual(state);}
});
import {clearRecentSearches,recentSearches,rememberSearch,searchLabel} from '../src/lib/search-view-state';
function memoryStore(){const map=new Map<string,string>();return{getItem:(key:string)=>map.get(key)??null,setItem:(key:string,value:string)=>{map.set(key,value);},removeItem:(key:string)=>{map.delete(key);},key:(index:number)=>[...map.keys()][index]??null,get length(){return map.size;},map};}
test('recent searches are per account, newest first, deduplicated and capped',()=>{
 const store=memoryStore(),blank=readSearchViewState(new URLSearchParams());
 for(const q of ['beach','garden','beach','tickets','receipts','school','holiday','harbour'])rememberSearch('alex',{...blank,q},store);
 expect(recentSearches('alex',store).map(item=>item.q)).toEqual(['harbour','holiday','school','receipts','tickets','beach']);
 expect(recentSearches('sam',store)).toEqual([]);
 rememberSearch('alex',{...blank,q:'ab'},store);rememberSearch('alex',blank,store);
 expect(recentSearches('alex',store)).toHaveLength(6);
 rememberSearch('alex',{...blank,type:'video',favourite:true},store);
 expect(searchLabel(recentSearches('alex',store)[0])).toBe('Videos · Favourites');
 expect(searchLabel({...blank,q:'beach',type:'image'})).toBe('“beach” · Photos');
});
test('stored recent searches are revalidated and cleared on sign-out',()=>{
 const store=memoryStore();
 store.setItem('openbacky-recent-search-v1:alex',JSON.stringify(['q=beach&album=not-an-id&type=unknown',42,'q=ab']));
 expect(recentSearches('alex',store)).toEqual([{...readSearchViewState(new URLSearchParams()),q:'beach'}]);
 store.setItem('openbacky-recent-search-v1:alex','not json');expect(recentSearches('alex',store)).toEqual([]);
 rememberSearch('alex',{...readSearchViewState(new URLSearchParams()),q:'beach'},store);rememberSearch('sam',{...readSearchViewState(new URLSearchParams()),q:'garden'},store);store.setItem('unrelated','1');
 clearRecentSearches('',store);
 expect([...store.map.keys()]).toEqual(['unrelated']);
 expect(readFileSync('src/lib/offline.ts','utf8')).toContain('clearRecentSearches()');
});
