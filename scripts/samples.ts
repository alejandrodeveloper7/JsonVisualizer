// Generates the manual sample files (JSON, binaries and one save per cipher) and a README with their
// keys, then checks each with the real core: every file is detected as described, every encrypted one
// opens with its key and not with a wrong one. Run with `npm run samples [-- outDir]`; CI zips the
// result into the release (ADR-036). Random IVs, so the bytes differ on every run.
import { readFileSync, writeFileSync, mkdirSync, rmSync, copyFileSync, createReadStream, createWriteStream } from 'node:fs';
import { createHash, pbkdf2Sync, randomBytes } from 'node:crypto';
import { createGzip, gzipSync } from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CipherParams, encryptWith } from '../src/core/cipher';
import { passwordDeriveBytes } from '../src/core/kdf';
import { detect } from '../src/core/detect';
import { parse } from '../src/core/parser';
import { unlockDetection } from '../src/core/unlock';
import type { CipherMode, UnlockInput } from '../src/core/types';

const OUT = process.argv[2] ?? 'out/samples';
const FX = 'tests/fixtures/';
const enc = new TextEncoder();
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

/** One sample: its bytes, what detect() must say, and for encrypted ones the key that opens it. */
interface Sample { file: string; data: Uint8Array; kind: string; layers?: string; error?: boolean; key?: UnlockInput; mode?: CipherMode; note: string; }
const samples: Sample[] = [];
const add = (s: Sample) => samples.push(s);
const fixture = (f: string) => new Uint8Array(readFileSync(FX + f));
const json = (v: unknown) => enc.encode(JSON.stringify(v, null, 2));

// ---- JSON and text layers -------------------------------------------------------------------
add({ file: '01_newtonsoft_save.json', kind: 'json', note: '$type, $values, "companion" is a $ref to the player, JSON inside "settingsJson", a NaN (warning) and a huge steamId that must not be rounded on save.', data: enc.encode(`{
  "$id": "1",
  "$type": "Game.Data.SaveData, Assembly-CSharp",
  "version": 12,
  "steamId": 76561198012345678901,
  "player": {
    "$id": "2",
    "$type": "Game.Data.PlayerData, Assembly-CSharp",
    "name": "Aria",
    "level": 27,
    "health": 84.5,
    "isAlive": true,
    "lastCheckpoint": null,
    "position": { "x": 12.5, "y": 0.0, "z": -3.75 },
    "inventory": {
      "$type": "System.Collections.Generic.List\`1[[Game.Data.Item, Assembly-CSharp]], mscorlib",
      "$values": [
        { "item": "sword_iron", "qty": 1, "durability": 0.82, "equipped": true },
        { "item": "potion_health", "qty": 5, "durability": 1.0, "equipped": false },
        { "item": "arrow", "qty": 42, "durability": 1.0, "equipped": false }
      ]
    },
    "stats": { "str": 14, "dex": 11, "int": 8, "speed": NaN }
  },
  "companion": { "$ref": "2" },
  "settingsJson": "{\\"volume\\":0.8,\\"lang\\":\\"en\\",\\"keys\\":{\\"jump\\":\\"Space\\"}}",
  "achievements": ["first_blood", "explorer", "hoarder"],
  "playTimeSeconds": 98234
}
`) });
add({ file: '02_config_with_comments.jsonc', kind: 'json', note: 'Comments, unquoted keys, single quotes, hex, trailing commas and Infinity. Opens with warnings.', data: enc.encode(`// Game configuration
{
  /* graphics */
  graphics: {
    resolution: '1920x1080',
    vsync: true,
    maxFps: Infinity,   // no limit
    shadows: "high",
  },
  audio: { master: 0.8, music: .5, sfx: +1, },
  debug: { seed: 0xFF, logLevel: 'verbose', },
}
`) });
add({ file: '03_broken_missing_comma.json', kind: 'json', error: true, note: 'Error: a comma is missing at the end of line 3.', data: enc.encode('{\n  "name": "Aria",\n  "level": 27\n  "health": 84.5\n}\n') });
add({ file: '04_broken_unclosed_string.json', kind: 'json', error: true, note: 'Error: unclosed string on line 2.', data: enc.encode('{\n  "name": "Aria,\n  "level": 27\n}\n') });
add({ file: '05_broken_missing_bracket.json', kind: 'json', error: true, note: 'Error: the array is never closed (line 5).', data: enc.encode('{\n  "inventory": [\n    { "item": "sword", "qty": 1 },\n    { "item": "potion", "qty": 5 }\n}\n') });
{
  const types = ['goblin', 'orc', 'skeleton', 'slime', 'dragon'];
  const enemies = Array.from({ length: 500 }, (_, i) => ({
    id: i, type: types[i % 5], level: 1 + i % 40, hp: 50 + (i * 37) % 400, attack: 5 + (i * 13) % 60,
    position: { x: (i * 7) % 200 - 100, y: 0, z: (i * 11) % 200 - 100 },
    ...(i % 7 ? { loot: ['gold', 'gem', 'bone'][i % 3] } : {}), ...(i % 11 ? {} : { boss: true }), ...(i % 3 ? {} : { patrolRadius: 5 + i % 10 }),
  }));
  add({ file: '06_enemies_table.json', kind: 'json', note: '"enemies" as a table: 500 rows, some without loot, boss or patrolRadius. Sort and edit.', data: json({ level: 'forest_01', enemies }) });
}
add({ file: '07_minified.json', kind: 'json', note: 'All on one line: add an item and try Format.', data: enc.encode(JSON.stringify({ version: 2, player: { name: 'Mira', level: 9, gold: 310 }, items: [{ id: 'axe', qty: 1 }, { id: 'herb', qty: 12 }], flags: { tutorialDone: true, metBlacksmith: false } })) });
{
  const t = JSON.stringify({ title: '冒険の記録 🗡️', player: { name: 'さくら', emoji: '🐉🔥✨', city: '東京', note: 'Ñandú, acción y café ☕' }, messages: ['こんにちは', '¡Hola!', '👋 Hi'] }, null, 2).replace(/\n/g, '\r\n');
  add({ file: '08_bom_unicode_crlf.json', kind: 'json', layers: 'bom', note: 'BOM, Windows line endings, Japanese, Spanish and emoji.', data: new Uint8Array([0xef, 0xbb, 0xbf, ...enc.encode(t)]) });
}
{
  const s = JSON.stringify({ slot: 1, player: { name: 'Kael', level: 12, gold: 540 }, checkpoint: 'cave_entrance', time: 3600 }, null, 2);
  const note = 'Edit, save and reopen: it must keep the same format.';
  add({ file: '09_save_base64_gzip.sav', kind: 'json', layers: 'base64>gzip', note: 'Base64 > gzip > JSON. ' + note, data: enc.encode(gzipSync(s).toString('base64')) });
  add({ file: '10_save_gzip.sav', kind: 'json', layers: 'gzip', note: 'gzip > JSON. ' + note, data: gzipSync(s) });
  add({ file: '11_save_base64.sav', kind: 'json', layers: 'base64', note: 'Base64 > JSON. ' + note, data: enc.encode(Buffer.from(s).toString('base64')) });
}
add({ file: '12_unreadable_binary.sav', kind: 'binaryformatter', note: 'A broken BinaryFormatter header: opens in Hex.', data: fixture('binary.sav') });
add({ file: '13_encrypted_no_key.sav', kind: 'encrypted', note: 'Random bytes: shown as encrypted, no key opens it.', data: randomBytes(4096) });

// ---- binary formats (copies of the test fixtures) -------------------------------------------
add({ file: '16_messagepack.msgpack', kind: 'json', layers: 'msgpack', note: 'MessagePack: opens as a tree, edits and saves as MessagePack.', data: fixture('save.msgpack') });
add({ file: '17_messagepack_lz4.msgpack', kind: 'json', layers: 'msgpack', note: 'MessagePack-CSharp with LZ4 compression.', data: fixture('save_lz4array.msgpack') });
add({ file: '18_binary_plist.plist', kind: 'json', layers: 'bplist', note: 'Binary plist (macOS PlayerPrefs).', data: fixture('prefs.plist') });
add({ file: '19_binaryformatter.dat', kind: 'json', layers: 'nrbf', note: '.NET BinaryFormatter: read-only, with Export JSON.', data: fixture('save.nrbf') });
add({ file: '20_binarywriter.dat', kind: 'binary', note: 'Raw BinaryWriter data. In the Hex view, paste 20_binarywriter_schema.txt into "Read with a schema" and press Read.', data: fixture('save_binarywriter.dat') });
writeFileSync(join(OUT, '20_binarywriter_schema.txt'), fixture('save_binarywriter.schema'));

// ---- one save per cipher ----------------------------------------------------------------------
const save = json({
  saveVersion: 4, slot: 2, createdAt: '2026-12-22T15:30:00Z',
  player: { name: 'Kael', className: 'Ranger', level: 34, xp: 128450, gold: 9875, health: 212.5, mana: 80.0, position: { x: 104.25, y: 3.5, z: -58.75 }, rotationY: 270.0, isInCombat: false },
  inventory: [
    { id: 'bow_longbow', qty: 1, durability: 0.73, equipped: true },
    { id: 'arrow_fire', qty: 64, durability: 1.0, equipped: false },
    { id: 'potion_mana', qty: 7, durability: 1.0, equipped: false },
    { id: 'key_dungeon_3', qty: 1, durability: 1.0, equipped: false },
  ],
  quests: [{ id: 'main_04', state: 'InProgress', step: 3 }, { id: 'side_blacksmith', state: 'Completed', step: 5 }, { id: 'side_lost_cat', state: 'NotStarted', step: 0 }],
  settings: { musicVolume: 0.6, sfxVolume: 0.9, language: 'en', invertY: false },
  unlockedAreas: ['village', 'forest', 'mines', 'castle_gate'],
  playTimeSeconds: 45210,
});
const P = (mode: CipherMode, key: Uint8Array, iv: Uint8Array | null, ivSource: CipherParams['ivSource'], extra: Partial<CipherParams> = {}): CipherParams =>
  ({ mode, key, iv, ivSource, padding: 'pkcs7', keyForm: '', ...extra });
const b64 = (u: Uint8Array) => enc.encode(Buffer.from(u).toString('base64'));
const K = 'UnityS4veKey2026';
async function cipher(file: string, p: CipherParams, key: UnlockInput, note: string, plain = save, wrap = (u: Uint8Array) => u) {
  add({ file, data: wrap(await encryptWith(p, plain)), kind: 'json', key, mode: p.mode, note });
}
await cipher('21_aes_cbc.sav', P('aes-cbc', enc.encode(K), randomBytes(16), 'prefix'), { key: K }, 'AES-CBC, IV in front of the file.');
{ const d = pbkdf2Sync('hunter2', 'SaltySalt', 1000, 48, 'sha1');
  await cipher('22_aes_pbkdf2.sav', P('aes-cbc', d.subarray(0, 32), d.subarray(32), 'kdf'), { key: 'hunter2', salt: 'SaltySalt' }, 'AES with key and IV from PBKDF2 (Rfc2898DeriveBytes).'); }
{ const iv = randomBytes(16);
  await cipher('23_easysave3.es3', P('aes-cbc', pbkdf2Sync('myES3password', iv, 100, 16, 'sha1'), iv, 'prefix'), { key: 'myES3password' }, 'Encrypted Easy Save 3.'); }
await cipher('24_aes_gcm.sav', P('aes-gcm', createHash('sha256').update('gcm-password').digest(), null, 'prefix'), { key: 'gcm-password' }, 'AES-GCM, key = SHA-256 of the text.');
await cipher('25_xor.sav', P('xor', enc.encode('xorkey'), null, 'none'), { key: 'xorkey' }, 'XOR.');
await cipher('26_tripledes_ecb.sav', P('tdes-ecb', createHash('md5').update('tripledes').digest(), null, 'none'), { key: 'tripledes' }, 'TripleDES-ECB, key = MD5 of the text.');
{ const k = (await passwordDeriveBytes(enc.encode('Pas5pr@se'), enc.encode('s@1tValue'), 'SHA-1', 100)).net(32, 32);
  await cipher('27_rijndael256.sav', P('r256-cbc', k.key, k.iv, 'kdf'), { key: 'Pas5pr@se', salt: 's@1tValue' }, 'Rijndael-256 with PasswordDeriveBytes.'); }
await cipher('28_blowfish_cfb8.sav', P('bf-cfb8', enc.encode('blowfish-key'), randomBytes(8), 'prefix', { padding: 'none' }), { key: 'blowfish-key' }, 'Blowfish-CFB-8.');
await cipher('29_rc4.sav', P('rc4', enc.encode('rc4-secret'), null, 'none'), { key: 'rc4-secret' }, 'RC4.');
await cipher('30_xxtea.sav', P('xxtea', enc.encode('xxtea-key-16byte'), null, 'none'), { key: 'xxtea-key-16byte' }, 'XXTEA.');
await cipher('31_aes_hmac.sav', P('aes-cbc', enc.encode(K), randomBytes(16), 'prefix', { mac: { hash: 'SHA-256', len: 32, key: enc.encode('hmac-secret'), scope: 'all', keyForm: '' } }),
  { key: K, salt: 'hmac-secret' }, 'AES-CBC with an HMAC-SHA256 signature at the end. With only the key it opens read-only: type hmac-secret in "HMAC signature key" in the format bar to edit it (or put it in Salt before decrypting).');
await cipher('32_aes_ctr.sav', P('aes-ctr', enc.encode('CtrModeKeyForMyUnityGame2026!!!!'), randomBytes(16), 'prefix', { padding: 'none' }), { key: 'CtrModeKeyForMyUnityGame2026!!!!' }, 'AES-CTR.');
await cipher('33_rc2_cbc.sav', P('rc2-cbc', enc.encode('rc2-pass'), randomBytes(8), 'prefix'), { key: 'rc2-pass' }, 'RC2-CBC.');
await cipher('34_messagepack_encrypted.sav', P('aes-cbc', enc.encode(K), randomBytes(16), 'prefix'), { key: K }, 'MessagePack inside AES.', fixture('save.msgpack'));
{ // a small save whose Base64 starts with a digit (E-019)
  const small = enc.encode('{"coins":250,"level":3,"music":true}');
  let c: Uint8Array;
  do c = await encryptWith(P('aes-cbc', enc.encode(K), randomBytes(16), 'prefix'), small); while (!/^[0-9]/.test(Buffer.from(c).toString('base64')));
  add({ file: '35_base64_aes_small.txt', data: b64(c), kind: 'json', key: { key: K }, mode: 'aes-cbc', note: 'Base64 of a small encrypted save that starts with a digit.' });
}
await cipher('36_base64_aes_gzip.txt', P('aes-cbc', enc.encode(K), randomBytes(16), 'prefix'), { key: K }, 'Base64 > AES > gzip > JSON.', gzipSync(save), b64);

// ---- large files (generated with tests/gen.cjs, the perf generator) ---------------------------
const gen = (n: number, out: string) => { const r = spawnSync(process.execPath, ['tests/gen.cjs', String(n), out], { stdio: 'inherit' }); if (r.status) throw new Error('gen.cjs failed'); };
gen(70000, join(OUT, '15_large_20MB.json'));
{ const tmp = join(tmpdir(), `jv-samples-${process.pid}.json`);
  gen(350000, tmp);
  await pipeline(createReadStream(tmp), createGzip(), createWriteStream(join(OUT, '14_large_100MB.json.gz')));
  rmSync(tmp); }

// ---- write and check --------------------------------------------------------------------------
let bad = 0;
const fail = (s: Sample, why: string) => { bad++; console.error(`FAIL ${s.file}: ${why}`); };
for (const s of samples) {
  writeFileSync(join(OUT, s.file), s.data);
  const det = await detect(s.data);
  if (s.key) {
    const r = await unlockDetection(det, s.key);
    if (!r || r.params.mode !== s.mode || r.det.kind !== 'json') fail(s, `does not open with its key (${r?.params.mode})`);
    if (await unlockDetection(det, { ...s.key, key: 'WrongKey' })) fail(s, 'opens with a wrong key');
    continue;
  }
  if (det.kind !== s.kind) fail(s, `detected as ${det.kind}, expected ${s.kind}`);
  if ((det.layers.map(l => l.type).join('>')) !== (s.layers ?? '')) fail(s, `layers ${det.layers.map(l => l.type).join('>')}`);
  if (det.kind === 'json' && !!parse(det.payload).error !== !!s.error) fail(s, s.error ? 'parses without the expected error' : 'has a parse error');
}
for (const f of ['14_large_100MB.json.gz', '15_large_20MB.json']) {
  const det = await detect(new Uint8Array(readFileSync(join(OUT, f))));
  if (det.kind !== 'json' || parse(det.payload).error) { bad++; console.error(`FAIL ${f}`); }
}

const keyLine = (s: Sample) => s.key ? [`    Key: ${s.key.key}${s.key.salt ? `    Salt: ${s.key.salt}` : ''}`] : [];
const listed = [...samples, { file: '14_large_100MB.json.gz', note: '350,000 players (100 MB uncompressed).' }, { file: '15_large_20MB.json', note: '70,000 players in plain JSON.' }] as Sample[];
const lines = [
  'JSON VISUALIZER SAMPLE FILES',
  '============================',
  '',
  'Drag them onto the window or use Open. Encrypted saves open in the Hex view: type the key',
  'in "Key or password" (Salt is under "Advanced options") and press Decrypt. The app finds',
  'the cipher, mode and IV by itself. A wrong key must open nothing.',
  'Encrypted files are re-encrypted the same way on save: reopen with the same key to check.',
  '',
  ...listed.sort((a, b) => a.file.localeCompare(b.file)).flatMap(s => [s.file, ...keyLine(s), `    ${s.note}`, '']),
  '20_binarywriter_schema.txt',
  '    The schema for 20_binarywriter.dat.',
];
writeFileSync(join(OUT, 'README.txt'), lines.join('\r\n') + '\r\n');

console.log(bad ? `\n${bad} sample check(s) FAILED` : `\n${samples.length + 2} samples written to ${OUT} and checked`);
process.exit(bad ? 1 : 0);
