export type AlbumUploader={key:string;kind:'account'|'guest'|'unknown';name:string;username:string|null;initials:string;avatar_version:number;avatar_id?:string};

export function albumUploaderFilters(url:URL){
  const values=url.searchParams.getAll('uploader');
  if(values.length>50||values.some(value=>value!=='guest'&&value!=='unknown'&&!/^account:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)))throw Object.assign(Error('Choose valid uploader filters.'),{status:400});
  return [...new Set(values)].sort();
}

export function uploaderColour(key:string){
  if(key==='guest'||key==='unknown')return '#858b94';
  const palette=['#64857b','#8a7b96','#a08c64','#7d8891'];
  let hash=0;for(const char of key)hash=(Math.imul(hash,31)+char.charCodeAt(0))|0;
  return palette[(hash>>>0)%palette.length];
}
