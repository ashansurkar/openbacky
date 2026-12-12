import type {OrganizationDB} from './organization';
const fail=(status:number,message:string)=>Object.assign(Error(message),{status});
const escapeLike=(value:string)=>value.replace(/[\\%_]/g,'\\$&');
export const completeRecipientEmail=(value:string)=>/^[^ @]+@[^ @]+[.][^ @]+$/.test(value);
/** Directory discovery and personal contact policy are shared by SQLite and D1. */
export async function recipientDirectory(db:OrganizationDB,actor:{id:string;household_id?:string},url:URL,hosted=false,guestSupported=false){
 const scope=url.searchParams.get('scope'),query=(url.searchParams.get('q')||'').trim().toLowerCase();
 const household=scope==='household',contacts=scope==='contacts',email=completeRecipientEmail(query),username=query.startsWith('@')?query.slice(1):'';
 if(!household&&!contacts&&(!query||query.length>254))throw fail(400,'Enter a contact name, @username or complete email address.');
 const known=hosted?'(SELECT recipient,last_used FROM account_contacts WHERE owner=? UNION ALL SELECT u.id,c.last_used FROM guest_contacts c JOIN users u ON u.email=c.email COLLATE NOCASE WHERE c.owner_user_id=?)':'(SELECT recipient,last_used FROM account_contacts WHERE owner=?)',knownArgs=hosted?[actor.id,actor.id]:[actor.id];
 let rows:any[]=[];
 const columns='u.id,u.display_name,u.username,u.avatar_version'+(household?'':',u.email,u.avatar_mime')+(hosted?',u.household_id':'');
 if(household)rows=await db.all(`SELECT ${columns} FROM users u WHERE u.disabled=0 AND u.id!=? ${hosted?'AND u.household_id=?':''} ORDER BY COALESCE(u.display_name,u.username),u.id`,[actor.id,...(hosted?[actor.household_id]:[])]);
 else if(!contacts&&email)rows=await db.all(`SELECT ${columns} FROM users u WHERE u.disabled=0 AND u.id!=? AND u.email=? COLLATE NOCASE LIMIT 1`,[actor.id,query]);
 else if(!contacts&&username)rows=await db.all(`SELECT ${columns} FROM users u WHERE u.disabled=0 AND u.id!=? AND u.username LIKE ? ESCAPE '\\' ORDER BY CASE WHEN u.username=? THEN 0 ELSE 1 END,u.username LIMIT 10`,[actor.id,escapeLike(username)+'%',username]);
 else rows=await db.all(`SELECT ${columns} FROM ${known} c JOIN users u ON u.id=c.recipient AND u.disabled=0 WHERE u.id!=? ${!contacts?"AND (u.display_name LIKE ? ESCAPE '\\' OR u.username LIKE ? ESCAPE '\\' OR u.email LIKE ? ESCAPE '\\')":''} GROUP BY u.id ORDER BY MAX(c.last_used) DESC,COALESCE(u.display_name,u.username),u.id`,[...knownArgs,actor.id,...(!contacts?Array(3).fill(escapeLike(query.replace(/^@/,''))+'%'):[])]);
 const guests=hosted&&!household&&(contacts||!rows.length)?await db.all(`SELECT c.email FROM guest_contacts c WHERE c.owner_user_id=? AND NOT EXISTS(SELECT 1 FROM users u WHERE u.email=c.email COLLATE NOCASE) ${contacts?'':email?'AND c.email=? COLLATE NOCASE':"AND c.email LIKE ? ESCAPE '\\'"} ORDER BY c.last_used DESC,c.email`,[actor.id,...(contacts?[]:[email?query:escapeLike(query)+'%'])]):[];
 const avatarParams=contacts?'scope=contacts':'q='+encodeURIComponent(query);
 return{recipients:rows.map(({household_id,avatar_mime,...person})=>({...person,household:hosted?household_id===actor.household_id:true,hasAccount:true,...(!household?{has_avatar:!!avatar_mime,avatar_path:avatar_mime?'/api/recipient-avatars/'+person.id+'?'+avatarParams:null,...(!contacts?{matchedBy:email?'email':username?'username':'contact'}:{})}:{})})),guests:guests.map(({email})=>({email,hasAccount:false})),guestSupported};
}
export async function saveAccountContact(db:OrganizationDB,actor:{id:string},recipient:unknown){
 if(typeof recipient!=='string'||recipient===actor.id)throw fail(400,'Choose another openBacky account.');
 const person=await db.get('SELECT id FROM users WHERE id=? AND disabled=0',[recipient]);if(!person)throw fail(404,'openBacky account not found.');
 const stamp=Date.now();await db.run('INSERT INTO account_contacts(owner,recipient,created,last_used) VALUES(?,?,?,?) ON CONFLICT(owner,recipient) DO UPDATE SET last_used=excluded.last_used',[actor.id,recipient,stamp,stamp]);
 return{ok:true};
}
export async function removeAccountContact(db:OrganizationDB,actor:{id:string},recipient:string,hosted=false){
 await db.run('DELETE FROM account_contacts WHERE owner=? AND recipient=?',[actor.id,recipient]);
 if(hosted)await db.run('DELETE FROM guest_contacts WHERE owner_user_id=? AND email=(SELECT email FROM users WHERE id=?) COLLATE NOCASE',[actor.id,recipient]);
 return{ok:true};
}
/** Contacts are one list: accounts, and (hosted) email-only people remembered from guest invitations. */
const contactEmail=(value:unknown)=>{const email=typeof value==='string'?value.trim().toLowerCase():'';if(!completeRecipientEmail(email)||email.length>254)throw fail(400,'Enter a complete email address.');return email;};
export async function saveEmailContact(db:OrganizationDB,actor:{id:string},value:unknown){
 const email=contactEmail(value),stamp=Date.now();
 await db.run('INSERT INTO guest_contacts(owner_user_id,email,created,last_used) VALUES(?,?,?,?) ON CONFLICT(owner_user_id,email) DO UPDATE SET last_used=excluded.last_used',[actor.id,email,stamp,stamp]);
 return{ok:true};
}
export async function removeEmailContact(db:OrganizationDB,actor:{id:string},value:unknown){
 await db.run('DELETE FROM guest_contacts WHERE owner_user_id=? AND email=? COLLATE NOCASE',[actor.id,contactEmail(value)]);
 return{ok:true};
}
/** Avatar reads must satisfy the same lookup that displayed the account. */
export async function recipientAvatarAllowed(db:OrganizationDB,actor:{id:string;household_id?:string},url:URL,target:string,hosted=false){
 if(url.searchParams.get('scope')==='household')return false;
 const directory=await recipientDirectory(db,actor,url,hosted);return directory.recipients.some(person=>person.id===target);
}
/** Public identity for an authorized access list, without exposing storage metadata. */
export function recipientPublicIdentity(row:any){const{avatar_mime,...safe}=row,id=row.recipient||row.id,query=row.username?'@'+row.username:row.email;return{...safe,has_avatar:!!avatar_mime,avatar_path:avatar_mime&&query?'/api/recipient-avatars/'+id+'?q='+encodeURIComponent(query):null};}
