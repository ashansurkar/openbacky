import {downloadZip} from 'client-zip';
import {eventFilename,eventGallery,type EventAlbum,type EventItem} from './event-album';

export function eventZip(album:EventAlbum,open:(item:EventItem)=>Promise<Response>){
  const gallery=eventGallery(album);
  const media=album.items.map(item=>({name:'Originals/'+eventFilename(item),size:item.size}));
  async function* files(){
    yield {name:'Album.html',input:gallery};
    for(const [index,item] of album.items.entries()){
      const original=await open(item);
      if(!original.ok||!original.body)throw Error('An original is unavailable. Request a new copy from the organiser.');
      yield {...media[index],input:original.body};
    }
  }
  const archive=downloadZip(files(),{metadata:[{name:'Album.html',input:gallery},...media]});
  archive.headers.set('Content-Disposition','attachment; filename="Event album.zip"');
  archive.headers.set('Cache-Control','private, no-store');
  archive.headers.set('X-Content-Type-Options','nosniff');
  return archive;
}
