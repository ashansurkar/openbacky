import {createHmac,timingSafeEqual} from 'node:crypto';
import {isIP} from 'node:net';

// A second, home-network-only listener lets members on the same network as the server upload and
// stream without the public relay. PUBLIC_ORIGIN stays the server's identity; see docs/HOME_NETWORK.md.
export const HOME_ROUTES_PATH='/api/home-routes';
export const HOME_ROUTE_PROOF_PATH='/api/home-routes/proof';
export const MAX_LOCAL_ORIGINS=4;
export type HomeRoutes={port:number;origins:string[]};

const fail=(message:string)=>Error(`Home network access: ${message}`);
const privateNames=['.local','.lan','.home.arpa','.internal'];

/** Private addresses a home network uses. Plain HTTP is only allowed to these. */
export function isPrivateHost(hostname:string){
  const host=hostname.toLowerCase().replace(/^\[|\]$/g,'');
  if(isIP(host)===4){const [a,b]=host.split('.').map(Number);return a===10||(a===172&&b>=16&&b<=31)||(a===192&&b===168);}
  if(isIP(host)===6)return /^f[cd][0-9a-f]{2}:/.test(host);
  if(host==='localhost'||host.endsWith('.localhost'))return false;
  return privateNames.some(suffix=>host.endsWith(suffix)&&host.length>suffix.length)||/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(host);
}

// Loopback and the unspecified address only ever mean the server itself.
function isLoopback(hostname:string){
  const host=hostname.toLowerCase().replace(/^\[|\]$/g,'');
  return host==='localhost'||host.endsWith('.localhost')||host==='::1'||host==='::'||host==='0.0.0.0'||(isIP(host)===4&&host.startsWith('127.'));
}

function localOrigin(value:string,publicOrigin:string){
  let url:URL;
  try{url=new URL(value);}catch{throw fail(`"${value}" in LOCAL_ORIGINS is not an address.`);}
  if(!['http:','https:'].includes(url.protocol)||url.origin.toLowerCase()!==value.replace(/\/$/,'').toLowerCase())
    throw fail(`"${value}" in LOCAL_ORIGINS must be only a scheme, host and optional port, such as http://192.168.1.20:8090.`);
  if(isLoopback(url.hostname))throw fail(`"${value}" in LOCAL_ORIGINS only works on the server itself.`);
  if(url.protocol==='http:'&&!isPrivateHost(url.hostname))
    throw fail(`"${value}" in LOCAL_ORIGINS uses plain HTTP on an address that is not private. Use a home-network address or HTTPS.`);
  if(url.origin===publicOrigin)throw fail(`"${value}" in LOCAL_ORIGINS is the same as PUBLIC_ORIGIN.`);
  return url.origin;
}

export const DEFAULT_HOME_PORT=8090;

/** Reads LOCAL_ORIGINS and HOME_PORT (8090 by default). Returns null when the feature is off; throws when it is half-configured. */
export function homeRoutesConfig(env:{HOME_PORT?:string;LOCAL_ORIGINS?:string;PORT?:string},publicOrigin:string|undefined):HomeRoutes|null{
  const list=env.LOCAL_ORIGINS?.trim(),port=env.HOME_PORT?.trim()||(list?String(DEFAULT_HOME_PORT):'');
  if(!list){if(port)throw fail('HOME_PORT is set but LOCAL_ORIGINS is empty. List the home-network addresses, or remove HOME_PORT.');return null;}
  if(!publicOrigin)throw fail('LOCAL_ORIGINS needs PUBLIC_ORIGIN, the address every app uses as this server\'s identity.');
  // Apps fetch their route keys from PUBLIC_ORIGIN, so it must never be plain HTTP across the internet.
  if(!publicOrigin.startsWith('https://'))throw fail('LOCAL_ORIGINS needs an https PUBLIC_ORIGIN, because apps fetch their route keys from it.');
  const number=Number(port);
  if(!/^\d+$/.test(port)||!Number.isSafeInteger(number)||number>65535)throw fail('HOME_PORT must be a port number.');
  if(number!==0&&number===Number(env.PORT||8080))throw fail('HOME_PORT must differ from PORT.');
  const origins=[...new Set(list.split(',').map(value=>value.trim()).filter(Boolean).map(value=>localOrigin(value,publicOrigin)))];
  if(!origins.length)throw fail('LOCAL_ORIGINS lists no addresses.');
  if(origins.length>MAX_LOCAL_ORIGINS)throw fail(`LOCAL_ORIGINS lists more than ${MAX_LOCAL_ORIGINS} addresses.`);
  return {port:number,origins};
}

const derive=(secret:string,label:string)=>createHmac('sha256',secret).update(label).digest('base64url');

/** Stable values derived from the auth secret: a public instance ID and the secret behind every route key. */
export function homeIdentity(authSecret:string){
  return {instanceId:derive(authSecret,'openbacky home-route instance v1').slice(0,22),routeSecret:derive(authSecret,'openbacky home-route secret v1')};
}

/**
 * Each browser session and each device gets its own route key. The server only proves a route for a subject
 * that is still active, so signing out, changing a password, disabling a member or revoking a phone ends it.
 * A session subject names the member and a tag derived from the session's token hash; the hash itself never
 * leaves the server, because the subject travels in plain text to the home listener.
 */
export type RouteSubject=`session:${string}`|`device:${string}`;
export const validSubject=(value:unknown):value is RouteSubject=>typeof value==='string'&&/^(device:[0-9a-fA-F-]{36}|session:[0-9a-fA-F-]{36}\.[A-Za-z0-9_-]{22})$/.test(value);
export const subjectKey=(routeSecret:string,subject:RouteSubject)=>derive(routeSecret,'route-subject:'+subject);
export const sessionSubject=(routeSecret:string,userId:string,tokenHash:string):RouteSubject=>`session:${userId}.${derive(routeSecret,'route-session:'+tokenHash).slice(0,22)}`;
/** Whether [subject] names one of these live sessions (token hashes) of its member. */
export function sessionSubjectMatches(routeSecret:string,subject:string,userId:string,tokenHashes:string[]){
  const wanted=Buffer.from(subject);
  return tokenHashes.some(tokenHash=>{const actual=Buffer.from(sessionSubject(routeSecret,userId,tokenHash));return actual.length===wanted.length&&timingSafeEqual(actual,wanted);});
}

export const validNonce=(value:unknown):value is string=>typeof value==='string'&&/^[A-Za-z0-9_-]{16,128}$/.test(value);
export const routeProof=(routeKey:string,nonce:string)=>createHmac('sha256',routeKey).update('proof:'+nonce).digest('base64url');

/**
 * The home listener only serves clients on a private network, whatever address it was published on.
 * Tailscale's 100.64.0.0/10 and fd7a:115c:a1e0::/48 are not a home network: any device in the tailnet, or
 * shared into it, has one.
 */
export function isHomeNetworkClient(address:unknown){
  if(typeof address!=='string')return false;
  const host=address.toLowerCase().replace(/^::ffff:(?=\d+\.)/,'');
  if(isIP(host)===4){const [a,b]=host.split('.').map(Number);return a===127||a===10||(a===172&&b>=16&&b<=31)||(a===192&&b===168)||(a===169&&b===254);}
  if(isIP(host)===6)return host==='::1'||(/^f[cd][0-9a-f]{2}:/.test(host)&&!/^fd7a:115c:a1e0:/.test(host))||/^fe[89ab][0-9a-f]:/.test(host);
  return false;
}

/** The listed origin a home-listener request was addressed to, from its Host header. */
export function matchLocalOrigin(origins:string[],host:unknown){
  if(typeof host!=='string'||!host)return null;
  const wanted=host.toLowerCase();
  return origins.find(origin=>new URL(origin).host===wanted)||null;
}

/**
 * A request that came through a proxy, tunnel or Tailscale Serve/Funnel. Those rewrite the client address to
 * the server itself, so the home listener refuses anything that carries their headers.
 */
const PROXY_HEADERS=new Set(['forwarded','via','x-real-ip','x-client-ip','x-cluster-client-ip','cf-connecting-ip','cf-ray','true-client-ip','fastly-client-ip']);
export const proxiedRequest=(headers:Record<string,unknown>)=>Object.keys(headers).some(name=>{const lower=name.toLowerCase();return PROXY_HEADERS.has(lower)||lower.startsWith('x-forwarded-')||lower.startsWith('tailscale-');});

/** Marks the home listener's own refusals, so apps know the request never ran and can resend it publicly. */
export const ROUTE_HEADER='X-Openbacky-Route';
/** The Android app's routed reads send this; only then does the home listener read the public session cookie. */
export const ROUTED_READ='read';

/**
 * Browsers opened at a home address keep their session in a cookie named after its port. Cookies aren't
 * port-specific, so this stops another openBacky or app on the same address from sharing the name.
 */
export const homeCookieName=(origin:string)=>{const url=new URL(origin);return `openbacky_home_${url.port||(url.protocol==='https:'?'443':'80')}`;};
