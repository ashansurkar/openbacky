// Only bytes already displayed by mounted thumbnails. Never a persistent cache
// or a substitute for the preview endpoint's access check.
let generation=0;
export function visiblePreviewGeneration(){return generation;}
const visible=new Map<symbol,{address:string;blob:Blob}>();
export function visiblePreview(address:string){return [...visible.values()].find(item=>item.address===address)?.blob;}
export function rememberVisiblePreview(owner:symbol,address:string,blob:Blob,epoch=generation){if(epoch!==generation)return;visible.set(owner,{address,blob});}
export function forgetVisiblePreview(owner:symbol){visible.delete(owner);}
export function forgetVisiblePreviewAddress(address:string){for(const [owner,item] of visible)if(item.address===address)visible.delete(owner);}
export function clearVisiblePreviews(){generation++;visible.clear();}
