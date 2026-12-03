// The viewer preview's longest edge (PHOTO_VIEWER in media-container/preview-contract.ts).
const previewEdge=1440;
// Android intercepts this image-only origin. Even a self-hosted page cannot read its pixels.
export const phonePhotoOrigin='https://device-photos.openbacky.invalid';

// Formats a browser shows as they are; anything else (HEIC, RAW, TIFF, animated GIF and so on)
// is converted for the preview, so the original looks different.
const shownAsIs=new Set(['image/jpeg','image/jpg','image/png','image/webp','image/avif']);

export function privateOriginalPath(url:URL){
  return /^\/api\/(?:entries\/[^/]+|albums\/[^/]+\/items\/[^/]+|received\/[^/]+)\/download$/.test(url.pathname)
    &&[...url.searchParams.keys()].every(key=>key==='space'||key==='entry');
}

export function automaticOriginal(mime:string|null|undefined){
  return shownAsIs.has((mime||'').toLowerCase().split(';')[0].trim());
}

export type PhotoConnection={saveData?:boolean;type?:string;effectiveType?:string};
export const automaticOriginalLimit=16*1024*1024;
export function canFetchAutomaticOriginal(size:number,connection?:PhotoConnection,handheld=false){
  return size>0&&size<=automaticOriginalLimit&&!connection?.saveData&&connection?.type!=='cellular'&&
    (!handheld||connection?.type==='wifi'||connection?.type==='ethernet')&&
    !['slow-2g','2g','3g'].includes(connection?.effectiveType||'');
}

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
