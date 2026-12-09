import {detailKeys,type Adjustments,type Look} from './color';
import {perspectiveSize,type Quad} from './perspective';
export type Size={width:number;height:number};
export type Aspect='free'|'source'|number;
export const MAX_PHOTO_PIXELS=48_000_000;
export const MAX_PHOTO_EDGE=16384;
export type Crop={x:number;y:number;width:number;height:number};
// Per-channel black and white points (0-255) measured from the photo, and optionally a per-channel
// midtone curve (gamma) that makes the photo's middle tones neutral too; see restoreLevels.
export type Levels={black:[number,number,number];white:[number,number,number];gamma?:[number,number,number]};
// Fractions refer to the levelled composition. Flip axes are relative to the EXIF-upright source.
// The version is the newest renderer feature a recipe needs: 2 for Restore, 3 for a perspective fix,
// 4 for Restore with midtone balance, 5 for the detail panel's settings (Whites, Blacks, Tint, Vibrance,
// Sharpness, Clarity, Vignette and Grain).
// A renderer that predates a feature refuses the recipe instead of silently saving it without it.
export type PhotoRecipe={version:1|2|3|4|5;turns:number;angle?:number;flipX?:boolean;flipY?:boolean;crop:Crop;cropAspect?:Aspect;sepia?:number;look?:Look;adjust?:Adjustments;restore?:Levels;perspective?:Quad};
export const requiredVersion=(r:Pick<PhotoRecipe,'restore'|'perspective'|'adjust'>)=>
  Object.keys(r.adjust??{}).some(key=>detailKeys.has(key))?5:r.restore?.gamma?4:r.perspective?3:r.restore?2:1;
/** The picture every later step works on: the straightened print when there is a perspective fix. */
export const editSource=(source:Size,recipe:PhotoRecipe):Size=>recipe.perspective?perspectiveSize(source,recipe.perspective):source;
export const fullCrop=():Crop=>({x:0,y:0,width:1,height:1});
export const original=():PhotoRecipe=>({version:1,turns:0,crop:fullCrop()});
// Settings left at neutral are dropped, so a recipe needs a newer renderer only for what it really uses.
export function versioned(recipe:PhotoRecipe):PhotoRecipe{
  const {restore,perspective,adjust,...rest}=recipe;
  const used=Object.fromEntries(Object.entries(adjust??{}).filter(([,value])=>value)) as Adjustments;
  const next={...rest,...(Object.keys(used).length?{adjust:used}:{}),...(restore?{restore}:{}),...(perspective?{perspective}:{})} as PhotoRecipe;
  return {...next,version:requiredVersion(next)};
}

export function rotateRight(recipe:PhotoRecipe):PhotoRecipe {
  const {x,y,width,height}=recipe.crop;
  const cropAspect=typeof recipe.cropAspect==='number'?1/recipe.cropAspect:recipe.cropAspect;
  return {...recipe,cropAspect,turns:(recipe.turns+1)%4,crop:{x:Math.max(0,1-y-height),y:x,width:height,height:width}};
}

export function flip(recipe:PhotoRecipe,axis:'horizontal'|'vertical'):PhotoRecipe{
  const horizontal=axis==='horizontal',c=recipe.crop;
  const key=horizontal===(recipe.turns%2===0)?'flipX':'flipY';
  return {...recipe,[key]:!recipe[key],angle:-(recipe.angle??0),crop:horizontal?
    {...c,x:Math.max(0,1-c.x-c.width)}:{...c,y:Math.max(0,1-c.y-c.height)}};
}
