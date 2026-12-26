// Where a signed-out visitor was headed (a notification tap opens /inbox), restored once they sign in.
// Only fixed in-app paths are kept, never a query, fragment or another origin.
const KEY='openbacky_sign_in_return',TTL=30*60000;
// Album links (/a/<token>) return too: they grant nothing, they only open or request an album.
const allowed=(path:string)=>/^\/(inbox|highlights|albums\/series\/[0-9a-f-]{36}|albums\/[0-9a-f-]{36}|received\/[0-9a-f-]{36}|a\/[A-Za-z0-9_-]{43})$/.test(path);
export function rememberSignInReturn(path:string){
  const clean=path.replace(/\/$/,'');if(!allowed(clean))return;
  try{localStorage.setItem(KEY,JSON.stringify({path:clean,expires:Date.now()+TTL}));}catch{/* Sign-in still works; it lands on the home view. */}
}
export function takeSignInReturn(){
  try{
    const saved=JSON.parse(localStorage.getItem(KEY)||'null');localStorage.removeItem(KEY);
    return saved&&typeof saved.path==='string'&&allowed(saved.path)&&Number.isFinite(saved.expires)&&saved.expires>Date.now()?saved.path as string:null;
  }catch{return null;}
}
