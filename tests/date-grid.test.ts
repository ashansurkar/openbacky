import {expect,test} from 'bun:test';
import {dateGrid,knownMonths,monthTarget} from '../src/lib/date-grid';
import {dateTarget} from '../src/lib/media-date-navigation';

const at=(year:number,month:number,day=10)=>new Date(year,month,day,12).getTime();
const now=at(2026,10,27);

test('greys months known to be empty and keeps loaded ones',()=>{
  const grid=dateGrid([at(2026,9),at(2026,7),at(2025,11)],{now});
  expect(grid.years).toEqual([2026,2025]);
  const year=grid.months.get(2026)!;
  expect([year[9],year[8],year[7],year[10],year[11]]).toEqual(['has','empty','has','empty','empty']);
  expect(grid.months.get(2025)![11]).toBe('has');
  expect(grid.months.get(2025)![0]).toBe('empty');
});

test('months the listing has not reached yet stay available',()=>{
  const desc=dateGrid([at(2026,9),at(2026,3)],{now,hasMore:true});
  expect(desc.months.get(2026)![2]).toBe('unknown');expect(desc.months.get(2026)![5]).toBe('empty');
  // Oldest first: newer months are the unloaded ones; the future is always empty.
  const asc=dateGrid([at(2025,1),at(2025,4)],{now,hasMore:true,direction:'asc'});
  expect(asc.months.get(2025)![0]).toBe('empty');expect(asc.months.get(2025)![8]).toBe('unknown');
  expect(asc.months.get(2026)![11]).toBe('empty');
  expect(dateGrid([],{now,hasMore:true}).months.get(2026)![3]).toBe('unknown');
});

test('server month counts list only years with items and highlight their months',()=>{
  const known=knownMonths([{month:'2024-03',count:4},{month:'2001-12',count:1},{month:'2025-07',count:0},{month:'bad',count:2},null]);
  expect(known).toEqual(new Set([2024*12+2,2001*12+11]));
  // A stray old capture date adds its own chip, not every year in between.
  const grid=dateGrid([at(2026,9)],{now,hasMore:true,known});
  expect(grid.years).toEqual([2026,2024,2001]);
  expect(grid.months.get(2024)![2]).toBe('has');expect(grid.months.get(2001)![11]).toBe('has');
  // Indexed server months are complete even while the feed has more pages.
  expect(grid.months.get(2024)![1]).toBe('empty');expect(grid.months.get(2026)![3]).toBe('empty');
  expect(dateGrid([at(2026,9)],{now,known,hasMore:true,unindexed:true}).months.get(2024)![1]).toBe('unknown');
  expect(grid.months.get(2026)![9]).toBe('has');expect(grid.months.get(2026)![10]).toBe('empty');expect(grid.months.get(2026)![11]).toBe('empty');
  // A loaded month the counts missed still counts, and once every page is loaded, empty is certain.
  const whole=dateGrid([at(2026,9),at(2023,4)],{now,known});
  expect(whole.years).toEqual([2026,2024,2023,2001]);expect(whole.months.get(2023)![4]).toBe('has');expect(whole.months.get(2024)![1]).toBe('empty');
  expect(knownMonths(undefined)).toBeNull();
  expect(dateGrid([],{now,known:new Set()}).years).toEqual([2026]);
});

test('a month jump aims at the month edge the list reaches first',()=>{
  expect(monthTarget(2026,1)).toBe('2026-02-28');expect(monthTarget(2024,1)).toBe('2024-02-29');
  expect(monthTarget(2026,11,'asc')).toBe('2026-12-01');
});

test('day and month jumps follow list order, with a nearest-date fallback only for days',()=>{
  const morning=at(2026,1,28)-4*3600000,noon=at(2026,1,28),evening=noon+8*3600000;
  const from=at(2026,1,28)-12*3600000,to=at(2026,2,1)-12*3600000,date=(n:number)=>n,matches=(time:number)=>time>=from&&time<to;
  expect(dateTarget([evening,noon,morning],date,noon,matches,false)).toBe(evening);
  expect(dateTarget([morning,noon,evening],date,noon,matches,true)).toBe(morning);
  expect(dateTarget([to],date,noon,matches,false)).toBe(to);
  expect(dateTarget([to],date,noon,matches,true)).toBeUndefined();
});
