import {IMAGE_TYPES,RAW_TYPES,VIDEO_TYPES,isRawName,mimeEssence} from '../../media-container/media-types';
import {documentFilesSQL,isDocumentFile} from './document-files';

export const fileTypeGroups=[
  {id:'photos',scope:'media',label:'Photos',options:[
    ['image','All photos'],['jpeg','JPEG'],['png','PNG'],['heic','HEIC / HEIF'],
    ['webp','WebP'],['gif','GIF'],['avif','AVIF'],['tiff','TIFF'],['raw','RAW photos']
  ]},
  {id:'videos',scope:'media',label:'Videos',options:[
    ['video','All videos'],['mp4','MP4'],['m4v','M4V'],['mov','MOV'],['webm','WebM'],['mkv','MKV'],['avi','AVI'],
    ['mpeg','MPEG / VOB'],['ogv','Ogg video'],['3gp','3GP'],['flv','FLV'],['wmv','WMV'],['mts','MPEG transport stream']
  ]},
  {id:'documents',scope:'documents',label:'Documents',options:[
    ['document','All documents'],['pdf','PDF'],['word','Word'],['spreadsheet','Spreadsheets'],['presentation','Presentations'],['text','Text files']
  ]},
  {id:'other',scope:'all',label:'Other file types',options:[['audio','Audio'],['archive','Archives']]}
] as const;

export type FileTypeFilter=''|typeof fileTypeGroups[number]['options'][number][0];
export type FileTypeScope='all'|'media'|'documents';
const labels=new Map<FileTypeFilter,string>(fileTypeGroups.flatMap<readonly [FileTypeFilter,string]>(group=>group.options));
export const fileTypeLabel=(type:FileTypeFilter)=>labels.get(type)||'All file types';
export const readFileType=(type:string|null|undefined):FileTypeFilter=>labels.has(type as FileTypeFilter)?type as FileTypeFilter:'';
export function supportsFileType(type:FileTypeFilter,scope:FileTypeScope){
  return !type||scope==='all'||fileTypeGroups.some(group=>group.scope===scope&&group.options.some(([id])=>id===type));
}

type FileRule={mimes?:string[];prefixes?:string[];extensions?:string[]};
function mediaRule(types:Record<string,string>,...mimes:string[]):FileRule{
  return {mimes,extensions:Object.keys(types).filter(extension=>mimes.includes(types[extension]))};
}
const rules:Record<Exclude<FileTypeFilter,''|'document'>,FileRule>={
  image:{prefixes:['image/'],extensions:Object.keys(IMAGE_TYPES)},
  video:{prefixes:['video/'],extensions:Object.keys(VIDEO_TYPES)},
  jpeg:mediaRule(IMAGE_TYPES,'image/jpeg'),
  png:mediaRule(IMAGE_TYPES,'image/png'),
  heic:mediaRule(IMAGE_TYPES,'image/heic','image/heif','image/heic-sequence','image/heif-sequence'),
  webp:mediaRule(IMAGE_TYPES,'image/webp'),
  gif:mediaRule(IMAGE_TYPES,'image/gif'),
  avif:mediaRule(IMAGE_TYPES,'image/avif'),
  tiff:mediaRule(IMAGE_TYPES,'image/tiff'),
  raw:{mimes:[...Object.values(RAW_TYPES),...Object.keys(RAW_TYPES).map(extension=>'image/'+extension),'image/x-raw','image/x-dcraw'],extensions:Object.keys(RAW_TYPES)},
  'mp4':mediaRule(VIDEO_TYPES,'video/mp4'),
  'm4v':mediaRule(VIDEO_TYPES,'video/x-m4v'),
  'mov':mediaRule(VIDEO_TYPES,'video/quicktime'),
  'webm':mediaRule(VIDEO_TYPES,'video/webm'),
  'mkv':mediaRule(VIDEO_TYPES,'video/x-matroska'),
  'avi':mediaRule(VIDEO_TYPES,'video/x-msvideo'),
  'mpeg':mediaRule(VIDEO_TYPES,'video/mpeg'),
  'ogv':mediaRule(VIDEO_TYPES,'video/ogg'),
  '3gp':mediaRule(VIDEO_TYPES,'video/3gpp'),
  'flv':mediaRule(VIDEO_TYPES,'video/x-flv'),
  'wmv':mediaRule(VIDEO_TYPES,'video/x-ms-wmv'),
  'mts':mediaRule(VIDEO_TYPES,'video/mp2t'),
  pdf:{mimes:['application/pdf'],extensions:['pdf']},
  word:{mimes:['application/msword'],prefixes:['application/vnd.ms-word.','application/vnd.openxmlformats-officedocument.wordprocessingml.'],extensions:['doc','docx','docm','dot','dotx','dotm']},
  spreadsheet:{mimes:['text/csv','text/tab-separated-values','application/vnd.ms-excel','application/vnd.oasis.opendocument.spreadsheet','application/vnd.apple.numbers'],prefixes:['application/vnd.ms-excel.','application/vnd.openxmlformats-officedocument.spreadsheetml.'],extensions:['csv','tsv','xls','xlsx','xlsm','xlsb','ods','numbers']},
  presentation:{mimes:['application/vnd.ms-powerpoint','application/vnd.oasis.opendocument.presentation','application/vnd.apple.keynote'],prefixes:['application/vnd.ms-powerpoint.','application/vnd.openxmlformats-officedocument.presentationml.'],extensions:['ppt','pptx','pptm','pps','ppsx','odp','key']},
  text:{mimes:['text/plain','text/markdown','application/rtf','text/rtf'],extensions:['txt','md','markdown','rtf']},
  audio:{prefixes:['audio/'],extensions:['mp3','m4a','aac','wav','flac','ogg','opus','aiff','aif']},
  archive:{mimes:['application/zip','application/x-zip-compressed','application/x-7z-compressed','application/vnd.rar','application/x-rar-compressed','application/x-tar','application/gzip','application/x-gzip'],extensions:['zip','7z','rar','tar','gz','tgz']}
};
const generic=['','application/octet-stream','binary/octet-stream'];
const fallbackMimes=(type:FileTypeFilter)=>type==='raw'?[...generic,'image/tiff']:generic;
const mimeSQL="lower(trim(substr(COALESCE(mime,''),1,instr(COALESCE(mime,'')||';',';')-1)))";

export function matchesFileType(entry:{kind:string;name:string;mime?:string|null},type:FileTypeFilter){
  if(!type)return true;
  if(type==='document')return isDocumentFile(entry);
  if(entry.kind!=='file')return false;
  const mime=mimeEssence(entry.mime),rule=rules[type],extension=entry.name.toLowerCase().split('.').pop();
  if(type==='tiff'&&isRawName(entry.name))return false;
  return !!(rule.mimes?.includes(mime)||rule.prefixes?.some(prefix=>mime.startsWith(prefix))||
    fallbackMimes(type).includes(mime)&&entry.name.includes('.')&&rule.extensions?.includes(extension||''));
}

/** All SQL literals come from the fixed rules above. Keep matching before pagination. */
export function fileTypeSQL(type:Exclude<FileTypeFilter,''>){
  if(type==='document')return documentFilesSQL;
  const rule=rules[type],terms=(rule.prefixes||[]).map(prefix=>mimeSQL+" LIKE '"+prefix+"%'");
  const values=(items:string[])=>items.map(item=>"'"+item+"'").join(',');
  if(rule.mimes?.length)terms.push(mimeSQL+' IN ('+values(rule.mimes)+')');
  if(rule.extensions?.length)terms.push(mimeSQL+' IN ('+values(fallbackMimes(type))+') AND ('+rule.extensions.map(extension=>"lower(name) GLOB '*."+extension+"'").join(' OR ')+')');
  const excludeRaw=type==='tiff'?" AND NOT ("+Object.keys(RAW_TYPES).map(extension=>"lower(name) GLOB '*."+extension+"'").join(' OR ')+")":"";
  return "kind='file' AND ("+terms.join(' OR ')+")"+excludeRaw;
}
