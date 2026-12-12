import {expect,test} from 'bun:test';
import {clampZoom,createTapRouter,panLimit,pinchZoom,toggleZoomAt,wheelPixels,wheelZoom,zoomAt} from '../src/lib/photo-zoom';

function fakeTimers(){
  let now=0;const queue=new Map<number,{at:number;run:()=>void}>();let id=0;
  return {timers:{now:()=>now,set:(run:()=>void,ms:number)=>{queue.set(++id,{at:now+ms,run});return id;},clear:(handle:unknown)=>{queue.delete(handle as number);}},
    advance(ms:number){now+=ms;for(const [key,item] of [...queue])if(item.at<=now){queue.delete(key);item.run();}}};
}

test('a single tap fires once the short window passes, not before',()=>{
  const clock=fakeTimers(),log:string[]=[];
  const router=createTapRouter(()=>log.push('single'),()=>log.push('double'),{window:250,timers:clock.timers});
  expect(router.tap({x:10,y:10})).toBe('single');clock.advance(249);expect(log).toEqual([]);
  clock.advance(1);expect(log).toEqual(['single']);
});
test('a second tap inside the window is a double tap and cancels the pending single tap',()=>{
  const clock=fakeTimers(),log:string[]=[];
  const router=createTapRouter(()=>log.push('single'),()=>log.push('double'),{window:250,timers:clock.timers});
  router.tap({x:10,y:10});clock.advance(180);expect(router.tap({x:18,y:14})).toBe('double');
  clock.advance(1000);expect(log).toEqual(['double']);
});
test('a late or distant second tap is another single tap',()=>{
  const clock=fakeTimers(),log:string[]=[];
  const router=createTapRouter(()=>log.push('single'),()=>log.push('double'),{window:250,slop:40,timers:clock.timers});
  router.tap({x:10,y:10});clock.advance(300);router.tap({x:10,y:10});clock.advance(300);
  router.tap({x:10,y:10});clock.advance(100);router.tap({x:200,y:10});clock.advance(300);
  expect(log).toEqual(['single','single','single']);
});
test('cancel drops a waiting tap, as when a pinch starts',()=>{
  const clock=fakeTimers(),log:string[]=[];
  const router=createTapRouter(()=>log.push('single'),()=>log.push('double'),{timers:clock.timers});
  router.tap({x:0,y:0});router.cancel();clock.advance(500);router.tap({x:0,y:0});clock.advance(10);
  expect(log).toEqual([]);clock.advance(500);expect(log).toEqual(['single']);
});
test('double tap zooms 2.5x around the tapped point and back to fit',()=>{
  const box={width:390,height:260},point={x:-100,y:40};
  const zoomed=toggleZoomAt({scale:1,x:0,y:0},point,box);
  expect(zoomed.scale).toBe(2.5);
  // The tapped picture point stays under the finger: x + scale*q = point, with q = point at fit.
  expect(zoomed.x+2.5*point.x).toBeCloseTo(point.x);expect(zoomed.y+2.5*point.y).toBeCloseTo(point.y);
  expect(toggleZoomAt(zoomed,point,box)).toEqual({scale:1,x:0,y:0});
});
test('double tap near an edge stays inside the picture',()=>{
  // Tapping 195px right of centre in a 300px-wide box would pan 292.5px; the edge limit is 225px.
  const zoomed=toggleZoomAt({scale:1,x:0,y:0},{x:195,y:0},{width:300,height:260});
  expect(zoomed.x).toBe(-225);expect(zoomed.y).toBe(0);
});
test('pinch keeps the picture point under the moving midpoint, 1:1',()=>{
  const start={scale:1.5,x:20,y:-10},startMid={x:30,y:40};
  const next=pinchZoom(start,startMid,100,{x:60,y:10},200);
  expect(next.scale).toBe(3);
  const q={x:(startMid.x-start.x)/start.scale,y:(startMid.y-start.y)/start.scale};
  expect(next.x+next.scale*q.x).toBeCloseTo(60);expect(next.y+next.scale*q.y).toBeCloseTo(10);
});
test('pinch resists past the limits and the release clamps back',()=>{
  const out=pinchZoom({scale:1,x:0,y:0},{x:0,y:0},200,{x:0,y:0},100);
  expect(out.scale).toBeGreaterThan(.8);expect(out.scale).toBeLessThan(1);
  expect(clampZoom(out,{width:390,height:260})).toEqual({scale:1,x:0,y:0});
  const over=pinchZoom({scale:3,x:0,y:0},{x:0,y:0},100,{x:0,y:0},200);
  expect(over.scale).toBeGreaterThan(4);expect(clampZoom(over,{width:390,height:260}).scale).toBe(4);
});
test('zoomAt and clampZoom keep pans inside the edges',()=>{
  expect(zoomAt({scale:1,x:0,y:0},2,{x:0,y:0})).toEqual({scale:2,x:0,y:0});
  expect(clampZoom({scale:2,x:500,y:-500},{width:390,height:260})).toEqual({scale:2,x:195,y:-130});
});

test('the photo editor can zoom past the viewer\'s 4x limit within limits it gives',()=>{
  const box={width:300,height:200},limits={min:1,max:9};
  expect(clampZoom({scale:12,x:0,y:0},box).scale).toBe(4);
  expect(clampZoom({scale:12,x:0,y:0},box,limits).scale).toBe(9);
  expect(clampZoom({scale:6,x:5000,y:-5000},box,limits)).toEqual({scale:6,x:panLimit(300,6),y:-panLimit(200,6)});
  // Past the editor's limit a pinch resists the same way as past the viewer's.
  expect(pinchZoom({scale:8,x:0,y:0},{x:0,y:0},100,{x:0,y:0},200,limits).scale).toBeCloseTo(9+7*.35,6);
});

test('wheel movements count in pixels whatever unit the browser reports, and zoom about a quarter per notch',()=>{
  expect(wheelPixels(100,0,800)).toBe(100);expect(wheelPixels(3,1,800)).toBe(48);expect(wheelPixels(1,2,800)).toBe(800);
  // A Chrome mouse notch (100px) and a Firefox one (3 lines) both zoom by a modest step in the same direction.
  expect(wheelZoom(-100)).toBeCloseTo(1.335,2);expect(wheelZoom(wheelPixels(-3,1,800))).toBeCloseTo(1.149,2);
  // One huge event is capped, and a trackpad pinch's small steps stay smooth.
  expect(wheelZoom(-5000)).toBeCloseTo(wheelZoom(-120),10);expect(wheelZoom(2)).toBeGreaterThan(.99);
});
