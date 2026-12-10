// Catches a mistyped common mail domain before a code goes to an address nobody reads.
// A suggestion only: the person chooses whether to use it, and any address still works.
const domains=['gmail.com','googlemail.com','outlook.com','hotmail.com','live.com','yahoo.com','icloud.com','me.com','proton.me','protonmail.com','aol.com','gmx.com','fastmail.com'];
// Real providers that sit one edit from a common one are never "corrected".
const real=new Set([...domains,'mail.com','email.com','ymail.com','msn.com','mac.com','gmx.de','gmx.net','web.de','live.co.uk','hotmail.co.uk','yahoo.co.uk','yahoo.co.nz','xtra.co.nz']);

function distance(a:string,b:string){
  // Optimal string alignment distance, so a swapped pair ("gmial") counts as one edit.
  const d=Array.from({length:a.length+1},()=>Array.from({length:b.length+1},()=>0));
  for(let i=0;i<=a.length;i++)d[i][0]=i;
  for(let j=0;j<=b.length;j++)d[0][j]=j;
  for(let i=1;i<=a.length;i++)for(let j=1;j<=b.length;j++){
    d[i][j]=Math.min(d[i-1][j]+1,d[i][j-1]+1,d[i-1][j-1]+(a[i-1]===b[j-1]?0:1));
    if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])d[i][j]=Math.min(d[i][j],d[i-2][j-2]+1);
  }
  return d[a.length][b.length];
}

/** Returns the corrected address when the domain is one or two edits from a common one, else ''. */
export function emailSuggestion(value:string){
  const email=value.trim().toLowerCase(),at=email.lastIndexOf('@');
  if(at<1||at===email.length-1)return '';
  const local=email.slice(0,at),domain=email.slice(at+1);
  if(real.has(domain)||domain.length<4)return '';
  let best='',score=3;
  for(const candidate of domains){const edits=distance(domain,candidate);if(edits<score){best=candidate;score=edits;}}
  return best&&score<=(best.length>8?2:1)?`${local}@${best}`:'';
}
