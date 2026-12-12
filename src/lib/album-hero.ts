// The album page hero: the album's cover drawn as the arched header's background
// (docs/UI_UPGRADE_PLAN.md, album hero). The header grows by exactly the room the
// separate cover card took (its gap and its height), so the page keeps its height. A ready highlight
// is the exception: it earns a taller hero (albumFilmHeroExtentCss).

export type AlbumHeroCover={entryId:string;path:string;kind:'image'|'video';focalX:number|null;focalY:number|null;highQuality:boolean};
type CoveredAlbum={cover_entry_id?:string|null;cover_kind?:string|null;cover_focal_x?:number|null;cover_focal_y?:number|null;cover_focal_manual?:boolean};

/** A photo or video cover makes the hero; an empty album, no cover or a document cover keeps the plain header. */
export function albumHeroCover(album:CoveredAlbum|null|undefined,thumbnail:(entryId:string)=>string):AlbumHeroCover|null{
  if(!album?.cover_entry_id||(album.cover_kind!=='image'&&album.cover_kind!=='video'))return null;
  return{entryId:album.cover_entry_id,path:thumbnail(album.cover_entry_id),kind:album.cover_kind,focalX:album.cover_focal_x??null,focalY:album.cover_focal_y??null,highQuality:!!album.cover_focal_manual&&album.cover_kind==='image'};
}

/** The retired cover card: 150px on phones; on wider screens clamp(150px,30vw,260px), 24px below the header. */
export const retiredCoverCard={phone:{gap:0,height:150},wide:{gap:24,min:150,max:260,viewport:.3}} as const;
export const phoneMaxWidth=720;

/** Pixels the hero adds under the header's own content, matching the cover card it replaces. */
export function albumHeroExtent(viewportWidth:number){
  if(viewportWidth<=phoneMaxWidth)return retiredCoverCard.phone.gap+retiredCoverCard.phone.height;
  const {gap,min,max,viewport}=retiredCoverCard.wide;
  return gap+Math.min(max,Math.max(min,viewportWidth*viewport));
}

/** The same extent as CSS, for the header's padding (see `.shell-header.has-backdrop` in shell.css). */
export const albumHeroExtentCss={
  phone:`${retiredCoverCard.phone.gap+retiredCoverCard.phone.height}px`,
  wide:`calc(${retiredCoverCard.wide.gap}px + clamp(${retiredCoverCard.wide.min}px, ${retiredCoverCard.wide.viewport*100}vw, ${retiredCoverCard.wide.max}px))`,
};

/** A playing highlight earns a taller hero: about 60% of a phone screen, and at most 384px on wide
 *  screens. It condenses into the same compact bar. */
export const albumFilmHeroExtentCss={phone:'max(150px, calc(60vh - 96px))',wide:'calc(24px + clamp(240px, min(30vw, 44vh), 360px))'};

/** The count line under the hero title: items, who shared it, and how many people can add. Your own albums say nothing about ownership. */
export function albumCountLine({count,more=false,received=false,sharedBy='',own=true,contributors=0}:{count:number;more?:boolean;received?:boolean;sharedBy?:string|null;own?:boolean;contributors?:number}){
  const parts=[`${count}${more?'＋':''} item${count===1&&!more?'':'s'}`];
  if(received)parts.push(sharedBy?'Shared by '+sharedBy:'Shared with you');else if(!own)parts.push('Shared with you');
  if(contributors>1)parts.push(contributors+' people can add');
  return parts.join(' · ');
}
