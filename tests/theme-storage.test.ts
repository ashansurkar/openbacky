import {describe,expect,test} from 'bun:test';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {readTheme,saveTheme,themeStorageKey} from '../src/lib/theme';

// The colour theme lives on the device (Phase 11). Reading never throws and anything unexpected is harbour.
const memory=(initial:Record<string,string>={})=>{const values=new Map(Object.entries(initial));return{values,getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>void values.set(key,value),removeItem:(key:string)=>void values.delete(key)};};
const broken={getItem(){throw Error('SecurityError');},setItem(){throw Error('QuotaExceededError');},removeItem(){throw Error('SecurityError');}};

describe('colour theme storage',()=>{
  test('reads a stored theme and falls back to harbour for anything else',()=>{
    expect(themeStorageKey).toBe('openbacky.theme');
    for(const id of ['cobalt','coral','plum','ink'])expect(readTheme(memory({[themeStorageKey]:id}))).toBe(id);
    expect(readTheme(memory())).toBe('harbour');
    for(const value of ['harbour','dark','COBALT',' plum','__proto__','constructor','{"id":"plum"}',''])expect(readTheme(memory({[themeStorageKey]:value}))).toBe('harbour');
    expect(readTheme(broken)).toBe('harbour');
    expect(readTheme(null)).toBe('harbour');
  });
  test('stores a choice, removes the key for harbour and survives blocked storage',()=>{
    const storage=memory();
    expect(saveTheme('plum',storage)).toBe(true);expect(storage.values.get(themeStorageKey)).toBe('plum');
    expect(saveTheme('harbour',storage)).toBe(true);expect(storage.values.has(themeStorageKey)).toBe(false);
    expect(saveTheme('cobalt',broken)).toBe(false);expect(saveTheme('cobalt',null)).toBe(false);
  });
  test('the pre-paint script in app.html applies only known themes and never throws',()=>{
    const script=/<script>([^<]+)<\/script>/.exec(readFileSync(join(import.meta.dir,'../src/app.html'),'utf8'))![1];
    const run=(stored:string|null|Error)=>{
      const root={dataset:{} as Record<string,string>},meta={content:'#f2f6f5'};
      const storage={getItem(){if(stored instanceof Error)throw stored;return stored;}};
      new Function('localStorage','document',script)(storage,{documentElement:root,querySelector:(selector:string)=>selector==='meta[name=theme-color]'?meta:null});
      return{theme:root.dataset.theme,color:meta.content};
    };
    expect(run('cobalt')).toEqual({theme:'cobalt',color:'#f3f5fa'});
    expect(run('coral')).toEqual({theme:'coral',color:'#f6f4f1'});
    expect(run('plum')).toEqual({theme:'plum',color:'#f7f4fa'});
    expect(run('ink')).toEqual({theme:'ink',color:'#0e1016'});
    for(const stored of [null,'harbour','__proto__','constructor','hasOwnProperty','dark',Error('blocked')])expect(run(stored)).toEqual({theme:undefined,color:'#f2f6f5'});
  });
});
