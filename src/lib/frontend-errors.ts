// Rebuild exception payloads from a small schema. Never send raw error messages,
// source context, local paths, arbitrary function names, breadcrumbs or variables.
const types=new Set(['Error','TypeError','ReferenceError','SyntaxError','RangeError','URIError','EvalError','AggregateError','DOMException','AbortError','NetworkError','TimeoutError']);
const origins=new Set(['https://app.openbacky.com','https://openbacky.com']);
const position=(value:unknown)=>Number.isSafeInteger(value)&&Number(value)>0&&Number(value)<=10_000_000?Number(value):undefined;
function script(value:unknown){
  if(typeof value!=='string'||value.length>500)return null;
  try{const url=new URL(value),compiled=/^\/_app\/immutable\/(?:chunks\/[a-zA-Z0-9_-]{8}|nodes\/[0-9]+\.[a-zA-Z0-9_-]{8}|entry\/(?:app|start)\.[a-zA-Z0-9_-]{8})\.js$/.test(url.pathname),marketing=url.origin==='https://openbacky.com'&&['/main.js','/analytics.js'].includes(url.pathname);return origins.has(url.origin)&&(compiled||marketing)?url.origin+url.pathname:null;}catch{return null;}
}
export function safeExceptionList(value:unknown){
  if(!Array.isArray(value)||!value.length)return null;
  return value.slice(0,3).map(exception=>{
    const type=types.has(exception?.type)?exception.type:'Error';
    const frames=Array.isArray(exception?.stacktrace?.frames)?exception.stacktrace.frames.slice(-20).flatMap((frame:any)=>{
      const filename=script(frame?.filename);if(!filename)return [];
      return [{filename,platform:'web:javascript',...(position(frame.lineno)?{lineno:position(frame.lineno)}:{}),...(position(frame.colno)?{colno:position(frame.colno)}:{})}];
    }):[];
    return {type,value:'Frontend '+type,mechanism:{handled:exception?.mechanism?.handled===true,type:'generic'},...(frames.length?{stacktrace:{type:'raw',frames}}:{})};
  });
}
export type RequestDiagnostic={canReport?:()=>boolean;correlationId?:string;requestId?:string;status?:number};
// Only API transport can attach this context; never read arbitrary properties
// from an exception, which may contain resource IDs or provider response data.
const requests=new WeakMap<object,RequestDiagnostic>();
export function requestFailure<T>(error:T,diagnostic:RequestDiagnostic){if(error!==null&&(typeof error==='object'||typeof error==='function'))requests.set(error as object,diagnostic);return error;}
export function errorRequest(error:unknown){return error!==null&&(typeof error==='object'||typeof error==='function')?requests.get(error as object):undefined;}
