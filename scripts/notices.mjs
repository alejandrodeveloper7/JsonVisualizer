// Writes the license notices of the Rust and JavaScript libraries inside Json Visualizer.exe.
// Usage: node scripts/notices.mjs <output.txt>   (needs cargo and npm ci; CI runs it when it makes the zip)
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = process.argv[2];
if (!out) throw new Error('Usage: node scripts/notices.mjs <output.txt>');

const manifest = join(dirname(fileURLToPath(import.meta.url)), '../src-tauri/Cargo.toml');
const meta = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--locked',
  '--filter-platform', 'x86_64-pc-windows-msvc', '--manifest-path', manifest], { encoding: 'utf8', maxBuffer: 1 << 28 }));

const used = new Set(meta.resolve.nodes.map((n) => n.id));
const crates = meta.packages.filter((p) => used.has(p.id) && p.source)
  .map((p) => ({ ...p, dir: dirname(p.manifest_path), url: `https://crates.io/crates/${p.name}/${p.version}` }));

// npm packages that are not only for development, from the lock file.
const root = join(dirname(manifest), '..');
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
const npm = Object.entries(lock.packages).filter(([dir, p]) => dir && !p.dev && !p.optional).map(([dir, p]) => {
  const name = dir.split('node_modules/').pop();
  if (!existsSync(join(root, dir))) throw new Error(`${name} is not installed: run npm ci`);
  return { name, version: p.version, license: p.license, authors: [], dir: join(root, dir), url: `https://www.npmjs.com/package/${name}/v/${p.version}` };
});

const libraries = [...crates, ...npm].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
const texts = new Map(); // license text → libraries that carry it
const bare = [];         // libraries published without a license file: name their authors instead
for (const p of libraries) {
  if (!p.license) throw new Error(`${p.name} ${p.version} has no license`);
  let found = false;
  for (const f of readdirSync(p.dir, { withFileTypes: true })) {
    if (!f.isFile() || !/^(licen[cs]e|copying|copyright|notice|unlicense)/i.test(f.name)) continue;
    const text = readFileSync(join(p.dir, f.name), 'utf8').replace(/\r\n/g, '\n').trim();
    texts.set(text, [...(texts.get(text) ?? []), `${p.name} ${p.version}`]);
    found = true;
  }
  if (!found) bare.push(`- ${p.name} ${p.version} | ${p.license} | ${p.authors.join(', ') || p.repository || p.url}`);
}

// The WebView2 loader is linked into the exe through webview2-com-sys, which does not carry its license.
const loader = join(dirname(manifest), '../packaging/licenses/WebView2-loader.txt');
texts.set(readFileSync(loader, 'utf8').trim(), ['Microsoft Edge WebView2 loader']);

const rule = '='.repeat(78);
const list = libraries.map((p) => `- ${p.name} ${p.version} | ${p.license} | ${p.url}`);
const blocks = [...texts].map(([text, names]) => `${rule}\n${names.join(', ')}\n${rule}\n\n${text}\n`);
writeFileSync(out, `Third-party software in Json Visualizer.exe

Json Visualizer itself is under the MIT License with the Commons Clause (LICENSE.txt), which does not change the licenses below. It is built with the libraries below, all unmodified.
The source code of each one, including those under the MPL 2.0, is at the link next to it.

${list.join('\n')}

Published without a license file (the standard text of each license is further down), with their authors:

${bare.join('\n')}

${blocks.join('\n')}`);
console.log(`${libraries.length} libraries (${npm.length} from npm), ${texts.size} license texts`);
