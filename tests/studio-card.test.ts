import {expect,test} from 'bun:test';
import {cardPartSize,checkSavedCopy,inventoryHash,readSource,validateInventory} from '../src/lib/studio-card';

test('camera inventory preserves safe relative paths and rejects extraction collisions',()=>{
  const empty=(path:string)=>({path,size:0,parts:[]});
  for(const path of ['/root','../out','a\\b','a/..','x//y','NUL.xmp','foo.','C:/photo','a\u0000b'])
    expect(()=>validateInventory([empty(path)])).toThrow();
  for(const paths of [['foo','FOO'],['é','e\u0301'],['a','a/b'],['Dir/a','dir/b'],['a/b','a']])
    expect(()=>validateInventory(paths.map(empty))).toThrow();
  expect(validateInventory(['B/IMG.raw','A/IMG.raw'].map(empty)).map(f=>f.path)).toEqual(['A/IMG.raw','B/IMG.raw']);
  expect(()=>validateInventory([{path:'IMG.CR3',size:cardPartSize+1,parts:['0'.repeat(64)]}])).toThrow();
});

test('saved-copy proof is independent of enumeration order and checks zero-byte sidecars',async()=>{
  const raw=new File(['123'],'img'),zero=new File([],'note'),files=[await readSource('raw',raw),await readSource('empty',zero)];
  const good=await checkSavedCopy(files,new Map([['empty',zero],['raw',raw]]),()=>{});
  expect(good.proof).toBe(await inventoryHash([...files].reverse()));
  const bad=await checkSavedCopy(files,new Map([['raw',new File(['321'],'img')]]),()=>{});
  expect(bad).toEqual({proof:null,issues:[{path:'raw',reason:'Changed'},{path:'empty',reason:'Missing'}]});
});

test('a filesystem-normalized saved name verifies against the exact source spelling',async()=>{
  const file=new File(['same'],'raw'),source=await readSource('DCIM/Café.CR3',file);
  const result=await checkSavedCopy([source],new Map([[source.path.normalize('NFD'),file]]),()=>{});
  expect(result.proof).toBe(await inventoryHash([source]));
});
