import {test,expect} from 'bun:test';
import {createHash,randomBytes} from 'node:crypto';
import {sha256Fallback,sha256Hex} from '../src/lib/sha256';
import {diagnosticId,randomUuid} from '../src/lib/diagnostic-id';

const node=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
const hex=(bytes:Uint8Array)=>Buffer.from(bytes).toString('hex');

test('the plain-HTTP SHA-256 fallback matches the platform digest at every padding boundary',()=>{
 for(const length of [0,1,3,55,56,57,63,64,65,119,120,127,128,1000,65_537]){
  const bytes=new Uint8Array(randomBytes(length));
  expect(hex(sha256Fallback(bytes))).toBe(node(bytes));
 }
 expect(hex(sha256Fallback(new TextEncoder().encode('abc')))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('the fallback handles a full 8 MiB upload part',()=>{
 const bytes=new Uint8Array(randomBytes(8*1024*1024));
 expect(hex(sha256Fallback(bytes))).toBe(node(bytes));
});

test('sha256Hex accepts blobs, buffers and byte arrays',async()=>{
 const bytes=new Uint8Array(randomBytes(4096)),expected=node(bytes);
 expect(await sha256Hex(bytes)).toBe(expected);
 expect(await sha256Hex(bytes.buffer)).toBe(expected);
 expect(await sha256Hex(new Blob([bytes]))).toBe(expected);
});

test('random UUIDs are version 4 with or without crypto.randomUUID',()=>{
 for(let i=0;i<20;i++)expect(diagnosticId(randomUuid())).toBe(true);
 const original=crypto.randomUUID;
 try{
  Object.defineProperty(crypto,'randomUUID',{value:undefined,configurable:true,writable:true});
  const ids=new Set(Array.from({length:50},()=>randomUuid()));
  expect(ids.size).toBe(50);
  for(const id of ids)expect(diagnosticId(id)).toBe(true);
 }finally{Object.defineProperty(crypto,'randomUUID',{value:original,configurable:true,writable:true});}
 expect(typeof crypto.randomUUID).toBe('function');
});
