import {registerBackLayer} from './native-back-navigation';

/**
 * Keeps an open dialog registered as an Android Back layer, so Back closes the dialog before
 * the layer beneath it (the viewer, a sheet, the page). `close` decides what Back does: a
 * dialog that cannot be dismissed (busy saving) keeps its layer and ignores Back, so Back
 * never falls through to the page mid-operation.
 */
export function dialogBackLayer(close:()=>void){
 let release:(()=>void)|undefined;
 return{
  update(open:boolean){if(open&&!release)release=registerBackLayer(()=>close());else if(!open&&release){release();release=undefined;}},
  destroy(){release?.();release=undefined;},
 };
}

/** Focuses the first control of a hand-built dialog and restores focus on close. With `close`, the dialog is also a Back layer. */
export function focusDialog(node:HTMLElement,close?:()=>void){const previous=document.activeElement as HTMLElement;const back=close?dialogBackLayer(close):undefined;back?.update(true);const frame=requestAnimationFrame(()=>{if(!node.contains(document.activeElement))node.querySelector<HTMLElement>('input,button,select')?.focus();});return{destroy(){cancelAnimationFrame(frame);back?.destroy();if(previous?.isConnected)previous.focus();}};}
export function trapFocus(event:KeyboardEvent){if(event.key!=='Tab')return;const nodes=Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),a[href],video'));const first=nodes[0],last=nodes.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}}
