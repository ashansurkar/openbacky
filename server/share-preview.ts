// Link previews for shared links (/s/<token>). Chat apps such as WhatsApp read Open Graph tags from the
// first HTML response and never run the app, so each runtime adds them to the app shell it serves.
// Each runtime decides what a link may reveal (its own share lookup); this file only formats it.

/** What an open, password-free link already shows anyone who holds it. Null means: say nothing specific. */
export type SharePreviewFacts = {kind:'album'|'folder'|'file';name:string;allowDownload:boolean;coverId:string|null;sharedBy?:string|null};

export const SHARE_PAGE_PATH=/^\/s\/([A-Za-z0-9_-]{43})\/?$/;
const BRAND_CARD='/icons/brand/social-card-1200x630.png';
const GENERIC='openBacky';

// Control, format and bidirectional-override characters could reorder or hide text in a chat bubble.
const clean=(value:unknown,max:number)=>[...String(value??'').replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g,' ').replace(/\s+/g,' ').trim()].slice(0,max).join('').trim();
const attribute=(value:string)=>value.replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/'/g,'&#39;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

// An album reads as its title. A file or folder name is often a camera or export name, so those read as
// who shared them. Previews carry no description: the chat app already names the site.
function title(facts:SharePreviewFacts){
  if(facts.kind==='album')return clean(facts.name,120)||GENERIC;
  const person=clean(facts.sharedBy,80);
  return person?'Shared by '+person:GENERIC;
}

function tags(title:string,cover:string|null,base:string|null){
  const image=cover||(base?base+BRAND_CARD:null);
  const list:[string,string,string][]=[
    ['property','og:site_name','openBacky'],['property','og:type','website'],['property','og:title',title],
    ['name','twitter:card',cover?'summary':'summary_large_image'],
  ];
  if(image)list.push(['property','og:image',image]);
  if(image&&!cover)list.push(['property','og:image:width','1200'],['property','og:image:height','630']);
  return list.map(([key,name,content])=>`<meta ${key}="${name}" content="${attribute(content)}"/>`).join('');
}

/**
 * Open Graph tags for one shared link. `origin` is the configured public address; without it no image is
 * offered, because an image address must be absolute and a request's Host can be a proxy-internal name.
 */
export function sharePreviewTags(facts:SharePreviewFacts|null,origin:string|null,token:string){
  const base=origin?origin.replace(/\/$/,''):null;
  const cover=facts?.coverId&&base?`${base}/api/public/${token}/thumbnail?entry=${encodeURIComponent(facts.coverId)}&variant=library`:null;
  return tags(facts?title(facts):GENERIC,cover,base);
}

/**
 * Tags for an album link (/a/<token>). It opens the album only for people with access, so the title and
 * cover appear only when the owner turned that on; otherwise every album link reads the same.
 */
export function albumLinkPreviewTags(facts:{title:string;cover:boolean}|null,origin:string|null,token:string){
  const base=origin?origin.replace(/\/$/,''):null;
  const cover=facts?.cover&&base?`${base}/api/album-links/${token}/cover`:null;
  return tags(facts&&clean(facts.title,120)||'An openBacky album',cover,base);
}

/** Insert the tags before </head>. A function replacement keeps `$&`-style text in a title literal. */
export function withSharePreview(shell:string,tags:string){
  return shell.includes('</head>')?shell.replace('</head>',()=>tags+'</head>'):shell;
}
