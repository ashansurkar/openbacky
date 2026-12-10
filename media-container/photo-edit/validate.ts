import {controls,looks} from './color';
import {requiredVersion,type PhotoRecipe} from './recipe';
import {validQuad} from './perspective';

// Restore levels: whole numbers, black at most 160, white at least 96, and a usable range per channel;
// an optional midtone gamma per channel between 0.4 and 2.5.
function validLevels(levels:unknown){
  const l=levels as {black?:unknown;white?:unknown};
  if(!l||typeof l!=='object'||!Array.isArray(l.black)||!Array.isArray(l.white)||l.black.length!==3||l.white.length!==3)return false;
  const gamma=(l as {gamma?:unknown}).gamma;
  if(gamma!==undefined&&(!Array.isArray(gamma)||gamma.length!==3||!gamma.every(g=>within(g,.4,2.5))))return false;
  return l.black.every((black,i)=>{
    const white=(l.white as unknown[])[i];
    return Number.isInteger(black)&&Number.isInteger(white)&&within(black,0,160)&&within(white,96,255)&&(white as number)-(black as number)>=32;
  });
}

const within=(value:unknown,min:number,max:number)=>typeof value==='number'&&Number.isFinite(value)&&value>=min&&value<=max;

export function validRecipe(r:PhotoRecipe){
  if(!r||![1,2,3,4,5].includes(r.version)||!Number.isInteger(r.turns)||!within(r.turns,0,3))return false;
  if(r.version!==requiredVersion(r)||(r.restore!==undefined&&!validLevels(r.restore))||(r.perspective!==undefined&&!validQuad(r.perspective)))return false;
  const c=r.crop;
  if(!c||![c.x,c.y,c.width,c.height].every(v=>within(v,0,1))||!c.width||!c.height||
    c.x+c.width>1+1e-9||c.y+c.height>1+1e-9)return false;
  if((r.angle!==undefined&&!within(r.angle,-45,45))||![r.flipX,r.flipY].every(v=>v===undefined||typeof v==='boolean'))return false;
  if(r.look!==undefined&&(!r.look||!looks.includes(r.look.name)||!within(r.look.amount,0,100)))return false;
  if(r.sepia!==undefined&&!within(r.sepia,0,100))return false;
  // Each setting within its own slider's range: -100 to 100, or 0 to 100 for Sharpness and Grain.
  return r.adjust===undefined||(r.adjust!==null&&typeof r.adjust==='object'&&!Array.isArray(r.adjust)&&Object.entries(r.adjust).every(([k,v])=>{
    const control=controls.find(c=>c.key===k);
    return !!control&&within(v,control.min,100);
  }));
}
