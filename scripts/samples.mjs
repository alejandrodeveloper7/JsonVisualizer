// Generates and checks the manual sample files. Usage: npm run samples [-- outDir] (default out/samples)
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

const outfile = join(mkdtempSync(join(tmpdir(), 'jv-samples-')), 'samples.mjs');
await build({ entryPoints: ['scripts/samples.ts'], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'warning' });
const r = spawnSync(process.execPath, ['--max-old-space-size=4096', outfile, ...process.argv.slice(2)], { stdio: 'inherit' });
process.exit(r.status ?? 1);
