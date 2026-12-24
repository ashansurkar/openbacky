import {describe,expect,test} from 'bun:test';
import {existsSync,readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {themes} from '../src/lib/theme';

const root=join(import.meta.dir,'..');
function luminance(hex:string){const channels=hex.slice(1).match(/../g)!.map(value=>parseInt(value,16)/255).map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4);return .2126*channels[0]+.7152*channels[1]+.0722*channels[2];}
function contrast(a:string,b:string){const [bright,dark]=[luminance(a),luminance(b)].sort((x,y)=>y-x);return (bright+.05)/(dark+.05);}

const css=readFileSync(join(root,'src/daylight.css'),'utf8');
const tokens=Object.fromEntries([...css.matchAll(/:root\{([^}]+)\}/g)].flatMap(match=>[...match[1].matchAll(/(--[\w-]+):([^;]+)/g)].map(token=>[token[1],token[2]])));
const harbour={'--shell':'#0d5a55','--on-shell':'#ffffff','--shell-muted':'#c8e6e1','--shell-accent':'#ffb164','--accent':'#0c6660','--on-accent':'#ffffff','--signal':'#ffb164','--on-signal':'#2a1500','--bg':'#f2f6f5','--surface':'#ffffff','--tint':'#dbefeb','--ink':'#10272a','--muted':'#4e6366','--line':'#dce5e3','--danger':'#b4232c'};

describe('fixed harbour teal and apricot light application theme',()=>{
  test('defines the planned harbour tokens and maps older semantic names onto them',()=>{
    for(const [name,value] of Object.entries(harbour))expect(tokens[name]).toBe(value);
    expect(tokens['--canvas']).toBe('var(--bg)');expect(tokens['--selection']).toBe('var(--tint)');expect(tokens['--surface-raised']).toBe('var(--tint)');expect(tokens['--accent-hover']).toBe('var(--shell)');expect(tokens['--link']).toBe('var(--accent)');expect(tokens['--coral']).toBe('var(--danger)');
  });
  test('keeps every text pair readable and apricot off light text',()=>{
    for(const background of ['--bg','--surface','--tint'])for(const text of ['--ink','--muted','--accent','--danger','--gold'])expect(contrast(tokens[text],tokens[background])).toBeGreaterThanOrEqual(4.5);
    for(const [text,background] of [['--on-accent','--accent'],['--on-accent','--shell'],['--on-accent','--danger'],['--on-shell','--shell'],['--shell-muted','--shell'],['--on-signal','--signal'],['--gold','--gold-wash'],['--danger','--coral-wash']])expect(contrast(tokens[text],tokens[background])).toBeGreaterThanOrEqual(4.5);
    for(const background of ['--bg','--surface'])expect(contrast(tokens['--control'],tokens[background])).toBeGreaterThanOrEqual(3);
    // Signal rule: apricot is a fill or mark, never text on the light background.
    expect(contrast(tokens['--signal'],tokens['--bg'])).toBeLessThan(4.5);
    const sources=readdirSync(join(root,'src'),{recursive:true}).filter(path=>/\.(css|svelte)$/.test(String(path))).map(path=>readFileSync(join(root,'src',String(path)),'utf8')).join('\n');
    expect(sources).not.toMatch(/(?:^|[;{\s])color:\s*var\(--signal\)/);
  });
  test('self-hosts Archivo and drops the paper texture, folds and retired fonts',()=>{
    expect(tokens['--font-ui']).toStartWith('Archivo,');
    for(const file of ['archivo-latin-standard-normal.woff2','archivo-latin-ext-standard-normal.woff2','Archivo-LICENSE.txt'])expect(existsSync(join(root,'static/fonts',file))).toBe(true);
    expect(readFileSync(join(root,'static/fonts/Archivo-LICENSE.txt'),'utf8')).toContain('SIL OPEN FONT LICENSE Version 1.1');
    expect(readdirSync(join(root,'static/fonts')).filter(file=>/source-sans|lora/i.test(file))).toEqual([]);
    expect(existsSync(join(root,'static/textures/paper-detail.jpg'))).toBe(false);
    for(const file of ['daylight.css','app.css','library.css','memory-first.css','selection.css','transfers.css','lib/analytics.css']){
      const source=readFileSync(join(root,'src',file),'utf8');
      expect(source).not.toMatch(/paper-detail|clip-path:\s*polygon|font-family:\s*Lora|@font-face\{font-family:'Source Sans 3'/);
    }
  });
  test('uses matching light launch metadata without a remote font dependency',()=>{
    const manifest=JSON.parse(readFileSync(join(root,'static/manifest.webmanifest'),'utf8')),html=readFileSync(join(root,'src/app.html'),'utf8');
    expect(manifest.background_color).toBe('#f6f4f1');expect(manifest.theme_color).toBe('#f6f4f1');expect(html).toContain('name="theme-color" content="#f6f4f1"');expect(html).toContain('viewport-fit=cover');expect(html).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    const iconManifest=JSON.parse(readFileSync(join(root,'static/icons/web/manifest.webmanifest'),'utf8'));expect(iconManifest.background_color).toBe('#f6f4f1');expect(iconManifest.theme_color).toBe('#f6f4f1');
    // openbacky.com keeps its arched header on the Dark ink shell in both schemes (Harbour Night, 2026-12-03).
    for(const path of ['index.html','pricing/index.html','privacy/index.html','terms/index.html','refunds/index.html'])expect(readFileSync(join(root,'marketing-site',path),'utf8')).toContain('name="theme-color" content="#161b25"');
    const colors=readFileSync(join(root,'android/app/src/main/res/values/colors.xml'),'utf8');
    for(const [id,resource] of [['coral','page_light'],['ink','page_dark']]){
      const theme=themes.find(theme=>theme.id===id)!;
      expect(colors.toLowerCase()).toContain('<color name="'+resource+'">'+theme.bg+'</color>');
    }
    expect(colors).toContain('<color name="colorPrimaryDark">#F2F6F5</color>');expect(colors).toContain('<color name="colorPrimary">#0C6660</color>');expect(colors).toContain('<color name="colorAccent">#0C6660</color>');
  });
});

// Phase 11: cobalt, coral, plum and ink restate every colour token on :root[data-theme=…]; harbour is :root with no attribute.
// Ink (Dark ink and coral, 2026-12-03) is the one dark theme; the light-page rules below hold for the other four.
const extraTokens=['--accent-hover','--shade','--overlay','--media-chip'];
const isDark=(id:string)=>themes.find(theme=>theme.id===id)?.pageSurface==='dark';
const colourTokens=[...Object.keys(harbour),'--control','--gold','--gold-wash','--coral-wash','--focus-dark'];
const themeBlocks=Object.fromEntries([...css.matchAll(/:root\[data-theme=(\w+)\]\{([^}]+)\}/g)].map(match=>[match[1],Object.fromEntries([...match[2].matchAll(/(--[\w-]+):([^;]+)/g)].map(token=>[token[1],token[2]]))]));
function palette(id:string){
  const own={...tokens,...(themeBlocks[id]??{})};
  const resolve=(value:string):string=>{const reference=/^var\((--[\w-]+)\)$/.exec(value.trim());return reference?resolve(own[reference[1]]):value.trim();};
  return Object.fromEntries(Object.keys(own).map(name=>[name,resolve(own[name])]));
}
const textOn=(theme:Record<string,string>)=>[
  ...['--bg','--surface','--tint'].flatMap(background=>['--ink','--muted','--accent','--danger','--gold'].map(text=>[text,background])),
  ['--on-accent','--accent'],['--on-accent','--danger'],['--on-shell','--shell'],['--shell-muted','--shell'],['--on-signal','--signal'],['--gold','--gold-wash'],['--danger','--coral-wash'],['--surface','--ink'],['--on-accent','--accent-hover'],
].map(([text,background])=>({pair:text+' on '+background,ratio:contrast(theme[text],theme[background])}));

describe('colour themes',()=>{
  test('all palette definitions remain available, including those hidden from Appearance',()=>{
    expect(themes.map(theme=>theme.id)).toEqual(['harbour','cobalt','coral','plum','ink']);
    expect(Object.keys(themeBlocks).sort()).toEqual(['cobalt','coral','ink','plum']);
    expect(themes.filter(theme=>theme.pageSurface==='dark').map(theme=>theme.id)).toEqual(['ink']);
    expect(css).not.toContain('data-theme=harbour');
    for(const id of Object.keys(themeBlocks))for(const name of colourTokens)expect(themeBlocks[id][name],`${id} ${name}`).toBeDefined();
    for(const id of Object.keys(themeBlocks))for(const name of Object.keys(themeBlocks[id]))expect(colourTokens.includes(name)||extraTokens.includes(name),`${id} ${name}`).toBe(true);
  });
  for(const {id} of themes)test(`${id} passes the harbour contrast pairs and the signal rule`,()=>{
    const theme=palette(id);
    for(const name of colourTokens)expect(theme[name],name).toMatch(/^#[0-9a-f]{6}$/);
    for(const {pair,ratio} of textOn(theme))expect(ratio,pair).toBeGreaterThanOrEqual(4.5);
    // Primary-button text on the shell (light themes' hover face) only applies where on-accent is white.
    if(!isDark(id))expect(contrast(theme['--on-accent'],theme['--shell']),'on-accent on shell').toBeGreaterThanOrEqual(4.5);
    // Non-text: field and switch edges, the focus ring on the page and over black video, the highlight on the shell header.
    for(const background of ['--bg','--surface'])expect(contrast(theme['--control'],theme[background]),'control on '+background).toBeGreaterThanOrEqual(3);
    for(const background of ['--bg','--surface','--tint'])expect(contrast(theme['--accent'],theme[background]),'focus on '+background).toBeGreaterThanOrEqual(3);
    expect(contrast(theme['--focus-dark'],'#000000'),'focus over video').toBeGreaterThanOrEqual(3);
    expect(contrast(theme['--signal'],theme['--shell']),'signal on shell').toBeGreaterThanOrEqual(3);
    // Shell accent: display-size text on the shell only (the sign-in headline's last word), so large-text contrast.
    expect(contrast(theme['--shell-accent'],theme['--shell']),'shell accent on shell').toBeGreaterThanOrEqual(3);
    if(!isDark(id))expect(contrast(theme['--signal'],theme['--bg']),'signal is never light-surface text').toBeLessThan(4.5);
    // The hover face differs from the button face.
    expect(theme['--accent-hover']).not.toBe(theme['--accent']);
    // The checkbox tick is a white data URI on the accent face, so every light theme keeps white on-accent;
    // the dark theme's bright accent takes near-black text and its own tick drawn in that colour.
    if(!isDark(id))expect(theme['--on-accent']).toBe('#ffffff');
    else for(const state of ['checked','indeterminate'])expect(css).toMatch(new RegExp(`:where\\(:root\\[data-theme=${id}\\]\\) input\\[type=checkbox\\]:${state}\\{background-image:url\\("[^"]*stroke='%23${theme['--on-accent'].slice(1)}'`));
  });
  test('the picker, the pre-paint script and the stylesheet agree on each theme',()=>{
    const html=readFileSync(join(root,'src/app.html'),'utf8'),script=/<script>([^<]+)<\/script>/.exec(html)![1];
    expect(script).toContain("localStorage.getItem('openbacky.theme')");
    for(const theme of themes){
      const values=palette(theme.id);
      expect([theme.shell,theme.accent,theme.signal,theme.bg],theme.id).toEqual([values['--shell'],values['--accent'],values['--signal'],values['--bg']]);
      if(theme.id==='coral'||theme.id==='ink')expect(script).toContain(theme.bg);
      else expect(script).not.toContain(theme.bg);
    }
    // The sign-in panel follows the theme's shell; the old harbour illustration is gone.
    const entry=readFileSync(join(root,'src/lib/entry.css'),'utf8');
    const panel=/\.auth-entry \.auth-art\{([^}]*)\}/.exec(entry.slice(entry.indexOf('@media(min-width:1100px)')))?.[1]??'';
    expect(panel).toContain('var(--shell)');expect(panel).not.toMatch(/#[0-9a-f]{3,6}\b/i);expect(entry).not.toContain('backy-harbour');
    // Backy is a vector CSS background: sharp on 2x screens and never fetched while the panel is hidden on phones.
    const art=readFileSync(join(root,'src/lib/AuthArt.svelte'),'utf8');
    expect(art).not.toContain('<img');expect(art).toContain('url(/icons/brand/whale-ink.svg)');
    expect(readFileSync(join(root,'static/icons/brand/whale-ink.svg'),'utf8')).toContain('fill="'+themeBlocks.ink['--ink']+'"');
    expect(existsSync(join(root,'static/auth/backy-harbour.svg'))).toBe(false);
  });
  test('shadows and photo scrims mix --shade, which stays dark in the dark theme',()=>{
    const sources=readdirSync(join(root,'src'),{recursive:true}).filter(path=>/\.(css|svelte)$/.test(String(path))).map(path=>readFileSync(join(root,'src',String(path)),'utf8')).join('\n');
    expect(sources).not.toMatch(/(?:box-shadow|--hero-scrim|--overlay):[^;}]*color-mix\(in srgb,var\(--ink\)/);
    expect(tokens['--shade']).toBe('var(--ink)');expect(themeBlocks.ink['--shade']).toBe('#05070a');
  });
  test('Backy takes the ink text colour on the dark theme wherever the app shows the whale image',()=>{
    expect(css).toContain(':root[data-theme=ink] img.backy-mark{content:url(/icons/brand/whale-ink-256.png)}');
    for(const size of [64,128,256,512])expect(existsSync(join(root,`static/icons/brand/whale-ink-${size}.png`)),`whale-ink-${size}`).toBe(true);
    expect(readFileSync(join(root,'design/brand/ink/backy-ink.svg'),'utf8')).toContain('fill="'+themeBlocks.ink['--ink']+'"');
    // Light Ink and coral uses the same whale in its own text colour, as openbacky.com's light pages do.
    expect(css).toContain(':root[data-theme=coral] img.backy-mark{content:url(/icons/brand/whale-ink-dark-256.png)}');
    for(const size of [64,128,256,512])expect(existsSync(join(root,`static/icons/brand/whale-ink-dark-${size}.png`)),`whale-ink-dark-${size}`).toBe(true);
    expect(readFileSync(join(root,'design/brand/ink/backy-ink-on-light.svg'),'utf8')).toContain('fill="'+themeBlocks.coral['--ink']+'"');
    // On desktop the sidebar brand sits on the shell cap, so it is ink Backy in every theme.
    const shell=readFileSync(join(root,'src/shell.css'),'utf8');
    expect(shell).toContain('.app-shell .shell-sidebar .brand img.backy-mark{content:url(/icons/brand/whale-ink-256.png)}');
    expect(shell).toMatch(/\.shell-sidebar \.sidebar-header\{[^}]*background:var\(--shell\);color:var\(--on-shell\);border-radius:0 0 50% 50%\//);
    const svelte=readdirSync(join(root,'src'),{recursive:true}).filter(path=>String(path).endsWith('.svelte')).map(path=>readFileSync(join(root,'src',String(path)),'utf8')).join('\n');
    const whales=[...svelte.matchAll(/<img[^>]*whale-(?:64|128)\.png[^>]*>/g)].map(match=>match[0]);
    expect(whales.length).toBeGreaterThanOrEqual(10);
    for(const tag of whales)expect(tag,tag).toMatch(/class="[^"]*\bbacky-mark\b/);
  });
  test('teal-tinted shadows follow the theme tokens',()=>{
    const sources=readdirSync(join(root,'src'),{recursive:true}).filter(path=>/\.(css|svelte)$/.test(String(path))).map(path=>readFileSync(join(root,'src',String(path)),'utf8')).join('\n');
    expect(sources).not.toMatch(/rgb\((?:16 39 42|13 90 85|12 102 96)\b/);
  });
});

