import {Hono} from 'hono';
import type {OrganizationDB} from './organization';
import {search,searchPeople} from './search';

type SearchActor={id:string;household_id?:string};
type Bindings={db:OrganizationDB;actor:SearchActor};
const app=new Hono<{Bindings:Bindings}>();
app.use(async(c,next)=>{await next();c.header('Cache-Control','no-store');c.header('Content-Type','application/json; charset=utf-8');});
// The runtime owns error redaction, request IDs and audit handling.
app.onError(error=>{throw error;});
app.get('/api/search',async c=>c.json(await search(c.env.db,new URL(c.req.url),c.env.actor)));
app.get('/api/search/people',async c=>c.json(await searchPeople(c.env.db,c.env.actor)));

/** Called only after the runtime's session, onboarding and device-scope checks. */
export function searchResponse(url:URL,method:string,db:OrganizationDB,actor:SearchActor):Promise<Response>|null{
  // Preserve existing fallthrough, including HEAD (which Hono otherwise maps to GET).
  if(method!=='GET'||!['/api/search','/api/search/people'].includes(url.pathname))return null;
  return Promise.resolve(app.fetch(new Request(url),{db,actor}));
}
