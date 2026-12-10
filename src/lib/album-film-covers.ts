import {api} from './api';
export type FilmCover={id:string;albumId:string;photoCount:number;revision:number};
export const highlightAddress=(id:string)=>'/highlights?album='+encodeURIComponent(id);

// A grid checks its covers together. Poll sooner only while a film is rendering.
export function watchAlbumCovers(ids:string[],update:(films:Map<string,FilmCover>)=>void){
  let stopped=false,reading=false,timer:ReturnType<typeof setTimeout>;
  async function refresh(){
    if(stopped||reading||document.hidden||!ids.length)return;
    clearTimeout(timer);reading=true;
    let preparing=false;
    try{
      const covers=new Map<string,FilmCover>();
      for(let offset=0;offset<ids.length;offset+=40){
        const data=await api('/highlights?covers='+ids.slice(offset,offset+40).map(encodeURIComponent).join(','));
        if(stopped)return;
        for(const film of data.videos)covers.set(film.albumId,film);
        preparing||=data.preparing;
      }
      update(covers);
    }catch{if(!stopped)update(new Map());}
    finally{reading=false;if(!stopped)timer=setTimeout(refresh,preparing?5000:60000);}
  }
  document.addEventListener('visibilitychange',refresh);void refresh();
  return ()=>{stopped=true;clearTimeout(timer);document.removeEventListener('visibilitychange',refresh);};
}

// Highlights play as timed photo stories (HighlightStory). `seconds` is each photo's time on screen.
export type StoryPhoto={id:string;focalX:number|null;focalY:number|null;width:number|null;height:number|null};
export type Story={albumId:string;albumTitle:string;seconds:number;sharedBy?:string;shareId?:string;photos:StoryPhoto[];more?:boolean};
const stories=new Map<string,{at:number;story:Promise<Story>}>();
/** One album's story, shared briefly between the album header and the player. */
export function loadStory(albumId:string):Promise<Story>{
  const cached=stories.get(albumId);
  if(cached&&Date.now()-cached.at<30000)return cached.story;
  const story=api('/albums/'+encodeURIComponent(albumId)+'/highlight') as Promise<Story>;
  stories.set(albumId,{at:Date.now(),story});story.catch(()=>stories.delete(albumId));
  return story;
}
/** A photo's preview address: an account share reads through /received, everyone else through the album. */
export function storyPhoto(story:Story,photo:StoryPhoto,variant:'viewer'|'library'){
  return story.shareId?'/received/'+story.shareId+'/thumbnail?entry='+encodeURIComponent(photo.id)+'&variant='+variant
    :'/albums/'+story.albumId+'/items/'+photo.id+'/thumbnail?variant='+variant;
}
