import {test,expect} from 'bun:test';
import {readFileSync,existsSync} from 'node:fs';
import {agentPrompt,buildDocs,legacyPath,readPages,sectionId,MARKDOWN_PATH,RELEASE,REPOSITORY} from '../scripts/build-docs';

const root=new URL('..',import.meta.url).pathname,read=(path:string)=>readFileSync(root+path,'utf8');
const page=()=>read('marketing-site/docs/index.html');

test('generated openbacky.com/docs files match their Markdown sources',()=>{
 const stale=[...buildDocs()].filter(([path,html])=>!existsSync(path)||readFileSync(path,'utf8')!==html).map(([path])=>path.slice(root.length));
 expect(stale).toEqual([]);
});

test('the configuration section documents every setting the self-hosted server reads',()=>{
 const imageSet=new Set(['HOST','PORT','DATA_DIR','PATH','NODE_ENV']),settings=new Set<string>();
 for(const dir of ['server','media-container'])for(const file of new Bun.Glob(`${dir}/*.ts`).scanSync({cwd:root}))
  for(const [,name] of read(file).matchAll(/process\.env\.([A-Z0-9_]+)/g))if(!imageSet.has(name))settings.add(name);
 const configuration=read('docs/self-hosting/configuration.md');
 expect([...settings].filter(name=>!configuration.includes('`'+name+'`'))).toEqual([]);
 const documented=new Set([...configuration.matchAll(/^\| `([A-Z0-9_]+)` \|/gm)].map(match=>match[1]));
 expect([...documented].filter(name=>!settings.has(name)&&!['OPENBACKY_IMAGE','OPENBACKY_VERSION','OPENBACKY_PORT'].includes(name))).toEqual([]);
});

test('every guide is a section of one page, and the quick reference lists each section and subsection',()=>{
 const html=page(),pages=readPages();
 const ids=new Set([...html.matchAll(/ id="([^"]+)"/g)].map(match=>match[1]));
 for(const item of pages)expect(ids.has(sectionId(item.slug))).toBe(true);
 // Every heading in the guide has a quick-reference entry, and every entry and in-page link resolves.
 const aside=/<aside class="docs-aside">([\s\S]*?)<\/aside>/.exec(html)![1];
 const entries=new Set([...aside.matchAll(/href="#([^"]+)"/g)].map(match=>match[1]));
 const headings=[...html.matchAll(/<h3 id="([^"]+)"/g)].map(match=>match[1]);
 expect(headings.length).toBeGreaterThan(20);
 expect(headings.filter(id=>!entries.has(id))).toEqual([]);
 for(const [,id] of html.matchAll(/href="#([^"]+)"/g))expect(ids.has(decodeURIComponent(id))).toBe(true);
 for(const [,href] of html.matchAll(/href="(\/docs\/[^"#]*)/g))expect(['/docs/',MARKDOWN_PATH,'/docs/docs.css','/docs/docs.js'].some(path=>href.startsWith(path))).toBe(true);
 expect(ids.size).toBe([...html.matchAll(/ id="([^"]+)"/g)].length);
 // Each code block has a copy button.
 const blocks=[...html.matchAll(/<figure class="code[^"]*">/g)].length;
 expect(blocks).toBeGreaterThan(5);
 expect([...html.matchAll(/data-copy aria-label=/g)].length).toBe(blocks);
});

test('the earlier per-page addresses forward to their section and are not indexed',()=>{
 const sitemap=read('marketing-site/sitemap.xml');
 expect(sitemap).toContain('<loc>https://openbacky.com/docs/</loc>');
 for(const item of readPages().filter(item=>item.slug!=='index')){
  const redirect=read(`marketing-site${legacyPath(item.slug)}index.html`);
  expect(redirect).toContain('<meta name="robots" content="noindex">');
  expect(redirect).toContain(`url=/docs/#${sectionId(item.slug)}`);
  expect(redirect).toContain(`location.hash.length>1?location.hash:'#${sectionId(item.slug)}'`);
  expect(sitemap).not.toContain(`https://openbacky.com${legacyPath(item.slug)}`);
 }
 for(const site of ['index.html','pricing/index.html','privacy/index.html','terms/index.html','refunds/index.html'])expect(read('marketing-site/'+site)).toContain('<a href="/docs/">Self-hosting docs</a>');
});

test('the agent prompt and the Markdown guide match the release and keep the safety rules',()=>{
 const prompt=agentPrompt(),markdown=read('marketing-site'+MARKDOWN_PATH),install=read('docs/self-hosting/install.md');
 expect(install).toContain(`OPENBACKY_VERSION=${RELEASE}`);expect(install).toContain(`/releases/download/v${RELEASE}/compose.release.yaml`);
 expect(install).toContain('SETUP_TOKEN=$(openssl rand -base64 32)');
 expect(prompt).toContain(`OPENBACKY_VERSION=${RELEASE}`);
 expect(prompt).toContain(`${REPOSITORY}/releases/download/v${RELEASE}/compose.release.yaml`);
 expect(prompt).toContain(`https://openbacky.com${MARKDOWN_PATH}`);
 expect(prompt).toContain('Never print SETUP_TOKEN');expect(prompt).toContain('Never run docker compose down -v');
 expect(prompt).not.toMatch(/\{[a-z]+\}/);
 expect(page()).toContain('Never run docker compose down -v');
 expect(markdown.startsWith('# Self-host openBacky\n')).toBe(true);
 for(const item of readPages())expect(markdown).toContain(`## ${item.slug==='index'?'Overview':item.title}\n`);
 expect(markdown).toContain(prompt);
 expect(markdown).not.toMatch(/\]\([a-z0-9-]+\.md/);
});
