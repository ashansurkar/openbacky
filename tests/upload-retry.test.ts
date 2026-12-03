import {describe,expect,test} from 'bun:test';
import {fetchUploadChunk,retryableUploadStatus} from '../src/lib/upload-retry';

describe('upload chunk retries',()=>{
  test('retries transient storage responses with bounded backoff',async()=>{const statuses=[502,503,200],delays:number[]=[],attempts:any[]=[];const response=await fetchUploadChunk(async()=>new Response('{}',{status:statuses.shift()}),{delays:[10,20,30],sleep:async ms=>{delays.push(ms);},onRetry:detail=>attempts.push(detail)});expect(response.status).toBe(200);expect(delays).toEqual([10,20]);expect(attempts).toEqual([{attempt:1,delayMs:10,status:502},{attempt:2,delayMs:20,status:503}]);});
  test('retries fetch network failures but not application failures',async()=>{let calls=0;const recovered=await fetchUploadChunk(async()=>{if(!calls++)throw new TypeError('network');return new Response('{}',{status:200});},{delays:[0],sleep:async()=>{}});expect(recovered.status).toBe(200);calls=0;const denied=await fetchUploadChunk(async()=>{calls++;return new Response('{}',{status:403});},{delays:[0],sleep:async()=>{}});expect(denied.status).toBe(403);expect(calls).toBe(1);});
  test('stops after the configured retry budget',async()=>{let calls=0;const response=await fetchUploadChunk(async()=>{calls++;return new Response('{}',{status:504});},{delays:[0,0],sleep:async()=>{}});expect(response.status).toBe(504);expect(calls).toBe(3);});
  test('recognizes only transient gateway and availability responses',()=>{expect([502,503,504].every(retryableUploadStatus)).toBe(true);expect([400,401,409,422,500].some(retryableUploadStatus)).toBe(false);});
});
