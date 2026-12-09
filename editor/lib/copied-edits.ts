// Copied edits are the look and the light and colour settings of one photo, kept in this browser so
// another photo can take them. Crop, rotation and flips belong to a photo and are never copied.
// Restore is copied as on or off: its levels are measured again on the photo it is pasted onto.
import type {PhotoRecipe} from '../../media-container/photo-edit/recipe';
import {selectedLook,type Adjustments,type Look} from '../../media-container/photo-edit/color';
import {validRecipe} from '../../media-container/photo-edit/validate';
import {fullCrop,requiredVersion} from '../../media-container/photo-edit/recipe';

export type CopiedEdits={look?:Look;adjust?:Adjustments;restore:boolean};
const key='openbacky:copied-photo-edits';

export function copyEdits(recipe:PhotoRecipe):CopiedEdits|null{
  const look=selectedLook(recipe),adjust=Object.fromEntries(Object.entries(recipe.adjust??{}).filter(([,v])=>v)) as Adjustments;
  const edits:CopiedEdits={...(look.name!=='Original'&&look.amount?{look}:{}),...(Object.keys(adjust).length?{adjust}:{}),restore:!!recipe.restore};
  if(!edits.look&&!edits.adjust&&!edits.restore)return null;
  try{localStorage.setItem(key,JSON.stringify(edits));}catch{}
  return edits;
}

// Stored text is untrusted: it must form a valid recipe before it is offered for pasting.
export function copiedEdits():CopiedEdits|null{
  try{
    const value=JSON.parse(localStorage.getItem(key)??'null');
    if(!value||typeof value!=='object'||typeof value.restore!=='boolean')return null;
    const edits:CopiedEdits={...(value.look?{look:value.look}:{}),...(value.adjust?{adjust:value.adjust}:{}),restore:value.restore};
    const recipe={version:1,turns:0,crop:fullCrop(),look:edits.look,adjust:edits.adjust} as PhotoRecipe;
    return validRecipe({...recipe,version:requiredVersion(recipe)})&&(edits.look||edits.adjust||edits.restore)?edits:null;
  }catch{return null;}
}
