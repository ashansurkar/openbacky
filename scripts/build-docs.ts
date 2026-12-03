// Render docs/self-hosting/*.md into openbacky.com/docs/ pages that share the marketing site's header,
// footer, styles and analytics consent. Usage: bun scripts/build-docs.ts [--check]
import {readFileSync,writeFileSync,mkdirSync,readdirSync,existsSync} from 'node:fs';
import {join,dirname} from 'node:path';

const root=new URL('..',import.meta.url).pathname,source=join(root,'docs/self-hosting'),site=join(root,'marketing-site');
export const RELEASE='0.3.0-rc.1',REPOSITORY='https://github.com/ashansurkar/openbacky';
export type Page={slug:string;title:string;description:string;order:number;body:string;updated:string};

export function readPages():Page[]{
 return readdirSync(source).filter(name=>name.endsWith('.md')).map(name=>{
  const text=readFileSync(join(source,name),'utf8'),match=/^---\n([\s\S]*?)\n---\n/.exec(text);
  if(!match)throw Error(`${name} has no front matter`);
  const meta:Record<string,string>=Object.fromEntries(match[1].split('\n').map(entry=>{const at=entry.indexOf(':');return [entry.slice(0,at).trim(),entry.slice(at+1).trim()];}));
  for(const key of ['slug','title','description','order'])if(!meta[key])throw Error(`${name} needs ${key}`);
  return {slug:meta.slug,title:meta.title,description:meta.description,order:Number(meta.order),updated:meta.updated||'2 December 2026',body:text.slice(match[0].length)};
 }).sort((a,b)=>a.order-b.order);
}

export const pagePath=(slug:string)=>slug==='index'?'/docs/':`/docs/${slug}/`;
const escape=(value:string)=>value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

export function renderMarkdown(markdown:string){
 const ids=new Set<string>();
 return Bun.markdown.html(markdown)
  .replace(/href="([a-z0-9-]+)\.md(#[^"]*)?"/g,(_,slug,hash='')=>`href="${pagePath(slug)}${hash}"`)
  .replace(/<a href="(https?:\/\/[^"]+)"/g,'<a href="$1" target="_blank" rel="noreferrer"')
  .replace(/<h([23])>([\s\S]*?)<\/h\1>/g,(_,level,inner)=>{
   let id=inner.replace(/<[^>]+>/g,'').replace(/&[a-z#0-9]+;/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'section';
   while(ids.has(id))id+='-more';ids.add(id);
   return `<h${level} id="${id}">${inner}</h${level}>`;
  })
  .replace(/<table>([\s\S]*?)<\/table>/g,(_,table)=>{
   // Label each cell with its column so narrow screens can show rows as stacked cards.
   const labels=[...table.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map(match=>match[1].replace(/<[^>]+>/g,'').trim());
   const body=table.replace(/<tr>([\s\S]*?)<\/tr>/g,(row:string,cells:string)=>{let index=0;return '<tr>'+cells.replace(/<td>/g,()=>`<td data-label="${escape(labels[index++]||'')}">`)+'</tr>';});
   return `<div class="docs-table" tabindex="0"><table>${body}</table></div>`;
  });
}

// The site chrome (header, footer, stylesheet, scheme script, main.js) comes from the privacy page so the docs
// always match the rest of openbacky.com.
function chrome(){
 const privacy=readFileSync(join(site,'privacy/index.html'),'utf8');
 const header=/<header class="bar" id="bar">[\s\S]*?<\/header>/.exec(privacy)?.[0];
 const footer=/<footer class="foot" id="footer">[\s\S]*?<\/footer>/.exec(privacy)?.[0];
 const stylesheet=/<link rel="stylesheet" href="\/styles\.css\?v=[^"]+">/.exec(privacy)?.[0];
 const scheme=/<script>\(\(\)=>\{const d=document\.documentElement;[\s\S]*?<\/script>/.exec(privacy)?.[0];
 const script=/<script src="\/main\.js\?v=[^"]+" defer><\/script>/.exec(privacy)?.[0];
 if(!header||!footer||!stylesheet||!scheme||!script)throw Error('privacy page layout changed; update scripts/build-docs.ts');
 const current='<a href="/privacy" aria-current="page">Privacy policy</a>';
 if(!footer.includes(current))throw Error('privacy footer link changed; update scripts/build-docs.ts');
 return {header,footer:footer.replace(current,'<a href="/privacy">Privacy policy</a>').replace('<a href="/docs/">Self-hosting docs</a>','<a href="/docs/" aria-current="page">Self-hosting docs</a>'),stylesheet,scheme,script};
}

export function renderPage(page:Page,pages:Page[]){
 const {header,footer,stylesheet,scheme,script}=chrome(),url=`https://openbacky.com${pagePath(page.slug)}`,title=`${page.title} — openBacky self-hosting`;
 const nav=pages.map(item=>`<li><a href="${pagePath(item.slug)}"${item.slug===page.slug?' aria-current="page"':''}>${escape(item.slug==='index'?'Overview':item.title)}</a></li>`).join('');
 return `<!doctype html>
<html lang="en" class="no-js">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="theme-color" content="#161b25">
    <meta name="description" content="${escape(page.description)}">
    <link rel="canonical" href="${url}">
    <meta property="og:type" content="article">
    <meta property="og:site_name" content="openBacky">
    <meta property="og:url" content="${url}">
    <meta property="og:title" content="${escape(title)}">
    <meta property="og:description" content="${escape(page.description)}">
    <meta property="og:image" content="https://openbacky.com/assets/og-image.png">
    <meta name="twitter:card" content="summary">
    <link rel="icon" href="/assets/favicon.ico?v=ink" sizes="any">
    <link rel="apple-touch-icon" href="/assets/apple-touch-icon.png?v=ink">
    <link rel="preload" href="/assets/fonts/archivo-latin-standard-normal.woff2" as="font" type="font/woff2" crossorigin>
    ${stylesheet}
    <title>${escape(title)}</title>
    ${scheme}
    <link rel="stylesheet" href="/analytics.css">
    <script type="module" src="/analytics.js"></script>
  </head>
  <body>
    <div class="marketing">
      <a class="skip" href="#docs">Skip to the guide</a>
      ${header}

      <main id="docs">
        <div class="page-hero"><svg class="tides back" data-tides="page" viewBox="0 0 2400 160" preserveAspectRatio="none" aria-hidden="true"></svg>
        <section class="legal-hero wrap" aria-labelledby="doc-title">
          <div><p class="kicker">openBacky</p>
            <h1 id="doc-title">${escape(page.title)}</h1>
            <p class="legal-intro">${escape(page.description)}</p>
          </div>
          <dl class="legal-meta">
            <div><dt>Release</dt><dd>${RELEASE} (beta)</dd></div>
            <div><dt>Updated</dt><dd>${escape(page.updated)}</dd></div>
            <div><dt>Source</dt><dd><a href="${REPOSITORY}" target="_blank" rel="noreferrer">GitHub</a></dd></div>
          </dl>
        </section>
        </div>

        <div class="legal-layout docs-layout wrap">
          <article class="legal-copy docs-copy">
${renderMarkdown(page.body)}
          </article>
          <nav class="docs-nav" aria-label="Self-hosting guide"><h2>Self-hosting</h2><ol>${nav}</ol><p><a href="${REPOSITORY}/tree/main/docs/self-hosting" target="_blank" rel="noreferrer">Read on GitHub</a></p></nav>
        </div>
      </main>

      ${footer}
    </div>
    ${script}
  </body>
</html>
`;
}

export function buildDocs(){
 const pages=readPages(),files=new Map<string,string>();
 for(const page of pages)files.set(join(site,page.slug==='index'?'docs/index.html':`docs/${page.slug}/index.html`),renderPage(page,pages));
 return files;
}

if(import.meta.main){
 const files=buildDocs(),check=process.argv.includes('--check'),stale:string[]=[];
 for(const [path,html] of files){
  if(check){if(!existsSync(path)||readFileSync(path,'utf8')!==html)stale.push(path.slice(root.length));continue;}
  mkdirSync(dirname(path),{recursive:true});writeFileSync(path,html);
 }
 if(stale.length){console.error('Docs pages are out of date; run bun scripts/build-docs.ts:\n'+stale.join('\n'));process.exit(1);}
 console.log(`${check?'checked':'wrote'} ${files.size} docs pages`);
}
