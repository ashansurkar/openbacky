import {test,expect} from 'bun:test';
import {existsSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {dirname,join,relative,resolve} from 'node:path';
import {SCHEMA_VERSION} from '../server/core';
import {HOSTED_PATHS,PRIVATE_PATHS,isPrivatePath,matchesEntry,writePublicSource} from '../scripts/public-source';

const read=(path:string)=>readFileSync(new URL(`../${path}`,import.meta.url),'utf8');
// The public archive itself has no Git metadata, so checks against the private tree skip there.
const inPrivateCheckout=spawnSync('git',['rev-parse','--verify','HEAD'],{cwd:new URL('..',import.meta.url).pathname}).status===0&&existsSync(new URL('../AGENTS.md',import.meta.url));

test('private tooling paths match whole folders or exact files only',()=>{
 for(const path of ['.cursor/skills/x/SKILL.md','memory-service/gateway.ts','infra/production-config.ts','AGENTS.md','tests/staging-infra.test.ts'])expect(isPrivatePath(path)).toBe(true);
 for(const path of ['server/index.ts','scripts/runtime-notices.ts','docs/RECOVERY.md','AGENTS.md.bak','infrastructure.md','tests/api.test.ts'])expect(isPrivatePath(path)).toBe(false);
});

test('the hosted service is left out of the public source while shared code stays',()=>{
 for(const path of ['cloudflare/worker.ts','cloudflare/migrations/0001_initial.sql','wrangler.jsonc','worker-configuration.d.ts','tests/hosted-tenancy.test.ts','tests/hosted-billing.test.ts','tests/managed-storage.test.ts','docs/HOSTED_BILLING.md','docs/PRODUCTION.md','docs/STAGING.md','docs/PLAY_STORE_OPEN_TESTING.md'])expect(isPrivatePath(path)).toBe(true);
 for(const path of ['src/routes/+page.svelte','server/index.ts','media-container/processor.ts','tests/server-info.test.ts','tests/runtimes.ts','tests/hostedx.test.ts','cloudflare.md','docs/RECOVERY.md','docs/SELF_HOSTED_RELEASE.md','docs/self-hosting/install.md','docs/AUTHENTICATION.md'])expect(isPrivatePath(path)).toBe(false);
 expect(matchesEntry('tests/hosted-*','tests/hosted-signup.test.ts')).toBe(true);
 for(const path of ['tests/fixtures/event-host.ts','tests/browser/event-collection.spec.ts','tests/browser/studio-handoff.spec.ts'])expect(isPrivatePath(path)).toBe(true);
 expect(isPrivatePath('tests/studio-card.test.ts')).toBe(false);
});

test.skipIf(!inPrivateCheckout)('public source archive omits private tooling and keeps the self-hosted build inputs',()=>{
 const tracked=spawnSync('git',['ls-tree','-r','--name-only','HEAD'],{encoding:'utf8',maxBuffer:1<<28}).stdout.split('\n');
 for(const path of PRIVATE_PATHS)expect(tracked.some(file=>path.endsWith('/')?file.startsWith(path):file===path)).toBe(true);
 const dir=mkdtempSync(join(tmpdir(),'openbacky-public-source-'));
 try{
  const output=join(dir,'source.tar.gz'),result=writePublicSource('HEAD',output);
  const files=spawnSync('tar',['-tzf',output],{encoding:'utf8',maxBuffer:1<<28}).stdout.split('\n').map(path=>path.slice(result.prefix.length));
  expect(result.omitted).toBeGreaterThan(0);
  for(const path of ['Dockerfile','compose.release.yaml','.env.example','server/index.ts','scripts/runtime-notices.ts','tests/api.test.ts','tests/runtimes.ts','media-container/processor.ts'])expect(files).toContain(path);
  expect(files.filter(path=>path.startsWith('.git/'))).toEqual([]);
  for(const entry of HOSTED_PATHS)expect(tracked.some(file=>matchesEntry(entry,file))).toBe(true);
  expect(files.filter(path=>path.startsWith('cloudflare/')||path.startsWith('tests/hosted-'))).toEqual([]);
  // Public code must not statically import the hosted Worker, and public tests that read hosted files
  // must check tests/runtimes.ts first, so the archive installs, builds and tests on its own.
  const code=files.filter(path=>/\.(ts|js|mjs|svelte)$/.test(path)&&path!=='tests/release-hygiene.test.ts'&&path!=='scripts/public-source.ts');
  const staticImports=code.filter(path=>/(?:from\s*|import\s*\(\s*)['"](?:\.\.?\/)+cloudflare\//.test(read(path)));
  expect(staticImports).toEqual([]);
  const unguarded=code.filter(path=>path.startsWith('tests/')&&path!=='tests/runtimes.ts'&&read(path).includes('cloudflare/')&&!read(path).includes("from './runtimes'"));
  expect(unguarded).toEqual([]);
  // Public Markdown never links to a file the archive leaves out (hosted docs are named as plain paths instead).
  const included=new Set(files),brokenLinks:string[]=[],repo=new URL('..',import.meta.url).pathname;
  for(const path of files.filter(path=>path.endsWith('.md')))
   for(const [,target] of read(path).matchAll(/\]\(([^)#\s]+\.md)(?:#[^)]*)?\)/g)){
    if(/^[a-z]+:/i.test(target))continue;
    const resolved=relative(repo,resolve(repo,dirname(path),target));
    if(!included.has(resolved)&&isPrivatePath(resolved))brokenLinks.push(`${path} -> ${target}`);
   }
  expect(brokenLinks).toEqual([]);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

// The Dockerfile type-checks src/ with only the paths .dockerignore admits, so hosted-only folders are unreachable there.
test('frontend imports stay inside the self-hosted Docker build context',()=>{
 const root=new URL('..',import.meta.url).pathname,outside=/^(cloudflare|infra|marketing-site|android|tests|memory-service)\//,offenders:string[]=[];
 for(const file of new Bun.Glob('src/**/*.{ts,svelte}').scanSync({cwd:root}))
  for(const [,specifier] of read(file).matchAll(/(?:from|import)\s*\(?\s*['"]((?:\.\.\/)+[^'"]+)['"]/g)){
   const target=relative(root,resolve(root,dirname(file),specifier));if(outside.test(target))offenders.push(`${file} -> ${target}`);
  }
 expect(offenders).toEqual([]);
});

// Compose passes only the variables it lists, so every setting the server reads must be listed everywhere operators look.
// The configuration guide's table is checked in self-hosting-docs.test.ts; the README links to it.
test('every self-hosted setting is configurable through both Compose files and .env.example',()=>{
 const imageSet=new Set(['HOST','PORT','HOME_PORT','DATA_DIR','PATH','NODE_ENV']),settings=new Set<string>();
 for(const dir of ['server','media-container'])for(const file of new Bun.Glob(`${dir}/*.ts`).scanSync({cwd:new URL('..',import.meta.url).pathname}))
  for(const [,name] of read(file).matchAll(/process\.env\.([A-Z0-9_]+)/g))if(!imageSet.has(name))settings.add(name);
 expect(settings.size).toBeGreaterThan(10);
 const compose=read('compose.release.yaml'),local=read('compose.yaml'),example=read('.env.example');
 const missing=[...settings].flatMap(name=>[
  !compose.includes(`${name}: \${${name}:-`)&&'compose.release.yaml '+name,!local.includes(`${name}: \${${name}:-`)&&'compose.yaml '+name,
  !new RegExp(`^${name}=`,'m').test(example)&&'.env.example '+name]).filter(Boolean);
 expect(missing).toEqual([]);
});

// .env.example ships in public source archives: only comments and placeholder settings belong in it.
test('.env.example holds only comments and settings, with no secret values',()=>{
 const lines=read('.env.example').split('\n').filter(line=>line.trim());
 for(const line of lines)expect(line).toMatch(/^(#.*|[A-Z][A-Z0-9_]*=\S*)$/);
 for(const line of lines.filter(line=>/^[A-Z0-9_]*(KEY|SECRET|TOKEN|PASSWORD)[A-Z0-9_]*=/.test(line)))expect(line).toMatch(/=$/);
});

test('self-hosted install and upgrade guidance names the current schema',()=>{
 const readme=read('README.md'),development=read('docs/DEVELOPMENT.md'),release=read('docs/SELF_HOSTED_RELEASE.md'),recovery=read('docs/RECOVERY.md');
 expect(readme).toContain(`Current self-hosted SQLite schema is **${SCHEMA_VERSION}**`);
 expect(development).toContain(`PRAGMA user_version=${SCHEMA_VERSION}\``);
 expect(release).toContain(`schema is **${SCHEMA_VERSION}**, enforced by \`server/core.ts\``);
 expect(recovery).toContain(`self-hosted runtime expects SQLite schema ${SCHEMA_VERSION} `);
});

// The quick starts download the latest release's Compose file, which names its own version
// (releaseCompose in scripts/self-hosted-publish.ts), so a release needs no documentation edit.
test('self-hosted quick starts install the latest release without naming a version',()=>{
 for(const path of ['README.md','docs/self-hosting/install.md','docs/self-hosting/agent-prompt.txt']){
  const text=read(path);
  expect(text).toContain('/releases/latest/download/compose.release.yaml');
  expect(text).not.toMatch(/\/releases\/download\/v/);
  expect(text).not.toMatch(/^\s*OPENBACKY_VERSION=\S/m);
  expect(text).not.toMatch(/install(?:s)? openBacky \**\d/);
 }
});
