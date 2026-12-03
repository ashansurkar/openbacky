export type DownloadQuality='fhd'|'original';
export function isPreviewImage(item:any){return(item.preview_kind||item.kind)==='image';}
/** Fetch metadata pages only; original file bytes are never buffered in JS. */
export async function remainingItems(path:string,initial:any[],cursor:string|null){
  const items=[...initial],seen=new Set<string>();
  while(cursor){if(seen.has(cursor))throw Error('The collection changed. Refresh and try again.');seen.add(cursor);const url=new URL(path,location.origin);url.searchParams.set('cursor',cursor);const response=await fetch(url),page=await response.json();if(!response.ok)throw Error(page.error||'The rest of this collection could not be loaded.');items.push(...page.entries);cursor=page.nextCursor;}
  return [...new Map(items.map(item=>[item.id,item])).values()];
}
export async function downloadFiles(items:any[],quality:DownloadQuality,path:(item:any)=>string){
  const files=items.filter(item=>item.type!=='folder'&&item.kind!=='folder'&&(quality==='original'||isPreviewImage(item)));
  if(!files.length)throw Error('There are no image previews to download. Videos are available as Original.');
  for(const item of files){const url=new URL(path(item),location.origin);if(quality==='fhd')url.searchParams.set('quality','preview');const response=await fetch(url,{method:'HEAD'});if(!response.ok||response.status!==200)throw Error(`Could not download ${item.name}. Access may have changed, or its preview may not be ready. Earlier downloads may already have started.`);const link=document.createElement('a');link.href=url.toString();link.download=quality==='fhd'?item.name.replace(/\.[^.]+$/,'')+'-preview.webp':item.name;document.body.append(link);link.click();link.remove();}
}
