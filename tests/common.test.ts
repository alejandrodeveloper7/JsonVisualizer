// The common base (src/common/), its texts in this app and the limits of the window.
import { readFileSync } from 'node:fs';
import * as C from '../src/common/core.js';
import { TEXTS } from '../src/common/texts.js';
import { BASE_TEXTS } from '../src/lib/i18n';
import { done, eq } from './harness';

type Table = Record<string, unknown>;
const kinds = (t: Table) => Object.entries(t).map(([k, v]) => `${k}:${typeof v}`);
eq(kinds(TEXTS.es), kinds(TEXTS.en), 'base texts: both languages, same kind of value');
eq(kinds(BASE_TEXTS.es), kinds(BASE_TEXTS.en), 'texts of this app for the base: both languages');
eq(Object.keys(BASE_TEXTS.en).filter(k => !(k in TEXTS.en)), [], 'they only replace texts that exist');

eq([['0.10.0', '0.9.9'], ['0.2.0', '0.2.0'], ['0.1.9', '0.2.0'], ['x', '0.2.0']].map(([a, b]) => C.isNewer(a, b)), [true, false, false, false], 'versions compare as numbers');
eq([C.versionOf({ tag_name: 'v1.2.3' }), C.versionOf({ tag_name: 'v1.2.3', prerelease: true }), C.versionOf(null)], ['1.2.3', null, null], 'version of a release');
eq([C.isDue(1000, 1000 + C.DAY - 1), C.isDue(1000, 1000 + C.DAY), C.isDue(5000, 1000)], [false, true, true], 'asks once a day, also when the clock was moved back');
eq(['#000000', '#0000ff', ...Object.values(C.ACCENTS)].map(c => C.readable(c)).filter(r => C.contrast(r, '#1d1f20') < 4.5 || C.contrast(r, C.onAccent(r)) < 4.5), [], 'any app color can be read');
const css = readFileSync('src/styles.css', 'utf8'), root = css.slice(0, css.indexOf('}'));
const greys = /GREYS = '([^']+)'/.exec(readFileSync('src/lib/base.ts', 'utf8'))![1].split(' ');
eq(greys.filter(k => !new RegExp(`--${k}: #[0-9a-f]{6};`).test(root)), [], 'colors that follow the background are #rrggbb of :root');
eq(Object.values(C.BACKS).filter(b => C.contrast(C.tint('#8e97a8', b), C.tint('#1b1e24', b)) < 4.5), [], 'any background keeps the dim text readable');
eq(C.cleanSettings({ lang: 'constructor', accent: 'red;}', latest: '<b>' }), C.DEFAULTS, 'broken settings become valid ones');

const read = (f: string) => readFileSync(f, 'utf8');
const conf = JSON.parse(read('src-tauri/tauri.conf.json'));
eq(conf.app.security.csp.match(/https:\/\/[^\s;]+/g), ['https://api.github.com'], 'the window can only contact GitHub');
eq([JSON.parse(read('package.json')).version, /^version = "(.+)"/m.exec(read('src-tauri/Cargo.toml'))![1], /version="([\d.]+)\.0" processor/.exec(read('src-tauri/windows-app-manifest.xml'))![1]],
  [conf.version, conf.version, conf.version], 'same version everywhere');
eq(['Commons Clause', 'Permission is hereby granted, free of charge', 'THE SOFTWARE IS PROVIDED "AS IS"'].filter(x => !read('LICENSE').includes(x)), [], 'the license has the Commons Clause and the whole MIT text');
done();
