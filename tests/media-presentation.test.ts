import {IMAGE_TYPES,VIDEO_TYPES} from '../media-container/media-types';
import {fileTypeGroups,fileTypeSQL,matchesFileType} from '../src/lib/file-type-filter';
import {test,expect} from 'bun:test';
import {cappedList} from '../src/lib/media-presentation';
import {Database} from 'bun:sqlite';
import {orderedPage} from '../server/list-order';
import {groupEntries,sortEntries,relativeTime,closestDateGroup} from '../src/lib/media-presentation';
import type {Entry} from '../src/lib/api';
const entry=(id:string,created:number,capture_time:number):Entry=>({id,name:id,created,capture_time,modified:created,kind:'file',size:1,mime:'image/png',parent:null,connector_id:null});
test('upload grouping does not silently replace uploaded order with capture order',()=>{
  const items=[entry('new',new Date(2026,8,21).getTime(),new Date(2020,0,1).getTime()),entry('old',new Date(2026,8,20).getTime(),new Date(2026,8,21).getTime())];
  expect(groupEntries(sortEntries(items),'day')[0].entries[0].id).toBe('new');
  expect(groupEntries(sortEntries(items,'created'),'month','desc','created')[0].entries[0].id).toBe('old');
  expect(groupEntries(sortEntries(items,'name','asc'),'month','asc','name')).toHaveLength(1);
  expect(groupEntries(sortEntries(items),'none')[0]).toMatchObject({key:'all',entries:sortEntries(items)});
  expect(closestDateGroup(groupEntries(sortEntries(items),'none'),'2026-09-20','none')).toBeUndefined();
  expect(relativeTime(Date.now()-1000)).toBe('now');
  expect(relativeTime(Date.now()-5*60000)).toBe('5 minutes ago');
  expect(relativeTime(Date.now()-3600000)).toBe('1 hour ago');
  expect(closestDateGroup(groupEntries(sortEntries(items),'day'),'2026-09-20','day')?.entries[0].id).toBe('old');
});
test('SQLite and D1 ordering query paginates duplicate dates and unicode names without omissions',()=>{
  const db=new Database(':memory:');db.exec('CREATE TABLE entries(id TEXT,name TEXT,kind TEXT,mime TEXT,created INTEGER,capture_time INTEGER,owner TEXT)');
  for(const [id,name,created,capture] of [['a','Álbum',3,1],['b','Zulu',2,3],['c','apple',2,2]])db.query("INSERT INTO entries VALUES(?,?,'file','image/png',?,?,'one')").run(id,name,created,capture);
  db.query("INSERT INTO entries VALUES('foreign','hidden','file','image/png',99,99,'two')").run();
  for(const sort of ['uploaded','created','name','type'])for(const direction of ['asc','desc']){
    const ids:string[]=[];let cursor:string|null=null;
    do{const url=new URL('https://test/?limit=1&sort='+sort+'&direction='+direction);if(cursor)url.searchParams.set('cursor',cursor);const query=orderedPage({table:'entries',where:'owner=?',params:['one'],url,scope:'one'}),result=query.finish(db.query(query.sql).all(...query.params));ids.push(...result.items.map(item=>item.id));cursor=result.nextCursor;}while(cursor);
    expect(new Set(ids).size).toBe(3);expect(ids).not.toContain('foreign');
    if(sort==='uploaded')expect(ids).toEqual(direction==='desc'?['a','c','b']:['b','c','a']);
  }
  const first=orderedPage({table:'entries',where:'owner=?',params:['one'],url:new URL('https://test/?limit=1'),scope:'one'}),cursor=first.finish(db.query(first.sql).all(...first.params)).nextCursor!;
  expect(()=>orderedPage({table:'entries',where:'owner=?',params:['two'],url:new URL('https://test/?cursor='+cursor),scope:'two'})).toThrow();
  expect(()=>orderedPage({table:'entries',where:'1=1',url:new URL('https://test/?sort=__proto__'),scope:'one'})).toThrow();
  db.close();
});
test('Files pages keep every folder ahead of files for every sort direction',()=>{
  const offline=[entry('file',5,5),{...entry('folder',1,1),kind:'folder' as const}];
  expect(sortEntries(offline,'uploaded','desc',true).map(item=>item.id)).toEqual(['folder','file']);
  expect(sortEntries(offline,'name','asc',true).map(item=>item.id)).toEqual(['folder','file']);
  const db=new Database(':memory:');db.exec('CREATE TABLE entries(id TEXT,name TEXT,kind TEXT,mime TEXT,created INTEGER,capture_time INTEGER,owner TEXT)');
  for(const [id,name,kind,created] of [['folder-old','Zulu','folder',1],['file-new','Alpha','file',5],['folder-new','Alpha','folder',4],['file-old','Zulu','file',2]])
    db.query('INSERT INTO entries VALUES(?,?,?,?,?,NULL,?)').run(id,name,kind,kind==='file'?'image/png':null,created,'one');
  db.query("INSERT INTO entries VALUES('foreign','Hidden','folder',NULL,99,NULL,'two')").run();
  for(const sort of ['uploaded','created','name','type'])for(const direction of ['asc','desc']){
    const ids:string[]=[];let cursor:string|null=null;
    do{const url=new URL(`https://test/?limit=1&sort=${sort}&direction=${direction}`);if(cursor)url.searchParams.set('cursor',cursor);const query=orderedPage({table:'entries',where:'owner=?',params:['one'],url,scope:'files:one',foldersFirst:true}),result=query.finish(db.query(query.sql).all(...query.params));ids.push(...result.items.map(item=>item.id));cursor=result.nextCursor;}while(cursor);
    expect(new Set(ids).size).toBe(4);
    expect(ids.slice(0,2).every(id=>id.startsWith('folder-'))).toBe(true);
    expect(ids.slice(2).every(id=>id.startsWith('file-'))).toBe(true);
  }
  db.close();
});

test('zoned photo paging stays reversible through skipped and repeated local hours',()=>{
  const db=new Database(':memory:');
  db.exec('CREATE TABLE entries(id TEXT,name TEXT,kind TEXT,mime TEXT,created INTEGER,capture_time INTEGER)');
  const insert=db.query("INSERT INTO entries VALUES(?,?,'file',?,?,?)");
  for(const [id,type,created,clock] of [
    ['gap','image/jpeg',3,'2025-03-09T02:30:00Z'],['edge','image/jpeg',1,'2025-03-09T03:00:00Z'],
    ['spring','video/mp4',2,'2025-03-09T07:00:00Z'],['fall-photo','image/jpeg',1,'2025-11-02T01:30:00Z'],
    ['first-fall','video/mp4',2,'2025-11-02T05:30:00Z'],['second-fall','video/mp4',1,'2025-11-02T06:30:00Z']
  ] as const)insert.run(id,id,type,created,Date.parse(clock));
  const ascending=['gap','edge','spring','fall-photo','first-fall','second-fall'];
  for(const direction of ['asc','desc']){
    const url=new URL('https://test/?view=media&sort=created&limit=1&timeZone=America%2FNew_York&direction='+direction),ids:string[]=[];
    do{
      const query=orderedPage({table:'entries',where:'1',scope:'calendar',url,photoRuntime:'self-hosted'});
      const result=query.finish(db.query(query.sql).all(...query.params));ids.push(...result.items.map(item=>item.id));
      if(!result.nextCursor)break;
      url.searchParams.set('cursor',result.nextCursor);
    }while(ids.length<=ascending.length);
    expect(ids).toEqual(direction==='asc'?ascending:[...ascending].reverse());
  }
  db.close();
});
test('content sorting uses capture time within a day and upload time for equal captures',()=>{
  const morning=Date.parse('2026-09-21T09:00:00Z'),evening=Date.parse('2026-09-21T18:00:00Z');
  const items=[entry('a',3,evening),entry('z',2,evening),entry('m',4,morning)];
  const db=new Database(':memory:');
  db.exec('CREATE TABLE entries(id TEXT,name TEXT,kind TEXT,mime TEXT,created INTEGER,capture_time INTEGER)');
  for(const item of items)db.query('INSERT INTO entries VALUES(?,?,?,?,?,?)').run(item.id,item.name,item.kind,item.mime??null,item.created,item.capture_time??null);
  for(const direction of ['asc','desc'] as const){
    const expected=direction==='asc'?['m','z','a']:['a','z','m'];
    const ids:string[]=[];
    const url=new URL('https://test/?limit=1&sort=created&direction='+direction);
    do{
      const query=orderedPage({table:'entries',where:'1=1',url,scope:'content-time'});
      const result=query.finish(db.query(query.sql).all(...query.params));
      ids.push(...result.items.map(item=>item.id));
      if(!result.nextCursor)break;
      url.searchParams.set('cursor',result.nextCursor);
    }while(true);
    expect(ids).toEqual(expected);
    const sorted=sortEntries(items,'created',direction);
    expect(groupEntries(sorted,'day',direction,'created')[0].entries.map(item=>item.id)).toEqual(expected);
  }
  db.close();
});

test('file type matching agrees between browser entries and paged SQL',()=>{
  const db=new Database(':memory:');db.exec('CREATE TABLE entries(id TEXT,kind TEXT,name TEXT,mime TEXT,size INTEGER)');
  const items=[
    {id:'mime',kind:'file',name:'image.data',mime:' IMAGE/PNG ; charset=UTF-8',size:500},
    {id:'extension',kind:'file',name:'other.PNG',mime:'application/octet-stream',size:0},
    {id:'other',kind:'file',name:'notes.png',mime:'text/plain',size:999},
    {id:'folder',kind:'folder',name:'folder.png',mime:null,size:0},
    {id:'document',kind:'file',name:'o.PDF',mime:null,size:220},
    {id:'raw',kind:'file',name:'a.ARW',mime:'image/tiff',size:110}
  ];
  for(const item of items)db.query('INSERT INTO entries VALUES(?,?,?,?,?)').run(item.id,item.kind,item.name,item.mime,item.size);
  for(const group of fileTypeGroups)for(const [type] of group.options){
    const query=orderedPage({table:'entries',where:fileTypeSQL(type),url:new URL('https://test/?sort=size&direction=desc'),scope:type});
    const expected=items.filter(item=>matchesFileType(item,type)).sort((first,second)=>second.size-first.size).map(item=>item.id);
    expect(query.finish(db.query(query.sql).all(...query.params)).items.map(item=>item.id)).toEqual(expected);
  }
  expect(sortEntries([{...entry('small',1,1),size:2},{...entry('large',2,2),size:50}],'size','desc').map(item=>item.id)).toEqual(['large','small']);
  db.close();
});

test('each upload preview extension belongs to a format in its filter group',()=>{
  for(const [groupId,formats] of [['photos',IMAGE_TYPES],['videos',VIDEO_TYPES]] as const){
    const options=fileTypeGroups.find(group=>group.id===groupId)!.options.slice(1);
    for(const [extension,mime] of Object.entries(formats)){
      for(const storedMime of [mime,'application/octet-stream']){
        const entry={kind:'file',name:'sample.'+extension,mime:storedMime};
        expect(options.filter(([type])=>matchesFileType(entry,type)).length).toBe(1);
      }
    }
  }
  expect(matchesFileType({kind:'file',name:'camera.arw',mime:'image/tiff'},'tiff')).toBe(false);
});

test('cappedList shows a few, counts the rest and never hides a single item',()=>{
  const items=['a','b','c','d','e','f','g'];
  expect(cappedList(items,4)).toEqual({shown:['a','b','c','d'],more:3});
  expect(cappedList(items,4,true)).toEqual({shown:items,more:0});
  expect(cappedList(items.slice(0,5),4)).toEqual({shown:items.slice(0,5),more:0});
  expect(cappedList([],4)).toEqual({shown:[],more:0});
});
