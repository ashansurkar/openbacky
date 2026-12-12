/** File types the preview pipeline accepts, shared by both runtimes. Derived from Immich's supported-format list, limited to what the bundled decoders can read. */
export const RAW_TYPES:Record<string,string>={
  '3fr':'image/x-hasselblad-3fr',ari:'image/x-arriflex-ari',arw:'image/x-sony-arw',cap:'image/x-phaseone-cap',cin:'image/x-phantom-cin',cr2:'image/x-canon-cr2',cr3:'image/x-canon-cr3',crw:'image/x-canon-crw',
  dcr:'image/x-kodak-dcr',dng:'image/x-adobe-dng',erf:'image/x-epson-erf',fff:'image/x-hasselblad-fff',iiq:'image/x-phaseone-iiq',k25:'image/x-kodak-k25',kdc:'image/x-kodak-kdc',mrw:'image/x-minolta-mrw',
  nef:'image/x-nikon-nef',nrw:'image/x-nikon-nrw',orf:'image/x-olympus-orf',ori:'image/x-olympus-ori',pef:'image/x-pentax-pef',raf:'image/x-fuji-raf',raw:'image/x-panasonic-raw',rw2:'image/x-panasonic-rw2',
  rwl:'image/x-leica-rwl',sr2:'image/x-sony-sr2',srf:'image/x-sony-srf',srw:'image/x-samsung-srw',x3f:'image/x-sigma-x3f'
};
export const IMAGE_TYPES:Record<string,string>={jpg:'image/jpeg',jpeg:'image/jpeg',jpe:'image/jpeg',jfif:'image/jpeg',mpo:'image/jpeg',insp:'image/jpeg',png:'image/png',webp:'image/webp',avif:'image/avif',heic:'image/heic',heif:'image/heif',hif:'image/heif',gif:'image/gif',tif:'image/tiff',tiff:'image/tiff',...RAW_TYPES};
// `.ts` is left out on purpose: it is far more often TypeScript than MPEG transport stream.
export const VIDEO_TYPES:Record<string,string>={mp4:'video/mp4',m4v:'video/x-m4v',insv:'video/mp4',webm:'video/webm',mov:'video/quicktime',mkv:'video/x-matroska',avi:'video/x-msvideo',mpeg:'video/mpeg',mpg:'video/mpeg',mpe:'video/mpeg',vob:'video/mpeg',ogv:'video/ogg','3gp':'video/3gpp','3gpp':'video/3gpp',flv:'video/x-flv',wmv:'video/x-ms-wmv',m2ts:'video/mp2t',mts:'video/mp2t',m2t:'video/mp2t'};
const RAW_MIMES=new Set(Object.values(RAW_TYPES).concat(Object.keys(RAW_TYPES).map(extension=>'image/'+extension),['image/x-raw','image/x-dcraw']));
const extensionOf=(name:string)=>/\.([A-Za-z0-9]{1,5})$/.exec(name)?.[1].toLowerCase()||'';
const GENERIC=new Set(['','application/octet-stream','binary/octet-stream']);

export const isRawName=(name:string)=>Object.hasOwn(RAW_TYPES,extensionOf(name));
export const mimeEssence=(mime:unknown)=>String(mime||'').split(';',1)[0].trim().toLowerCase();
export const isRawMime=(mime:string)=>RAW_MIMES.has(mimeEssence(mime));
export const mimeForName=(name:string)=>{const extension=extensionOf(name);return IMAGE_TYPES[extension]||VIDEO_TYPES[extension]||null;};
/** Browsers report no type for RAW and some video files, so a missing or generic type is replaced by the one the extension implies. */
export function resolveMediaMime(name:string,mime:unknown){
  const supplied=String(mime||'').slice(0,200),type=mimeEssence(supplied),separator=supplied.indexOf(';');
  const parameters=separator<0?'':supplied.slice(separator);
  const inferred=GENERIC.has(type)||type==='image/tiff'&&isRawName(name)?mimeForName(name):null;
  return ((inferred||type||'application/octet-stream')+parameters).slice(0,200);
}
/** A camera RAW file, including legacy entries stored without a useful type. */
export const isRawEntry=(entry:{name?:string|null;mime?:string|null})=>isRawMime(resolveMediaMime(entry.name||'',entry.mime));
/** Photos the editor saves in place: JPEG and PNG. */
export function supportsPhotoEdit(mime:unknown){return /^image\/(jpeg|jpg|png)$/i.test(String(mime||''));}
/** Photos the editor opens and saves as a copy: JPEG, PNG and camera RAW (edited from a picture made from it, see rawEditSource). */
export const supportsPhotoCopy=(entry:{name?:string|null;mime?:string|null})=>supportsPhotoEdit(entry.mime)||isRawEntry(entry);
/** SQL `lower(name) GLOB` list for the media tabs, built from the same tables. */
const globs=(extensions:string[])=>extensions.map(extension=>`lower(name) GLOB '*.${extension}'`).join(' OR ');
// Legacy RAW entries may have no useful MIME. An explicit unrelated type takes precedence.
const rawFallbackTypes=[...GENERIC,'image/tiff'].map(type=>`'${type}'`).join(',');
const storedType="lower(trim(substr(coalesce(mime,''),1,instr(coalesce(mime,'')||';',';')-1)))";
export const imageNameSQL=globs(Object.keys(IMAGE_TYPES).filter(extension=>!Object.hasOwn(RAW_TYPES,extension)))+
  ` OR (${storedType} IN (${rawFallbackTypes}) AND (${globs(Object.keys(RAW_TYPES))}))`;
export const videoNameSQL=globs(Object.keys(VIDEO_TYPES));
