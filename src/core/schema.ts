// BinaryWriter saves read and written with a schema the user types.
// The format has no tags: the schema says which value comes next. Little endian,
// strings and chars as C# BinaryWriter writes them (7-bit length + UTF-8).
//
//   # comments with # or //
//   version: int32
//   name: string
//   position: float[3]          fixed length
//   items: Item[]               int32 count first (list.Count), [uint16] / [byte] / [7bit] for other prefixes
//   count: int32
//   scores: int32[count]        length from an earlier field of the same struct (kept in sync on save)
//   rest: byte[*]               everything up to the end of the data
//   struct Item { id: int32  name: string }

import { JVal, JObj, obj, isNum, isObj, intLit, floatLit, floatOf, intOf, num, ByteWriter } from './jval';
import { fromBase64, toBase64 } from './base64';

type Prim = 'bool' | 'byte' | 'sbyte' | 'int16' | 'uint16' | 'int32' | 'uint32' | 'int64' | 'uint64'
  | 'float' | 'double' | 'decimal' | 'char' | 'string';

const ALIASES: Record<string, Prim> = {
  bool: 'bool', boolean: 'bool', byte: 'byte', uint8: 'byte', sbyte: 'sbyte', int8: 'sbyte',
  int16: 'int16', short: 'int16', uint16: 'uint16', ushort: 'uint16',
  int32: 'int32', int: 'int32', uint32: 'uint32', uint: 'uint32',
  int64: 'int64', long: 'int64', uint64: 'uint64', ulong: 'uint64',
  float: 'float', single: 'float', float32: 'float', double: 'double', float64: 'double',
  decimal: 'decimal', char: 'char', string: 'string',
};
const INT_RANGE: Partial<Record<Prim, [bigint, bigint, number]>> = {
  byte: [0n, 255n, 1], sbyte: [-128n, 127n, 1], int16: [-32768n, 32767n, 2], uint16: [0n, 65535n, 2],
  int32: [-(2n ** 31n), 2n ** 31n - 1n, 4], uint32: [0n, 2n ** 32n - 1n, 4],
  int64: [-(2n ** 63n), 2n ** 63n - 1n, 8], uint64: [0n, 2n ** 64n - 1n, 8],
};
const SIGNED = new Set<Prim>(['sbyte', 'int16', 'int32', 'int64']);

export type Count =
  | { k: 'prefix'; t: Prim | '7bit' }
  | { k: 'fixed'; n: number }
  | { k: 'field'; name: string }
  | { k: 'rest' };

export interface Field {
  name: string;
  line: number;
  prim: Prim | null;     // null: a struct
  struct: string | null;
  count: Count | null;   // null: a single value
  /** Set on a field whose value is the length of a later array: on save it is rewritten from that array. */
  countOf?: string;
}

export interface Schema { root: Field[]; structs: Record<string, Field[]>; }

/** Problem in the schema text or in the data it describes. `code` is an i18n key. */
export class SchemaError extends Error {
  constructor(public code: string, public line = 0, public path = '', public offset = -1, public extra = '') { super(code); }
}

export function parseSchema(text: string): Schema {
  const toks: { s: string; line: number }[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const l = raw.replace(/(#|\/\/).*$/, '');
    for (const m of l.matchAll(/7bit|[A-Za-z_$][\w$.<>]*|\d+|\*|[{}:;\[\],]/gi)) toks.push({ s: m[0], line: i + 1 });
    const bad = l.replace(/7bit|[A-Za-z_$][\w$.<>]*|\d+|\*|[{}:;\[\],]|\s/gi, '');
    if (bad) throw new SchemaError('sch_syntax', i + 1, '', -1, bad[0]);
  });
  let p = 0;
  const peek = () => toks[p]?.s;
  const line = () => toks[Math.min(p, toks.length - 1)]?.line ?? 1;
  const take = (want?: string) => {
    const t = toks[p];
    if (!t || (want && t.s !== want)) throw new SchemaError('sch_syntax', t?.line ?? line(), '', -1, want ?? '');
    p++;
    return t.s;
  };
  const isName = (s: string | undefined) => !!s && /^[A-Za-z_$]/.test(s);

  const schema: Schema = { root: [], structs: {} };
  const fields = (into: Field[], end: string | null) => {
    while (p < toks.length && peek() !== end) {
      if (peek() === ';' || peek() === ',') { p++; continue; }
      const ln = toks[p].line;
      const name = take();
      if (!isName(name)) throw new SchemaError('sch_syntax', ln, '', -1, name);
      if ((name === 'struct' || name === 'class') && isName(toks[p]?.s) && toks[p + 1]?.s === '{') { struct(take(), ln); continue; }
      if (peek() === '{') { struct(name, ln); continue; }
      take(':');
      const tname = take();
      if (!isName(tname)) throw new SchemaError('sch_syntax', ln, '', -1, tname);
      let count: Count | null = null;
      if (peek() === '[') {
        take('[');
        const c = peek();
        if (c === ']') count = { k: 'prefix', t: 'int32' };
        else if (c === '*') { take(); count = { k: 'rest' }; }
        else if (/^\d+$/.test(c!)) count = { k: 'fixed', n: Number(take()) };
        else if (c?.toLowerCase() === '7bit') { take(); count = { k: 'prefix', t: '7bit' }; }
        else if (isName(c) && INT_RANGE[ALIASES[c!.toLowerCase()]]) { take(); count = { k: 'prefix', t: ALIASES[c!.toLowerCase()] }; }
        else if (isName(c)) count = { k: 'field', name: take() };
        else throw new SchemaError('sch_syntax', ln, '', -1, c ?? '');
        take(']');
      }
      if (into.some(f => f.name === name)) throw new SchemaError('sch_duplicate', ln, '', -1, name);
      const prim = ALIASES[tname.toLowerCase()] ?? null;
      into.push({ name, line: ln, prim, struct: prim ? null : tname, count });
    }
  };
  const struct = (name: string, ln: number) => {
    take('{');
    if (schema.structs[name]) throw new SchemaError('sch_duplicate', ln, '', -1, name);
    const fs: Field[] = [];
    schema.structs[name] = fs;
    fields(fs, '}');
    take('}');
  };
  fields(schema.root, null);
  if (!schema.root.length) throw new SchemaError('sch_empty', 1);

  // check names and link count fields to their arrays
  const check = (fs: Field[]) => fs.forEach((f, i) => {
    if (f.struct && !schema.structs[f.struct]) throw new SchemaError('sch_unknown_type', f.line, '', -1, f.struct);
    if (f.count?.k === 'field') {
      const name = f.count.name;
      const src = fs.slice(0, i).find(x => x.name === name);
      if (!src || !src.prim || !INT_RANGE[src.prim] || src.count) throw new SchemaError('sch_unknown_count', f.line, '', -1, name);
      src.countOf = f.name;
    }
  });
  check(schema.root);
  Object.values(schema.structs).forEach(check);
  return schema;
}

const MAX_DEPTH = 256;
const MAX_ITEMS = 16_000_000;
const utf8 = new TextDecoder('utf-8', { fatal: true });
const enc = new TextEncoder();

export function decodeWithSchema(s: Schema, b: Uint8Array): JVal {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let pos = 0, budget = MAX_ITEMS;
  let path = '';
  const need = (n: number) => { if (pos + n > b.length) throw new SchemaError('sch_eof', 0, path, pos); };
  const uleb = () => {
    let v = 0, shift = 0;
    for (let k = 0; k < 5; k++) { need(1); const c = b[pos++]; v += (c & 0x7f) * 2 ** shift; shift += 7; if (!(c & 0x80)) return v; }
    throw new SchemaError('sch_bad_value', 0, path, pos);
  };
  const intOfPrim = (t: Prim): number | bigint => {
    const n = INT_RANGE[t]![2];
    need(n);
    const p = pos; pos += n;
    switch (t) {
      case 'byte': return b[p];
      case 'sbyte': return dv.getInt8(p);
      case 'int16': return dv.getInt16(p, true);
      case 'uint16': return dv.getUint16(p, true);
      case 'int32': return dv.getInt32(p, true);
      case 'uint32': return dv.getUint32(p, true);
      case 'int64': return dv.getBigInt64(p, true);
      default: return dv.getBigUint64(p, true);
    }
  };
  const prim = (t: Prim): JVal => {
    if (INT_RANGE[t]) return intLit(intOfPrim(t));
    const p = pos;
    switch (t) {
      case 'bool': need(1); pos++; return b[p] !== 0;
      case 'float': need(4); pos += 4; return floatLit(dv.getFloat32(p, true), true);
      case 'double': need(8); pos += 8; return floatLit(dv.getFloat64(p, true));
      case 'decimal': need(16); pos += 16; return decimalOut(b.subarray(p, p + 16));
      case 'char': {
        need(1);
        const n = b[p] < 0x80 ? 1 : b[p] < 0xe0 ? 2 : b[p] < 0xf0 ? 3 : 4;
        need(n); pos += n;
        try { return utf8.decode(b.subarray(p, pos)); } catch { throw new SchemaError('sch_bad_string', 0, path, p); }
      }
      default: {
        const n = uleb();
        need(n);
        try { const r = utf8.decode(b.subarray(pos, pos + n)); pos += n; return r; } catch { throw new SchemaError('sch_bad_string', 0, path, pos); }
      }
    }
  };
  const one = (f: Field, d: number): JVal => (f.prim ? prim(f.prim) : struct(s.structs[f.struct!], d + 1));
  const struct = (fs: Field[], d: number): JObj => {
    if (d > MAX_DEPTH) throw new SchemaError('sch_too_deep', 0, path, pos);
    const out: [string, JVal][] = [];
    const base = path;
    for (const f of fs) {
      path = base ? `${base}.${f.name}` : f.name;
      if (!f.count) { out.push([f.name, one(f, d)]); continue; }
      let n: number;
      const c = f.count;
      if (c.k === 'fixed') n = c.n;
      else if (c.k === 'rest') n = -1;
      else if (c.k === 'field') { const v = out.find(x => x[0] === c.name)![1]; n = Number(isNum(v) ? v.n : 0); }
      else n = Number(c.t === '7bit' ? uleb() : intOfPrim(c.t));
      if (n < -1 || (n >= 0 && (budget -= n) < 0)) throw new SchemaError('sch_bad_count', 0, path, pos, String(n));
      if (f.prim === 'byte') {
        if (n < 0) n = b.length - pos;
        need(n);
        out.push([f.name, obj([['$binary', toBase64(b.subarray(pos, pos + n))]])]);
        pos += n;
        continue;
      }
      const arr: JVal[] = [];
      const p0 = path;
      for (let k = 0; n < 0 ? pos < b.length : k < n; k++) {
        if (--budget < 0) throw new SchemaError('sch_bad_count', 0, path, pos);
        path = `${p0}[${k}]`;
        arr.push(one(f, d));
      }
      out.push([f.name, arr]);
    }
    path = base;
    return obj(out);
  };
  const v = struct(s.root, 0);
  if (pos !== b.length) throw new SchemaError('sch_extra', 0, '', pos, String(b.length - pos));
  return v;
}

export function encodeWithSchema(s: Schema, v: JVal): Uint8Array {
  const w = new ByteWriter();
  let path = '';
  const fail = (): never => { throw new Error('err_codec_schema:' + (path || '/')); };
  const le = (n: number) => { // ByteWriter is big endian: flip the last n bytes
    const a = w.buf.subarray(w.len - n, w.len); a.reverse();
  };
  const int = (t: Prim, x: JVal) => {
    const [lo, hi, n] = INT_RANGE[t]!;
    const i = isNum(x) ? intOf(x.n) : null;
    if (i === null || i < lo || i > hi) fail();
    w.uint(SIGNED.has(t) ? BigInt.asUintN(n * 8, i!) : i!, n);
    if (n > 1) le(n);
  };
  const uleb = (n: number) => { while (n >= 0x80) { w.u8((n & 0x7f) | 0x80); n = Math.floor(n / 128); } w.u8(n); };
  const prim = (t: Prim, x: JVal) => {
    if (INT_RANGE[t]) return int(t, x);
    switch (t) {
      case 'bool': if (typeof x !== 'boolean') fail(); w.u8(x ? 1 : 0); return;
      case 'float': if (!isNum(x)) fail(); w.f32(floatOf((x as { n: string }).n)); le(4); return;
      case 'double': if (!isNum(x)) fail(); w.f64(floatOf((x as { n: string }).n)); le(8); return;
      case 'decimal': { const d = isNum(x) ? decimalIn(x.n) : null; if (!d) fail(); w.bytes(d!); return; }
      case 'char': if (typeof x !== 'string' || [...x].length !== 1) fail(); w.bytes(enc.encode(x as string)); return;
      default: { if (typeof x !== 'string') fail(); const e = enc.encode(x as string); uleb(e.length); w.bytes(e); }
    }
  };
  const one = (f: Field, x: JVal) => (f.prim ? prim(f.prim, x) : struct(s.structs[f.struct!], x));
  const struct = (fs: Field[], x: JVal) => {
    if (!isObj(x)) fail();
    const o = (x as JObj).o;
    const get = (name: string) => o.find(e => e[0] === name);
    const base = path;
    for (const f of fs) {
      path = base ? `${base}.${f.name}` : f.name;
      const m = get(f.name);
      if (!m) fail();
      let val = m![1];
      if (f.countOf) { // the length of a later array: always its real length
        const arr = get(f.countOf)?.[1];
        const len = Array.isArray(arr) ? arr.length : isObj(arr ?? null) && (arr as JObj).o[0]?.[0] === '$binary' ? fromBase64((arr as JObj).o[0][1] as string).length : null;
        if (len !== null) val = num(String(len));
      }
      if (!f.count) { one(f, val); continue; }
      const c = f.count;
      let items: JVal[] | null = Array.isArray(val) ? val : null;
      let bytes: Uint8Array | null = null;
      if (f.prim === 'byte' && !items) {
        const t = isObj(val) && val.o.length === 1 && val.o[0][0] === '$binary' ? val.o[0][1] : null;
        if (typeof t !== 'string') fail();
        bytes = fromBase64(t as string);
      }
      if (!items && !bytes) fail();
      const n = bytes ? bytes.length : items!.length;
      if (c.k === 'fixed' && n !== c.n) fail();
      if (c.k === 'prefix') { if (c.t === '7bit') uleb(n); else int(c.t, num(String(n))); }
      if (bytes) { w.bytes(bytes); continue; }
      const p0 = path;
      items!.forEach((e, k) => { path = `${p0}[${k}]`; one(f, e); });
    }
    path = base;
  };
  struct(s.root, v);
  return w.out();
}

/** System.Decimal as BinaryWriter writes it: lo, mid, hi (96-bit magnitude) and flags (scale, sign). */
function decimalOut(b: Uint8Array): JVal {
  const dv = new DataView(b.buffer, b.byteOffset, 16);
  const mag = (BigInt(dv.getUint32(8, true)) << 64n) | (BigInt(dv.getUint32(4, true)) << 32n) | BigInt(dv.getUint32(0, true));
  const flags = dv.getUint32(12, true), scale = (flags >> 16) & 0xff, neg = flags >>> 31;
  let s = mag.toString().padStart(scale + 1, '0');
  if (scale) s = s.slice(0, s.length - scale) + '.' + s.slice(s.length - scale); // scale 0 stays an integer literal
  return num((neg ? '-' : '') + s);
}

function decimalIn(lit: string): Uint8Array | null {
  const m = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(lit);
  if (!m) return null;
  const frac = m[3] ?? '';
  const mag = BigInt(m[2] + frac);
  if (frac.length > 28 || mag >= 1n << 96n) return null;
  const out = new Uint8Array(16), dv = new DataView(out.buffer);
  dv.setUint32(0, Number(mag & 0xffffffffn), true);
  dv.setUint32(4, Number((mag >> 32n) & 0xffffffffn), true);
  dv.setUint32(8, Number(mag >> 64n), true);
  dv.setUint32(12, ((frac.length << 16) | (m[1] === '-' ? 0x80000000 : 0)) >>> 0, true);
  return out;
}
