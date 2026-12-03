import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';
// A deterministic release tag also works in CI archives without a Git checkout.
const release=createHash('sha256');
for(const path of readdirSync('src',{recursive:true}).map(String).filter(path=>/\.(?:ts|svelte|css)$/.test(path)).sort())release.update(path).update(readFileSync('src/'+path));
const appRelease=release.digest('hex').slice(0,40);
const apiPort=process.env.DEV_API_PORT||'8081';
export default defineConfig({ plugins: [sveltekit()], define:{__OPENBACKY_RELEASE__:JSON.stringify(appRelease)}, server: { proxy: { '/api': `http://127.0.0.1:${apiPort}` } } });
