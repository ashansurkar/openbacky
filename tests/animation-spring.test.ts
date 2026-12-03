import {describe,expect,test} from 'bun:test';
import {overshoot,settleTime,solveSpring,springFor} from '../src/lib/animation/spring-math';
import {tokenSpring} from '../src/lib/animation/tokens';
import {SpringValue,motionStyle} from '../src/lib/animation/spring';

// Drives the shared frame loop by hand, so SpringValue runs without a browser.
const frames:FrameRequestCallback[]=[];
let clock=0;
Object.assign(globalThis,{requestAnimationFrame:(callback:FrameRequestCallback)=>frames.push(callback),cancelAnimationFrame:()=>{frames.length=0;}});
const advance=(ms:number)=>{for(let end=clock+ms;clock<end;){clock+=1000/60;const queue=frames.splice(0);for(const callback of queue)callback(clock);}};

const peak=(at:(t:number)=>[number,number],until=3)=>{let max=-Infinity;for(let t=0;t<until;t+=1/1000)max=Math.max(max,at(t)[0]);return max;};

describe('spring maths',()=>{
  test('starts and ends where asked with continuous velocity',()=>{
    for(const name of ['space','fade','reward'] as const){
      const at=solveSpring(tokenSpring(name),10,110,250);
      expect(at(0)[0]).toBeCloseTo(10,9);
      expect(at(0)[1]).toBeCloseTo(250,9);
      expect(at(5)[0]).toBeCloseTo(110,4);
      // Velocity is the derivative of position.
      const t=.123,h=1e-6;
      expect((at(t+h)[0]-at(t-h)[0])/(2*h)).toBeCloseTo(at(t)[1],3);
    }
  });

  test('overshoot follows the closed form for the bounce',()=>{
    const reward=tokenSpring('reward'),expected=Math.exp(-Math.PI*.6/Math.sqrt(1-.36));
    expect(overshoot(reward)).toBeCloseTo(expected,9);
    expect(expected).toBeCloseTo(.095,3);
    expect(peak(solveSpring(reward,0,1))-1).toBeCloseTo(expected,3);
    expect(peak(solveSpring(tokenSpring('fade'),0,1))).toBeLessThanOrEqual(1+1e-9);
  });

  test('overdamped springs (negative bounce) approach without crossing',()=>{
    const spring=springFor({duration:.4,bounce:-.5}),at=solveSpring(spring,0,1);
    expect(peak(at)).toBeLessThanOrEqual(1+1e-9);
    expect(at(3)[0]).toBeCloseTo(1,4);
  });

  test('settling time grows with duration and is zero at rest',()=>{
    const fast=settleTime(tokenSpring('space-fast'),0,1),slow=settleTime(tokenSpring('space-slow'),0,1);
    expect(fast).toBeLessThan(slow);
    const at=solveSpring(tokenSpring('space'),0,1),settle=settleTime(tokenSpring('space'),0,1);
    for(let t=settle;t<settle+1;t+=.01)expect(Math.abs(at(t)[0]-1)).toBeLessThanOrEqual(1e-3+1e-9);
    expect(settleTime(tokenSpring('space'),5,5,0)).toBe(0);
    // A spring already at its target but moving still has to settle.
    expect(settleTime(tokenSpring('space'),5,5,800)).toBeGreaterThan(.1);
  });

  test('a flick velocity carries into the spring',()=>{
    const still=solveSpring(tokenSpring('space'),0,100,0),flicked=solveSpring(tokenSpring('space'),0,100,2000);
    expect(flicked(.05)[0]).toBeGreaterThan(still(.05)[0]+50);
    expect(peak(flicked)).toBeGreaterThan(peak(still));
  });
});

describe('SpringValue',()=>{
  test('settles on its target and resolves true',async()=>{
    const seen:number[]=[],spring=new SpringValue({x:0},value=>seen.push(value.x),'space-fast');
    const done=spring.to({x:100});
    advance(2000);
    expect(await done).toBe(true);
    expect(spring.value.x).toBe(100);
    expect(seen.at(-1)).toBe(100);
    expect(spring.animating).toBe(false);
  });

  test('retargeting keeps position and velocity, and the first move resolves false',async()=>{
    const spring=new SpringValue({x:0},undefined,'space');
    const first=spring.to({x:100});
    advance(150);
    const before=spring.value.x,speed=spring.velocity.x;
    expect(before).toBeGreaterThan(5);
    expect(speed).toBeGreaterThan(100);
    const second=spring.reverse();
    expect(await first).toBe(false);
    // No jump at the moment of reversal, and the old momentum still carries it forward briefly.
    expect(spring.value.x).toBeCloseTo(before,6);
    expect(spring.velocity.x).toBeCloseTo(speed,6);
    advance(1000/60*2);
    expect(spring.value.x).toBeGreaterThan(before);
    advance(3000);
    expect(await second).toBe(true);
    expect(spring.value.x).toBe(0);
  });

  test('explicit release velocity overrides the current one',async()=>{
    const spring=new SpringValue({y:0},undefined,'space');
    const done=spring.to({y:0},{velocity:{y:-1500}});
    advance(50);
    expect(spring.value.y).toBeLessThan(-20);
    advance(3000);
    expect(await done).toBe(true);
    expect(spring.value.y).toBe(0);
  });

  test('jump and stop end the move immediately',async()=>{
    const spring=new SpringValue({x:0});
    const move=spring.to({x:50});
    advance(50);
    spring.stop();
    expect(await move).toBe(false);
    const held=spring.value.x;
    advance(500);
    expect(spring.value.x).toBe(held);
    spring.jump({x:7});
    expect(spring.value.x).toBe(7);
  });

  test('reduced motion jumps movement and only fades opacity',async()=>{
    const original=globalThis.matchMedia;
    Object.assign(globalThis,{matchMedia:(query:string)=>({matches:query.includes('reduce')})});
    try{
      const spring=new SpringValue({x:0,opacity:0});
      const done=spring.to({x:300,opacity:1});
      expect(spring.value.x).toBe(300);
      expect(spring.value.opacity).toBe(0);
      advance(400);
      expect(await done).toBe(true);
      expect(spring.value.opacity).toBe(1);
    }finally{Object.assign(globalThis,{matchMedia:original});}
  });
});

describe('element style',()=>{
  test('only writes transform, opacity, clip-path and filter',()=>{
    const style=motionStyle({x:4,y:-2,scale:2,opacity:.5,blur:3,clipTop:1,clipRadius:8});
    expect(Object.keys(style).sort()).toEqual(['clip-path','filter','opacity','transform']);
    expect(style.transform).toBe('translate3d(4px, -2px, 0) scale(2, 2) rotate(0deg)');
    expect(style['clip-path']).toBe('inset(1px 0px 0px 0px round 8px)');
    expect(motionStyle({opacity:2}).opacity).toBe('1');
    expect(()=>motionStyle({width:10} as never)).toThrow(/only transform, opacity, clip-path and filter/);
  });
});
