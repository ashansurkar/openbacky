import {describe,expect,test} from 'bun:test';
import {backupMatchFresh,staleCovers,findPhoneAlbumCovers,orderPhoneAlbums,phoneAlbumAddress,phoneAlbumFolders,phoneAlbumState,phoneAlbumSummary,readPhoneAlbumFolder} from '../src/lib/phone-albums';
import type {DeviceMedia,DeviceMediaQuery,LocalMediaFolder} from '../src/lib/native-sync-contract';

const folder=(id:string,images:number,videos=0,uploaded?:LocalMediaFolder['uploaded']):LocalMediaFolder=>({id,name:id,path:'Pictures/'+id,images,videos,...(uploaded?{uploaded}:{})});
const media=(id:string,folderId:string,addedAt:number):DeviceMedia=>({id,revision:id+'-1',name:id+'.jpg',kind:'image',size:1,addedAt,modifiedAt:addedAt,folderId,folderPath:folderId,backups:[]});

describe('phone album address',()=>{
  test('keeps the native folder key as text and rejects control characters or oversized keys',()=>{
    expect(readPhoneAlbumFolder('external_primary:DCIM/Camera')).toBe('external_primary:DCIM/Camera');
    expect(readPhoneAlbumFolder(null)).toBe('');
    expect(readPhoneAlbumFolder('a\nb')).toBe('');
    expect(readPhoneAlbumFolder('x'.repeat(1025))).toBe('');
    expect(phoneAlbumAddress('external:DCIM/Camera')).toBe('/albums/phone?folder=external%3ADCIM%2FCamera');
  });
});

describe('phone album list',()=>{
  test('drops document-only folders and orders by newest item, then size',()=>{
    const folders=phoneAlbumFolders([folder('docs',0),folder('camera',40),folder('screens',5,1),folder('old',90)]);
    expect(folders.map(item=>item.id)).toEqual(['camera','screens','old']);
    const covers=new Map([['screens',media('s','screens',300)],['camera',media('c','camera',200)]]);
    expect(orderPhoneAlbums(folders,covers).map(item=>item.id)).toEqual(['screens','camera','old']);
  });
  test('says nothing about backup when the count is unknown, and never more than the album holds',()=>{
    expect(phoneAlbumSummary(phoneAlbumState(folder('a',3)))).toEqual({items:'3 items',status:'',complete:false});
    expect(phoneAlbumSummary(phoneAlbumState(folder('a',3,1,{images:1,videos:0,documents:0})))).toEqual({items:'4 items',status:'3 not backed up',complete:false});
    expect(phoneAlbumSummary(phoneAlbumState(folder('a',1,0,{images:9,videos:0,documents:0})))).toEqual({items:'1 item',status:'Backed up',complete:true});
  });
});

describe('phone album covers',()=>{
  test('reads the shared newest-first listing page by page, then looks up only the missing albums',async()=>{
    const calls:DeviceMediaQuery[]=[];
    const pages=[[media('1','camera',9),media('2','camera',8)],[media('3','screens',7)]];
    const covers=await findPhoneAlbumCovers(async query=>{
      calls.push(query);
      if(query.folder)return {items:query.folder==='rare'?[media('9','rare',1)]:[],total:1,nextCursor:null,limitedAccess:false,deviceSessionId:null,origin:null};
      const index=Number(query.cursor||0);
      return {items:pages[index],total:3,nextCursor:index+1<pages.length?String(index+1):null,limitedAccess:false,deviceSessionId:null,origin:null};
    },['camera','screens','rare','gone']);
    expect([...covers.keys()]).toEqual(['camera','screens','rare']);
    expect(covers.get('camera')?.id).toBe('1');
    expect(calls).toEqual([{limit:100,cursor:null,sort:'newest'},{limit:100,cursor:'1',sort:'newest'},{folder:'rare',limit:1,sort:'newest'},{folder:'gone',limit:1,sort:'newest'}]);
  });
  test('stops after the lookup budget so a phone with many folders is not scanned once per folder',async()=>{
    let lookups=0;
    await findPhoneAlbumCovers(async query=>{if(query.folder)lookups++;return {items:[],total:0,nextCursor:null,limitedAccess:false,deviceSessionId:null,origin:null};},Array.from({length:40},(_,i)=>'f'+i),{lookups:5});
    expect(lookups).toBe(5);
  });
});

describe('phone album refreshes',()=>{
  const status=(matching:any)=>({deviceSessionId:'s1',matching});
  test('a match under way or just finished for this phone and account is reused',()=>{
    const now=1_000_000;
    expect(backupMatchFresh(status({state:'running',deviceSessionId:'s1'}),'me',now)).toBe(true);
    expect(backupMatchFresh(status({state:'complete',deviceSessionId:'s1',accountId:'me',completedAt:now-60_000}),'me',now)).toBe(true);
    expect(backupMatchFresh(status({state:'complete',deviceSessionId:'s1',completedAt:now-180_000}),'me',now)).toBe(false);
    expect(backupMatchFresh(status({state:'complete',deviceSessionId:'s1',accountId:'other',completedAt:now}),'me',now)).toBe(false);
    expect(backupMatchFresh(status({state:'running',deviceSessionId:'s2'}),'me',now)).toBe(false);
    expect(backupMatchFresh(status({state:'failed',deviceSessionId:'s1'}),'me',now)).toBe(false);
    expect(backupMatchFresh(status(undefined),'me',now)).toBe(false);
  });
  test('only new albums and albums whose size changed read their cover again',()=>{
    const previous=[folder('camera',3),folder('screens',2)];
    const covers=new Map([['camera',media('c','camera',1)],['screens',media('s','screens',1)]]);
    expect(staleCovers([folder('camera',3),folder('screens',3),folder('new',1)],previous,covers)).toEqual(['screens','new']);
    expect(staleCovers(previous,previous,covers)).toEqual([]);
    expect(staleCovers(previous,previous,new Map())).toEqual(['camera','screens']);
  });
});
