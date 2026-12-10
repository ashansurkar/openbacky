export interface EventItem {id:string;name:string;mime:string;size:number;position:number}
export interface EventAlbum {title:string;edition:string;items:EventItem[];received:number|null}

export const eventMediaName=(name:string)=>/\.(jpe?g|png|gif|webp|avif|heic|heif|tiff?|bmp|dng|mp4|mov|m4v|webm|mkv|avi|3gp)$/i.test(name);
export function eventFilename(item:EventItem){
  const clean=Array.from(item.name.normalize('NFC').replace(/[\\/:*?"<>|#%\u0000-\u001f\u007f]/g,'_')).slice(-100).join('').replace(/[. ]+$/,'');
  let suffix=clean;
  while(new TextEncoder().encode(suffix).byteLength>195)suffix=Array.from(suffix).slice(1).join('');
  return String(item.position).padStart(4,'0')+'-'+suffix;
}
const escapeHtml=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export function eventGallery(album:EventAlbum){
  const figures=album.items.map(item=>{
    const file='Originals/'+encodeURIComponent(eventFilename(item)),name=escapeHtml(item.name);
    const media=item.mime.startsWith('video/')?'<video controls preload="none" src="'+file+'"></video>':'<img loading="lazy" src="'+file+'" alt="'+name+'">';
    return '<figure>'+media+'<figcaption><a download href="'+file+'">'+name+'</a></figcaption></figure>';
  }).join('\n');
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src file: \'self\'; media-src file: \'self\'; style-src \'unsafe-inline\'; base-uri \'none\'"><title>'+escapeHtml(album.title)+'</title><style>body{font:1rem system-ui;color:#222;background:#faf8f4;max-width:78rem;margin:auto;padding:2rem}h1{font:clamp(2rem,6vw,4rem) Georgia,serif}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr));gap:1.5rem}figure{margin:0}img,video{width:100%;height:16rem;object-fit:contain;background:#eee}a{color:inherit;overflow-wrap:anywhere}</style><h1>'+escapeHtml(album.title)+'</h1><p>'+album.items.length+' originals</p><main>'+figures+'</main></html>';
}
