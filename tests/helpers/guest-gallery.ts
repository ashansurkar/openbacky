import {expect} from 'bun:test';
import {readFileSync} from 'node:fs';

type Request=(path:string,method?:string,body?:unknown,cookie?:string,headers?:Record<string,string>)=>Promise<Response>;

// Use the same HTTP contract against a real Bun server and the Worker with local D1/R2 bindings.
export async function exerciseGuestGallery(album:string,call:Request,preparePreview?:(id:string)=>void){
  const manager='/albums/'+album+'/event',base='/events/'+album+'/collect';
  const setup={action:'setup',title:'Family trip',closes:Date.now()+86400000};
  const create=async(options={})=>{
    const res=await call(manager,'POST',{...setup,...options});
    expect(res.status).toBe(200);
    return (await res.json()).event;
  };
  const collections=new Map<string,string>();
  const join=async(key:string)=>{
    const result=await call(base+'/join','POST',{key},'');
    expect(result.status).toBe(200);
    const cookie=result.headers.get('set-cookie')!.split(';')[0];
    collections.set(cookie,(await result.json()).collectionId);
    return cookie;
  };
  const close=async()=>expect((await call(manager,'POST',{action:'close'})).status).toBe(200);
  const photo=readFileSync('static/icon-192.png');
  const reserve=(cookie:string,id:string,galleryId?:string,legacy=false,guestName?:unknown)=>call(base+'/uploads','POST',
    {id,name:'family.png',size:photo.length,mime:'image/png',guestName,galleryId,collectionId:legacy?undefined:collections.get(cookie)},cookie);
  async function upload(cookie:string,galleryId?:string,beforeComplete?:()=>Promise<void>,legacy=false,guestName?:string){
    const id=crypto.randomUUID(),path=base+'/uploads/'+id;
    const start=await reserve(cookie,id,galleryId,legacy,guestName);
    expect(start.status).toBe(201);
    if(guestName){
      const firstName=guestName.trim().split(' ')[0];
      expect(await start.text()).not.toContain(firstName);
      expect((await reserve(cookie,id,galleryId,legacy,'Different name')).ok).toBe(true);
      // Neither a name change nor clearing the name may silently adopt this reservation.
      const resume=async(name:string|null)=>{
        const result=await call(base+'/uploads','POST',{action:'resume',guestName:name},cookie);
        expect(result.status).toBe(200);
        const {uploads}=await result.json();
        expect(JSON.stringify(uploads)).not.toContain(firstName);
        return uploads.map((u:any)=>u.id);
      };
      expect(await resume(guestName.trim().replace(/\s+/g,' '))).toContain(id);
      expect(await resume('Different name')).not.toContain(id);
      expect(await resume(null)).not.toContain(id);
      const anonymous=await (await call(base+'/uploads','GET',undefined,cookie)).json();
      expect(anonymous.uploads.map((u:any)=>u.id)).not.toContain(id);
    }
    expect((await call(path,'PATCH',photo,cookie,{'Upload-Offset':'0','Upload-Checksum':new Bun.CryptoHasher('sha256').update(photo).digest('hex')})).status).toBe(200);
    await beforeComplete?.();
    for(let attempt=0;attempt<2;attempt++)expect((await call(path+'/complete','POST',{},cookie)).status).toBe(200);
    return id;
  }
  expect((await call(manager,'POST',{...setup,allowDownloads:true})).status).toBe(400);
  expect((await call(manager,'POST',{...setup,sharedGallery:'true'})).status).toBe(400);
  const privateLink=await create(),privateGuest=await join(privateLink.collectKey);
  expect(privateLink.gallery).toBeUndefined();
  const uploadId='guest-upload:'+album,files='/shares/'+uploadId+'/files';
  const rows=async(sort='')=>(await (await call('/shares?include=guest-uploads'+sort)).json()).shares.filter((row:any)=>row.album_id===album);
  const [initial]=await rows();
  expect(initial).toMatchObject({id:uploadId,updated:null});
  expect(initial.created).toBeGreaterThan(0);
  expect((await call(manager,'POST',{...setup,createOnly:true})).status).toBe(409);
  await Bun.sleep(3);
  const quick=await (await call('/albums/'+album+'/links','POST',{minutes:60})).json();
  expect((await rows()).map((row:any)=>row.id)).toEqual([quick.id,uploadId]);
  expect((await call(base,'GET',undefined,privateGuest)).status).toBe(200);
  expect((await call(base+'/uploads','POST',{id:crypto.randomUUID(),name:'family.png',size:photo.length,mime:'image/png',collectionId:crypto.randomUUID()},privateGuest)).status).toBe(409);
  // A pre-upgrade browser never displayed the notice. Its contribution stays private.
  const oldPage=await upload(privateGuest,undefined,undefined,true);
  const earlier=await upload(privateGuest,undefined,undefined,false,'  Mia   Chen  ');
  const ownerEntries=async()=>(await (await call('/albums/'+album+'?sort=name')).json()).entries;
  const entries=await ownerEntries(),named=entries.find((item:any)=>item.id===earlier);
  expect(named.uploader).toMatchObject({key:'guest',kind:'guest',name:'Mia Chen',initials:'MC',username:null});
  expect(named.guest_display_name).toBeUndefined();
  expect(entries.find((item:any)=>item.id===oldPage).uploader.name).toBe('Guest uploader');
  expect((await (await call('/albums/'+album+'/uploaders')).json()).uploaders.map((u:any)=>u.name)).toEqual(['Guest uploader']);
  for(const invalid of [true,{},'x'.repeat(61),'Mia\nChen','a\u202eb'])
    expect((await reserve(privateGuest,crypto.randomUUID(),undefined,false,invalid)).status).toBe(400);
  const page=await (await call(files+'?limit=1')).json();
  expect(page.total).toBe(2);
  const more=await (await call(files+'?limit=1&cursor='+encodeURIComponent(page.nextCursor))).json();
  expect([page.files[0].id,more.files[0].id].sort()).toEqual([earlier,oldPage].sort());
  expect((await call(files,'GET',undefined,privateGuest)).ok).toBe(false);
  expect((await rows())[1].updated).toBeNull();
  expect((await call(manager,'POST',{...setup,sharedGallery:true})).status).toBe(409);
  const peer=await join(privateLink.collectKey);
  const read=(path:string)=>call(path,'GET',undefined,peer);
  expect((await (await read(base+'/uploads')).json()).collectionId===privateLink.collectionId).toBe(true);
  const settings=(event:any,sharedGallery:boolean,allowDownloads:boolean,confirmedCount?:number)=>({
    action:'gallery',revision:event.revision,collectionId:event.collectionId,previousGalleryId:event.gallery?.id??null,sharedGallery,allowDownloads,confirmedCount
  });
  const save=async(data:unknown)=>{
    const res=await call(manager,'POST',data);
    expect(res.status).toBe(200);
    const {event}=await res.json();
    expect(event.collectKey===privateLink.collectKey).toBe(true);
    expect(event.closes).toBe(privateLink.closes);
    return event;
  };
  const share=settings(privateLink,true,false,1);
  expect((await call(manager,'POST',share,peer)).ok).toBe(false);
  expect((await call(manager,'POST',{...share,confirmedCount:undefined})).status).toBe(400);
  expect((await call(manager,'POST',{...share,confirmedCount:0})).status).toBe(409);
  expect((await read(base)).status).toBe(200);
  expect((await (await read(base)).json()).gallery).toBeUndefined();
  const shared=await save(share);let previews=base+'/gallery/'+shared.gallery.id;
  expect(shared.uploadCount).toBe(1);
  expect((await rows())[0]).toMatchObject({id:uploadId,created:initial.created,updated:expect.any(Number)});
  expect((await rows('&sort=created')).map((row:any)=>row.id)).toEqual([quick.id,uploadId]);
  expect((await rows('&sort=created&direction=asc'))[0].id).toBe(uploadId);
  // A link's updated order must also apply on the second page of mixed results.
  const firstPage=await (await call('/shares?include=guest-uploads&limit=1')).json();
  expect(firstPage.shares[0].id).toBe(uploadId);
  const after='&cursor='+encodeURIComponent(firstPage.nextCursor);
  const secondPage=await (await call('/shares?include=guest-uploads&limit=1'+after)).json();
  expect(secondPage.shares[0].id).toBe(quick.id);
  expect((await call('/shares?include=guest-uploads&sort=created'+after)).status).toBe(400);
  await Bun.sleep(3);
  expect((await call('/albums/'+album+'/links/'+quick.id+'/replace','POST',{})).ok).toBe(true);
  const [rotated]=await rows();
  expect(rotated.id).toBe(quick.id);
  const change={previousUpdated:rotated.updated,allowDownload:false,minutes:0};
  const target='/albums/'+album+'/links/'+quick.id;
  expect((await call(target,'PATCH',{...change,minutes:13})).status).toBe(400);
  expect((await call(target,'PATCH',change)).status).toBe(200);
  expect((await call(target,'PATCH',change)).status).toBe(409);
  const access=await (await call('/albums/'+album+'/grants')).json();
  expect(access.links.find((row:any)=>row.id===quick.id)).toMatchObject({expires:0,status:'active',allow_download:0});
  expect((await call('/albums/'+album+'/links/'+quick.id,'DELETE')).ok).toBe(true);
  expect((await read(previews+'/'+oldPage+'/thumbnail')).status).toBe(404);
  const privateAgain=await save(settings(shared,false,false));
  expect((await call(manager,'POST',share)).status).toBe(409);
  expect((await (await read(base)).json()).gallery).toBeUndefined();
  const restored=await save(settings(privateAgain,true,false,1));
  expect((await read(previews)).status).toBe(404);
  previews=base+'/gallery/'+restored.gallery.id;
  expect((await call(manager,'POST',share)).status).toBe(409);
  expect(await (await read(previews)).json()).toEqual({items:[{id:earlier,video:false}],next:null});
  expect((await read(previews+'/'+earlier+'/download')).status).toBe(404);
  expect((await read(base+'/uploads/'+earlier)).status).toBe(404);
  const later=await upload(privateGuest,restored.gallery.id,undefined,false,'Zoë 山');
  const updated=await ownerEntries();
  expect(updated.find((item:any)=>item.id===earlier).uploader.name).toBe('Mia Chen');
  expect(updated.find((item:any)=>item.id===later).uploader.name).toBe('Zoë 山');
  expect((await call(manager,'POST',settings(restored,true,true,1))).status).toBe(409);
  const enabled=await save(settings(restored,true,true,2));
  const originals=base+'/gallery/'+enabled.gallery.id;
  expect((await read(previews)).status).toBe(404);
  expect(Buffer.from(await (await read(originals+'/'+earlier+'/download')).arrayBuffer()).equals(photo)).toBe(true);
  const disabled=await save(settings(enabled,true,false));
  expect((await read(originals+'/'+earlier+'/download')).status).toBe(404);
  const restricted=base+'/gallery/'+disabled.gallery.id;
  expect((await read(restricted+'/'+later+'/download')).status).toBe(404);
  // Switching off the gallery does not cancel an upload already in progress.
  const finishing=await upload(privateGuest,disabled.gallery.id,async()=>{
    expect((await (await read(restricted)).json()).items).toHaveLength(2);
    expect((await save(settings(disabled,false,false))).gallery).toBeUndefined();
  });
  const hidden=(await (await call(manager)).json()).event;
  expect(hidden.uploadCount).toBe(3);
  for(const suffix of ['','/'+earlier+'/thumbnail','/'+later+'/download'])expect((await read(restricted+suffix)).status).toBe(404);
  expect((await reserve(peer,crypto.randomUUID(),disabled.gallery.id)).status).toBe(409);
  const last=await upload(privateGuest);
  const reshared=await save(settings(hidden,true,false,4));
  const items=(await (await read(base+'/gallery/'+reshared.gallery.id)).json()).items;
  expect(new Set(items.map((item:any)=>item.id))).toEqual(new Set([earlier,later,finishing,last]));
  expect((await read(previews)).status).toBe(404);
  await close();
  expect((await call(manager,'POST',settings(reshared,false,false))).status).toBe(409);

  const extend={...setup,action:'extend',collectionId:privateLink.collectionId};
  expect((await call(manager,'POST',extend)).status).toBe(409);
  expect((await read(base)).status).toBe(404);
  const link=await create({sharedGallery:true});
  expect((await call(manager,'POST',extend)).status).toBe(409);
  expect(link.gallery.allowDownloads).toBe(false);
  expect(link.uploadCount).toBe(0);
  expect((await call(manager,'POST',{...settings(link,false,false),collectionId:privateLink.collectionId})).status).toBe(409);
  const deadline=setup.closes+5000;
  const duration={...settings(link,true,false),closes:deadline,previousCloses:link.closes};
  const revised=await (await call(manager,'POST',duration)).json();
  expect(revised.event).toMatchObject({gallery:link.gallery,revision:link.revision,closes:deadline});
  expect((await call(manager,'POST',duration)).status).toBe(409);
  const extended=await create({action:'extend',collectionId:link.collectionId,closes:setup.closes+10000});
  expect(extended.gallery).toEqual(link.gallery);
  expect(extended.collectKey===link.collectKey).toBe(true);
  expect((await call(base+'/join','POST',{key:privateLink.collectKey},'')).status).toBe(404);
  const listing=await (await call('/shares?include=guest-uploads')).json();
  expect(listing.shares.find((share:any)=>share.album_id===album)).toMatchObject({shared_gallery:1,allow_download:0});
  expect(JSON.stringify(listing).includes(link.gallery.id)).toBe(false);
  const first=await join(link.collectKey),second=await join(link.collectKey);
  const view=(path:string,cookie=second)=>call(path,'GET',undefined,cookie);
  const gallery=base+'/gallery/'+link.gallery.id;
  const pending=await (await view(base+'/uploads')).json();
  expect(pending.collectionId===link.collectionId).toBe(true);
  expect(pending.collectionId===privateLink.collectionId).toBe(false);
  expect((await view(gallery,privateGuest)).status).toBe(404);
  expect((await view(gallery,'')).status).toBe(404);
  expect((await view(gallery+'/'+earlier+'/thumbnail')).status).toBe(404);
  expect((await reserve(first,crypto.randomUUID())).status).toBe(409);
  expect((await reserve(first,crypto.randomUUID(),link.gallery.id)).status).toBe(201);
  expect(await (await view(gallery)).json()).toEqual({items:[],next:null});
  const id=await upload(first,link.gallery.id);
  expect((await view(base+'/uploads/'+id)).status).toBe(404);
  expect(await (await view(gallery)).json()).toEqual({items:[{id,video:false}],next:null});
  expect((await view(gallery+'/'+id+'/download')).status).toBe(404);
  expect((await view(gallery+'?before=invalid')).status).toBe(400);
  preparePreview?.(id);
  const preview=gallery+'/'+id+'/thumbnail?variant=viewer';
  let image=await view(preview);
  for(let i=0;image.status===202&&i<40;i++){await Bun.sleep(100);image=await view(preview);}
  expect(image.status).toBe(200);
  expect(image.headers.get('content-type')).toBe('image/webp');
  expect(image.headers.get('cache-control')).toContain('no-store');
  expect(Buffer.from(await image.arrayBuffer()).equals(photo)).toBe(false);
  expect((await call(manager,'POST',{...setup,sharedGallery:true,allowDownloads:true})).status).toBe(409);
  const replacement=await create({action:'replace',collectionId:link.collectionId});
  expect(replacement.collectionId===link.collectionId).toBe(false);
  expect(replacement.gallery).toBeUndefined();
  expect((await rows())[0]).toMatchObject({updated:null});
  expect((await call(manager,'POST',{...setup,action:'replace',collectionId:link.collectionId})).status).toBe(409);
  expect((await call(manager,'POST',{action:'close',collectionId:link.collectionId})).status).toBe(409);
  await close();
  expect((await call(files)).status).toBe(404);
  expect((await view(gallery)).status).toBe(404);
  expect((await view(preview)).status).toBe(404);

  const fresh=await create({sharedGallery:true,allowDownloads:true});
  const guest=await join(fresh.collectKey),reader=await join(fresh.collectKey);
  const path=base+'/gallery/'+fresh.gallery.id;
  expect((await view(gallery,reader)).status).toBe(404);
  expect((await view(path,second)).status).toBe(404);
  expect((await reserve(guest,crypto.randomUUID(),link.gallery.id)).status).toBe(409);
  expect((await view(path+'/'+id+'/download',reader)).status).toBe(404);
  expect(await (await view(path,reader)).json()).toEqual({items:[],next:null});
  const final=await upload(guest,fresh.gallery.id,undefined,false,'Mia Chen'),download=path+'/'+final+'/download';
  const original=await view(download,reader);
  expect(original.status).toBe(200);
  expect(original.headers.get('content-disposition')).toContain('attachment');
  expect(Buffer.from(await original.arrayBuffer()).equals(photo)).toBe(true);
  return {path,reader,download,final,close};
}
