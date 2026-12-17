import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';

// Debian copyright files may be free-form or cover many upstream source files.
// Record the actual notices and hints, never infer a single SPDX license from a match.
export function debianReport(packages:string,build:string,read:(path:string)=>string){
 if(/--enable-nonfree\b/.test(build)||!build.includes('--enable-gpl'))throw Error('Review changed FFmpeg licensing flags');
 const rows=packages.trim().split('\n').map(line=>{
  const [name,version,source,sourceVersion]=line.split('\t');
  if(!/^[a-z0-9][a-z0-9+.-]+$/.test(name)||!version||!source||!sourceVersion)throw Error('Invalid Debian package inventory');
  const path='/usr/share/doc/'+name+'/copyright',text=read(path);
  if(!text.trim())throw Error('Missing copyright text for '+name);
  const sha256=new Bun.CryptoHasher('sha256').update(text).digest('hex');
  const hints=[...new Set(Array.from(text.matchAll(/^License:[ \t]*([^\r\n]+)/gim),m=>m[1].trim()))];
  const copyleft=/\b(?:[AL]?GPL|MPL|EUPL|CDDL)\b|General Public License|Mozilla Public License/i.test(text);
  return {name,version,source,sourceVersion,path,sha256,hints,copyleft};
 });
 for(const name of ['ffmpeg','poppler-utils']){
  if(!rows.some(row=>row.name===name))throw Error('Expected Debian package '+name);
 }
 return rows;
}

if(import.meta.main){
 const packages=execFileSync('dpkg-query',['-W','-f=${Package}\t${Version}\t${source:Package}\t${source:Version}\n'],{encoding:'utf8'});
 const ffmpeg=Bun.spawnSync(['ffmpeg','-hide_banner','-buildconf']);
 if(ffmpeg.exitCode!==0)throw Error('Cannot inspect FFmpeg');
 const build=ffmpeg.stdout.toString()+ffmpeg.stderr.toString();
 const rows=debianReport(packages,build,path=>readFileSync(path,'utf8'));
 mkdirSync('licenses',{recursive:true});
 writeFileSync('licenses/debian-licenses.json',JSON.stringify(rows,null,2)+'\n');
 console.log('Debian notices:',rows.length,'including',rows.filter(r=>r.copyleft).length,'with potential copyleft terms. Review corresponding source before distribution.');
}
