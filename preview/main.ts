import {mount,unmount} from 'svelte';
import {installPreview} from './browser';
installPreview();
const {restoreTheme}=await import('../src/lib/theme');
restoreTheme();
// Install transports and the optional phone bridge before evaluating the app.
const {default:App}=await import('virtual:preview-app');
const target=document.getElementById('app')!;
let app=mount(App,{target}),revision=0;
// App buttons update history themselves. A raw hash navigation (including a
// different public/guest root) remounts the screen while keeping sample data.
window.addEventListener('hashchange',async()=>{const current=++revision;await unmount(app);if(current===revision)app=mount(App,{target});});
