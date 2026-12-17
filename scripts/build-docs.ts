// Render docs/self-hosting/*.md into one openbacky.com/docs/ page that shares the marketing site's header,
// footer, styles and analytics consent: the overview first, then one section per source file, with an
// "On this page" quick reference. Also writes the same guide as Markdown for coding agents and keeps the
// earlier per-page addresses as redirects. Usage: bun scripts/build-docs.ts [--check]
import {readFileSync,writeFileSync,mkdirSync,readdirSync,existsSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {createHash} from 'node:crypto';

const root=new URL('..',import.meta.url).pathname,source=join(root,'docs/self-hosting'),site=join(root,'marketing-site');
export const REPOSITORY='https://github.com/ashansurkar/openbacky';
export const DOCS_URL='https://openbacky.com/docs/',MARKDOWN_PATH='/docs/self-hosting.md';
export type Page={slug:string;title:string;description:string;order:number;body:string;updated:string};
export type Heading={id:string;html:string;level:2|3};

export function readPages():Page[]{
 return readdirSync(source).filter(name=>name.endsWith('.md')).map(name=>{
  const text=readFileSync(join(source,name),'utf8'),match=/^---\n([\s\S]*?)\n---\n/.exec(text);
  if(!match)throw Error(`${name} has no front matter`);
  const meta:Record<string,string>=Object.fromEntries(match[1].split('\n').map(entry=>{const at=entry.indexOf(':');return [entry.slice(0,at).trim(),entry.slice(at+1).trim()];}));
  for(const key of ['slug','title','description','order'])if(!meta[key])throw Error(`${name} needs ${key}`);
  return {slug:meta.slug,title:meta.title,description:meta.description,order:Number(meta.order),updated:meta.updated||'2 December 2026',body:text.slice(match[0].length)};
 }).sort((a,b)=>a.order-b.order);
}

/** Each source file is one section of the page; the overview (index.md) is the first. */
export const sectionId=(slug:string)=>slug==='index'?'overview':slug;
export const sectionTitle=(page:Page)=>page.slug==='index'?'Overview':page.title;
/** Where an earlier per-page address now lives on the single page. */
export const legacyPath=(slug:string)=>`/docs/${slug}/`;

export function agentPrompt(){
 return readFileSync(join(source,'agent-prompt.txt'),'utf8').trim()
  .replaceAll('{repository}',REPOSITORY).replaceAll('{markdown}',`https://openbacky.com${MARKDOWN_PATH}`);
}

const escape=(value:string)=>value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
/** Plain text of rendered inline HTML, with entities decoded. */
const plain=(html:string)=>html.replace(/<[^>]+>/g,'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,'&').trim();
/** GitHub's heading anchors, used by the Markdown copy so its links work where Markdown is rendered. */
const githubSlug=(text:string)=>text.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu,'').trim().replace(/\s/g,'-');
const slugify=(html:string)=>html.replace(/<[^>]+>/g,'').replace(/&[a-z#0-9]+;/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'section';
const LINK_ICON='<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.5 1.5"/><path d="M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.5-1.5"/></svg>';
const COPY_ICON='<svg class="i-copy" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2.5"/><path d="M5 15H4.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5"/></svg><svg class="i-done" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
const LANGUAGES:Record<string,string>={sh:'Shell',bash:'Shell',zsh:'Shell',shell:'Shell','shell-session':'Shell',console:'Shell',yaml:'YAML',yml:'YAML',json:'JSON',text:'Text',txt:'Text',env:'.env',ini:'INI',caddyfile:'Caddyfile',nginx:'nginx'};

/** A code block with a label and a copy button; the button stays hidden until the script can copy. */
export const codeBlock=(code:string,label:string,copyLabel:string,extra='')=>
 `<figure class="code${extra}"><figcaption><span>${escape(label)}</span><button class="copy" type="button" data-copy aria-label="${escape(copyLabel)}">${COPY_ICON}<span data-copy-text>Copy</span></button></figcaption><pre><code>${code}</code></pre></figure>`;

const anchor=(id:string,html:string)=>`<a class="anchor" href="#${id}" aria-label="Link to ${escape(plain(html))}">${LINK_ICON}</a>`;
/** A heading with its self-link beside it, outside the heading so the link label is not part of its name. */
const heading=(level:number,id:string,inner:string,href=id)=>`<div class="hd hd-${level}"><h${level} id="${id}">${inner}</h${level}>${anchor(href,inner)}</div>`;

/** Renders one source file as a section body: its headings move down a level and its links stay on the page. */
export function renderMarkdown(markdown:string,ids:Set<string>,headings:Heading[]){
 return Bun.markdown.html(markdown)
  .replace(/href="([a-z0-9-]+)\.md(#[^"]*)?"/g,(_,slug,hash)=>`href="${hash||'#'+sectionId(slug)}"`)
  .replace(/<a href="(https?:\/\/[^"]+)"/g,'<a href="$1" target="_blank" rel="noreferrer"')
  .replace(/<h([23])>([\s\S]*?)<\/h\1>/g,(_,level,inner)=>{
   let id=slugify(inner);
   while(ids.has(id))id+='-more';ids.add(id);
   const out=Number(level)+1;
   if(out===3)headings.push({id,html:inner,level:3});
   return heading(out,id,inner);
  })
  .replace(/<pre><code(?: class="language-([^"\s]+)")?>([\s\S]*?)<\/code><\/pre>/g,(_,language='',code)=>{
   const label=LANGUAGES[language]||(language?language.toUpperCase():'Text');
   return codeBlock(code.replace(/\n$/,''),label,`Copy ${label.toLowerCase()} commands`);
  })
  .replace(/<table>([\s\S]*?)<\/table>/g,(_,table,offset,whole)=>{
   // Label each cell with its column so narrow screens can show rows as stacked cards, and name the table
   // after the heading it belongs to so each scrolling region is distinct.
   const labels=[...table.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map(match=>plain(match[1]));
   const body=table.replace(/<tr>([\s\S]*?)<\/tr>/g,(row:string,cells:string)=>{let index=0;return '<tr>'+cells.replace(/<td((?:\s[^>]*)?)>/g,(_:string,attributes:string)=>`<td${attributes} data-label="${escape(labels[index++]||'')}">`)+'</tr>';});
   const owner=[...whole.slice(0,offset).matchAll(/<h[234] [^>]*>([\s\S]*?)<\/h[234]>/g)].at(-1);
   return `<div class="docs-table" tabindex="0" role="region" aria-label="${escape(owner?plain(owner[1]):labels.join(', '))}"><table>${body}</table></div>`;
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

// Short content hashes bust caches whenever the docs stylesheet or script changes.
const version=(file:string)=>createHash('sha256').update(readFileSync(join(site,'docs',file))).digest('hex').slice(0,10);

export function renderPage(pages:Page[]){
 const {header,footer,stylesheet,scheme,script}=chrome();
 const intro=pages.find(page=>page.slug==='index');
 if(!intro)throw Error('docs/self-hosting/index.md is required');
 const ids=new Set<string>(['ai-agent',...pages.map(page=>sectionId(page.slug))]),toc:{id:string;title:string;children:Heading[]}[]=[];
 toc.push({id:'ai-agent',title:'Set up with a coding agent',children:[]});
 const sections=pages.map(page=>{
  const id=sectionId(page.slug),headings:Heading[]=[],body=renderMarkdown(page.body,ids,headings),title=sectionTitle(page);
  toc.push({id,title,children:headings});
  const lead=page.slug==='index'?'':`<p class="section-lead">${escape(page.description)}</p>`;
  return `<section class="doc-section" id="${id}" aria-labelledby="${id}-title">
${heading(2,`${id}-title`,escape(title),id)}
${lead}${body}</section>`;
 }).join('\n');
 const list=(className:string)=>`<ol class="${className}">${toc.map(item=>`<li><a href="#${item.id}">${escape(item.title)}</a>${item.children.length?`<ol>${item.children.map(child=>`<li><a href="#${child.id}">${child.html.replace(/<\/?a\b[^>]*>/g,'')}</a></li>`).join('')}</ol>`:''}</li>`).join('')}</ol>`;
 const title='Self-host openBacky — install and configure',description=intro.description;
 const updated=pages.map(page=>page.updated).sort((a,b)=>Date.parse(b)-Date.parse(a))[0];
 const prompt=codeBlock(escape(agentPrompt()),'Prompt','Copy the prompt for your coding agent',' prompt');
 return `<!doctype html>
<html lang="en" class="no-js">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="theme-color" content="#161b25">
    <meta name="description" content="${escape(description)}">
    <link rel="canonical" href="${DOCS_URL}">
    <link rel="alternate" type="text/markdown" href="${MARKDOWN_PATH}" title="This guide as Markdown">
    <meta property="og:type" content="article">
    <meta property="og:site_name" content="openBacky">
    <meta property="og:url" content="${DOCS_URL}">
    <meta property="og:title" content="${escape(title)}">
    <meta property="og:description" content="${escape(description)}">
    <meta property="og:image" content="https://openbacky.com/assets/og-image.png">
    <meta name="twitter:card" content="summary">
    <link rel="icon" href="/assets/favicon.ico?v=ink" sizes="any">
    <link rel="apple-touch-icon" href="/assets/apple-touch-icon.png?v=ink">
    <link rel="preload" href="/assets/fonts/archivo-latin-standard-normal.woff2" as="font" type="font/woff2" crossorigin>
    ${stylesheet}
    <link rel="stylesheet" href="/docs/docs.css?v=${version('docs.css')}">
    <title>${escape(title)}</title>
    ${scheme}
    <link rel="stylesheet" href="/analytics.css">
    <script type="module" src="/analytics.js"></script>
  </head>
  <body>
    <div class="marketing">
      <a class="skip" href="#docs">Skip to the guide</a>
      ${header.replace('<a href="/docs/">Self-hosting</a>','<a href="/docs/" aria-current="page">Self-hosting</a>')}

      <main id="docs" class="docs">
        <div class="docs-shell wrap">
          <article class="docs-main">
            <header class="docs-head">
              <h1 id="top">${escape(intro.title)}</h1>
              <p class="docs-lead">${escape(description)}</p>
              <nav class="docs-start" aria-label="Get started">
                <a class="pill" href="#install">Install with Docker Compose <span aria-hidden="true">↓</span></a>
                <a href="#install-with-a-server-panel">Dokploy or Portainer</a>
                <a href="#what-you-need">Requirements</a>
                <a href="#configuration">Configuration</a>
              </nav>
              <p class="docs-meta"><span>Updated ${escape(updated)}</span><a href="${REPOSITORY}" target="_blank" rel="noreferrer">Source on GitHub</a><a href="${MARKDOWN_PATH}">This guide as Markdown</a></p>
            </header>
            <details class="docs-toc-mobile"><summary>On this page<span class="toc-current" data-toc-current></span></summary><nav aria-label="On this page">${list('toc-list')}</nav></details>
            <section class="doc-section agent" id="ai-agent" aria-labelledby="ai-agent-title">
${heading(2,'ai-agent-title','Set up with a coding agent','ai-agent')}
<p>Copy this prompt into an AI coding agent that can run commands on your server. It follows the steps below and asks you before anything it cannot undo.</p>
${prompt}
<button class="prompt-toggle" type="button" data-prompt-toggle aria-expanded="false">Show the whole prompt</button>
</section>
${sections}
          </article>
          <aside class="docs-aside"><nav class="docs-toc" aria-label="On this page"><p class="docs-toc-title">On this page</p>${list('toc-list')}<p class="docs-toc-foot"><a href="${REPOSITORY}/tree/main/docs/self-hosting" target="_blank" rel="noreferrer">Edit on GitHub</a></p></nav></aside>
        </div>
        <p class="sr-only" aria-live="polite" data-copy-status></p>
      </main>

      ${footer}
    </div>
    ${script}
    <script src="/docs/docs.js?v=${version('docs.js')}" defer></script>
  </body>
</html>
`;
}

/** The same guide as Markdown, for coding agents and anyone who prefers plain text. */
export function renderMarkdownGuide(pages:Page[]){
 const intro=pages.find(page=>page.slug==='index')!,bySlug=new Map(pages.map(page=>[page.slug,page]));
 const sectionLink=(slug:string)=>{const page=bySlug.get(slug);return '#'+githubSlug(page?sectionTitle(page):sectionId(slug))};
 // Headings move down a level outside code fences; links to other guides point at their section.
 const demote=(body:string)=>body.split(/(^```[\s\S]*?^```$)/m).map((part,index)=>index%2?part:part
  .replace(/^(#{2,5}) /gm,'#$1 ').replace(/\]\(([a-z0-9-]+)\.md(#[^)]*)?\)/g,(_,slug,hash)=>`](${hash||sectionLink(slug)})`)).join('');
 const parts=[`# ${intro.title}`,'',intro.description,'',`Web version: ${DOCS_URL}. Source: ${REPOSITORY}.`,'','## Set up with a coding agent','','Copy this prompt into an AI coding agent that can run commands on your server.','','```text',agentPrompt(),'```',''];
 for(const page of pages){
  parts.push(`## ${sectionTitle(page)}`,'');
  if(page.slug!=='index')parts.push(page.description,'');
  parts.push(demote(page.body).trim(),'');
 }
 return parts.join('\n');
}

/** Earlier per-page addresses forward to their section, keeping any heading anchor. */
export function renderRedirect(page:Page){
 const target=`/docs/#${sectionId(page.slug)}`;
 return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex">
    <title>${escape(page.title)} — openBacky self-hosting</title>
    <meta http-equiv="refresh" content="0; url=${target}">
    <script>location.replace('/docs/'+(location.hash.length>1?location.hash:'#${sectionId(page.slug)}'))</script>
  </head>
  <body>
    <p>${escape(page.title)} is now part of the <a href="${target}">self-hosting guide</a>.</p>
  </body>
</html>
`;
}

export function buildDocs(){
 const pages=readPages(),files=new Map<string,string>();
 files.set(join(site,'docs/index.html'),renderPage(pages));
 files.set(join(site,MARKDOWN_PATH.slice(1)),renderMarkdownGuide(pages));
 for(const page of pages.filter(page=>page.slug!=='index'))files.set(join(site,legacyPath(page.slug).slice(1),'index.html'),renderRedirect(page));
 return files;
}

if(import.meta.main){
 const files=buildDocs(),check=process.argv.includes('--check'),stale:string[]=[];
 for(const [path,html] of files){
  if(check){if(!existsSync(path)||readFileSync(path,'utf8')!==html)stale.push(path.slice(root.length));continue;}
  mkdirSync(dirname(path),{recursive:true});writeFileSync(path,html);
 }
 if(stale.length){console.error('Docs pages are out of date; run bun scripts/build-docs.ts:\n'+stale.join('\n'));process.exit(1);}
 console.log(`${check?'checked':'wrote'} ${files.size} docs files`);
}
