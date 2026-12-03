// A visible dialog, sheet or dropdown. One still animating closed can be ignored.
export const openDialogs=(ignoreClosing=false)=>[...document.querySelectorAll<HTMLElement>('[aria-modal="true"],[role="dialog"],[role="alertdialog"],.dropdown-panel')].some(node=>node.getClientRects().length>0&&!(ignoreClosing&&node.dataset.state==='closed'));
