import {studioZip} from './lib/studio-zip';
import type {Inventory} from './lib/studio-card';
import {eventZip} from './lib/event-zip';
import { build, files, version } from '$service-worker';
import {inboxPushText} from './lib/notification-copy';
const CACHE = `openbacky-shell-${version}`;
// Cache only public application assets. Never cache API responses, file bytes, or share pages.
const ASSETS = [...build, ...files, '/'];
// The page asks a worker which build it holds before letting it take over without a reload.
self.addEventListener('message',event=>{if(event.data?.type==='ACTIVATE_UPDATE')event.waitUntil(self.skipWaiting());if(event.data?.type==='STUDIO_ZIP_SUPPORTED')event.ports[0]?.postMessage(true);if(event.data?.type==='VERSION')event.ports[0]?.postMessage(version);});
self.addEventListener('install', (event) => { event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS))); });
self.addEventListener('activate', (event) => { event.waitUntil(Promise.all([self.clients.claim(),caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('openbacky-shell-') && key !== CACHE).map(key => caches.delete(key))))])); });
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  // Stream large event archives in the browser. Each original has its own authorised
  // request, so a whole album never consumes one hosted request's subrequest budget.
  if(event.request.method==='GET'&&url.origin===self.location.origin&&!url.searchParams.has('part')&&/^\/api\/albums\/[0-9a-f-]{36}\/studio\/[0-9a-f-]{36}\/archive$/.test(url.pathname)){
    event.respondWith((async()=>{
      const base=url.pathname.slice(0,-'/archive'.length);
      const get=(path:string)=>fetch(path+url.search,{cache:'no-store',signal:event.request.signal});
      const response=await get(base);if(!response.ok)return response;
      const {card,files}:Inventory=await response.json();
      if(!files.length||files.some(f=>!f.received))return new Response('The card transfer is incomplete.',{status:409});
      return studioZip(files,'Card-'+card.id,f=>get(base+'/files/'+f.id));
    })());return;
  }
  if(event.request.method==='GET'&&url.origin===self.location.origin&&/^\/api\/(?:events\/[0-9a-f-]{36}\/album|wedding\/[0-9a-f-]{36}\/family)\/archive$/.test(url.pathname)){
    event.respondWith((async()=>{
      const base=url.pathname.slice(0,-'/archive'.length);
      const manifest=await fetch(base,{cache:'no-store',signal:event.request.signal});
      if(!manifest.ok)return manifest;
      const album=await manifest.json();
      if(!album.edition||album.edition!==url.searchParams.get('edition'))return new Response('This album has changed.',{status:410});
      return eventZip(album,item=>fetch(base+'/files/'+item.id+url.search,{cache:'no-store',signal:event.request.signal}));
    })());return;
  }
  if(event.request.mode==='navigate'&&url.origin===self.location.origin&&!url.pathname.startsWith('/api/')){event.respondWith(fetch(event.request).catch(async()=>{const shell=await caches.match('/');return shell||new Response('You’re offline. Reconnect to open openBacky.',{status:503});}));return;}
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || !ASSETS.includes(url.pathname)) return;
  event.respondWith(caches.open(CACHE).then(async cache => (await cache.match(event.request)) || fetch(event.request)));
});

self.addEventListener('push',event=>{event.waitUntil((async()=>{try{const response=await fetch('/api/auth/status',{cache:'no-store'});if(!response.ok||!(await response.json()).user)return;const inbox=await fetch('/api/notifications?limit=30',{cache:'no-store'});if(!inbox.ok)return;const data=await inbox.json(),item=data.notifications?.find((row:{read:boolean})=>!row.read);if(!data.unread)return;await self.registration.showNotification('openBacky',{body:inboxPushText(item?{kind:item.kind,count:item.count,media:item.media,target:item.target}:undefined),icon:'/icons/brand/whale-128.png',tag:'openbacky-inbox'});}catch{/* The inbox remains authoritative when background access is unavailable. */}})());});
self.addEventListener('notificationclick',event=>{event.notification.close();event.waitUntil(self.clients.openWindow('/inbox'));});
