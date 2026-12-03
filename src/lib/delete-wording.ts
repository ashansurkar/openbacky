// What the delete sheet says about albums. It names the person's own albums (from
// /entries/<id>/audience) and never names, counts or describes an album someone
// else owns: that is reported only as a yes, as server/deletion-impact.ts does.
export type AlbumMention={id:string;title:string};

export function albumNames(albums:AlbumMention[],shown=3){
  const unique=[...new Map(albums.map(album=>[album.id,album])).values()],names=unique.slice(0,shown).map(album=>'“'+album.title+'”'),more=unique.length-names.length;
  if(more)return names.join(', ')+' and '+more+' more';
  return names.length>1?names.slice(0,-1).join(', ')+' and '+names.at(-1):names[0]||'';
}

export function deleteAlbumWording({albums,inOtherAlbums,folders=false,count=1}:{albums:AlbumMention[];inOtherAlbums:boolean;folders?:boolean;count?:number}){
  const lines:string[]=[],one=count===1,unique=new Set(albums.map(album=>album.id)).size;
  if(unique)lines.push(`${one?'It':'They'} will leave ${unique===1?'your album':'your albums'} ${albumNames(albums)}.`);
  if(folders)lines.push('Photos inside will also leave any of your albums they are in.');
  if(inOtherAlbums)lines.push(`${one?'It is':'Some are'} also in an album someone else owns, and will leave it.`);
  return lines;
}
