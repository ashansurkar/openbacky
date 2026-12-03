import {test,expect} from 'bun:test';
import {readFileSync,existsSync} from 'node:fs';
import {buildDocs,readPages,pagePath,RELEASE} from '../scripts/build-docs';

const root=new URL('..',import.meta.url).pathname,read=(path:string)=>readFileSync(root+path,'utf8');

test('generated openbacky.com/docs pages match their Markdown sources',()=>{
 const stale=[...buildDocs()].filter(([path,html])=>!existsSync(path)||readFileSync(path,'utf8')!==html).map(([path])=>path.slice(root.length));
 expect(stale).toEqual([]);
});

test('the configuration page documents every setting the self-hosted server reads',()=>{
 const imageSet=new Set(['HOST','PORT','DATA_DIR','PATH','NODE_ENV']),settings=new Set<string>();
 for(const dir of ['server','media-container'])for(const file of new Bun.Glob(`${dir}/*.ts`).scanSync({cwd:root}))
  for(const [,name] of read(file).matchAll(/process\.env\.([A-Z0-9_]+)/g))if(!imageSet.has(name))settings.add(name);
 const configuration=read('docs/self-hosting/configuration.md');
 expect([...settings].filter(name=>!configuration.includes('`'+name+'`'))).toEqual([]);
 const documented=new Set([...configuration.matchAll(/^\| `([A-Z0-9_]+)` \|/gm)].map(match=>match[1]));
 expect([...documented].filter(name=>!settings.has(name)&&!['OPENBACKY_IMAGE','OPENBACKY_PORT'].includes(name))).toEqual([]);
});

test('docs links resolve, pages are in the sitemap and the footer, and the release is consistent',()=>{
 const pages=readPages(),paths=new Set(pages.map(page=>pagePath(page.slug)));
 for(const [,html] of buildDocs()){
  for(const [,href] of html.matchAll(/href="(\/docs\/[^"#]*)/g))expect(paths.has(href)).toBe(true);
  for(const [,id] of html.matchAll(/href="#([^"]+)"/g))expect(html.includes(`id="${id}"`)).toBe(true);
 }
 const sitemap=read('marketing-site/sitemap.xml');
 for(const path of paths)expect(sitemap).toContain(`<loc>https://openbacky.com${path}</loc>`);
 for(const page of ['index.html','pricing/index.html','privacy/index.html','terms/index.html','refunds/index.html'])expect(read('marketing-site/'+page)).toContain('<a href="/docs/">Self-hosting docs</a>');
 const install=read('docs/self-hosting/install.md');
 expect(install).toContain(`openbacky:${RELEASE}`);expect(install).toContain(`/releases/download/v${RELEASE}/compose.release.yaml`);
 expect(install).toContain('SETUP_TOKEN=$(openssl rand -base64 32)');
});
