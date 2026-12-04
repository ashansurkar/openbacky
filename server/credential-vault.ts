import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function createVault(dataDirectory, hasCredentials) {
  const path = join(dataDirectory, 'connector-key');
  const configured = process.env.CONNECTOR_ENCRYPTION_KEY;
  if (!configured && !existsSync(path)) {
    if (hasCredentials) throw new Error('Connector encryption key is missing. Restore connector-key from backup.');
    writeFileSync(path, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
  }
  const hex = configured || readFileSync(path, 'utf8').trim();
  if (!/^[a-f0-9]{64}$/i.test(hex)) throw new Error('Connector encryption key must be exactly 64 hexadecimal characters.');
  const key = Buffer.from(hex, 'hex');
  return {
    seal(value, context) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      cipher.setAAD(Buffer.from(context));
      const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
      return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), ciphertext.toString('base64')].join('.');
    },
    open(sealed, context) {
      try {
        const [version, iv, tag, ciphertext] = sealed.split('.');
        if (version !== 'v1') throw new Error();
        const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
        decipher.setAAD(Buffer.from(context));
        decipher.setAuthTag(Buffer.from(tag, 'base64'));
        return JSON.parse(Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64')), decipher.final()]).toString('utf8'));
      } catch { throw new Error('Stored data cannot be decrypted. Restore the correct encryption key.'); }
    }
  };
}

export const shareAddressContext=id=>'share-address:'+id;

// Recovery also accepts older databases without either table. Only startup
// initializes a new key when there are no encrypted records to authenticate.
export function validateStoredVault(db,directory){
  const tables=new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('connectors','share_addresses')").all().map(row=>row.name));
  let vault;
  function verify(cipher,context){
    vault??=createVault(directory,true);
    vault.open(cipher,context);
  }
  if(tables.has('connectors')){
    for(const row of db.prepare('SELECT owner,id,credentials FROM connectors').iterate())verify(row.credentials,row.owner+':'+row.id);
  }
  if(tables.has('share_addresses')){
    for(const row of db.prepare('SELECT share_id,cipher FROM share_addresses').iterate())verify(row.cipher,shareAddressContext(row.share_id));
  }
  return vault;
}
