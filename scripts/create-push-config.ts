import {writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
const [destination,contact]=process.argv.slice(2);
if(!destination||!/^mailto:[^\s@]+@[^\s@]+$/.test(contact||''))throw Error('Usage: bun scripts/create-push-config.ts /secure/path/push-config.json mailto:operator@example.com');
const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
const config={PUSH_PRIVATE_JWK:JSON.stringify(await crypto.subtle.exportKey('jwk',pair.privateKey)),PUSH_ENCRYPTION_KEY:Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex'),PUSH_CONTACT:contact};
writeFileSync(resolve(destination),JSON.stringify(config,null,2)+'\n',{mode:0o600,flag:'wx'});
console.log('Wrote notification configuration to '+resolve(destination)+'. Store it outside the repository and backup metadata.');
