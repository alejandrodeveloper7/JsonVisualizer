// Binary codecs: MessagePack, binary plist, BinaryFormatter (read only).
import { readFileSync } from 'node:fs';
import { Doc } from '../src/core/doc';
import { detect, gzip } from '../src/core/detect';
import { encodeBase64 } from '../src/core/base64';
import { decodeCodec, encodeCodec } from '../src/core/codec';
import { decodeMsgpack } from '../src/core/msgpack';
import { decodeBplist } from '../src/core/bplist';
import { writeJson } from '../src/core/jval';
import { lz4Compress, lz4Decompress } from '../src/core/lz4';
import { eq, done } from './harness';

const enc = new TextEncoder(), dec = new TextDecoder();
const fx = (n: string) => new Uint8Array(readFileSync('tests/fixtures/' + n));
const hex = (b: Uint8Array) => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
async function open(bytes: Uint8Array) { const d = new Doc(); d.load('f', bytes.length, await detect(bytes)); return d; }
const json = (d: Doc) => dec.decode(d.p.bytes);
const idOf = (d: Doc, path: string) => {
  let id = 0;
  for (const seg of path.split('.')) {
    const kids = d.children(id);
    id = /^\d+$/.test(seg) ? kids[+seg] : Array.from(kids).find(c => d.keyOf(c) === seg)!;
  }
  return id;
};

(async () => {
  // ---- MessagePack ----
  const mp = fx('save.msgpack');
  let d = await open(mp);
  eq([d.info().layers, d.info().kind, d.info().editable, d.info().readOnly], [['msgpack'], 'json', true, null], 'msgpack detected as a codec layer');
  const t = json(d);
  eq([t.includes('"big": 9007199254740993'), t.includes('"hp": 87.5'), t.includes('"pos": [\n'), t.includes('0.0')], [true, true, true, true], 'msgpack: 64-bit ints exact, floats look like floats');
  eq(t.includes('"blob": {\n    "$binary": "AAEC/w=="\n  }'), true, 'msgpack bin as $binary');
  eq(t.includes('"$ext": 5') && t.includes('"$data": "YWJjZA=="'), true, 'msgpack ext as $ext/$data');
  eq(hex(await d.output()), hex(mp), 'msgpack: unedited save is byte-identical');
  let r = d.apply({ op: 'setValue', id: idOf(d, 'player.level'), text: '13' });
  eq(r.ok, true, 'msgpack edit applies');
  let back = decodeMsgpack(await d.output()).value;
  eq(writeJson(back).includes('"level": 13'), true, 'msgpack: edit survives the round trip');
  d.apply({ op: 'add', parent: idOf(d, 'inventory'), text: '{"id": 3, "item": "shield", "qty": 1}' });
  back = decodeMsgpack(await d.output()).value;
  eq(writeJson(back).includes('"shield"'), true, 'msgpack: added node survives');

  const ik = fx('intkeys.msgpack');
  d = await open(ik);
  eq(json(d).includes('"$map"'), true, 'msgpack non-string keys as $map');
  eq(hex(await d.output()), hex(ik), 'msgpack $map round trip identical');

  // float32 stays float32 and shows its short form
  const f32 = new Uint8Array([0x81, 0xa1, 0x76, 0xca, 0x3d, 0xcc, 0xcc, 0xcd]);
  const c = decodeCodec('messagepack', f32)!;
  eq(dec.decode(c.json).includes('"v": 0.1'), true, 'float32 0.1 shown as 0.1');
  eq(hex(encodeCodec(c.params, c.json)), hex(f32), 'float32 written back as float32');

  // layered: Base64(gzip(msgpack))
  const wrapped = encodeBase64(await gzip(mp));
  d = await open(wrapped);
  eq(d.info().layers, ['base64', 'gzip', 'msgpack'], 'msgpack inside gzip inside Base64');
  const redet = await detect(await d.output());
  eq([redet.layers.map(l => l.type), dec.decode(redet.payload) === json(d)], [['base64', 'gzip', 'msgpack'], true], 'layered msgpack saves and reopens the same');

  // broken JSON cannot be written back as MessagePack
  d = await open(mp);
  d.apply({ op: 'replaceText', text: '{"a": ' });
  let err = '';
  try { await d.output(); } catch (e) { err = String((e as Error).message); }
  eq(err.startsWith('err_codec_syntax'), true, 'syntax error blocks a binary save');

  // ---- MessagePack-CSharp with LZ4 (files made by MessagePack 2.5 for .NET) ----
  const plainLz = await open(fx('save_lz4plain.msgpack'));
  for (const [f, mode] of [['save_lz4array.msgpack', 'array'], ['save_lz4block.msgpack', 'block']]) {
    const bytes = fx(f);
    d = await open(bytes);
    eq([d.info().layers, json(d) === json(plainLz)], [['msgpack'], true], f + ': decompressed, same tree as the uncompressed file');
    eq((await detect(bytes)).layers[0].codec?.lz4, mode, f + ': compression mode kept');
    d.apply({ op: 'setValue', id: idOf(d, 'Level'), text: '13' });
    const saved = await d.output();
    const re = await detect(saved);
    eq([re.layers[0].codec?.lz4, saved.length < 3000, dec.decode(re.payload).includes('"Level": 13')], [mode, true, true], f + ': saved compressed again with the edit');
  }
  // LZ4 round trips on awkward inputs
  const samples = [new Uint8Array(0), new Uint8Array(5).fill(7), new Uint8Array(70000).fill(1), enc.encode('abcabcabcabc'.repeat(500) + 'tail'), Uint8Array.from({ length: 5000 }, (_, k) => (k * 7919) & 255)];
  eq(samples.map(x => hex(lz4Decompress(lz4Compress(x), x.length)) === hex(x)), samples.map(() => true), 'lz4 compress/decompress round trips');
  eq(lz4Compress(new Uint8Array(70000).fill(1)).length < 400, true, 'lz4 compresses repetitive data');

  // ---- binary plist ----
  const pl = fx('prefs.plist');
  d = await open(pl);
  eq([d.info().layers, d.info().editable], [['bplist'], true], 'bplist detected as a codec layer');
  const pt = json(d);
  eq([pt.includes('"Created": {\n    "$date": "2024-05-01T10:30:00.000Z"'), pt.includes('"Data": {\n    "$binary": "AQID"'), pt.includes('"b": "ñandú €"'), pt.includes('"Volume": 0.75')],
    [true, true, true, true], 'bplist: dates, data, UTF-16 strings, reals');
  const again = decodeBplist(await d.output()).value;
  eq(writeJson(again), pt, 'bplist: unedited save decodes to the same document');
  d.apply({ op: 'setValue', id: idOf(d, 'Level'), text: '99' });
  d.apply({ op: 'setValue', id: idOf(d, 'Nested.a.b'), text: '"cambiado"' });
  const edited = writeJson(decodeBplist(await d.output()).value);
  eq([edited.includes('"Level": 99'), edited.includes('"cambiado"')], [true, true], 'bplist: edits survive');

  // ---- BinaryFormatter (read only) ----
  for (const name of ['save.nrbf', 'collections.nrbf']) {
    d = await open(fx(name));
    eq([d.info().layers, d.info().editable, d.info().readOnly], [['nrbf'], false, 'readonly_nrbf'], name + ': read only codec layer');
    eq(JSON.parse(json(d)), JSON.parse(readFileSync('tests/fixtures/' + name + '.expected.json', 'utf8')), name + ': matches the expected JSON');
    eq(d.apply({ op: 'replaceText', text: '{}' }).ok, false, name + ': text cannot be replaced');
    eq(json(d) === dec.decode(await d.output(true)), true, name + ': export as plain JSON');
  }

  // garbage that looks like a format stays binary instead of failing
  const bad = enc.encode('bplist00' + 'x'.repeat(60));
  d = await open(bad);
  eq([d.info().kind, d.info().layers], ['bplist', []], 'broken bplist stays in the hex view');
  const badNrbf = new Uint8Array([0, 1, 0, 0, 0, 0xff, 0xff, 0xff, 0xff, 1, 0, 0, 0, 0, 0, 0, 0, 99, 1, 2]);
  d = await open(badNrbf);
  eq(d.info().kind, 'binaryformatter', 'broken BinaryFormatter stays in the hex view');

  // fuzz: damaged files never throw out of detect() and never hang
  let crashes = 0;
  const t0 = Date.now();
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (const src of [mp, pl, fx('save.nrbf'), fx('collections.nrbf'), fx('save_lz4array.msgpack'), fx('save_lz4block.msgpack')]) {
    for (let k = 0; k < 150; k++) {
      const m = src.slice(0, k % 3 === 0 ? Math.floor(rnd() * src.length) : src.length);
      for (let f = 0; f < 4; f++) if (m.length > 20) m[8 + Math.floor(rnd() * (m.length - 8))] = Math.floor(rnd() * 256);
      try { await detect(m); } catch { crashes++; }
    }
  }
  eq([crashes, Date.now() - t0 < 20000], [0, true], 'fuzzed binaries: no crash, no hang');

  done();
})();
