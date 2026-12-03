import {expect,test} from 'bun:test';
import {originClip} from '../src/lib/shell/sheet-origin';

const rect=(left:number,top:number,width:number,height:number)=>({left,top,width,height,right:left+width,bottom:top+height});
// A 390 by 844 phone: the blob sits fixed above the bottom bar; the sheet is 420px tall.
const blob=rect(314,676,60,60),sheet=rect(0,424,390,420);

test('a sheet at rest closes onto the blob',()=>{
  expect(originClip(blob,sheet)).toEqual({clipTop:252,clipRight:16,clipBottom:108,clipLeft:314,clipRadius:30});
});
test('a sheet dragged down before closing still lands on the blob, not above it',()=>{
  // Swiping 180px down moves the measured rect; the clip is relative to the untransformed box.
  const dragged=rect(0,604,390,420),clip=originClip(blob,dragged,180)!;
  expect(clip).toEqual(originClip(blob,sheet)!);
  // Where the visible box ends up once y returns to 0: exactly the blob's box.
  expect(sheet.top+clip.clipTop!).toBe(blob.top);expect(sheet.bottom-clip.clipBottom!).toBe(blob.bottom);
});
test('an origin without a box gives no clip',()=>{
  expect(originClip(rect(0,0,0,0),sheet)).toBeNull();
});

import {canMorph} from '../src/lib/shell/sheet-origin';
test('a sheet morphs only to an origin that is on screen and visible',()=>{
  const viewport={width:390,height:844},box=(left:number,top:number,width=44,height=44)=>({left,top,width,height,right:left+width,bottom:top+height});
  // View options in the toolbar, an album's Add, a tile: in-flow origins still morph.
  expect(canMorph(box(300,120),viewport)).toBe(true);
  // Scrolled out of view, collapsed to nothing, or faded out (the rail's calendar): slide instead.
  expect(canMorph(box(300,-60),viewport)).toBe(false);expect(canMorph(box(300,900),viewport)).toBe(false);
  expect(canMorph(box(300,120,0,0),viewport)).toBe(false);
  expect(canMorph(box(340,300),viewport,false)).toBe(false);
  // Partly visible still counts: the close lands on what shows.
  expect(canMorph(box(300,-20),viewport)).toBe(true);
});
