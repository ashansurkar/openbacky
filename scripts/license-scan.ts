import {readFileSync,writeFileSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import {androidInventory,checkAssets,checkImages,inputs} from './license-inputs';
import {npmInventory} from './license-npm';

type Component={id:string;license:string;scopes:string[]};
type Review={name:string;action:string;scopes:string[];packages:Record<string,string>};

// Accept whole declarations only. A permissive substring never clears an unknown AND/OR/WITH expression.
const routine=new Set(['MIT','Apache-2.0','ISC','0BSD','BSD-2-Clause','BSD-3-Clause','CC0-1.0','Unlicense',
 'BlueOak-1.0.0','Python-2.0','MIT OR Apache-2.0','(Apache-2.0 AND MIT)','(MPL-2.0 OR Apache-2.0)']);
const apacheNames=new Set(['Apache 2.0','The Apache Software License, Version 2.0','The Apache License, Version 2.0','Apache License, Version 2.0']);

export function evaluate(components:Component[],reviews:Review[]){
 const errors:string[]=[],pending=new Map<string,Review>();
 for(const review of reviews){
  if(!review.name.trim()||!review.action.trim()||!Object.keys(review.packages).length)throw Error('Missing review rationale or packages');
  for(const id of Object.keys(review.packages)){
   if(pending.has(id))throw Error('Duplicate license review for '+id);
   pending.set(id,review);
  }
 }
 const results=components.map(component=>{
  const {id,license,scopes}=component,review=pending.get(id);
  if(review&&review.packages[id]===license&&isDeepStrictEqual(review.scopes,scopes)){
   pending.delete(id);
   return {...component,status:'tracked',review:review.name};
  }
  if(!review&&(routine.has(license)||(scopes[0]==='android/releaseRuntimeClasspath'&&apacheNames.has(license))))
   return {...component,status:'routine'};
  errors.push('Review '+id+' ('+license+') in '+scopes.join(', '));
  return {...component,status:'blocked'};
 });
 for(const id of pending.keys())errors.push('Remove or update stale license review for '+id);
 return {results,errors};
}

export async function scan(args:string[]){
 const flags=['--update-android','--update-assets','--update-npm','--verify-npm','--strict'];
 if(args.some(arg=>!flags.includes(arg)))throw Error('Expected '+flags.join(', '));
 const files=inputs();
 const npm=await npmInventory(files.manifests,args.includes('--update-npm')?'update':args.includes('--verify-npm')?'verify':'offline');
 const android=androidInventory(files.android,args.includes('--update-android'));
 const assets=checkAssets(files.assets,args.includes('--update-assets'));
 checkImages(files.docker);
 const read=(file:string)=>readFileSync(file,'utf8');
 const notices=read('THIRD_PARTY_NOTICES.md').toLowerCase();
 const mit=['package.json','server/package.json'].every(path=>JSON.parse(read(path)).license==='MIT');
 if(!mit||!read('LICENSE').startsWith('MIT License')||!['ffmpeg','poppler','libvips','happy loop','fluent emoji','archivo'].every(item=>notices.includes(item)))
  throw Error('Check project license and third-party notices');
 const reviews:Review[]=JSON.parse(read('licenses/review.json'));
 const {results,errors}=evaluate([...npm,...android],reviews);
 const tracked=results.filter(r=>r.status==='tracked').length;
 if(args.includes('--strict')&&tracked)errors.push(tracked+' tracked components still require review');
 const report={components:results,reviews,assets,dockerfiles:files.docker,errors};
 console.log('License scan: '+npm.length+' npm versions, '+android.length+' Android modules, '+Object.keys(assets).length+' assets and notices, '+files.docker.length+' Dockerfiles.');
 for(const group of reviews)console.warn('REVIEW '+group.name+' ('+Object.keys(group.packages).length+') — '+group.action);
 console.warn('REVIEW Debian, FFmpeg, Poppler and Bun notices and matching source for each distributed image.');
 if(errors.length)console.error(errors.join('\n'));
 return report;
}

if(import.meta.main){
 try{
  const report=await scan(process.argv.slice(2));
  writeFileSync('license-report.json',JSON.stringify(report,null,2)+'\n');
  if(report.errors.length)process.exitCode=1;
  else console.log('No new license issues. See license-report.json and docs/LICENSE_SCAN.md for open reviews.');
 }catch(error){
  const message=error instanceof Error?error.message:String(error);
  writeFileSync('license-report.json',JSON.stringify({incomplete:true,errors:[message]},null,2)+'\n');
  console.error('License scan incomplete:',message);
  process.exitCode=1;
 }
}
