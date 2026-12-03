import type {DBAdapter,Where} from 'better-auth';

export const passkeySchema=`
CREATE TABLE auth_passkeys(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,rp_id TEXT NOT NULL,name TEXT NOT NULL,credential_id TEXT NOT NULL,public_key TEXT NOT NULL,counter INTEGER NOT NULL CHECK(counter>=0),device_type TEXT NOT NULL,backed_up INTEGER NOT NULL,transports TEXT NOT NULL,created INTEGER NOT NULL,aaguid TEXT,UNIQUE(rp_id,credential_id));
CREATE INDEX auth_passkeys_user ON auth_passkeys(user_id,rp_id);
CREATE TABLE auth_passkey_verifications(id TEXT PRIMARY KEY,identifier_hash TEXT NOT NULL UNIQUE,rp_id TEXT NOT NULL,purpose TEXT NOT NULL CHECK(purpose IN ('register','authenticate')),session_hash TEXT,value TEXT NOT NULL,expires INTEGER NOT NULL,created INTEGER NOT NULL,updated INTEGER NOT NULL);
CREATE INDEX auth_passkey_verifications_expiry ON auth_passkey_verifications(expires);
`;
export type PasskeyConfig={origin:string;secret:string;androidOrigins?:string[]};
export type PasskeyProof={purpose:'register'|'authenticate'|'manage';token?:string;credentialID?:string};
type Store={get:(sql:string,args?:any[])=>Promise<any>;all?:(sql:string,args?:any[])=>Promise<any[]>;run:(sql:string,args?:any[])=>Promise<any>};
type Config={hosted?:boolean;provider?:'native'|'magic';passkeys:PasskeyConfig;passkeyProof:PasskeyProof};

// Authentication policy over the existing catalog; every credential write checks
// the live account/session in the write itself. D1 needs no interactive transaction.
export function createPasskeyStore(db:Store,config:Config,digest:(value:string)=>Promise<string>){
  const {hosted=false,provider='native',passkeyProof:proof}=config,rp=new URL(config.passkeys.origin).hostname,column=hosted?'token_hash':'token';
  const active=`u.disabled=0 AND u.must_change_password=0${hosted?' AND u.household_id IS NOT NULL':''}`;
  const session=`EXISTS(SELECT 1 FROM sessions s WHERE s.user_id=u.id AND s.${column}=? AND s.expires>?${hosted?` AND s.auth_provider='${provider}' AND s.household_id=u.household_id`:''})`;
  const live=async()=>[proof.token?await digest(proof.token):'',Date.now()];
  const invalid=()=>{throw Object.assign(new Error('Passkey verification is unavailable. Try signing in again.'),{status:401});};
  function clause(where:Where[],fields:string[]){const row=where?.[0];if(where?.length!==1||!fields.includes(row.field)||(row.operator&&row.operator!=='eq')||row.connector==='OR'||typeof row.value!=='string')throw Error('Unsupported passkey query.');return {field:row.field,value:row.value as string};}
  const key=(row:any)=>row?{id:row.id,userId:row.user_id,name:row.name,credentialID:row.credential_id,publicKey:row.public_key,counter:row.counter,deviceType:row.device_type,backedUp:!!row.backed_up,transports:row.transports,createdAt:new Date(row.created),aaguid:row.aaguid}:null;
  const verification=(row:any)=>row?{id:row.id,identifier:row.identifier_hash,value:row.value,expiresAt:new Date(row.expires),createdAt:new Date(row.created),updatedAt:new Date(row.updated)}:null;
  async function find({model,where}:any):Promise<any>{
    if(model==='verification'){
      const c=clause(where,['id','identifier']);
      return verification(await db.get(`SELECT * FROM auth_passkey_verifications WHERE ${c.field==='id'?'id':'identifier_hash'}=? AND rp_id=?`,[c.field==='id'?c.value:await digest(c.value),rp]));
    }
    const c=clause(where,['id','credentialID']),field=c.field==='id'?'id':'credential_id';
    return key(await db.get(`SELECT p.* FROM auth_passkeys p JOIN users u ON u.id=p.user_id WHERE p.${field}=? AND p.rp_id=? AND ${active}${proof.purpose==='authenticate'?'':` AND ${session}`}`,[c.value,rp,...(proof.purpose==='authenticate'?[]:await live())]));
  }
  const methods:Pick<DBAdapter,'create'|'findOne'|'findMany'|'update'|'delete'|'deleteMany'|'consumeOne'>={
    async create({model,data}:any){
      if(model==='verification'){
        const stamp=Date.now(),id=crypto.randomUUID();await db.run('DELETE FROM auth_passkey_verifications WHERE expires<=?',[stamp]);
        await db.run('INSERT INTO auth_passkey_verifications(id,identifier_hash,rp_id,purpose,session_hash,value,expires,created,updated) VALUES(?,?,?,?,?,?,?,?,?)',[id,await digest(data.identifier),rp,proof.purpose,proof.purpose==='register'?(await live())[0]:null,data.value,data.expiresAt.getTime(),stamp,stamp]);
        return {...data,id};
      }
      if(proof.purpose!=='register'||!proof.token)invalid();
      const id=crypto.randomUUID(),row=await db.get(`INSERT INTO auth_passkeys(id,user_id,rp_id,name,credential_id,public_key,counter,device_type,backed_up,transports,created,aaguid) SELECT ?,u.id,?,?,?,?,?,?,?,?,?,? FROM users u WHERE u.id=? AND ${active} AND ${session} AND (SELECT COUNT(*) FROM auth_passkeys WHERE user_id=u.id AND rp_id=?)<10 RETURNING *`,[id,rp,data.name||'Passkey',data.credentialID,data.publicKey,data.counter,data.deviceType,Number(data.backedUp),data.transports||'',data.createdAt.getTime(),data.aaguid||null,data.userId,...await live(),rp]);
      if(!row)invalid();return key(row);
    },
    findOne:find,
    async findMany(query:any):Promise<any[]>{
      if(query.model==='verification'){const row=await find(query);return row?[row]:[];}
      const c=clause(query.where,['userId']);if(!proof.token||!db.all)invalid();
      const rows=await db.all!(`SELECT p.* FROM auth_passkeys p JOIN users u ON u.id=p.user_id WHERE p.user_id=? AND p.rp_id=? AND ${active} AND ${session} ORDER BY p.created,p.id LIMIT 10`,[c.value,rp,...await live()]);return rows.map(key);
    },
    async update({model,where,update}:any):Promise<any>{
      if(model!=='passkey'||proof.purpose!=='authenticate'||Object.keys(update).length!==1||!Number.isSafeInteger(update.counter)||update.counter<0)invalid();
      const c=clause(where,['id']);
      const row=await db.get(`UPDATE auth_passkeys SET counter=? WHERE id=? AND rp_id=? AND credential_id=? AND (counter<? OR (counter=0 AND ?=0)) AND EXISTS(SELECT 1 FROM users u WHERE u.id=auth_passkeys.user_id AND ${active}) RETURNING *`,[update.counter,c.value,rp,proof.credentialID||'',update.counter,update.counter]);
      if(!row)invalid();return key(row);
    },
    async delete({model,where}:any){
      if(model!=='passkey'||proof.purpose!=='manage'||!proof.token)invalid();
      const c=clause(where,['id']),row=await db.get(`DELETE FROM auth_passkeys WHERE id=? AND rp_id=? AND EXISTS(SELECT 1 FROM users u WHERE u.id=auth_passkeys.user_id AND ${active} AND ${session}) RETURNING id`,[c.value,rp,...await live()]);
      if(!row)invalid();
    },
    async consumeOne({model,where}:any):Promise<any>{
      if(model!=='verification')invalid();const c=clause(where,['id']);
      // One DELETE is the single-use claim, even across separate Workers/processes.
      return verification(await db.get(`DELETE FROM auth_passkey_verifications WHERE id=? AND rp_id=? AND purpose=? AND expires>? AND (session_hash IS NULL OR session_hash=?) RETURNING *`,[c.value,rp,proof.purpose,Date.now(),(await live())[0]]));
    },
    async deleteMany({model,where}:any){
      if(model!=='verification')invalid();const c=clause(where,['identifier']);
      const row=await db.get('DELETE FROM auth_passkey_verifications WHERE identifier_hash=? AND rp_id=? RETURNING id',[await digest(c.value),rp]);return row?1:0;
    },
  };
  return methods;
}
