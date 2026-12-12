// Edit in place, shared by both runtimes. The original file never changes: phone backup matching and
// Free up space read its bytes. The recipe, always relative to the original, is the source of truth;
// the full-size edited version is a durable rendition that can be rebuilt from original + recipe.
import {fullCrop,type PhotoRecipe} from './recipe';
import {hasColor} from './color';
import {validRecipe} from './validate';

const fail=(status:number,message:string)=>Object.assign(Error(message),{status});
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

export type InPlaceInput={requestId:string;modified:number;recipe:PhotoRecipe};
export function parseInPlace(data:unknown):InPlaceInput{
  const value=data as Partial<InPlaceInput>|null;
  if(!value||typeof value!=='object'||typeof value.requestId!=='string'||!uuid.test(value.requestId)||!Number.isSafeInteger(value.modified)||!validRecipe(value.recipe as PhotoRecipe))throw fail(400,'Invalid photo edit.');
  return {requestId:value.requestId,modified:value.modified!,recipe:value.recipe as PhotoRecipe};
}

const full=(r:PhotoRecipe)=>{const c=r.crop??fullCrop();return c.x<1e-9&&c.y<1e-9&&c.width>1-1e-9&&c.height>1-1e-9;};
/** True when the framing differs from the original: a crop, a turn, a flip or a straightened horizon. */
export function changesGeometry(recipe:PhotoRecipe|null|undefined){
  return !!recipe&&(!full(recipe)||recipe.turns%4!==0||!!recipe.flipX||!!recipe.flipY||!!recipe.angle||!!recipe.perspective);
}
/** A recipe that changes nothing is the original: saving it reverts the edit. */
export const isOriginal=(recipe:PhotoRecipe)=>!changesGeometry(recipe)&&!hasColor(recipe);

/** The stored recipe as the editor should start from it; null when there is none or it is unreadable. */
export function storedRecipe(text:unknown):PhotoRecipe|null{
  if(typeof text!=='string'||!text)return null;
  try{const recipe=JSON.parse(text);return validRecipe(recipe)?recipe:null;}catch{return null;}
}

/** A fresh file name for each save, so a download in progress keeps reading the version it started. */
export function editFileName(mime:string){
  const random=Array.from(crypto.getRandomValues(new Uint8Array(6)),byte=>byte.toString(16).padStart(2,'0')).join('');
  return `${Date.now().toString(36)}-${random}.${mime==='image/png'?'png':'jpg'}`;
}
export const editFilePattern=/^[0-9a-z]{6,12}-[0-9a-f]{12}\.(?:jpg|png)$/;

/** Downloads serve the edited version unless the original is asked for. */
export const wantsOriginal=(url:URL)=>url.searchParams.get('original')==='1';
/** A cache revision for the edited version, distinct from the original's fingerprint. */
export const editRevision=(entry:{edit_key?:string|null;edit_size?:number|null;edited?:number|null})=>JSON.stringify(['edit',entry.edit_key,entry.edit_size,entry.edited]);
