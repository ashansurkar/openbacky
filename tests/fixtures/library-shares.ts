import type {Database} from 'bun:sqlite';
export function libraryShareFixture(db:Database,owner:string,recipient:string,household?:string){
 const connector=crypto.randomUUID(),ancestor=crypto.randomUUID(),folder=crypto.randomUUID(),sibling=crypto.randomUUID(),share=crypto.randomUUID();
 db.query(`INSERT INTO connectors(id,${household?'household_id,':''}owner,name,provider,bucket,prefix,region,credentials,created,checked,page_key) VALUES(?,${household?'?,':''}?,'B2','b2','fixture-bucket','private-prefix','fixture-region','fixture-unusable-credentials',1,1,9001)`).run(connector,...(household?[household]:[]),owner);
 for(const [id,name,parent,key] of [[ancestor,'Folder A',null,9002],[folder,'Jerusha',ancestor,9003],[sibling,'Private sibling',ancestor,9004]])db.query("INSERT INTO entries(id,owner,connector_id,parent,name,kind,size,created,modified,page_key) VALUES(?,?,?,?,?,'folder',0,1,1,?)").run(id,owner,connector,parent,name,key);
 db.query("INSERT INTO recipient_shares(id,owner,recipient,entry_id,allow_download,permission,created,page_key) VALUES(?,?,?,?,0,'VIEW',1,9005)").run(share,owner,recipient,folder);
 return{connector,ancestor,folder,sibling,share};
}
