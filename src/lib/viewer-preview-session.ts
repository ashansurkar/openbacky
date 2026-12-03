import {previewAccountSignal} from './preview-cache';
import {visiblePreviewGeneration} from './visible-preview';

type ViewedPreview={blob:Blob;uncropped:boolean};
// Only completed previews actually displayed in this open viewer. Revalidation
// still runs on every revisit, just as it does for mounted grid placeholders.
const BUDGET=16*1024*1024,MAX_ITEMS=12;
export type ViewerPreviewSession=ReturnType<typeof createViewerPreviewSession>;
export function createViewerPreviewSession(){
  const generation=visiblePreviewGeneration(),items=new Map<string,ViewedPreview>();
  let bytes=0,closed=false,signal:AbortSignal|undefined;
  function clear(){closed=true;items.clear();bytes=0;signal?.removeEventListener('abort',clear);}
  function active(){
    const current=previewAccountSignal();
    if(closed||generation!==visiblePreviewGeneration()||!current||current.aborted)return false;
    if(!signal){signal=current;signal.addEventListener('abort',clear,{once:true});}
    return signal===current;
  }
  function forget(address:string){const previous=items.get(address);if(previous){bytes-=previous.blob.size;items.delete(address);}}
  return{
    get(address:string){if(!active())return;const item=items.get(address);if(item){items.delete(address);items.set(address,item);}return item;},
    remember(address:string,blob:Blob,uncropped:boolean){
      if(!active()||!/^\/api\/(entries|albums)\/.*\/thumbnail(?:\?|$)/.test(address))return;
      forget(address);if(blob.size>BUDGET)return;
      items.set(address,{blob,uncropped});bytes+=blob.size;
      while(bytes>BUDGET||items.size>MAX_ITEMS)forget(items.keys().next().value!);
    },
    forget,clear
  };
}
