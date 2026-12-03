import {test,expect} from 'bun:test';
import {scanDuplicates,fingerprintKey,duplicatePath} from '../src/lib/storage-duplicates';
import {contentFingerprint,FINGERPRINT_CHUNK} from '../src/lib/content-fingerprint';
import type {Entry} from '../src/lib/api';
const entry=(id:string,size=5,extra:Partial<Entry>={}):Entry=>({id,owner:'me',parent:null,name:id+'.jpg',kind:'file',size,mime:'image/jpeg',created:1,modified:1,connector_id:null,...extra});
const fingerprint=(size=5,digest='a')=>contentFingerprint(size,Array.from({length:Math.ceil(size/FINGERPRINT_CHUNK)},()=>digest.repeat(64)))!;
test('renamed copies across folders and storage match exact bytes; unique sizes avoid original reads',async()=>{
 const files=[entry('first'),entry('renamed',5,{parent:'holiday',connector_id:'drive'}),entry('edited'),entry('unique',9)];let reads:string[]=[];
 const request=async(path:string)=>{if(path.startsWith('/entries?'))return{entries:files,nextCursor:null};reads.push(path);return fingerprint(5,path.includes('edited')?'b':'a');};
 const scan=await scanDuplicates('me','all',new AbortController().signal,()=>{},request);
 expect(scan.groups.map(group=>group.entries.map(item=>item.id))).toEqual([['first','renamed']]);expect(scan.groups[0].potentialBytes).toBe(5);expect(reads).toHaveLength(3);expect(scan.files).toBe(4);
});
test('owner, location, shared entries, folders, and repeated IDs cannot inflate duplicate savings',async()=>{
 const first=entry('first');const files=[first,first,entry('second'),entry('external',5,{connector_id:'drive'}),entry('other-owner',5,{owner:'other'}),entry('folder',5,{kind:'folder'}),entry('shared',5,{libraryShare:{} as any})];
 const read:string[]=[];const scan=await scanDuplicates('me','managed',new AbortController().signal,()=>{},async path=>{if(path.startsWith('/entries?'))return{entries:files};read.push(path);return fingerprint();});
 expect(scan.files).toBe(2);expect(scan.groups[0].entries).toHaveLength(2);expect(scan.groups[0].potentialBytes).toBe(5);expect(read).toHaveLength(2);
});
test('pages are exhausted before comparing and repeating cursors reject incomplete listings',async()=>{
 let calls=0;const request=async(path:string)=>path.startsWith('/entries?')?++calls===1?{entries:[entry('a')],nextCursor:'next'}:{entries:[entry('b')]}:fingerprint();
 expect((await scanDuplicates('me','all',new AbortController().signal,()=>{},request)).groups).toHaveLength(1);expect(calls).toBe(2);
 await expect(scanDuplicates('me','all',new AbortController().signal,()=>{},async()=>({entries:[],nextCursor:'repeat'}))).rejects.toThrow('listing changed');
});
test('failed, changed-size, unsupported and damaged fingerprints remain unconfirmed',async()=>{
 const files=['valid','missing','changed','invalid','old-algorithm'].map(id=>entry(id));
 const scan=await scanDuplicates('me','all',new AbortController().signal,()=>{},async path=>{if(path.startsWith('/entries?'))return {entries:files};if(path.includes('missing'))throw Error('Unavailable');if(path.includes('changed'))return fingerprint(6);if(path.includes('invalid'))return {...fingerprint(),digests:['forged']};if(path.includes('old-algorithm'))return {...fingerprint(),algorithm:'other'};return fingerprint();});
 expect(scan.groups).toEqual([]);expect(scan.unavailable).toBe(4);expect(scan.compared).toBe(5);
});
test('cancel rejects without offering partial results and fingerprint work is bounded to two requests',async()=>{
 const controller=new AbortController();let active=0,peak=0;
 const request=async(path:string)=>{if(path.startsWith('/entries?'))return {entries:Array.from({length:8},(_,i)=>entry(String(i)))};active++;peak=Math.max(active,peak);await new Promise(resolve=>setTimeout(resolve,1));active--;return fingerprint();};
 await scanDuplicates('me','all',controller.signal,()=>{},request);expect(peak).toBe(2);
 await expect(scanDuplicates('me','all',controller.signal,progress=>{if(progress.phase==='comparing')controller.abort();},request)).rejects.toThrow();
});
test('empty files match; the whole ordered digest manifest matters',()=>{
 expect(fingerprintKey(fingerprint(0),0)).toBeTruthy();
 const value=contentFingerprint(FINGERPRINT_CHUNK+1,['a'.repeat(64),'b'.repeat(64)])!;
 expect(fingerprintKey(value,value.size)).not.toBe(fingerprintKey({...value,digests:[...value.digests].reverse()},value.size));
 expect(()=>fingerprintKey({...value,chunkSize:1},value.size)).toThrow();
});
test('paths describe storage roots, nested folders, missing parents and cycles',()=>{
 const folders=[{id:'one',name:'Camera',parent:null},{id:'two',name:'Holiday',parent:'one'}];
 expect(duplicatePath({parent:'two'},folders)).toBe('/Camera/Holiday');expect(duplicatePath({parent:null},folders)).toBe('Storage root');expect(duplicatePath({parent:'missing'},folders)).toBe('Folder path unavailable');expect(duplicatePath({parent:'cycle'},[{id:'cycle',parent:'cycle',name:'loop'}])).toBe('Folder path unavailable');
});
