// Type-checks the hosted Worker (cloudflare/) against a committed list of known errors. New code may not add type
// errors, while the existing ones are paid down. After fixing some, run `bun scripts/typecheck-worker.ts --update`.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

process.chdir(join(import.meta.dir, '..'));

const baselinePath = 'scripts/typecheck-worker-baseline.json';
const result = Bun.spawnSync(['bun', 'x', '--no-install', 'tsc', '--noEmit', '--pretty', 'false', '-p', 'tsconfig.worker.json'], { stdout: 'pipe', stderr: 'pipe' });
const output = result.stdout.toString() + result.stderr.toString();
const counts: Record<string, number> = {};
// Line numbers are left out so unrelated edits do not churn the list.
for (const line of output.split('\n')) {
  const match = /^(.+?)\(\d+,\d+\): error (TS\d+): (.*)$/.exec(line.trim());
  if (match) { const key = `${match[1]} ${match[2]} ${match[3]}`; counts[key] = (counts[key] || 0) + 1; }
}
const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
if (result.exitCode !== 0 && !total) { console.error(output); throw new Error('tsc failed before reporting type errors.'); }

if (process.argv.includes('--update')) {
  writeFileSync(baselinePath, JSON.stringify(Object.fromEntries(Object.entries(counts).sort()), null, 1) + '\n');
  console.log(`Recorded ${total} known Worker type errors in ${baselinePath}.`);
} else {
  const baseline: Record<string, number> = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const added = Object.entries(counts).flatMap(([key, count]) => count > (baseline[key] || 0) ? [`${count - (baseline[key] || 0)} × ${key}`] : []);
  const known = Object.values(baseline).reduce((sum, count) => sum + count, 0);
  if (added.length) {
    console.error(`New Worker type errors (run tsc -p tsconfig.worker.json for line numbers):\n${added.join('\n')}`);
    process.exit(1);
  }
  console.log(total < known ? `Worker types: ${total} known errors, ${known - total} fewer than recorded; run with --update to lock that in.` : `Worker types: no new errors (${total} known).`);
}
