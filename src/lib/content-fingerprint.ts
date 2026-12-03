/** SHA-256 of every fixed-size chunk, covering every byte in order. No filename, path or dates. */
export const FINGERPRINT_ALGORITHM='sha256-8m-v1';
export const FINGERPRINT_CHUNK=8*1024*1024;
export const FINGERPRINT_MAX_CHUNKS=4096;
export type ContentFingerprint={algorithm:typeof FINGERPRINT_ALGORITHM;chunkSize:number;size:number;digests:string[]};
export function contentFingerprint(size:number,digests:unknown):ContentFingerprint|null{
  if(!Number.isSafeInteger(size)||size<0||!Array.isArray(digests)||digests.length>FINGERPRINT_MAX_CHUNKS||digests.length!==Math.ceil(size/FINGERPRINT_CHUNK)||!digests.every(value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)))return null;
  return {algorithm:FINGERPRINT_ALGORITHM,chunkSize:FINGERPRINT_CHUNK,size,digests};
}
export function fingerprintFromParts(size:number,parts:{offset:number;size:number;digest:string}[]):ContentFingerprint|null{
  if(parts.some((part,index)=>part.offset!==index*FINGERPRINT_CHUNK||part.size!==Math.min(FINGERPRINT_CHUNK,size-part.offset)))return null;
  return contentFingerprint(size,parts.map(part=>part.digest));
}
