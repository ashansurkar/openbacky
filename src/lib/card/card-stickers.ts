// Stickers for cards: Microsoft Fluent Emoji (flat style, MIT licence beside the files), bundled under
// /stickers so every device draws the same picture, unlike the phone's own emoji font. Each file is
// a square SVG with a 1024 px intrinsic size, so Safari's rasterising of SVG images stays crisp at the
// 2160 px export. The preview draws stickers that have loaded; saving waits for all of them.
export const stickerLabels={
  'balloon':'Balloon','party-popper':'Party popper','confetti-ball':'Confetti ball','birthday-cake':'Birthday cake','wrapped-gift':'Gift',
  'sparkles':'Sparkles','glowing-star':'Glowing star','star':'Star','ribbon':'Ribbon','crown':'Crown','clinking-glasses':'Clinking glasses',
  'red-heart':'Red heart','two-hearts':'Two hearts','sparkling-heart':'Sparkling heart','heart-with-ribbon':'Heart with ribbon','rose':'Rose',
  'bouquet':'Bouquet','ring':'Ring','love-letter':'Love letter','diya-lamp':'Diya','fireworks':'Fireworks','sparkler':'Sparkler','candle':'Candle',
  'christmas-tree':'Christmas tree','crescent-moon':'Crescent moon','red-paper-lantern':'Lantern','hibiscus':'Hibiscus','blossom':'Blossom',
  'sunflower':'Sunflower','tulip':'Tulip','cherry-blossom':'Cherry blossom','baby-bottle':'Baby bottle','teddy-bear':'Teddy bear',
  'footprints':'Footprints','rainbow':'Rainbow','graduation-cap':'Graduation cap','trophy':'Trophy','1st-place-medal':'Medal','sun':'Sun',
  'four-leaf-clover':'Four-leaf clover','butterfly':'Butterfly','maple-leaf':'Maple leaf','herb':'Herb','musical-notes':'Music','kite':'Kite',
  'lotus':'Lotus','bell':'Bell','gem-stone':'Gem'
} as const;
export type StickerKey=keyof typeof stickerLabels;
export const isStickerKey=(value:unknown):value is StickerKey=>typeof value==='string'&&Object.hasOwn(stickerLabels,value);

export type StickerCategory={id:string;label:string;keys:StickerKey[]};
export const stickerCategories:StickerCategory[]=[
  {id:'celebrate',label:'Celebrate',keys:['balloon','party-popper','confetti-ball','birthday-cake','wrapped-gift','sparkles','glowing-star','star','ribbon','crown','clinking-glasses','fireworks','musical-notes','bell','candle']},
  {id:'love',label:'Love',keys:['red-heart','two-hearts','sparkling-heart','heart-with-ribbon','rose','bouquet','ring','love-letter','tulip','sparkles']},
  {id:'festival',label:'Festival',keys:['diya-lamp','sparkler','fireworks','candle','lotus','hibiscus','red-paper-lantern','crescent-moon','christmas-tree','bell','kite','sparkles','wrapped-gift','star']},
  {id:'baby',label:'Baby',keys:['teddy-bear','baby-bottle','footprints','rainbow','star','balloon','butterfly','wrapped-gift']},
  {id:'achievement',label:'Achievement',keys:['graduation-cap','trophy','1st-place-medal','crown','gem-stone','party-popper','glowing-star','confetti-ball']},
  {id:'nature',label:'Nature',keys:['sun','rainbow','four-leaf-clover','butterfly','sunflower','cherry-blossom','blossom','tulip','maple-leaf','herb','crescent-moon']}
];

// Drawing needs the image synchronously, so decoded stickers are kept here.
export const loadedStickers=new Map<StickerKey,HTMLImageElement>();
const loading=new Map<StickerKey,Promise<HTMLImageElement>>();
export function loadSticker(key:StickerKey){
  let pending=loading.get(key);
  if(!pending){
    pending=(async()=>{const image=new Image();image.src='/stickers/'+key+'.svg';await image.decode();loadedStickers.set(key,image);return image;})();
    pending.catch(()=>loading.delete(key));
    loading.set(key,pending);
  }
  return pending;
}
/** Loads every sticker a card uses; saving refuses rather than leave one out. */
export async function loadStickers(keys:Iterable<StickerKey>){
  await Promise.all([...new Set(keys)].map(loadSticker));
}
