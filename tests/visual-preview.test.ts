import {test,expect} from 'bun:test';
import {createPreviewApi} from '../preview/api';
import {createSeed,id,samplePdf} from '../preview/fixtures';

test('sample listings retain folder, document, favourite and media boundaries',async()=>{
 const preview=createPreviewApi();
 const media=await(await preview.request('/api/library-feed?view=media')).json();expect(media.entries.every((entry:any)=>['image','video'].includes(entry.preview_kind))).toBe(true);
 const documents=await(await preview.request('/api/entries?view=documents')).json();expect(documents.entries.map((entry:any)=>entry.name)).toContain('Trip budget.csv');expect(documents.entries.every((entry:any)=>entry.kind==='file')).toBe(true);
 const folder=await(await preview.request('/api/entries?parent='+id(10))).json();expect(folder.entries).toHaveLength(2);expect(folder.breadcrumbs[0].name).toBe('Family archive');
 const favourites=await(await preview.request('/api/library-feed?view=media&favourite=1')).json();expect(favourites.entries.length).toBeGreaterThan(0);expect(favourites.entries.every((entry:any)=>entry.favourite)).toBe(true);
 expect(media.entries.some((entry:any)=>entry.deleted)).toBe(false);
 const search=await(await preview.request('/api/search?q=budget&type=all')).json();expect(search.results[0].name).toBe('Trip budget.csv');
});
test('sample audience and album candidates answer locally in the shape of the API',async()=>{
 const preview=createPreviewApi(),audience=await(await preview.request('/api/entries/'+id(21)+'/audience')).json();
 expect(Object.keys(audience).sort()).toEqual(['albums','guests','inOtherAlbums','links','people']);expect(audience.albums.map((album:any)=>album.title)).toContain('Family favourites');
 const album=preview.data.albums[1],plain=await(await preview.request('/api/albums/'+album.id+'/candidates')).json(),marked=await(await preview.request('/api/albums/'+album.id+'/candidates?include=in-album')).json();
 expect(plain.entries.some((entry:any)=>album.items.includes(entry.id))).toBe(false);expect(marked.entries.filter((entry:any)=>entry.in_album).length).toBe(album.items.length);
 expect(preview.unhandled).toEqual([]);
});
test('sample changes are local to one preview instance and reset from seed',async()=>{
 const preview=createPreviewApi();const created=await(await preview.request('/api/folders','POST',{name:'Layout experiment'})).json();expect(preview.data.entries.some(entry=>entry.id===created.entry.id)).toBe(true);
 expect(createPreviewApi().data.entries.some(entry=>entry.name==='Layout experiment')).toBe(false);
 await preview.request('/api/entries/'+id(20),'PATCH',{name:'Edited sample.jpg'});expect(preview.data.entries.find(entry=>entry.id===id(20))!.name).toBe('Edited sample.jpg');
 await preview.request('/api/entries/'+id(20),'DELETE');expect(preview.listing(new URLSearchParams({view:'media'})).entries.some(entry=>entry.id===id(20))).toBe(false);
 await preview.request('/api/trash/'+id(20)+'/restore','POST');expect(preview.listing(new URLSearchParams({view:'media'})).entries.some(entry=>entry.id===id(20))).toBe(true);
 await preview.request('/api/entries/'+id(20)+'/favourite','PUT');await preview.request('/api/entries/'+id(20)+'/favourite','DELETE');await preview.request('/api/entries/'+id(20)+'/favourite','DELETE');expect(preview.data.entries.find(entry=>entry.id===id(20))!.favourite).toBe(false);
});
test('unknown operations fail closed and error/empty states preserve sign-in',async()=>{
 expect((await createPreviewApi().request('/api/provider/real-payment','POST',{})).status).toBe(501);
 expect((await createPreviewApi().request('/api/connectors','POST',{})).status).toBe(501);
 expect((await createPreviewApi().request('/api/billing','POST',{})).status).toBe(501);
 expect((await createPreviewApi('error').request('/api/albums')).status).toBe(503);
 expect((await(await createPreviewApi('empty').request('/api/albums')).json()).albums).toEqual([]);
 expect((await(await createPreviewApi('error').request('/api/auth/status')).json()).user.email).toBe('alex@example.test');
 expect(createSeed().members.every(member=>member.email.endsWith('.test'))).toBe(true);
});
test('sample PDF has a cross-reference table and a real document',()=>{const pdf=samplePdf();expect(pdf.startsWith('%PDF-1.4')).toBe(true);expect(pdf).toContain('Weekend packing list');expect(pdf).toContain('xref');expect(pdf.endsWith('%%EOF')).toBe(true);});
test('sample pinned folders and Keep out of Photos stay local to the preview',async()=>{
 const preview=createPreviewApi(),call=async(path:string,method='GET')=>{const response=await preview.request('/api'+path,method);return{status:response.status,value:await response.json()};};
 expect((await call('/pinned-folders')).value).toEqual({folders:[]});
 expect((await call('/pinned-folders/'+id(10),'PUT')).value.folder).toMatchObject({id:id(10),shared:false});
 expect((await call('/pinned-folders')).value.folders.map((folder:any)=>folder.id)).toEqual([id(10)]);
 expect((await call('/pinned-folders/'+id(10),'DELETE')).value).toEqual({pinned:false});
 const inside=preview.data.entries.filter(entry=>entry.parent===id(10)&&['image','video'].includes(entry.preview_kind||'')).map(entry=>entry.id);expect(inside.length).toBeGreaterThan(0);
 expect((await call('/entries/'+id(10)+'/keep-out-of-photos','PUT')).value).toEqual({keepOutOfPhotos:true,inherited:false});
 expect((await call('/library-feed?view=media')).value.entries.some((entry:any)=>inside.includes(entry.id))).toBe(false);
 expect((await call('/entries/'+id(10)+'/keep-out-of-photos','DELETE')).value.keepOutOfPhotos).toBe(false);
 expect((await call('/library-feed?view=media')).value.entries.some((entry:any)=>inside.includes(entry.id))).toBe(true);
 expect(preview.unhandled).toEqual([]);
});
test('sample folder shared with you lists with its owner and never as your own',async()=>{
 const preview=createPreviewApi(),get=async(path:string)=>(await preview.request('/api'+path)).json();
 const own=await get('/entries?view=files');expect(own.entries.some((entry:any)=>entry.name==='Garden plans')).toBe(false);
 expect((await get('/folders')).folders.some((folder:any)=>folder.name==='Garden plans')).toBe(false);
 const shares=(await get('/library-shares')).folders;expect(shares).toHaveLength(1);expect(shares[0]).toMatchObject({entryId:id(12),permission:'CONTRIBUTE'});
 const received=(await get('/recipient-shares?direction=received')).shares.find((share:any)=>share.id===shares[0].id);expect(received.person.display_name).toBe('Jamie Morgan');
 expect((await get('/library-shares?entry='+id(12))).folders[0].path[0].name).toBe('Garden plans');
 expect((await get('/library-shares?entry='+id(10))).folders).toEqual([]);
 const inside=await get('/received/'+shares[0].id+'?entry='+id(12));expect(inside.entries.map((entry:any)=>entry.name).sort()).toEqual(['Raised beds.jpg','Seed order.txt']);
 const pinned=await(await preview.request('/api/pinned-folders/'+id(12),'PUT')).json();expect(pinned.folder).toMatchObject({shared:true,parent:null,owner:{display_name:'Jamie Morgan'},libraryShare:{id:shares[0].id}});
 expect(preview.unhandled).toEqual([]);
});
test('every read the rebuilt screens make has a sample answer (checklist row 100)',async()=>{
 const preview=createPreviewApi(),album=preview.data.albums[0],share=preview.data.received[0];
 const reads=['/auth/status','/storage','/connectors','/batches','/uploads','/push','/library-shares','/pinned-folders','/recipient-shares?direction=received','/library-feed?view=media','/library-feed?view=media&sort=uploaded','/entries?view=documents','/entries?view=files','/entries?parent='+id(10),'/albums','/albums/'+album.id,'/albums/'+album.id+'/candidates?include=in-album','/received/'+share.id,'/entries/'+id(21)+'/audience','/notifications','/trash','/activity','/operations','/search?q=beach&type=all','/admin/analytics'];
 for(const path of reads){const response=await preview.request('/api'+path);expect(response.status,path).toBeLessThan(400);}
 const analytics=await(await preview.request('/api/admin/analytics')).json();expect(analytics.connected).toBe(true);expect(analytics.current.sites).toHaveLength(2);
 const storage=await(await preview.request('/api/admin/storage')).json();expect(storage.summary.users).toBe(storage.users.length);expect(storage.summary.managedOnly+storage.summary.ownOnly+storage.summary.both+storage.summary.none).toBe(storage.summary.users);
 expect(storage.byoByProvider).toEqual([{provider:'b2',connections:2,accounts:2,files:17905,bytes:storage.summary.ownBytes}]);
 // Opt-in media timing diagnostics are accepted and dropped.
 expect((await preview.request('/api/diagnostics/media','POST',{events:[]})).status).toBe(204);
 expect(preview.unhandled).toEqual([]);
});
