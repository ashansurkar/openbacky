const prefixes=['text/','application/vnd.openxmlformats-officedocument.','application/vnd.oasis.opendocument.','application/vnd.ms-word.','application/vnd.ms-excel.','application/vnd.ms-powerpoint.'];
const types=['application/pdf','application/rtf','application/msword','application/vnd.ms-excel','application/vnd.ms-powerpoint','application/json','application/xml','application/vnd.apple.pages','application/vnd.apple.numbers','application/vnd.apple.keynote'];
const extensions=['pdf','txt','md','markdown','csv','tsv','rtf','doc','docx','docm','dot','dotx','dotm','xls','xlsx','xlsm','xlsb','xlt','xltx','xltm','ppt','pptx','pptm','pot','potx','potm','pps','ppsx','ppsm','odt','ods','odp','odg','ott','ots','otp','pages','numbers','key','json','xml'];
const extensionPattern=new RegExp('\\.('+extensions.join('|')+')$','i');

export function isDocumentFile(entry:{kind:string;name:string;mime?:string|null}){
  if(entry.kind!=='file')return false;
  const mime=(entry.mime||'').split(';')[0].trim().toLowerCase();
  return prefixes.some(prefix=>mime.startsWith(prefix))||types.includes(mime)||(!mime||mime==='application/octet-stream')&&extensionPattern.test(entry.name);
}

// SQLite and D1 use the same bounded classification before keyset pagination.
const mimeSQL="lower(trim(substr(COALESCE(mime,''),1,instr(COALESCE(mime,'')||';',';')-1)))";
export const documentFilesSQL="kind='file' AND ("+[
  ...prefixes.map(prefix=>mimeSQL+" LIKE '"+prefix+"%'"),
  mimeSQL+" IN ("+types.map(type=>"'"+type+"'").join(',')+")",
  "("+mimeSQL+" IN ('','application/octet-stream') AND ("+extensions.map(extension=>"lower(name) GLOB '*."+extension+"'").join(' OR ')+"))"
].join(' OR ')+")";
