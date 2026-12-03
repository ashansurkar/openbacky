import {expect,test} from 'bun:test';
import {bubbleLabel,pressKind,stampAt,tapSlop} from '../src/lib/timeline-bubble';

const format=new Intl.DateTimeFormat('en-GB',{month:'short',year:'numeric'});
const at=(year:number,month:number,day=10)=>new Date(year,month,day,12).getTime();

test('the bubble names the month and year and the button says where it goes',()=>{
  expect(bubbleLabel(at(2026,6),{format})).toEqual({text:'Jul 2026',name:'Jump to a date, currently Jul 2026'});
});

test('with Recently added the stamps are dates added, so the bubble shows the month they were added',()=>{
  // Two items taken in 2019 but added in October 2026: the rail is fed the dates added.
  const points=[{top:0,stamp:at(2026,9,20)},{top:400,stamp:at(2026,9,2)}];
  expect(bubbleLabel(stampAt(points,120),{format})).toEqual({text:'Oct 2026',name:'Jump to a date, currently Oct 2026'});
});

test('no stamp yet leaves the bubble empty but the name usable',()=>{
  expect(bubbleLabel(undefined,{format})).toEqual({text:'',name:'Jump to a date'});
  expect(bubbleLabel(Number.NaN,{format}).text).toBe('');
});

test('the section at the top is the last one starting at or above the marker',()=>{
  const points=[{top:100,stamp:at(2026,9)},{top:600,stamp:at(2026,8)},{top:1100,stamp:at(2026,6)}];
  expect(stampAt(points,50)).toBe(at(2026,9));
  expect(stampAt(points,600)).toBe(at(2026,8));
  expect(stampAt(points,1099)).toBe(at(2026,8));
  expect(stampAt(points,5000)).toBe(at(2026,6));
  expect(stampAt([],300)).toBeUndefined();
});

test('a press that stays within the slop is a tap and opens Jump to a date',()=>{
  const start={x:300,y:400};
  expect(pressKind(start,start)).toBe('tap');
  expect(pressKind(start,{x:306,y:406})).toBe('tap');
  expect(pressKind(start,{x:300,y:400+tapSlop})).toBe('tap');
});

test('a press that moves past the slop scrubs, and stays a drag once it has',()=>{
  const start={x:300,y:400};
  expect(pressKind(start,{x:300,y:400+tapSlop+1})).toBe('drag');
  expect(pressKind(start,{x:290,y:392})).toBe('drag');
  // Coming back to where it started is still a drag: releasing must not open the sheet.
  expect(pressKind(start,start,true)).toBe('drag');
});
