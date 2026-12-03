// The selection share sheet (plan "Sharing model"): which ways to share a selection
// are offered, in which order, and which leads. Albums hold photos and videos only.
export type ShareOptionId='new-album'|'add-album'|'just-these'|'link';
export type ShareOption={id:ShareOptionId;available:boolean;reason:string};
export type SelectionShare={kind:'file'}|{kind:'sheet';lead:ShareOptionId;options:ShareOption[];media:number;other:number};

const isMedia=(entry:{preview_kind?:string|null})=>entry.preview_kind==='image'||entry.preview_kind==='video';

/** One file keeps today's file sharing; anything else opens the sheet. Mixed selections lead with Share just these. */
export function selectionShare(items:{preview_kind?:string|null}[],{canAlbum=true}:{canAlbum?:boolean}={}):SelectionShare{
  if(items.length===1)return{kind:'file'};
  const media=items.filter(isMedia).length,other=items.length-media,albums=canAlbum&&media>0&&other===0;
  const reason=!canAlbum?'You can’t add these files to albums.':other?'Albums hold photos and videos only.':'';
  return{kind:'sheet',lead:albums?'new-album':'just-these',media,other,options:[
    {id:'new-album',available:albums,reason},
    {id:'add-album',available:albums,reason},
    {id:'just-these',available:true,reason:''},
    {id:'link',available:true,reason:''},
  ]};
}

/** A default name for a new shared album or collection, such as "12 photos · 27 Nov 2026". */
export function shareTitle(count:number,media:boolean,now=new Date()){
  return `${count} ${media?(count===1?'photo':'photos'):(count===1?'file':'files')} · ${now.toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'})}`;
}
