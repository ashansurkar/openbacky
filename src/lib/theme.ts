// Colour themes (docs/UI_UPGRADE_PLAN.md, Phase 11). The tokens live in src/daylight.css;
// this module names the themes, stores the choice on the device and applies it to <html>.
// src/app.html applies the stored choice before first paint with the same key and colours.
import {writable} from 'svelte/store';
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
export type AppearanceMode='system'|'light'|'dark';
export const themeStorageKey='openbacky.theme';
export const appearance=writable<AppearanceMode>('system');

export function readTheme():AppearanceMode{
  try{
    const value=localStorage.getItem(themeStorageKey);
    if(value==='light'||value==='coral')return 'light';
    if(value==='dark'||value==='ink')return 'dark';
  }catch{/* Storage may be unavailable. */}
  return 'system';
}

const themeById=(id:ThemeId)=>themes.find(theme=>theme.id===id)!;
const darkQuery='(prefers-color-scheme: dark)';
function applyTheme(mode:AppearanceMode){
  const theme=themeById(mode==='dark'||(mode==='system'&&matchMedia(darkQuery).matches)?'ink':'coral');
  document.documentElement.dataset.theme=theme.id;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',theme.bg);
  refreshSystemBars(theme.shellSurface,theme.pageSurface);
}

const currentTheme=()=>themeById(typeof document!=='undefined'&&document.documentElement.dataset.theme==='ink'?'ink':'coral');
export const shellBarsSurface=()=>currentTheme().shellSurface;
export const pageBarsSurface=()=>currentTheme().pageSurface;

export function chooseTheme(mode:AppearanceMode){
  try{if(mode==='system')localStorage.removeItem(themeStorageKey);else localStorage.setItem(themeStorageKey,mode);}catch{/* The choice still applies in this window. */}
  appearance.set(mode);
}

export function restoreTheme(){
  const query=matchMedia(darkQuery);
  let mode=readTheme();
  appearance.set(mode);
  const unsubscribe=appearance.subscribe(value=>{mode=value;applyTheme(mode);});
  const systemChanged=()=>{if(mode==='system')applyTheme(mode);};
  const storageChanged=(event:StorageEvent)=>{if(event.key===themeStorageKey||event.key===null)appearance.set(readTheme());};
  query.addEventListener('change',systemChanged);
  window.addEventListener('storage',storageChanged);
  return ()=>{unsubscribe();query.removeEventListener('change',systemChanged);window.removeEventListener('storage',storageChanged);};
}
