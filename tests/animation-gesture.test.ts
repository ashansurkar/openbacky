import {describe,expect,test} from 'bun:test';
import {VelocityTracker,clampRubber,drag,nearestDetent,pageTarget,project,pull,rubberband,scrub} from '../src/lib/animation/gesture';

describe('gesture maths',()=>{
  test('velocity uses the last 100 ms of samples',()=>{
    const tracker=new VelocityTracker();
    tracker.add(0,0,0);
    for(let t=16;t<=400;t+=16)tracker.add(t,t*2,-t);// 2000 px/s right, 1000 px/s up
    const {x,y}=tracker.velocity();
    expect(x).toBeCloseTo(2000,6);
    expect(y).toBeCloseTo(-1000,6);
  });

  test('a pause before release drops the old speed',()=>{
    const tracker=new VelocityTracker();
    for(let t=0;t<=100;t+=10)tracker.add(t,t*5);
    tracker.add(400,500);
    expect(tracker.velocity().x).toBe(0);
    tracker.reset();
    expect(tracker.velocity()).toEqual({x:0,y:0});
  });

  test('rubber-banding resists more the further it goes and never passes the dimension',()=>{
    expect(rubberband(0,300)).toBe(0);
    const small=rubberband(50,300),large=rubberband(500,300);
    expect(small).toBeGreaterThan(0);
    expect(small).toBeLessThan(50);
    expect(large/500).toBeLessThan(small/50);
    expect(rubberband(1e9,300)).toBeLessThan(300);
    expect(rubberband(-50,300)).toBeCloseTo(-small,9);
    expect(clampRubber(120,0,100,300)).toBeCloseTo(100+rubberband(20,300),9);
    expect(clampRubber(-20,0,100,300)).toBeCloseTo(-rubberband(20,300),9);
    expect(clampRubber(40,0,100,300)).toBe(40);
  });

  test('sheets snap to the detent a flick would coast to',()=>{
    const detents=[0,400,800];// full, medium, closed (px from the top of its travel)
    expect(nearestDetent(detents,380,0)).toBe(400);
    expect(nearestDetent(detents,380,1200)).toBe(800);// fast downward flick closes
    expect(nearestDetent(detents,500,-1500)).toBe(0);
    expect(project(0,1000)).toBeCloseTo(499,0);
  });

  test('horizontal swipe moves at most one item and respects the ends',()=>{
    expect(pageTarget(2,-50,0,400,5)).toBe(2);
    expect(pageTarget(2,-250,0,400,5)).toBe(3);
    expect(pageTarget(2,-60,-900,400,5)).toBe(3);
    expect(pageTarget(2,60,900,400,5)).toBe(1);
    expect(pageTarget(2,-1000,-9000,400,5)).toBe(3);
    expect(pageTarget(0,300,800,400,5)).toBe(0);
    expect(pageTarget(4,-300,-800,400,5)).toBe(4);
  });

  test('pull to refresh arms at the threshold and resists past it',()=>{
    expect(pull(-10,80)).toEqual({offset:0,armed:false});
    expect(pull(40,80)).toEqual({offset:40,armed:false});
    const past=pull(200,80);
    expect(past.armed).toBe(true);
    expect(past.offset).toBeGreaterThan(80);
    expect(past.offset).toBeLessThan(160);
  });

  test('scrubber maps a pointer to a clamped fraction',()=>{
    expect(scrub(150,100,200)).toBe(.25);
    expect(scrub(0,100,200)).toBe(0);
    expect(scrub(999,100,200)).toBe(1);
    expect(scrub(10,0,0)).toBe(0);
  });
});

describe('drag on touch',()=>{
  const g=globalThis as any;g.innerWidth??=390;g.innerHeight??=844;g.addEventListener??=()=>{};g.removeEventListener??=()=>{};
  const pointer=(type:string,y:number,target?:object)=>{const event=Object.assign(new Event(type),{pointerId:1,isPrimary:true,button:0,clientX:0,clientY:y});if(target)Object.defineProperty(event,'target',{value:target});return event;};
  const handle=()=>Object.assign(new EventTarget(),{style:{touchAction:''},setPointerCapture(){},hasPointerCapture(){return false;},releasePointerCapture(){}}) as unknown as HTMLElement;

  test("a child losing capture to the handle does not cancel the drag",()=>{
    const element=handle(),ends:any[]=[];drag(element,{end:state=>ends.push(state)});
    element.dispatchEvent(pointer('pointerdown',100));element.dispatchEvent(pointer('pointermove',140));
    element.dispatchEvent(pointer('lostpointercapture',140,{}));// the grip under the finger, bubbling up
    element.dispatchEvent(pointer('pointermove',220));element.dispatchEvent(pointer('pointerup',220));
    expect(ends).toHaveLength(1);
    expect(ends[0].cancelled).toBe(false);
    expect(ends[0].dy).toBe(120);
  });

  test("the handle's own lost capture still cancels",()=>{
    const element=handle(),ends:any[]=[];drag(element,{end:state=>ends.push(state)});
    element.dispatchEvent(pointer('pointerdown',100));element.dispatchEvent(pointer('pointermove',140));
    element.dispatchEvent(pointer('lostpointercapture',140,element));
    expect(ends).toHaveLength(1);
    expect(ends[0].cancelled).toBe(true);
  });
});
