import {describe,expect,test} from 'bun:test';
import {importAlbums,importDestination} from '../src/lib/shared-import';
import type {ReceivedShare} from '../src/lib/received';
const locations=[{id:'managed',name:'openBacky storage'},{id:'external',name:'Photo archive'}];
const folders=[{id:'folder',name:'Holidays',parent:null,connector_id:'external'}];
const share=(permission:ReceivedShare['permission'],type:ReceivedShare['type']='album'):ReceivedShare=>({id:permission,name:permission,type,permission,allow_download:true,expires_at:null,size:0,person:{id:'friend',display_name:'Friend',username:null}});
describe('shared import destinations',()=>{
  test('keeps folder connector and parent and rejects a missing location',()=>{
    expect(importDestination('folder','folder',locations,folders,[])).toEqual({connectorId:'external',parentId:'folder'});
    expect(importDestination('folder','root:managed',locations,folders,[])).toEqual({connectorId:null,parentId:null});
    expect(importDestination('folder','root:unknown',locations,folders,[])).toBeNull();
    expect(importDestination('folder','folder',locations.slice(0,1),folders,[])).toBeNull();
  });
  test('offers owned and writable albums but excludes view-only, expired and shared folders',()=>{
    const albums=importAlbums([{id:'own',title:'Family',owner:'me'},{id:'contribute',title:'Trip',permission:'CONTRIBUTE'},{id:'view',title:'Read only',permission:'VIEW'},{id:'archived',title:'Old',owner:'me',archived:true}],
      [share('VIEW'),share('MANAGE'),share('CONTRIBUTE','folder'),{...share('CONTRIBUTE'),expires_at:1}],'me');
    expect(albums.map(item=>item.value)).toEqual(['album:own','album:contribute','share:MANAGE']);
    expect(importDestination('album','album:own',[],[],albums)).toEqual({connectorId:null,parentId:null,albumId:'own'});
    expect(importDestination('album','share:MANAGE',[],[],albums)).toEqual({connectorId:null,parentId:null,albumShareId:'MANAGE'});
    expect(importDestination('album','album:view',[],[],albums)).toBeNull();
  });
});
