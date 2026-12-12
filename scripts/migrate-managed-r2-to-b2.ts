import {S3Client,ListObjectsV2Command,HeadObjectCommand,GetObjectCommand} from '@aws-sdk/client-s3';
import {Upload} from '@aws-sdk/lib-storage';

// Copy and verify managed objects. This script never deletes R2 source data.
const required=(name:string)=>{const value=process.env[name];if(!value)throw Error(`Missing ${name}.`);return value;};
const verifyOnly=process.argv.includes('--verify-only');
const account=required('CF_R2_ACCOUNT_ID'),r2Bucket=required('CF_R2_BUCKET');
if(!/^[a-f0-9]{32}$/.test(account))throw Error('Invalid R2 account ID.');
const endpoint=new URL(required('MANAGED_B2_ENDPOINT'));
if(endpoint.protocol!=='https:'||!/^s3\.[a-z0-9-]+\.backblazeb2\.com$/.test(endpoint.hostname)||endpoint.pathname!=='/'||endpoint.search||endpoint.hash)throw Error('Invalid managed B2 endpoint.');
const b2Bucket=required('MANAGED_B2_BUCKET');
const r2=new S3Client({region:'auto',endpoint:`https://${account}.r2.cloudflarestorage.com`,credentials:{accessKeyId:required('CF_R2_ACCESS_KEY_ID'),secretAccessKey:required('CF_R2_SECRET_ACCESS_KEY')},maxAttempts:3,forcePathStyle:true});
const b2=new S3Client({region:endpoint.hostname.split('.')[1],endpoint:endpoint.origin,credentials:{accessKeyId:required('MANAGED_B2_KEY_ID'),secretAccessKey:required('MANAGED_B2_APPLICATION_KEY')},maxAttempts:3,forcePathStyle:true});
const noKey=(error:any)=>error?.$metadata?.httpStatusCode===404||['NotFound','NoSuchKey'].includes(error?.name);
async function head(client:S3Client,bucket:string,key:string){try{return await client.send(new HeadObjectCommand({Bucket:bucket,Key:key}));}catch(error){if(noKey(error))return null;throw error;}}
async function hash(client:S3Client,bucket:string,key:string){
  const result=await client.send(new GetObjectCommand({Bucket:bucket,Key:key})),hasher=new Bun.CryptoHasher('sha256');let size=0;
  for await(const chunk of result.Body as any){hasher.update(chunk);size+=chunk.byteLength;}
  return{digest:hasher.digest('hex'),size};
}
let copied=0,verified=0,bytes=0;
try{
  for(const prefix of ['managed/','openbacky/previews/','openbacky/avatars/','openbacky/album-films/']){
    let cursor:string|undefined;
    do{
      const page=await r2.send(new ListObjectsV2Command({Bucket:r2Bucket,Prefix:prefix,ContinuationToken:cursor,MaxKeys:100}));
      for(const item of page.Contents||[]){
        const key=item.Key;
        if(!key||key.includes('/../')||key.includes('/./')||!Number.isSafeInteger(item.Size)||item.Size!<0)throw Error('Source listing contains an invalid managed object.');
        const source=await head(r2,r2Bucket,key);if(!source||source.ContentLength!==item.Size)throw Error('Source changed while migration was running.');
        let target=await head(b2,b2Bucket,key);
        if(!target){
          if(verifyOnly)throw Error('A managed object is missing from B2.');
          const object=await r2.send(new GetObjectCommand({Bucket:r2Bucket,Key:key}));
          await new Upload({client:b2,params:{Bucket:b2Bucket,Key:key,Body:object.Body as any,ContentType:object.ContentType||'application/octet-stream',CacheControl:object.CacheControl},queueSize:2,partSize:8*1024*1024,leavePartsOnError:false}).done();
          copied++;target=await head(b2,b2Bucket,key);
        }
        if(!target||target.ContentLength!==source.ContentLength)throw Error('Managed object length differs after transfer.');
        const [left,right]=await Promise.all([hash(r2,r2Bucket,key),hash(b2,b2Bucket,key)]);
        if(left.size!==right.size||left.digest!==right.digest)throw Error('Managed object checksum differs after transfer.');
        verified++;bytes+=left.size;
      }
      cursor=page.IsTruncated?page.NextContinuationToken:undefined;
    }while(cursor);
  }
  console.info(JSON.stringify({verifyOnly,copied,verified,verifiedBytes:bytes}));
}finally{r2.destroy();b2.destroy();}
