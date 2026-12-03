import {describe,expect,test} from 'bun:test';
import {cleanupCutoff,cleanupAgeReason} from '../src/lib/device-cleanup';
import type {DeviceMedia} from '../src/lib/native-sync-contract';
const item:DeviceMedia={id:'external:1',revision:'r1',name:'photo.jpg',kind:'image',size:100,addedAt:1,takenAt:new Date(2020,0,1).getTime(),modifiedAt:new Date(2020,0,2).getTime(),folderId:'Camera',folderPath:'Camera',backups:[]};
describe('cleanup calendar policy',()=>{
  test('uses calendar months and clamps month ends including leap years',()=>{
    expect(new Date(cleanupCutoff(1,new Date(2024,2,31,17)))).toEqual(new Date(2024,1,29));
    expect(new Date(cleanupCutoff(1,new Date(2025,2,31,17)))).toEqual(new Date(2025,1,28));
    expect(new Date(cleanupCutoff(24,new Date(2026,9,20,23)))).toEqual(new Date(2024,9,20));
    expect(new Date(cleanupCutoff(30,new Date(2026,9,20)))).toEqual(new Date(2024,3,20));
  });
  test('rejects zero, fractional, nonfinite and out-of-range ages',()=>{
    for(const months of [0,-1,1.2,1201,NaN,Infinity])expect(()=>cleanupCutoff(months)).toThrow();
    expect(()=>cleanupCutoff(1)).not.toThrow();expect(()=>cleanupCutoff(1200)).not.toThrow();
  });
  test('unknown capture dates and edits at the cutoff stay on the phone',()=>{
    const cutoff=new Date(2024,9,20).getTime();
    expect(cleanupAgeReason(item,cutoff)).toBeNull();
    for(const takenAt of [null,undefined,0,-1,NaN])expect(cleanupAgeReason({...item,takenAt},cutoff)).toBe('date');
    expect(cleanupAgeReason({...item,takenAt:cutoff},cutoff)).toBe('recent');
    expect(cleanupAgeReason({...item,modifiedAt:cutoff},cutoff)).toBe('recent');
    expect(cleanupAgeReason({...item,takenAt:cutoff-1,modifiedAt:cutoff-1},cutoff)).toBeNull();
  });
});
