import {Database} from 'bun:sqlite';
export function seedDeletionImpact(db:Database,owner:string,recipients:string[]){
 const folder=crypto.randomUUID(),file=crypto.randomUUID(),privateFile=crypto.randomUUID(),album=crypto.randomUUID(),stamp=Date.now();let pageKey=stamp;
 db.query("INSERT INTO entries(id,owner,name,kind,size,created,modified,page_key) VALUES(?,?,?,'folder',0,?,?,?)").run(folder,owner,'Shared folder',stamp,stamp,++pageKey);
 for(const [id,name,parent] of [[file,'Shared photo',folder],[privateFile,'Private photo',null]])db.query("INSERT INTO entries(id,owner,parent,name,kind,size,created,modified,object_key,page_key) VALUES(?,?,?,?,'file',1,?,?,?,?)").run(id,owner,parent,name,stamp,stamp,'managed/'+owner+'/'+id,++pageKey);
 db.query('INSERT INTO albums(id,owner,title,created,page_key) VALUES(?,?,?,?,?)').run(album,owner,'Shared album',stamp,++pageKey);
 db.query('INSERT INTO album_items(album_id,entry_id,contributor,created,position) VALUES(?,?,?,?,1)').run(album,file,owner,stamp);
 db.query("INSERT INTO album_grants(album_id,user_id,permission) VALUES(?,?,'VIEW')").run(album,recipients[1]);
 const grant=(recipient:string,entry:string|null,collection:string|null,expiry:number|null)=>db.query('INSERT INTO recipient_shares(id,owner,recipient,entry_id,album_id,created,expires_at,page_key) VALUES(?,?,?,?,?,?,?,?)').run(crypto.randomUUID(),owner,recipient,entry,collection,stamp,expiry,++pageKey);
 grant(recipients[0],folder,null,null);grant(recipients[0],file,null,stamp+100000);grant(recipients[1],null,album,stamp+100000);grant(recipients[2],file,null,stamp-1);
 const links:string[]=[];
 for(const [entry,collection,expiry] of [[file,null,stamp+100000],[folder,null,0],[null,album,stamp+100000],[file,null,stamp-1]] as const){const id=crypto.randomUUID();db.query('INSERT INTO shares(id,owner,entry_id,album_id,token_hash,expires,created,page_key) VALUES(?,?,?,?,?,?,?,?)').run(id,owner,entry,collection,'secret-'+id,expiry,stamp,++pageKey);if(expiry===0||expiry>stamp)links.push(id);}
 return{folder,file,privateFile,album,links};
}
