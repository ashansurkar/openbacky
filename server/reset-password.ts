import { Database } from 'bun:sqlite';
import { randomBytes, scryptSync } from 'node:crypto';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';

if (!process.stdin.isTTY) { console.error('Run this command in an interactive terminal.'); process.exit(1); }
const root = fileURLToPath(new URL('..', import.meta.url));
const path = join(resolve(process.env.DATA_DIR || join(root, 'data')), 'openbacky.sqlite');
if (!existsSync(path)) { console.error('No database found. Check DATA_DIR.'); process.exit(1); }
const db = new Database(path); db.exec('PRAGMA busy_timeout=5000');
const email = process.argv[2]?.trim().toLowerCase();
const owner = email ? db.prepare("SELECT id,email FROM users WHERE email=? AND role='ADMIN' AND disabled=0").get(email) : db.prepare("SELECT id,email FROM users WHERE role='ADMIN' AND disabled=0 ORDER BY created LIMIT 1").get();
if (!owner) { console.error('No matching active administrator. Start the current app to migrate the database and check the optional email argument.'); process.exit(1); }
async function prompt(label) {
  process.stdout.write(label); process.stdin.setRawMode(true); process.stdin.resume(); process.stdin.setEncoding('utf8');
  return new Promise((resolve) => {
    let value='';
    const listener=(chunk)=>{for(const char of chunk){if(char==='\u0003'){process.stdin.setRawMode(false);process.stdout.write('\n');process.exit(130);}if(char==='\r'||char==='\n'){process.stdin.off('data',listener);process.stdin.setRawMode(false);process.stdin.pause();process.stdout.write('\n');resolve(value);return;}if(char==='\u007f'||char==='\b')value=value.slice(0,-1);else if(char>=' '&&value.length<1025)value+=char;}};
    process.stdin.on('data',listener);
  });
}
console.log(`Reset password for ${owner.email}. Existing sessions will be signed out.`);
const password = await prompt('New password (at least 12 characters): ');
if (password.length < 12 || password.length > 1024) { console.error('Password must be 12–1024 characters.'); process.exit(1); }
if (password !== await prompt('Repeat password: ')) { console.error('Passwords did not match. No changes made.'); process.exit(1); }
const salt = randomBytes(16).toString('hex');
db.exec('BEGIN IMMEDIATE');
try {
  db.prepare('UPDATE users SET password=?,must_change_password=0 WHERE id=?').run(`${salt}:${scryptSync(password,salt,64).toString('hex')}`, owner.id);
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(owner.id);
  db.exec('COMMIT'); console.log('Password updated. Sign in with your new password.');
} catch (err) { db.exec('ROLLBACK'); throw err; } finally { db.close(); }
