// The viewer preview's longest edge (PHOTO_VIEWER in media-container/preview-contract.ts).
const previewEdge=1440;

// Formats a browser shows as they are; anything else (HEIC, RAW, TIFF, animated GIF and so on)
// is converted for the preview, so the original looks different.
const shownAsIs=new Set(['image/jpeg','image/jpg','image/png','image/webp','image/avif']);

/** Whether the viewer's original differs from its preview: larger than the preview, a format the
 *  preview converts, or unknown dimensions (which may be either). */
export function originalDiffers({mime,width,height}:{mime?:string|null;width?:number|null;height?:number|null}){
  const type=(mime||'').toLowerCase().split(';')[0].trim();
  if(!type.startsWith('image/')||!shownAsIs.has(type))return true;
  const w=Number(width),h=Number(height);
  if(!(w>0)||!(h>0))return true;
  return w>previewEdge||h>previewEdge;
}

/** The viewer's quick Original toggle: photos only, where downloading the original is allowed and it differs. */
export function showOriginalToggle({kind,allowDownload,...media}:{kind:string;allowDownload:boolean;mime?:string|null;width?:number|null;height?:number|null}){
  return kind==='image'&&allowDownload&&originalDiffers(media);
}
