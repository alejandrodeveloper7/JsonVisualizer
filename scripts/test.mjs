// Bundles and runs every tests/*.test.ts with esbuild. Usage: npm test [-- name-filter]
import { build } from 'esbuild';
import { readdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

const filter = process.argv[2] ?? '';
const files = readdirSync('tests').filter(f => f.endsWith('.test.ts') && f.includes(filter));
const out = mkdtempSync(join(tmpdir(), 'jv-test-'));
let failed = 0;
for (const f of files) {
  const outfile = join(out, f.replace(/\.ts$/, '.cjs'));
  await build({ entryPoints: [join('tests', f)], bundle: true, platform: 'node', format: 'cjs', outfile, logLevel: 'warning' });
  console.log(`\n=== ${f}`);
  const r = spawnSync(process.execPath, [outfile], { stdio: 'inherit' });
  if (r.status !== 0) failed++;
}
console.log(failed ? `\n${failed} of ${files.length} test files FAILED` : `\nAll ${files.length} test files passed`);
process.exit(failed ? 1 : 0);
