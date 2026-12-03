import {expect,test} from 'bun:test';
import {dragSelection,toggleSectionSelection} from '../src/lib/section-selection';

test('a partial section fills its missing items and a full section clears only itself',()=>{
  const partial=toggleSectionSelection(new Set(['a','other']),['a','b']);
  expect([...partial.selected]).toEqual(['a','other','b']);expect(partial.limited).toBe(false);
  expect([...toggleSectionSelection(partial.selected,['a','b']).selected]).toEqual(['other']);
});
test('section fill preserves other selections and respects the combined limit',()=>{
  const original=new Set(['other','a']);const result=toggleSectionSelection(original,['a','b','c'],3);
  expect([...result.selected]).toEqual(['other','a','b']);expect(result.limited).toBe(true);expect([...original]).toEqual(['other','a']);
  expect(toggleSectionSelection(result.selected,['a','b'],3)).toEqual({selected:new Set(['other']),limited:false});
});
test('a partly selected section at the limit clears itself instead of warning again',()=>{
  // A 5-item month filled to a 3-file limit shows its minus; tapping it deselects that month only.
  const capped=toggleSectionSelection(new Set(['other']),['a','b','c','d','e'],3);
  expect([...capped.selected]).toEqual(['other','a','b']);expect(capped.limited).toBe(true);
  expect(toggleSectionSelection(capped.selected,['a','b','c','d','e'],3)).toEqual({selected:new Set(['other']),limited:false});
  // A section with nothing selected still warns when the limit is already used elsewhere.
  expect(toggleSectionSelection(new Set(['x','y','z']),['a'],3)).toEqual({selected:new Set(['x','y','z']),limited:true});
});
test('empty groups and duplicate ids do not change unrelated selection',()=>{
  expect(toggleSectionSelection(new Set(['other']),[])).toEqual({selected:new Set(['other']),limited:false});
  expect(toggleSectionSelection(new Set(),['a','a','b'],2)).toEqual({selected:new Set(['a','b']),limited:false});
});
test('long-press drag selects the range from where it started and keeps earlier picks',()=>{
  const order=['a','b','c','d','e'];
  expect([...dragSelection(new Set(['x']),order,'b','d').selected]).toEqual(['x','b','c','d']);
  // Dragging back up shrinks the range to the new span; the start stays selected.
  expect([...dragSelection(new Set(['x']),order,'d','b').selected]).toEqual(['x','d','c','b']);
  expect([...dragSelection(new Set(),order,'c','c').selected]).toEqual(['c']);
});
test('drag selection respects the limit nearest the start and ignores unknown tiles',()=>{
  const result=dragSelection(new Set(['x']),['a','b','c','d'],'a','d',3);
  expect([...result.selected]).toEqual(['x','a','b']);expect(result.limited).toBe(true);
  expect(dragSelection(new Set(['x']),['a'],'a','pending')).toEqual({selected:new Set(['x']),limited:false});
});

import {dragSelectIntent,edgeScrollSpeed,edgeSize} from '../src/lib/drag-select';
test('while selecting, a sideways drag selects and an up-or-down one scrolls',()=>{
  expect(dragSelectIntent(4,3)).toBe('pending');
  expect(dragSelectIntent(14,6)).toBe('select');expect(dragSelectIntent(-14,-9)).toBe('select');
  expect(dragSelectIntent(6,14)).toBe('scroll');expect(dragSelectIntent(-3,-20)).toBe('scroll');
  // A perfect diagonal is not "mostly sideways", so the page keeps its scroll.
  expect(dragSelectIntent(10,10)).toBe('scroll');
});
test('auto-scroll runs only near the edges and speeds up towards them',()=>{
  const top=0,bottom=844,edge=edgeSize(bottom-top);
  expect(edgeScrollSpeed(422,top,bottom)).toBe(0);
  expect(edgeScrollSpeed(top+edge+1,top,bottom)).toBe(0);
  expect(edgeScrollSpeed(top+edge/2,top,bottom)).toBeLessThan(0);
  expect(edgeScrollSpeed(bottom-edge/2,top,bottom)).toBeGreaterThan(0);
  expect(edgeScrollSpeed(bottom-5,top,bottom)).toBeGreaterThan(edgeScrollSpeed(bottom-edge/2,top,bottom));
  expect(edgeScrollSpeed(bottom+40,top,bottom)).toBe(1200);expect(edgeScrollSpeed(-40,top,bottom)).toBe(-1200);
});
