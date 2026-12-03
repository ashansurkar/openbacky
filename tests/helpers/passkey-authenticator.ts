import {createHash,generateKeyPairSync,randomBytes,sign} from 'node:crypto';
import {isoCBOR} from '@simplewebauthn/server/helpers';

const hash=(value:string|Buffer)=>createHash('sha256').update(value).digest();
export function authenticator(){
  const keys=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),publicKey=keys.publicKey.export({format:'jwk'}),credential=randomBytes(32),id=credential.toString('base64url');
  const cose=isoCBOR.encode(new Map<any,any>([[1,2],[3,-7],[-1,1],[-2,new Uint8Array(Buffer.from(publicKey.x!,'base64url'))],[-3,new Uint8Array(Buffer.from(publicKey.y!,'base64url'))]]));
  let userHandle='';
  return {
    id,
    register(options:any,origin:string,verified=true){
      userHandle=options.user.id;
      const client=Buffer.from(JSON.stringify({type:'webauthn.create',challenge:options.challenge,origin,crossOrigin:false}));
      const length=Buffer.alloc(2);length.writeUInt16BE(credential.length);
      const authData=Buffer.concat([hash(options.rp.id),Buffer.from([verified?0x45:0x41]),Buffer.alloc(4),Buffer.alloc(16),length,credential,cose]);
      const attestation=isoCBOR.encode(new Map<any,any>([['fmt','none'],['attStmt',new Map()],['authData',new Uint8Array(authData)]]));
      return {id,rawId:id,type:'public-key',authenticatorAttachment:'platform',clientExtensionResults:{credProps:{rk:true}},response:{clientDataJSON:client.toString('base64url'),attestationObject:Buffer.from(attestation).toString('base64url'),transports:['internal']}};
    },
    authenticate(options:any,origin:string,counter=1,verified=true){
      const client=Buffer.from(JSON.stringify({type:'webauthn.get',challenge:options.challenge,origin,crossOrigin:false})),count=Buffer.alloc(4);count.writeUInt32BE(counter);
      const data=Buffer.concat([hash(options.rpId),Buffer.from([verified?0x05:0x01]),count]);
      return {id,rawId:id,type:'public-key',authenticatorAttachment:'platform',clientExtensionResults:{},response:{clientDataJSON:client.toString('base64url'),authenticatorData:data.toString('base64url'),signature:sign('sha256',Buffer.concat([data,hash(client)]),keys.privateKey).toString('base64url'),userHandle}};
    },
  };
}
