import {expect,test} from 'bun:test';
import {change,conversion,percentFrom,rate} from '../src/lib/admin-analytics-view';

test('small counts change by an amount and larger ones by a percentage',()=>{
  expect(percentFrom).toBe(20);
  expect(change(2,1)).toEqual({label:'+1',tone:'good',direction:'up'});
  expect(change(7,9)).toEqual({label:'−2',tone:'bad',direction:'down'});
  expect(change(412,355)).toEqual({label:'+16%',tone:'good',direction:'up'});
  expect(change(1300,1301)).toMatchObject({label:'−<1%',direction:'down'});
  expect(change(1200,19)).toMatchObject({label:'+1,181'});
});

test('fewer failures read as good, equal or missing values are neutral',()=>{
  expect(change(14,31,{lowerIsBetter:true})).toEqual({label:'−55%',tone:'good',direction:'down'});
  expect(change(5,3,{lowerIsBetter:true})).toMatchObject({label:'+2',tone:'bad'});
  expect(change(4,4)).toEqual({label:'No change',tone:'flat',direction:null});
  expect(change(22,null)).toEqual({label:'No prior data',tone:'flat',direction:null});
  expect(change(undefined,3)).toMatchObject({label:'No prior data'});
  // A figure that can still grow keeps its direction but takes no good/bad tone.
  expect(change(3,5,{settling:true})).toEqual({label:'−2',tone:'flat',direction:'down'});
});

test('rates change in points and conversions round sensibly',()=>{
  expect(change(58.06,53.57,{rate:true})).toEqual({label:'+4 pts',tone:'good',direction:'up'});
  expect(change(50.2,50.4,{rate:true})).toMatchObject({label:'No change'});
  expect(change(rate(1,2),null,{rate:true})).toMatchObject({label:'No prior data'});
  expect(rate(3,0)).toBeNull();
  expect([conversion(48,412),conversion(5,9),conversion(1,0),conversion(3,1000)]).toEqual(['12%','56%','—','0.3%']);
});
