// Card typefaces. They are self-hosted under /fonts/cards (the app allows fonts from its own origin
// only) with their licences beside them, and load when the card designer opens. Rozha One, Baloo 2 and
// Kalam include Devanagari, so Hindi and Marathi greetings keep the chosen typeface.
export type CardFont='modern'|'elegant'|'playful'|'handwritten'|'script';
export const cardFonts:Record<CardFont,{label:string;family:string;weight:number}>={
  modern:{label:'Modern',family:'Archivo',weight:700},
  elegant:{label:'Elegant',family:'Rozha One',weight:400},
  playful:{label:'Playful',family:'Baloo 2',weight:700},
  handwritten:{label:'Handwritten',family:'Kalam',weight:700},
  script:{label:'Script',family:'Yellowtail',weight:400}
};

const latin='U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD';
const latinExt='U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF';
const devanagari='U+0900-097F, U+1CD0-1CF4, U+1CF7-1CF9, U+200C-200D, U+20A8, U+20B9, U+20F0, U+25CC, U+A830-A839, U+A8E0-A8FF, U+11B00-11B0A';
const faces:[family:string,file:string,weight:string,range:string][]=[
  ['Rozha One','rozha-one-400-latin','400',latin],['Rozha One','rozha-one-400-latin-ext','400',latinExt],['Rozha One','rozha-one-400-devanagari','400',devanagari],
  ['Baloo 2','baloo-2-latin','500 800',latin],['Baloo 2','baloo-2-latin-ext','500 800',latinExt],['Baloo 2','baloo-2-devanagari','500 800',devanagari],
  ['Kalam','kalam-400-latin','400',latin],['Kalam','kalam-400-latin-ext','400',latinExt],['Kalam','kalam-400-devanagari','400',devanagari],
  ['Kalam','kalam-700-latin','700',latin],['Kalam','kalam-700-latin-ext','700',latinExt],['Kalam','kalam-700-devanagari','700',devanagari],
  ['Yellowtail','yellowtail-400-latin','400',latin],['Yellowtail','yellowtail-400-latin-ext','400',latinExt]
];

export const fontCss=(font:CardFont,size:number)=>`${cardFonts[font].weight} ${size}px "${cardFonts[font].family}", sans-serif`;

let loading:Promise<void>|null=null;
/** Loads every card face once. Canvas falls back silently to another font, so drawing waits for this. */
export function loadCardFonts(){
  loading??=Promise.all([
    ...faces.map(async([family,file,weight,unicodeRange])=>{
      const face=new FontFace(family,`url(/fonts/cards/${file}.woff2) format("woff2")`,{weight,unicodeRange,display:'block'});
      document.fonts.add(face);await face.load();
    }),
    // Archivo is the app's own face; make sure its bold is ready for canvas too.
    document.fonts.load(fontCss('modern',48))
  ]).then(()=>{},reason=>{loading=null;throw reason;});
  return loading;
}

/** True when every face the card uses has loaded, checked before a card is exported. */
export function cardFontsReady(fonts:Iterable<CardFont>){
  return [...new Set(fonts)].every(font=>document.fonts.check(fontCss(font,48),'Aa'));
}
