// Download names and types that save under the real name everywhere, including Android's download manager.
// Types Android knows but this table leaves out (apps, executables, SVG, XML, and ones Android versions disagree on,
// such as rar) still save as .bin in app builds before the DownloadPolicy fix.
// Android 14 and older read Content-Disposition only when filename="…" is its last parameter, and every Android
// swaps a known extension for the response type's own when the two disagree: IMG_1.jpg sent as
// application/octet-stream is saved as IMG_1.bin. So a plain name travels alone, and the type always matches
// the extension in Android's own table. Active content (HTML, SVG, XML, scripts) stays application/octet-stream.

/** Android's MimeTypeMap type for each extension safe to label; API 34 and 35 agree on every one of these. */
export const downloadTypes:Readonly<Record<string,string>>={
  jpg:'image/jpeg',jpeg:'image/jpeg',jpe:'image/jpeg',png:'image/png',gif:'image/gif',webp:'image/webp',heic:'image/heic',heif:'image/heif',avif:'image/avif',
  bmp:'image/x-ms-bmp',tif:'image/tiff',tiff:'image/tiff',dng:'image/x-adobe-dng',cr2:'image/x-canon-cr2',nef:'image/x-nikon-nef',arw:'image/x-sony-arw',
  orf:'image/x-olympus-orf',rw2:'image/x-panasonic-rw2',raf:'image/x-fuji-raf',srw:'image/x-samsung-srw',pef:'image/x-pentax-pef',
  heics:'image/heic-sequence',psd:'image/x-photoshop',ico:'image/x-icon',
  mp4:'video/mp4',m4v:'video/mp4',mov:'video/quicktime','3gp':'video/3gpp','3g2':'video/3gpp2',mkv:'video/x-matroska',webm:'video/webm',avi:'video/avi',
  wmv:'video/x-ms-wmv',mpg:'video/mpeg',mpeg:'video/mpeg',mts:'video/mp2t',m2ts:'video/mp2t',ts:'video/mp2ts',flv:'video/x-flv',ogv:'video/ogg',
  mp3:'audio/mpeg',m4a:'audio/mpeg',aac:'audio/aac',wav:'audio/x-wav',flac:'audio/flac',ogg:'audio/ogg',opus:'audio/ogg',amr:'audio/amr',
  wma:'audio/x-ms-wma',aif:'audio/x-aiff',aiff:'audio/x-aiff',mka:'audio/x-matroska',
  pdf:'application/pdf',txt:'text/plain',csv:'text/comma-separated-values',tsv:'text/tab-separated-values',md:'text/markdown',rtf:'text/rtf',json:'application/json',
  ics:'text/calendar',vcf:'text/x-vcard',srt:'application/x-subrip',kmz:'application/vnd.google-earth.kmz',odg:'application/vnd.oasis.opendocument.graphics',
  doc:'application/msword',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',xls:'application/vnd.ms-excel',
  xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',ppt:'application/vnd.ms-powerpoint',
  pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',odt:'application/vnd.oasis.opendocument.text',
  ods:'application/vnd.oasis.opendocument.spreadsheet',odp:'application/vnd.oasis.opendocument.presentation',epub:'application/epub+zip',
  zip:'application/zip','7z':'application/x-7z-compressed',tar:'application/x-tar',gz:'application/gzip',
};
// Maps, not object lookups, so a name such as x.constructor never reaches an inherited key.
const types=new Map(Object.entries(downloadTypes));
const preferred=new Map<string,string>();
for(const [extension,type] of types)if(!preferred.has(type))preferred.set(type,extension);
// Stored types that name the same format differently from Android.
const aliases=new Map(Object.entries({'image/jpg':'jpg','image/pjpeg':'jpg','image/bmp':'bmp','video/x-msvideo':'avi','video/x-m4v':'m4v','audio/mp4':'m4a','audio/x-m4a':'m4a','audio/wav':'wav','text/csv':'csv'}));
const extensionOf=(name:string)=>{const dot=name.lastIndexOf('.');return dot>0&&dot<name.length-1?name.slice(dot+1).toLowerCase():'';};
const essence=(mime?:string|null)=>String(mime||'').split(';')[0].trim().toLowerCase();
const extensionFor=(mime?:string|null)=>preferred.get(essence(mime))||aliases.get(essence(mime))||'';
/** A stored photo, video, audio, PDF or plain-text type, for an extension the table does not list (such as .hevc). */
const passive=(mime?:string|null)=>{const type=essence(mime);return /^(image\/(?!svg)|video\/|audio\/)[\w.+-]+$/.test(type)||type==='application/pdf'||type==='text/plain'?type:'';};

/** The name and bare Content-Type to send. An extensionless name gains the extension of its stored type (a dot-file
 *  keeps its name); `rendered` bytes (an edited photo) are in `mime`'s format whatever the name says, so the name
 *  follows them. An extension the table does not list keeps a passive stored type, else generic binary. */
export function downloadFile(name:string,mime?:string|null,rendered=false){
  let saved=name||'download';
  const own=extensionOf(saved),wanted=extensionFor(mime);
  if(wanted&&(rendered&&own?types.get(own)!==types.get(wanted):!own&&!saved.startsWith('.')))saved=(own?saved.slice(0,saved.lastIndexOf('.')):saved.replace(/\.+$/,''))+'.'+wanted;
  const extension=extensionOf(saved);
  return {name:saved,type:types.get(extension)||passive(mime)||'application/octet-stream'};
}

/** A printable-ASCII name goes alone as filename="…", which Android 14 and older can read. Any other name keeps
 *  a readable ASCII fallback beside the exact RFC 5987 filename*; so does a name with %, which Chrome would
 *  percent-decode in a plain filename. */
export function contentDisposition(name:string,disposition:'attachment'|'inline'='attachment'){
  const value=name||'download';
  if(/^[\x20-\x7e]+$/.test(value)&&!/["\\%]/.test(value))return `${disposition}; filename="${value}"`;
  const fallback=value.replace(/[^\x20-\x7e]/g,'_').replace(/["\\]/g,'_');
  return `${disposition}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(value.toWellFormed()).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16))}`;
}
