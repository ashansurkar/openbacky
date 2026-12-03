import {describe,expect,test} from 'bun:test';
import {join} from 'node:path';
import {motionTokens,tokenNames,tokenSpring,tokenSettle,tokenCurve,linearEasing,bezierFallback,tokensCss} from '../src/lib/animation/tokens';
import {dampingRatio,settleTime} from '../src/lib/animation/spring-math';

const cssPath=join(import.meta.dir,'../src/lib/animation/tokens.css');

describe('motion tokens',()=>{
  test('match the plan table exactly',()=>{
    expect(motionTokens).toEqual({'space-fast':{duration:.35,bounce:.15},space:{duration:.5,bounce:.2},'space-slow':{duration:.7,bounce:.15},open:{duration:.45,bounce:0},'fade-fast':{duration:.15,bounce:0},fade:{duration:.25,bounce:0},reward:{duration:.45,bounce:.4}});
  });

  test('map to stiffness and damping by perceived duration and bounce',()=>{
    for(const name of tokenNames){
      const {duration,bounce}=motionTokens[name],spring=tokenSpring(name);
      expect(spring.stiffness).toBeCloseTo((2*Math.PI/duration)**2,9);
      expect(spring.damping).toBeCloseTo(4*Math.PI*(1-bounce)/duration,9);
      expect(dampingRatio(spring)).toBeCloseTo(1-bounce,9);
    }
  });

  test('fades never overshoot and the curve ends on 1',()=>{
    for(const name of tokenNames){
      const curve=tokenCurve(name);
      expect(curve[0]).toBe(0);
      expect(curve.at(-1)).toBe(1);
      if(motionTokens[name].bounce===0)expect(Math.max(...curve)).toBeLessThanOrEqual(1);
      else expect(Math.max(...curve)).toBeGreaterThan(1);
    }
  });

  test('CSS durations and JS settle times come from one function',()=>{
    const css=tokensCss();
    for(const name of tokenNames){
      expect(tokenSettle(name)).toBe(settleTime(tokenSpring(name),0,1,0));
      expect(css).toContain(`--spring-${name}-duration: ${Math.round(tokenSettle(name)*1000)}ms;`);
      expect(css).toContain(`--spring-${name}: ${linearEasing(name)};`);
      expect(css).toContain(`--spring-${name}: ${bezierFallback(name)};`);
      // Settling takes longer than the perceived duration but stays reasonable.
      expect(tokenSettle(name)).toBeGreaterThan(motionTokens[name].duration);
      expect(tokenSettle(name)).toBeLessThan(motionTokens[name].duration*3);
    }
    expect(css).toMatch(/@supports \(transition-timing-function: linear\(0, 1\)\)/);
    for(const name of ['fade','fade-fast'] as const)expect(bezierFallback(name)).toMatch(/, 1\)$/);
    expect(bezierFallback('reward')).toMatch(/^cubic-bezier\([\d.]+, 0, [\d.]+, 1\.\d+\)$/);
  });

  test('committed tokens.css matches the source',async()=>{
    const generated=tokensCss();
    if(process.env.UPDATE_TOKENS==='1')await Bun.write(cssPath,generated);
    expect(await Bun.file(cssPath).text()).toBe(generated);
  });
});
