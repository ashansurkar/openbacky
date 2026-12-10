import {downloadZip} from 'client-zip';
import type {CardFile} from './studio-card';

export function studioZip(files:CardFile[],name:string,open:(file:CardFile)=>Promise<Response>){
  async function* contents(){
    for(const file of files){
      const response=await open(file);
      if(!response.ok||!response.body)throw Error('The original is unavailable. Reopen the card.');
      yield {name:file.path,size:file.size,input:response.body};
    }
  }
  const zip=downloadZip(contents(),{metadata:files.map(f=>({name:f.path,size:f.size}))});
  zip.headers.set('Content-Disposition','attachment; filename="'+name+'.zip"');
  zip.headers.set('Cache-Control','private, no-store');zip.headers.set('X-Content-Type-Options','nosniff');
  return zip;
}
