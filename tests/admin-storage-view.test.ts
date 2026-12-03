import {expect,test} from 'bun:test';
import type {StorageSnapshot,StorageUser} from '../src/lib/admin-reports';
import {accountLocation,csvCell,filterCounts,relativeDay,storageCsv,storageTrend,visibleAccounts} from '../src/lib/admin-storage-view';

const user=(id:string,patch:Partial<StorageUser>={}):StorageUser=>({id,email:id+'@example.test',displayName:null,disabled:false,managedBytes:0,ownBytes:0,albumContributionBytes:0,files:0,...patch});
const users=[
  user('sam',{displayName:'Sam Okafor',managedBytes:2,ownBytes:60,files:3,managedFiles:1,ownFiles:2,trashBytes:5,lastUpload:10}),
  user('priya',{displayName:'Priya Raman',managedBytes:40,files:2,managedFiles:2,ownFiles:0,trashBytes:1,lastUpload:30}),
  user('dev',{ownBytes:19,files:1,managedFiles:0,ownFiles:1,lastUpload:20}),
  user('empty-file',{files:1,managedFiles:1,ownFiles:0}),
  user('old',{displayName:'Old account',disabled:true,managedBytes:1,files:1}),
  user('new'),
];

test('location follows file counts, falling back to bytes for reports without them',()=>{
  expect(users.map(accountLocation)).toEqual(['both','managed','own','managed','managed','none']);
});

test('chip counts from listed rows match what each filter shows',()=>{
  const counts=filterCounts(users);
  expect(counts).toEqual({all:6,managed:3,own:1,both:1,none:1,disabled:1});
  for(const filter of ['managed','own','both','none','disabled'] as const)expect(visibleAccounts(users,{filter})).toHaveLength(counts[filter]);
});

test('filters, search and sorting combine without mutating the report',()=>{
  const ids=(rows:StorageUser[])=>rows.map(u=>u.id);
  expect(ids(visibleAccounts(users))).toEqual(['sam','priya','dev','old','empty-file','new']);
  expect(ids(visibleAccounts(users,{filter:'managed'}))).toEqual(['priya','old','empty-file']);
  expect(ids(visibleAccounts(users,{filter:'disabled'}))).toEqual(['old']);
  expect(ids(visibleAccounts(users,{filter:'none'}))).toEqual(['new']);
  expect(ids(visibleAccounts(users,{query:'  RAMAN '}))).toEqual(['priya']);
  expect(ids(visibleAccounts(users,{query:'dev@'}))).toEqual(['dev']);
  expect(ids(visibleAccounts(users,{sort:'name'}))).toEqual(['dev','empty-file','new','old','priya','sam']);
  expect(ids(visibleAccounts(users,{sort:'lastUpload'})).slice(0,3)).toEqual(['priya','dev','sam']);
  expect(ids(visibleAccounts(users,{sort:'trash'})).slice(0,2)).toEqual(['sam','priya']);
  expect(ids(users)).toEqual(['sam','priya','dev','empty-file','old','new']);
});

test('CSV cells cannot run as spreadsheet formulas and keep quotes and commas intact',()=>{
  expect(['=HYPERLINK("x")','+1','-2','@cmd','\tTab','\rCR','plain, "quoted"'].map(csvCell)).toEqual([
    '"\'=HYPERLINK(""x"")"','"\'+1"','"\'-2"','"\'@cmd"','"\'\tTab"','"\'\rCR"','"plain, ""quoted"""',
  ]);
  expect([12,true,false,null,undefined,Number.NaN].map(csvCell)).toEqual(['12','yes','no','','','']);
  const csv=storageCsv([user('x',{displayName:'=SUM(A1)',managedBytes:3,ownBytes:4,files:2,trashBytes:1,lastUpload:Date.UTC(2026,11,1),household:{plan:'byo',managedBytes:3,limitBytes:10,recovering:false}})]);
  const [head,row]=csv.trimEnd().split('\r\n');
  expect(head.split(',')).toHaveLength(13);
  expect(row).toBe('"\'=SUM(A1)","x@example.test",no,7,3,4,0,2,1,"2026-12-01T00:00:00.000Z","My storage",3,10');
});

const days=(values:number[],start=Date.UTC(2026,8,1)):StorageSnapshot[]=>values.map((managedBytes,i)=>({day:new Date(start+i*86_400_000).toISOString().slice(0,10),managedBytes,ownBytes:0,files:i,users:1}));
test('the trend needs data, projects only after 14 growing days and reports change over the window',()=>{
  expect(storageTrend([])).toBeNull();
  const week=storageTrend(days([5,6,7,8,9,10,11]))!;
  expect(week).toMatchObject({since:'2026-09-01',change:6,growing:true,projected:null});
  const growing=storageTrend(days(Array.from({length:14},(_,i)=>100+10*i)))!;
  // 10 bytes a day: 90 days after the last point (14 Sep, 230) is 13 Dec at 1130.
  expect(growing.projected).toEqual({day:'2026-12-13',managedBytes:1130});
  expect(storageTrend(days(Array.from({length:20},()=>50)))).toMatchObject({growing:false,projected:null,change:0});
  // Days the cron missed still count towards the window and the title's span.
  const gaps=[0,10,20,30].map(i=>days([i*10],Date.UTC(2026,8,1)+i*86_400_000)[0]);
  expect(storageTrend(gaps)).toMatchObject({days:31,since:'2026-09-01',change:300});
  expect(storageTrend(gaps,15)).toMatchObject({days:11,since:'2026-09-21',change:100});
  const shuffled=days([1,2,3,4,5,6,7,8]).reverse();
  expect(storageTrend(shuffled,5)!.points.map(p=>p.managedBytes)).toEqual([4,5,6,7,8]);
});

test('relative days count calendar days in the viewer’s time zone',()=>{
  const now=new Date(2026,11,4,9).getTime();
  const at=(y:number,m:number,d:number,h=12)=>new Date(y,m,d,h).getTime();
  const label=(stamp:number)=>relativeDay(stamp,now);
  const rtf=new Intl.RelativeTimeFormat(undefined,{numeric:'auto'});
  expect(label(at(2026,11,4,1))).toBe(rtf.format(0,'day'));
  expect(label(at(2026,11,3,23))).toBe(rtf.format(-1,'day'));
  expect(label(at(2026,10,1))).toBe(rtf.format(-33,'day'));
  expect(label(at(2026,7,1))).toBe(rtf.format(-4,'month'));
  expect(label(at(2024,11,4))).toBe(rtf.format(-2,'year'));
});
