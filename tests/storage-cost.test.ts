import {test,expect} from 'bun:test';
import {estimateB2Storage,formatB2USD} from '../src/lib/storage-cost';

test('B2 estimates use decimal TB and the storage list price before the account allowance',()=>{
 for(const [bytes,gb,monthlyUSD] of [[0,0,0],[1e9,1,0.00695],[10e9,10,0.0695],[1e12,1000,6.95]]){
  const estimate=estimateB2Storage(bytes);
  expect(estimate?.gb).toBe(gb);
  expect(estimate?.monthlyUSD).toBeCloseTo(monthlyUSD,8);
 }
});

test('invalid storage usage cannot produce a zero-dollar estimate',()=>{
 for(const bytes of [NaN,Infinity,-1])expect(estimateB2Storage(bytes)).toBeNull();
});

test('the managed B2 account gets one decimal 10 GB allowance before the monthly estimate',()=>{
  for(const [bytes,net] of [[0,0],[Math.round(2.2*1024**3),0],[10e9,0],[20e9,0.0695],[1e12,6.8805]]){
    expect(estimateB2Storage(bytes)?.monthlyUSDAfterAccountAllowance).toBeCloseTo(net,10);
  }
  const aboveAllowance=estimateB2Storage(10e9+1)!;
  expect(aboveAllowance.monthlyUSDAfterAccountAllowance).toBeGreaterThan(0);
  expect(formatB2USD(aboveAllowance.monthlyUSDAfterAccountAllowance)).toMatch(/^</);
});
