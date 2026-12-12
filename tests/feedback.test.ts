import {describe,expect,test} from 'bun:test';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {feedbackHref,ideasBoardUrl,signInHelpHref,supportEmail,systemLabel} from '../src/lib/feedback';

const androidWebView='Mozilla/5.0 (Linux; Android 15; Pixel 8 Build/AP4A.250105.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36';
const macChrome='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const macSafari='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';
const iphone='Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const windowsEdge='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.70';
const linuxFirefox='Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0';

const decode=(href:string)=>{const url=new URL(href);return {to:url.pathname,subject:url.searchParams.get('subject'),body:url.searchParams.get('body')};};

describe('feedback links',()=>{
  test('names the system briefly from the user agent',()=>{
    expect(systemLabel(macChrome)).toBe('Chrome 131 on macOS');
    expect(systemLabel(macSafari)).toBe('Safari 18 on macOS');
    expect(systemLabel(iphone)).toBe('Safari 18 on iOS 18.1');
    expect(systemLabel(windowsEdge)).toBe('Edge 131 on Windows');
    expect(systemLabel(linuxFirefox)).toBe('Firefox 133 on Linux');
    expect(systemLabel('')).toBe('Unknown system');
  });

  test('drafts an Android feedback email with only the app and Android versions',()=>{
    const {to,subject,body}=decode(feedbackHref({appVersion:'0.4.24 (36)',userAgent:androidWebView}));
    expect(to).toBe(supportEmail);expect(subject).toBe('openBacky feedback');
    expect(body).toContain('What happened?');expect(body).toContain('What did you expect?');
    expect(body).toContain('App: Android app 0.4.24 (36)\r\nSystem: Android 15');
    expect(body).not.toMatch(/Pixel|Build\/|Mozilla|Chrome/);
  });

  test('drafts a web feedback email with the browser and system',()=>{
    const {body}=decode(feedbackHref({appVersion:null,userAgent:macChrome}));
    expect(body).toContain('App: web app\r\nSystem: Chrome 131 on macOS');
    expect(body).not.toContain('Mozilla');
  });

  test('points sign-in help at support and ideas at the public board as a plain link',()=>{
    expect(decode(signInHelpHref)).toMatchObject({to:supportEmail,subject:'Trouble signing in to openBacky',body:null});
    expect(ideasBoardUrl).toBe('https://openbacky.userjot.com/?openFeedback');
    const sources=['src/lib/shell/YouPage.svelte','src/routes/+page.svelte','src/app.html'].map(path=>readFileSync(join(import.meta.dir,'..',path),'utf8')).join('\n');
    expect(sources).not.toContain('cdn.userjot.com');
    expect(sources).not.toContain('jotlens');
  });

  test('shows help and the sign-in help line only for the hosted service, with no stage label',()=>{
    const you=readFileSync(join(import.meta.dir,'..','src','lib','shell','YouPage.svelte'),'utf8');
    expect(you).toContain("const hosted=$derived(context.authProvider==='magic')");
    expect(you).toMatch(/\{#if hosted\}\s*<section class="you-group" aria-labelledby="you-group-help">/);
    // The about line names the server version in both editions; help stays hosted-only.
    expect(you).toContain('{#if hosted||serverVersion||appVersion}<p class="you-about"><strong>openBacky</strong>{#if serverVersion}');expect(you).not.toMatch(/early access/i);
    const page=readFileSync(join(import.meta.dir,'..','src','routes','+page.svelte'),'utf8');
    expect(page).toContain('open<span>Backy</span></div>{/snippet}');expect(page).not.toMatch(/early access/i);
    expect(page).toContain(`{#if authProvider==='magic'}<p class="auth-help">Need help signing in? <a href={signInHelpHref}>Email {supportEmail}</a></p>{/if}`);
  });
});
