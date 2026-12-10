import {defineConfig} from 'vite';
import {svelte} from '@sveltejs/vite-plugin-svelte';
import {fileURLToPath} from 'node:url';

const directory=(path:string)=>fileURLToPath(new URL(path,import.meta.url));
export default defineConfig({
  root:directory('./'),envDir:false,publicDir:false,
  optimizeDeps:{entries:['index.html']},
  plugins:[svelte({configFile:false})],
  server:{host:'127.0.0.1',fs:{allow:[directory('./'),directory('../media-container/photo-edit'),directory('../node_modules'),directory('../static/fonts'),directory('../static/icons/brand/whale-64.png'),directory('../marketing-site/assets/family-beach.jpg')]}},
  build:{outDir:directory('../.preview/editor'),emptyOutDir:true}
});
