import {Capacitor,registerPlugin,SystemBars,SystemBarsStyle,SystemBarType} from '@capacitor/core';

/** The surface behind the Android bars. Capacitor names styles the same way: `dark` gives light icons. */
export type SystemBarsSurface='dark'|'light';
export type SystemBarsState={status:SystemBarsSurface;navigation:SystemBarsSurface};
type LayerSurface=SystemBarsSurface|'page';
export type SystemBarsRequest={set(surface:LayerSurface):void;release():void};

/**
 * The page sets a base style (light icons over the shell header, dark icons on sign-in and
 * public pages); full-screen layers such as the viewer and search request their own on top.
 * The newest request wins over both bars, and releasing it restores whatever lies beneath.
 */
export function createSystemBarsStack(apply:(state:SystemBarsState)=>void){
  let base:SystemBarsState={status:'light',navigation:'light'},applied='',overShell=false,page:SystemBarsSurface='light';
  const requests:{surface:LayerSurface}[]=[];
  const current=():SystemBarsState=>{
    const top=requests.at(-1);
    if(!top)return base;
    const surface=top.surface==='page'?page:top.surface;
    return {status:surface,navigation:surface};
  };
  const flush=()=>{const next=current(),key=next.status+'/'+next.navigation;if(key!==applied){applied=key;apply(next);}};
  return{
    current,
    /** The navigation bar sits over the page or the bottom bar: light in the light themes, dark in the dark one. */
    setBase(status:SystemBarsSurface,shell=false){base={status,navigation:page};overShell=shell;flush();},
    /** A colour theme changed: a base set over the shell header follows the new shell, the navigation bar follows the new page, and the style is sent again. */
    refreshShell(status:SystemBarsSurface,pageSurface:SystemBarsSurface=page){page=pageSurface;base={status:overShell?status:pageSurface,navigation:page};applied='';flush();},
    request(surface:LayerSurface):SystemBarsRequest{
      const entry={surface};let released=false;
      requests.push(entry);flush();
      return{
        set(next){if(released||entry.surface===next)return;entry.surface=next;flush();},
        release(){if(released)return;released=true;const index=requests.indexOf(entry);if(index>=0)requests.splice(index,1);flush();},
      };
    },
  };
}

const navigationBar=registerPlugin<{setSurface(options:{dark:boolean}):Promise<void>}>('NavigationBar');

const bars=createSystemBarsStack(({status,navigation})=>{
  if(!Capacitor.isNativePlatform())return;
  const style=(surface:SystemBarsSurface)=>surface==='dark'?SystemBarsStyle.Dark:SystemBarsStyle.Light;
  void SystemBars.setStyle({style:style(status),bar:SystemBarType.StatusBar});
  if(Capacitor.isPluginAvailable('NavigationBar'))void navigationBar.setSurface({dark:navigation==='dark'});
  else void SystemBars.setStyle({style:style(navigation),bar:SystemBarType.NavigationBar});
});

export const setSystemBarsBase=bars.setBase;
/** Light icons or dark over the shell header, as the colour theme gives it (theme.ts `shellBarsSurface`). */
export const setSystemBarsOverShell=(surface:SystemBarsSurface)=>bars.setBase(surface,true);
export const refreshSystemBars=bars.refreshShell;
/** Ask for a style while a full-screen layer shows; call `release` when it closes. Does nothing on the web. */
export const requestSystemBars=bars.request;
