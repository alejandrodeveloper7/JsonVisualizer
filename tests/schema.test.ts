// BinaryWriter schemas: the language, reading, writing back, and the errors the user sees.
import { readFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { Doc } from '../src/core/doc';
import { detect } from '../src/core/detect';
import { decodeSchemaCodec } from '../src/core/codec';
import { parseSchema, decodeWithSchema, SchemaError } from '../src/core/schema';
import { eq, done } from './harness';

const dec = new TextDecoder();
const DAT = new Uint8Array(readFileSync('tests/fixtures/save_binarywriter.dat'));
const SCHEMA = readFileSync('tests/fixtures/save_binarywriter.schema', 'utf8');
const err = (f: () => unknown) => { try { f(); return null; } catch (e) { const s = e as SchemaError; return [s.code, s.line, s.path, s.offset, s.extra]; } };
/** Opens bytes the way the worker does after "Read with schema". */
async function open(bytes: Uint8Array, schema: string) {
  const det = await detect(bytes);
  const c = decodeSchemaCodec(parseSchema(schema), det.payload);
  const d = new Doc();
  d.load('s.dat', bytes.length, { layers: [...det.layers, { type: 'schema', codec: c.params }], payload: c.json, kind: 'json' });
  return d;
}
const idOf = (d: Doc, path: string) => {
  let id = 0;
  for (const seg of path.split('.')) {
    const kids = d.children(id);
    id = /^\d+$/.test(seg) ? kids[+seg] : Array.from(kids).find(c => d.keyOf(c) === seg)!;
  }
  return id;
};
const view = async (d: Doc, schema = SCHEMA) => JSON.parse(dec.decode(decodeSchemaCodec(parseSchema(schema), (await detect(await d.output())).payload).json));

(async () => {
  // ---- the language ----
  const s = parseSchema(SCHEMA);
  eq([s.root.length, Object.keys(s.structs), s.root.find(f => f.name === 'nscores')?.countOf], [17, ['Item'], 'scores'], 'schema parsed, count field linked to its array');
  eq(s.root.filter(f => f.count).map(f => f.count!.k + ('t' in f.count! ? ':' + f.count.t : '')), ['fixed', 'prefix:int32', 'prefix:uint16', 'prefix:int32', 'field', 'prefix:7bit', 'rest'], 'array forms');
  eq(parseSchema('a: Int32; b: Single, c: String').root.map(f => f.prim), ['int32', 'float', 'string'], 'C# names and separators');
  eq(err(() => parseSchema('a: int\nb: Thing')), ['sch_unknown_type', 2, '', -1, 'Thing'], 'unknown type with its line');
  eq(err(() => parseSchema('a: int\nb: int[n]')), ['sch_unknown_count', 2, '', -1, 'n'], 'count field must exist before');
  eq(err(() => parseSchema('a: int\na: float')), ['sch_duplicate', 2, '', -1, 'a'], 'duplicate field');
  eq(err(() => parseSchema('a int')), ['sch_syntax', 1, '', -1, ':'], 'missing colon');
  eq(err(() => parseSchema('# nada')), ['sch_empty', 1, '', -1, ''], 'empty schema');
  eq(err(() => parseSchema('a: int = 3')), ['sch_syntax', 1, '', -1, '='], 'stray character');

  // ---- reading a real BinaryWriter save (.NET 8) ----
  let d = await open(DAT, SCHEMA);
  eq([d.info().layers, d.info().editable], [['schema'], true], 'schema layer, editable');
  const v = JSON.parse(dec.decode(d.p.bytes));
  eq([v.playerName, v.hp, v.speed, v.currency, v.items[1], v.tags, v.scores], ['Aria Ñandú', 87.5, 0.1, '€', { id: 2, name: 'potion', qty: -5 }, ['x', 'y'], [100, 250]], 'values read in order');
  const txt = dec.decode(d.p.bytes);
  eq([txt.includes('"bigNumber": 9007199254740993'), txt.includes('"price": 19.99'), txt.includes('"flags": {\n    "$binary": "AQAB"')], [true, true, true], '64-bit ints, decimal, byte arrays');
  eq(Buffer.from(await d.output()).equals(Buffer.from(DAT)), true, 'unedited save is byte-identical');

  // ---- editing ----
  d.apply({ op: 'setValue', id: idOf(d, 'playerName'), text: '"Bob"' });
  d.apply({ op: 'add', parent: idOf(d, 'items'), text: '{"id": 3, "name": "shield", "qty": 2}' });
  d.apply({ op: 'add', parent: idOf(d, 'scores'), text: '999' });
  d.apply({ op: 'setValue', id: idOf(d, 'price'), text: '5' });
  let back = await view(d);
  eq([back.playerName, back.items.length, back.items[2].name, back.nscores, back.scores, back.price], ['Bob', 3, 'shield', 3, [100, 250, 999], 5], 'edits, added items, count field kept in sync');

  // values that do not fit are refused on save with the field path
  d.apply({ op: 'setValue', id: idOf(d, 'items.0.qty'), text: '99999' });
  let msg = '';
  try { await d.output(); } catch (e) { msg = (e as Error).message; }
  eq(msg, 'err_codec_schema:items[0].qty', 'out of range short refused with its path');
  d.doUndo();
  d.apply({ op: 'setValue', id: idOf(d, 'position'), text: '[1, 2]' });
  msg = '';
  try { await d.output(); } catch (e) { msg = (e as Error).message; }
  eq(msg, 'err_codec_schema:position', 'fixed-length array must keep its length');

  // ---- errors while reading: where the schema stops fitting ----
  const short = 'version: int32\nplayerName: string\nhp: float';
  eq(err(() => decodeWithSchema(parseSchema(short), DAT)), ['sch_extra', 0, '', 21, '128'], 'left-over bytes with offset');
  eq(err(() => decodeWithSchema(parseSchema(SCHEMA.replace('rest: byte[*]', 'rest: byte[*]\nmore: int32')), DAT)), ['sch_eof', 0, 'more', 149, ''], 'file ends with the field path');
  eq(err(() => decodeWithSchema(parseSchema('a: int32\nitems: Item[]\nstruct Item { n: string }'), new Uint8Array([1, 0, 0, 0, 2, 0, 0, 0, 3, 0x61]))), ['sch_eof', 0, 'items[0].n', 9, ''], 'eof inside an array of structs');
  eq(err(() => decodeWithSchema(parseSchema('a: int32[]'), new Uint8Array([0xff, 0xff, 0xff, 0x7f]))), ['sch_bad_count', 0, 'a', 4, '2147483647'], 'absurd count refused before reading');

  // ---- outer layers still apply: gzip around the BinaryWriter data ----
  const gz = new Uint8Array(gzipSync(DAT));
  d = await open(gz, SCHEMA);
  eq(d.info().layers, ['gzip', 'schema'], 'schema inside gzip');
  d.apply({ op: 'setValue', id: idOf(d, 'version'), text: '4' });
  const out = gunzipSync(await d.output());
  eq([out.length, out[0]], [DAT.length, 4], 'saved as gzip of BinaryWriter data with the edit');

  // ---- fuzz: random data never crashes, only SchemaError ----
  let crashes = 0, seed = 3;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let k = 0; k < 400; k++) {
    const b = DAT.slice(0, Math.floor(rnd() * DAT.length));
    for (let f = 0; f < 3; f++) if (b.length) b[Math.floor(rnd() * b.length)] = Math.floor(rnd() * 256);
    try { decodeWithSchema(s, b); } catch (e) { if (!(e instanceof SchemaError)) crashes++; }
  }
  eq(crashes, 0, 'damaged data only gives schema errors');

  done();
})();
