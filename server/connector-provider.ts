import { S3Client, ListBucketsCommand, ListObjectsV2Command, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, HeadObjectCommand, CreateMultipartUploadCommand, UploadPartCommand, CompleteMultipartUploadCommand, AbortMultipartUploadCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Upload } from '@aws-sdk/lib-storage';
import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { validateEndpoint, storageRequestHandler } from './endpoint-policy.ts';

const fail = (status,message) => Object.assign(new Error(message),{status});
export function providerError(err) {
  if (err.status) return err;
  const code = err.name || err.Code;
  if (['AccessDenied','InvalidAccessKeyId','SignatureDoesNotMatch','InvalidToken','ExpiredToken','Forbidden'].includes(code) || err.$metadata?.httpStatusCode === 403) return fail(400,'Access denied by the storage provider. Check the key, region, and bucket permissions.');
  if (['NoSuchBucket','NotFound','NoSuchKey','NoSuchVersion'].includes(code)) return fail(404,'The bucket or file is unavailable at the storage provider.');
  if (['PermanentRedirect','AuthorizationHeaderMalformed','IllegalLocationConstraintException'].includes(code)) return fail(400,'The bucket region does not match. Enter the bucket’s actual region.');
  return fail(502,'The storage provider could not complete the request. Check its availability and your connection settings.');
}
export function makeS3Client(config) {
  return new S3Client({
    region:config.region, credentials:{accessKeyId:config.accessKeyId,secretAccessKey:config.secretAccessKey},
    ...(config.endpoint ? {endpoint:validateEndpoint(config.endpoint)} : {}),
    forcePathStyle:config.provider !== 'aws', followRegionRedirects:false, maxAttempts:2,
    requestChecksumCalculation:'WHEN_REQUIRED', responseChecksumValidation:'WHEN_REQUIRED',
    requestHandler:storageRequestHandler(config.endpoint)
  });
}
function credentials(data) {
  if (!['b2','aws','s3'].includes(data.provider)) throw fail(400,'Choose a storage provider.');
  for (const field of ['accessKeyId','secretAccessKey']) if (typeof data[field] !== 'string' || !data[field].trim() || data[field].length > 1024 || /[\r\n]/.test(data[field])) throw fail(400,'Enter both credential fields.');
  const config={provider:data.provider,accessKeyId:data.accessKeyId.trim(),secretAccessKey:data.secretAccessKey.trim(),region:data.region||'us-east-1'};
  if (typeof config.region !== 'string' || !/^[a-z0-9-]{1,64}$/.test(config.region)) throw fail(400,'Enter a valid region.');
  if (config.provider === 's3') config.endpoint=validateEndpoint(data.endpoint);
  return config;
}
export function normalizePrefix(value) {
  if (typeof value !== 'string' || !value || value.length > 400 || !/^[a-zA-Z0-9_./-]+$/.test(value) || value.startsWith('/') || value.split('/').some(part=>part==='.'||part==='..')) throw fail(400,'Use a relative folder prefix with letters, numbers, hyphens, underscores, or slashes.');
  return value.endsWith('/') ? value : value+'/';
}
export function bucketName(value) {
  if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(value) || value.includes('..') || /^\d+\.\d+\.\d+\.\d+$/.test(value)) throw fail(400,'Enter a valid existing bucket name.');
  return value;
}

export async function discoverCredentials(data, {fetchImpl=fetch, clientFactory=makeS3Client}={}) {
  const config=credentials(data);
  if (config.provider==='b2') {
    const response=await fetchImpl('https://api.backblazeb2.com/b2api/v4/b2_authorize_account', {headers:{Authorization:'Basic '+Buffer.from(config.accessKeyId+':'+config.secretAccessKey).toString('base64')},redirect:'error',signal:AbortSignal.timeout(20000)});
    if (!response.ok) throw fail(400,'Backblaze could not validate this application key. Check the Key ID and Application Key.');
    const result=await response.json();
    const api=result.apiInfo?.storageApi, allowed=api?.allowed;
    if (!allowed?.buckets?.length) throw fail(400,'Use a Backblaze application key restricted to the intended bucket. Broad account keys are not saved.');
    if (!['readFiles','writeFiles','deleteFiles','listFiles'].every(cap=>allowed.capabilities?.includes(cap))) throw fail(400,'The Backblaze key needs listFiles, readFiles, writeFiles, and deleteFiles for this bucket.');
    if (allowed.capabilities.some(cap=>['writeKeys','deleteKeys','deleteBuckets'].includes(cap))) throw fail(400,'Use a bucket-scoped application key without account-wide key or bucket deletion permissions.');
    if (typeof api.s3ApiUrl !== 'string' || !/^https:\/\/s3\.[a-z0-9-]+\.backblazeb2\.com\/?$/.test(api.s3ApiUrl)) throw fail(502,'Backblaze returned an unexpected storage endpoint.');
    config.endpoint=validateEndpoint(api.s3ApiUrl);config.region=new URL(config.endpoint).hostname.split('.')[1];config.allowedPrefix=allowed.namePrefix||'';
    if (config.allowedPrefix) normalizePrefix(config.allowedPrefix);
    const buckets=allowed.buckets.filter(bucket=>bucket.name).map(bucket=>({name:bucket.name}));
    if (!buckets.length) throw fail(400,'No named bucket is available to this key. Check the bucket restriction.');
    return {config,buckets,manualAllowed:false,suggestedPrefix:config.allowedPrefix ? config.allowedPrefix+'openbacky/' : 'openbacky/',notice:'Bucket-restricted Backblaze key verified.'};
  }
  const client=clientFactory(config);
  try {
    const buckets=[];let token;
    do {
      const result=await client.send(new ListBucketsCommand({...(token?{ContinuationToken:token}:{})}));
      buckets.push(...(result.Buckets||[]).filter(item=>item.Name).map(item=>({name:item.Name,region:item.BucketRegion||null})));
      token=result.ContinuationToken;
    } while(token && buckets.length<1000);
    return {config,buckets,manualAllowed:true,suggestedPrefix:'openbacky/',notice:'Choose a bucket. Access to the selected bucket is checked before saving.'};
  } catch (err) {
    if (err.name==='AccessDenied'||err.name==='Forbidden'||err.$metadata?.httpStatusCode===403) return {config,buckets:[],manualAllowed:true,suggestedPrefix:'openbacky/',notice:'Bucket discovery was denied. A restricted key may still work: enter its bucket name to verify access.'};
    throw providerError(err);
  } finally {client.destroy();}
}

export function createRemoteStore(config,bucket,prefix) {
  const client=makeS3Client(config);
  const send=(command,signal)=>client.send(command,{abortSignal:signal});
  return {
    capabilities:{resumableMultipart:true},
    async putEmpty(key,mime,marker=null){return await send(new PutObjectCommand({Bucket:bucket,Key:key,Body:new Uint8Array(0),ContentLength:0,ContentType:mime,...(marker?{Metadata:{'openbacky-reservation':marker},IfNoneMatch:'*'}:{})}),AbortSignal.timeout(30000));},
    async beginMultipart(key,mime,marker=null){const result=await send(new CreateMultipartUploadCommand({Bucket:bucket,Key:key,ContentType:mime,...(marker?{Metadata:{'openbacky-reservation':marker}}:{})}),AbortSignal.timeout(30000));return result.UploadId;},
    async uploadPart(key,uploadId,number,bytes){const result=await send(new UploadPartCommand({Bucket:bucket,Key:key,UploadId:uploadId,PartNumber:number,Body:bytes,ContentLength:bytes.length}),AbortSignal.timeout(120000));return result.ETag;},
    async finishMultipart(key,uploadId,parts,createOnly=false){const result=await send(new CompleteMultipartUploadCommand({Bucket:bucket,Key:key,UploadId:uploadId,MultipartUpload:{Parts:parts},...(createOnly?{IfNoneMatch:'*'}:{})}),AbortSignal.timeout(120000));return result.VersionId||null;},
    async abortMultipart(key,uploadId){try{await send(new AbortMultipartUploadCommand({Bucket:bucket,Key:key,UploadId:uploadId}),AbortSignal.timeout(30000));}catch(e){if(e.name!=='NoSuchUpload')throw e;}},
    async head(key,version){try{return await send(new HeadObjectCommand({Bucket:bucket,Key:key,...(version?{VersionId:version}:{})}),AbortSignal.timeout(30000));}catch(e){if(e.$metadata?.httpStatusCode===404||['NotFound','NoSuchKey'].includes(e.name))return null;throw e;}},
    async listAccess() {await send(new ListObjectsV2Command({Bucket:bucket,Prefix:prefix,MaxKeys:1}),AbortSignal.timeout(20000));},
    async removeGuestObject(key,object){
      if(object.VersionId&&object.VersionId!=='null')return this.remove(key,object.VersionId);
      if(!key.startsWith(prefix)||!object.ETag)throw fail(409,'Cannot confirm the storage object for cleanup.');
      await send(new DeleteObjectCommand({Bucket:bucket,Key:key,IfMatch:object.ETag,...(object.VersionId?{VersionId:object.VersionId}:{})}),AbortSignal.timeout(30000));
    },
    async put(path,key,size,mime,signal,marker=null) {
      const source=createReadStream(path);
      const task=new Upload({client,params:{Bucket:bucket,Key:key,Body:source,ContentLength:size,ContentType:mime,...(marker?{Metadata:{'openbacky-reservation':marker},IfNoneMatch:'*' }:{})},queueSize:2,partSize:8*1024*1024,leavePartsOnError:false});
      const abort=()=>{source.destroy();void task.abort();};
      signal?.addEventListener('abort',abort,{once:true});
      if(signal?.aborted)abort();
      try {const result=await task.done();return result.VersionId||null;} finally {signal?.removeEventListener('abort',abort);source.destroy();}
    },
    async get(key,version,range,signal?:AbortSignal) {return send(new GetObjectCommand({Bucket:bucket,Key:key,...(version?{VersionId:version}:{}),...(range?{Range:range}:{})}),signal);},
    async remove(key,version) {
      if (!key.startsWith(prefix)) throw fail(400,'Object is outside this connection’s folder.');
      // HEAD recovers a version after a process crash between upload and metadata commit.
      if (!version) {
        try {version=(await send(new HeadObjectCommand({Bucket:bucket,Key:key}))).VersionId||null;}
        catch(err){if(err.$metadata?.httpStatusCode===404||['NotFound','NoSuchKey'].includes(err.name))return;throw err;}
      }
      await send(new DeleteObjectCommand({Bucket:bucket,Key:key,...(version?{VersionId:version}:{})}));
    },
    async probe() {
      await this.listAccess();
      const key=prefix+'.connection-check-'+randomUUID();let version=null,created=false;
      try {
        const result=await send(new PutObjectCommand({Bucket:bucket,Key:key,Body:'openBacky connection check',ContentType:'text/plain'}),AbortSignal.timeout(20000));
        created=true;version=result.VersionId||null;
        const read=await this.get(key,version);
        if(await read.Body.transformToString()!=='openBacky connection check')throw fail(502,'The storage connection returned unexpected file contents.');
      } finally {
        if(created) {
          try {await this.remove(key,version);} catch {throw fail(400,'The key cannot delete its connection-check object. Grant object deletion (including version deletion for versioned buckets), remove the .connection-check object from this prefix, and retry.');}
        }
      }
    },
    async playback(key,version,mime,expires) {
      if(config.endpoint && new URL(config.endpoint).protocol!=='https:')return null;
      return getSignedUrl(client,new GetObjectCommand({Bucket:bucket,Key:key,...(version?{VersionId:version}:{}),ResponseContentType:mime,ResponseContentDisposition:'inline'}),{expiresIn:expires});
    },
    close(){client.destroy();}
  };
}
