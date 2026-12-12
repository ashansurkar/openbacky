import {createReadStream} from 'node:fs';
import {mkdir,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {Readable} from 'node:stream';
import {albumFilmFile} from './album-film-file';
import {albumFilms,filmResponse} from './album-films';
import {renderAlbumFilm} from '../media-container/album-film';

export function localAlbumFilms(db,data:string,blobs:string,storage){
  const films=albumFilms(db,false),dir=join(data,'album-films');
  let nextCleanup=0,closing=false,active:Promise<void>|null=null;
  const remove=async(_owner:string,key:string)=>rm(albumFilmFile(dir,key),{force:true});
  async function process(){
    if(Date.now()>=nextCleanup){nextCleanup=Date.now()+60000;await films.clean(remove);}
    for(const job of await films.due()){
      if(closing)break;
      await films.run(job.id,async(rows,seconds,owner,key,style)=>{
        const bytes=await renderAlbumFilm(rows,seconds,async i=>{
          const row=rows[i];storage.assertConnector(row.connector_id,row.owner);
          return row.connector_id?new Response(Readable.toWeb((await storage.get(row)).Body) as ReadableStream):new Response(Bun.file(join(blobs,row.id)));
        },style);
        await mkdir(dir,{recursive:true,mode:0o700});await Bun.write(albumFilmFile(dir,key),bytes);return bytes.length;
      },remove);
    }
  }
  function wake(){if(!active&&!closing)active=process().catch(()=>console.warn('Album video maintenance will retry.')).finally(()=>active=null);}
  const timer=setInterval(wake,5000);timer.unref();
  return {wake,playlist:films.playlist,highlight:films.highlight,route:films.route,async close(){closing=true;clearInterval(timer);await active;},
    async play(req,res,key,download,title){
      const path=albumFilmFile(dir,key),file=Bun.file(path);if(!await file.exists())throw Object.assign(Error('Video unavailable.'),{status:404});
      const response=await filmResponse(req.headers.range??null,req.method==='HEAD',download,file.size,async(start,length)=>Readable.toWeb(createReadStream(path,{start,end:start+length-1})) as ReadableStream,title);
      res.writeHead(response.status,Object.fromEntries(response.headers));
      if(!response.body)return res.end();
      const stream=Readable.fromWeb(response.body as any);stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());return stream.pipe(res);
    }};
}
