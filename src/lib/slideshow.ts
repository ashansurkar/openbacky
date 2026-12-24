import {writable} from 'svelte/store';

export const photoDurations=[1,2,3,5,8,10,15,30,60];
const storageKey='openbacky.slideshow.photoSeconds';

function readSeconds(){
  try{
    const seconds=Number(localStorage.getItem(storageKey));
    if(photoDurations.includes(seconds))return seconds;
  }catch{/* Storage may be unavailable. */}
  return 3;
}

export const slideshowSeconds=writable(readSeconds());

export function choosePhotoDuration(seconds:number){
  if(!photoDurations.includes(seconds))return;
  try{localStorage.setItem(storageKey,String(seconds));}catch{/* Keep the choice for this window. */}
  slideshowSeconds.set(seconds);
}
