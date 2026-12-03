// Colour themes (docs/UI_UPGRADE_PLAN.md, Phase 11). The tokens live in src/daylight.css;
// this module names the themes, stores the choice on the device and applies it to <html>.
// src/app.html applies the stored choice before first paint with the same key and colours.
import {sharedTransition} from './animation';
import {refreshSystemBars,type SystemBarsSurface} from './system-bars';

export type ThemeId='harbour'|'cobalt'|'coral'|'plum'|'ink';
export type Theme={id:ThemeId;name:string;character:string;shell:string;accent:string;signal:string;bg:string;
  /** The surface the shell header gives the Android status bar: every theme's shell is dark, so its icons are light. */
  shellSurface:SystemBarsSurface;
  /** The page and bottom bar behind the Android navigation bar (and the status bar on pages without a shell header). */
  pageSurface:SystemBarsSurface};

export const themes:readonly Theme[]=[
  {id:'harbour',name:'Harbour teal and apricot',character:'Closest to Backy; the safest default',shell:'#0d5a55',accent:'#0c6660',signal:'#ffb164',bg:'#f2f6f5',shellSurface:'dark',pageSurface:'light'},
  {id:'cobalt',name:'Cobalt and marigold',character:'Calm, trustworthy blue; yellow for things in progress',shell:'#182f8c',accent:'#1f3fb5',signal:'#ffc21a',bg:'#f3f5fa',shellSurface:'dark',pageSurface:'light'},
  {id:'coral',name:'Ink and coral',character:'Most neutral; everyday photos carry the colour',shell:'#1b2230',accent:'#b03824',signal:'#ff8a6a',bg:'#f6f4f1',shellSurface:'dark',pageSurface:'light'},
  {id:'plum',name:'Plum and tangerine',character:'Warmer and playful; feels like a family app',shell:'#4b1e78',accent:'#5a2a93',signal:'#ff7b2e',bg:'#f7f4fa',shellSurface:'dark',pageSurface:'light'},
  {id:'ink',name:'Dark ink and coral',character:'The only dark theme; photos glow against ink',shell:'#161b25',accent:'#ff8566',signal:'#ffb59c',bg:'#0e1016',shellSurface:'dark',pageSurface:'dark'},
];
export const defaultTheme:ThemeId='harbour';
/** Kept on the device only, and kept on sign-out. */
export const themeStorageKey='openbacky.theme';

export const themeById=(id:ThemeId)=>themes.find(theme=>theme.id===id)!;
export const isThemeId=(value:unknown):value is ThemeId=>themes.some(theme=>theme.id===value);

type ThemeStorage=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
const deviceStorage=():ThemeStorage|null=>{try{return typeof localStorage==='undefined'?null:localStorage;}catch{return null;}};

/** The stored theme; blocked storage, nothing stored or an unknown value all mean harbour. */
export function readTheme(storage:ThemeStorage|null=deviceStorage()):ThemeId{
  try{const value=storage?.getItem(themeStorageKey);return isThemeId(value)?value:defaultTheme;}catch{return defaultTheme;}
}
/** Stores the choice; harbour removes the key. Returns false when storage is unavailable. */
export function saveTheme(id:ThemeId,storage:ThemeStorage|null=deviceStorage()){
  try{if(!storage)return false;if(id===defaultTheme)storage.removeItem(themeStorageKey);else storage.setItem(themeStorageKey,id);return true;}catch{return false;}
}

/** Sets `data-theme` (absent for harbour), the browser's theme-color and the Android bar style. */
export function applyTheme(id:ThemeId,root:HTMLElement=document.documentElement){
  if(id===defaultTheme)delete root.dataset.theme;else root.dataset.theme=id;
  root.ownerDocument.querySelector('meta[name="theme-color"]')?.setAttribute('content',themeById(id).bg);
  refreshSystemBars(themeById(id).shellSurface,themeById(id).pageSurface);
}
export const currentTheme=(root:HTMLElement=document.documentElement):ThemeId=>isThemeId(root.dataset.theme)?root.dataset.theme:defaultTheme;
/** The Android status bar surface under the shell header for the theme on screen. */
export const shellBarsSurface=()=>typeof document==='undefined'?'dark':themeById(currentTheme()).shellSurface;
/** The Android bar surface over the page itself (sign-in, public pages, the navigation bar) for the theme on screen. */
export const pageBarsSurface=()=>typeof document==='undefined'?'light':themeById(currentTheme()).pageSurface;

/** Applies a choice at once with a soft crossfade (instant with reduced motion) and stores it. */
export function chooseTheme(id:ThemeId){
  saveTheme(id);
  if(id===currentTheme())return;
  sharedTransition(()=>applyTheme(id),{direction:'none'});
}

/** Startup: the inline script in app.html has usually applied it already; the static preview has no such script. */
export function restoreTheme(){if(typeof document!=='undefined')applyTheme(readTheme());}
