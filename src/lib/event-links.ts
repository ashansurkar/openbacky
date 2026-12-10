type EventView='collect'|'card'|'album';

export function eventLink(origin:string,albumId:string,view:EventView,key:string,legacy=false){
  const query=legacy?'wedding':'event',mode=legacy&&view==='album'?'family':view;
  return origin+'/?'+query+'='+albumId+'&view='+mode+'#'+key;
}

export function eventRoute(search:string){
  const params=new URLSearchParams(search),legacy=!params.has('event')&&params.has('wedding');
  const albumId=params.get(legacy?'wedding':'event')||'',view=params.get('view');
  const mode=legacy&&view==='family'?'album':view;
  if(!/^[0-9a-f-]{36}$/.test(albumId)||(mode!=='album'&&mode!=='collect'&&mode!=='card'))return null;
  // Earlier printed links keep their cookie scope, including after the fragment is cleared.
  const role=mode==='album'?(legacy?'family':'album'):'collect';
  const base=(legacy?'/wedding/':'/events/')+albumId+'/'+role;
  return {albumId,mode:mode as EventView,base,legacy};
}
