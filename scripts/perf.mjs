// Performance check on a generated file (default 400,000 players ≈ 114 MB). Usage: npm run perf [-- players]
import { build } from 'esbuild';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const n = process.argv[2] ?? '400000';
const big = `/tmp/jv-big-${n}.json`;
if (!existsSync(big)) spawnSync(process.execPath, ['tests/gen.cjs', n, big], { stdio: 'inherit' });
await build({ entryPoints: ['tests/perf.ts'], bundle: true, platform: 'node', format: 'cjs', outfile: '/tmp/jv-perf.cjs', logLevel: 'warning' });
spawnSync(process.execPath, ['--max-old-space-size=4096', '/tmp/jv-perf.cjs', big], { stdio: 'inherit' });
