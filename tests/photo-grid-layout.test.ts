import {expect,test} from 'bun:test';
import {photoGridLayout} from '../src/lib/photo-grid-layout';

const metrics={columns:3,tile:100,gap:4,heading:50,groupGap:18};
const group=(key:string,count:number)=>({key,label:key,stamp:0,entries:Array.from({length:count},(_,i)=>({id:key+'-'+i}))});

test('the layout keeps partial rows, measured headings and group gaps in both directions',()=>{
  const model=photoGridLayout([group('a',8),group('b',6)],metrics,new Map([['b',68]]));
  expect(model.topFor('a-7')).toBe(258);
  expect(model.topFor('b-0')).toBe(444);expect(model.topFor('b-3')).toBe(548);
  expect(model.entryAt(548)?.id).toBe('b-3');expect(model.entryAt(377)?.id).toBe('b-0');
  expect(model.height).toBe(648);expect(model.topFor('missing')).toBeUndefined();
});
test('an ungrouped library mounts only viewport rows plus distinct pinned interaction rows',()=>{
  const model=photoGridLayout([group('all',10000)],metrics,new Map());
  expect(model.topFor('all-0')).toBe(0);
  const [visible]=model.window(10400,10630,[{key:'all',row:3},{key:'all',row:101}]);
  expect(visible.rows).toEqual([3,100,101,102]);expect(model.entryAt(10506)?.id).toBe('all-303');
  expect(model.window(model.height+100,model.height+200,[])).toEqual([]);
});
test('thousands of date groups keep only nearby headings and a focused offscreen heading',()=>{
  const groups=Array.from({length:2000},(_,i)=>group(String(i),1));
  const layout=photoGridLayout(groups,metrics,new Map()),top=layout.topFor('1500-0')!;
  const visible=layout.window(top,top+300,[{key:'2',row:-1}]);
  expect(visible.map(item=>item.group.key)).toEqual(['2','1500','1501','1502']);
  expect(visible[0].rows).toEqual([]);expect(layout.entryAt(top)?.id).toBe('1500-0');
});
