// .NET BinaryFormatter (MS-NRBF) → JVal, read only. The stream is only parsed:
// no type is loaded and nothing in it runs. Objects come out Newtonsoft-style:
// {"$id", "$type": "Class, Assembly", members…}, shared objects as {"$ref"},
// List<T> as {"$type", "$values"}, Dictionary<string, T> as an object.

import { JVal, obj, intLit, floatLit, num } from './jval';
import { toBase64 } from './base64';

const MAX_DEPTH = 1000;
const MAX_ITEMS = 16_000_000; // array elements in the whole file: a crafted count cannot exhaust memory
const utf8 = new TextDecoder('utf-8');

// MS-NRBF 2.1.2.2 BinaryTypeEnumeration and 2.1.2.3 PrimitiveTypeEnumeration
const BT_PRIMITIVE = 0, BT_SYSCLASS = 3, BT_CLASS = 4, BT_PRIMARRAY = 7;
const PT_BOOL = 1, PT_BYTE = 2, PT_CHAR = 3, PT_DECIMAL = 5, PT_DOUBLE = 6, PT_I16 = 7, PT_I32 = 8, PT_I64 = 9,
  PT_SBYTE = 10, PT_SINGLE = 11, PT_TIMESPAN = 12, PT_DATETIME = 13, PT_U16 = 14, PT_U32 = 15, PT_U64 = 16, PT_NULL = 17, PT_STRING = 18;

interface ClassMeta { name: string; lib: number; members: string[]; types: number[] | null; extra: (number | null)[]; }
type Ref = { ref: number };
type Val = JVal | Ref;
type Node =
  | { k: 'class'; meta: ClassMeta; values: Val[] }
  /** dims [] means a single value stands for the whole array (byte[] as {"$binary"}). */
  | { k: 'array'; items: Val[]; dims: number[] }
  | { k: 'string'; s: string };

const isRef = (v: Val): v is Ref => typeof v === 'object' && v !== null && !Array.isArray(v) && 'ref' in v;
const NULLS = Symbol('nulls');
type Nulls = { [NULLS]: number };

export function decodeNrbf(b: Uint8Array): { value: JVal } {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let pos = 0;
  const need = (n: number) => { if (n < 0 || pos + n > b.length) throw new Error('truncated'); };
  const u8 = () => { need(1); return b[pos++]; };
  const i32 = () => { need(4); const v = dv.getInt32(pos, true); pos += 4; return v; };
  const count = () => { const n = i32(); if (n < 0 || n > MAX_ITEMS) throw new Error('bad count'); return n; };
  const str = () => {
    let len = 0, shift = 0;
    for (let k = 0; k < 5; k++) { const c = u8(); len |= (c & 0x7f) << shift; shift += 7; if (!(c & 0x80)) break; }
    need(len);
    const s = utf8.decode(b.subarray(pos, pos + len)); pos += len;
    return s;
  };

  const objects = new Map<number, Node>();
  const metas = new Map<number, ClassMeta>();
  const libs = new Map<number, string>();
  let rootId = 0;
  let budget = MAX_ITEMS;
  const spend = (n: number) => { if ((budget -= n) < 0) throw new Error('too big'); };

  const prim = (t: number): JVal => {
    const p = pos;
    switch (t) {
      case PT_BOOL: return u8() !== 0;
      case PT_BYTE: return intLit(u8());
      case PT_SBYTE: need(1); pos += 1; return intLit(dv.getInt8(p));
      case PT_CHAR: {
        const c = u8();
        const n = c < 0x80 ? 0 : c < 0xe0 ? 1 : c < 0xf0 ? 2 : 3;
        need(n); pos += n;
        return utf8.decode(b.subarray(p, pos));
      }
      case PT_I16: need(2); pos += 2; return intLit(dv.getInt16(p, true));
      case PT_U16: need(2); pos += 2; return intLit(dv.getUint16(p, true));
      case PT_I32: need(4); pos += 4; return intLit(dv.getInt32(p, true));
      case PT_U32: need(4); pos += 4; return intLit(dv.getUint32(p, true));
      case PT_I64: need(8); pos += 8; return intLit(dv.getBigInt64(p, true));
      case PT_U64: need(8); pos += 8; return intLit(dv.getBigUint64(p, true));
      case PT_SINGLE: need(4); pos += 4; return floatLit(dv.getFloat32(p, true), true);
      case PT_DOUBLE: need(8); pos += 8; return floatLit(dv.getFloat64(p, true));
      case PT_DECIMAL: { const s = str(); return /^-?\d+(\.\d+)?$/.test(s) ? num(s.includes('.') ? s : s + '.0') : s; }
      case PT_TIMESPAN: need(8); pos += 8; return timeSpan(dv.getBigInt64(p, true));
      case PT_DATETIME: need(8); pos += 8; return dateTime(dv.getBigUint64(p, true));
      case PT_NULL: return null;
      case PT_STRING: return str();
    }
    throw new Error('bad primitive');
  };

  const classInfo = (): ClassMeta & { id: number } => {
    const id = i32(), name = str(), n = count();
    const members: string[] = [];
    for (let k = 0; k < n; k++) members.push(str());
    return { id, name, lib: -1, members, types: null, extra: [] };
  };
  const typeInfo = (m: ClassMeta) => {
    m.types = [];
    for (let k = 0; k < m.members.length; k++) m.types.push(u8());
    for (const t of m.types) {
      if (t === BT_PRIMITIVE || t === BT_PRIMARRAY) m.extra.push(u8());
      else if (t === BT_SYSCLASS) { str(); m.extra.push(null); }
      else if (t === BT_CLASS) { str(); i32(); m.extra.push(null); }
      else m.extra.push(null);
    }
  };
  const classValues = (m: ClassMeta, d: number): Val[] => {
    const vals: Val[] = [];
    for (let k = 0; k < m.members.length; k++) {
      if (m.types && m.types[k] === BT_PRIMITIVE) vals.push(prim(m.extra[k]!));
      else { const v = record(d + 1); vals.push(isNulls(v) ? null : v); }
    }
    return vals;
  };
  const items = (n: number, d: number): Val[] => {
    spend(n);
    const out: Val[] = [];
    while (out.length < n) {
      const v = record(d + 1);
      if (isNulls(v)) { for (let k = 0; k < v[NULLS] && out.length < n; k++) out.push(null); }
      else out.push(v);
    }
    return out;
  };
  const primItems = (n: number, t: number): Val[] | JVal => {
    if (t === PT_BYTE) { need(n); const s = b.subarray(pos, pos + n); pos += n; return obj([['$binary', toBase64(s)]]); }
    need(n); // every primitive takes at least one byte
    spend(n);
    const out: Val[] = [];
    for (let k = 0; k < n; k++) out.push(prim(t));
    return out;
  };
  const put = (id: number, n: Node): Ref => { objects.set(id, n); return { ref: id }; };

  /** Reads one record. Records with an object id are stored and returned as a reference. */
  const record = (d: number): Val | Nulls => {
    if (d > MAX_DEPTH) throw new Error('too deep');
    for (;;) {
      const rt = u8();
      switch (rt) {
        case 0: rootId = i32(); i32(); i32(); i32(); continue;
        case 12: { const id = i32(); libs.set(id, str()); continue; }
        case 1: {
          const id = i32(), meta = metas.get(i32());
          if (!meta) throw new Error('unknown class');
          return put(id, { k: 'class', meta, values: classValues(meta, d) });
        }
        case 2: case 3: case 4: case 5: {
          const m = classInfo();
          if (rt === 4 || rt === 5) typeInfo(m);
          if (rt === 3 || rt === 5) m.lib = i32();
          metas.set(m.id, m);
          return put(m.id, { k: 'class', meta: m, values: classValues(m, d) });
        }
        case 6: { const id = i32(); return put(id, { k: 'string', s: str() }); }
        case 7: {
          const id = i32(), kind = u8(), rank = count();
          const dims: number[] = [];
          for (let k = 0; k < rank; k++) dims.push(count());
          if (kind >= 3) for (let k = 0; k < rank; k++) i32(); // lower bounds
          const t = u8();
          let pt: number | null = null;
          if (t === BT_PRIMITIVE || t === BT_PRIMARRAY) pt = u8();
          else if (t === BT_SYSCLASS) str();
          else if (t === BT_CLASS) { str(); i32(); }
          const total = dims.reduce((a, x) => a * x, 1);
          if (total > MAX_ITEMS) throw new Error('bad count');
          const its = t === BT_PRIMITIVE && pt !== null ? primItems(total, pt) : items(total, d);
          return put(id, Array.isArray(its) ? { k: 'array', items: its, dims } : { k: 'array', items: [its], dims: [] });
        }
        case 8: return prim(u8());
        case 9: return { ref: i32() };
        case 10: return null;
        case 11: throw new Error('end');
        case 13: return { [NULLS]: u8() };
        case 14: return { [NULLS]: count() };
        case 15: {
          const id = i32(), n = count(), t = u8();
          const its = primItems(n, t);
          return put(id, Array.isArray(its) ? { k: 'array', items: its, dims: [n] } : { k: 'array', items: [its], dims: [] });
        }
        case 16: case 17: { const id = i32(), n = count(); return put(id, { k: 'array', items: items(n, d), dims: [n] }); }
        default: throw new Error('unsupported record ' + rt);
      }
    }
  };

  // top level: records follow each other until MessageEnd
  for (;;) {
    try { record(0); } catch (e) { if ((e as Error).message === 'end') break; throw e; }
  }

  // ---- to JSON ----
  const refCount = new Map<number, number>();
  const countRefs = (v: Val, seen: Set<number>) => {
    if (!isRef(v)) return;
    refCount.set(v.ref, (refCount.get(v.ref) || 0) + 1);
    if (seen.has(v.ref)) return;
    seen.add(v.ref);
    const n = objects.get(v.ref);
    if (n?.k === 'class') n.values.forEach(x => countRefs(x, seen));
    else if (n?.k === 'array') n.items.forEach(x => countRefs(x, seen));
  };
  countRefs({ ref: rootId }, new Set());

  const emitted = new Set<number>();
  const typeName = (m: ClassMeta) => shortType(m.lib >= 0 && libs.has(m.lib) ? `${m.name}, ${libs.get(m.lib)!}` : m.name);
  const member = (m: ClassMeta, vals: Val[], name: string) => { const k = m.members.indexOf(name); return k >= 0 ? vals[k] : undefined; };

  const emit = (v: Val, d: number): JVal => {
    if (!isRef(v)) return v;
    if (d > MAX_DEPTH) throw new Error('too deep');
    const n = objects.get(v.ref);
    if (!n) return null; // dangling reference: nothing to show
    if (n.k === 'string') return n.s;
    if (emitted.has(v.ref)) return obj([['$ref', String(v.ref)]]);
    emitted.add(v.ref);
    const head: [string, JVal][] = (refCount.get(v.ref) || 0) > 1 ? [['$id', String(v.ref)]] : [];
    if (n.k === 'array') {
      const flat = n.items.map(x => emit(x, d + 1));
      const shaped = n.dims.length > 1 ? reshape(flat, n.dims) : n.dims.length ? flat : flat[0];
      return head.length ? obj([...head, ['$values', shaped]]) : shaped;
    }
    const m = n.meta;
    head.push(['$type', typeName(m)]);
    // List<T>: the used part of _items
    if (m.name.startsWith('System.Collections.Generic.List`1')) {
      const its = member(m, n.values, '_items'), size = member(m, n.values, '_size');
      const arr = its !== undefined ? emit(its, d + 1) : [];
      const sz = size && typeof size === 'object' && 'n' in size ? Number(size.n) : -1;
      return obj([...head, ['$values', Array.isArray(arr) && sz >= 0 ? arr.slice(0, sz) : arr]]);
    }
    // Dictionary<K, V>: KeyValuePairs holds {key, value} pairs
    if (m.name.startsWith('System.Collections.Generic.Dictionary`2')) {
      const kv = member(m, n.values, 'KeyValuePairs');
      const pairs = kv !== undefined ? emit(kv, d + 1) : [];
      const list = Array.isArray(pairs) ? pairs : [];
      const kvOf = (p: JVal): [JVal, JVal] | null => {
        if (!p || typeof p !== 'object' || Array.isArray(p) || !('o' in p)) return null;
        const g = (k: string) => p.o.find(e => e[0] === k)?.[1];
        return [g('key') ?? null, g('value') ?? null];
      };
      const kvs = list.map(kvOf);
      if (kvs.every(x => x && typeof x[0] === 'string')) return obj([...head, ...kvs.map(x => [x![0] as string, x![1]] as [string, JVal])]);
      return obj([...head, ['$values', kvs.map(x => x ? obj([['Key', x[0]], ['Value', x[1]]]) : null)]]);
    }
    return obj([...head, ...m.members.map((name, k) => [cleanName(name), emit(n.values[k], d + 1)] as [string, JVal])]);
  };
  return { value: emit({ ref: rootId }, 0) };
}

function isNulls(v: Val | Nulls): v is Nulls { return typeof v === 'object' && v !== null && NULLS in v; }

/** Drops version, culture and key from assembly names, generic arguments included. */
function shortType(s: string): string {
  return s.replace(/, (Version|Culture|PublicKeyToken)=[^,\]]*/g, '');
}

/** C# auto-property backing fields "<Name>k__BackingField" are shown as "Name". */
function cleanName(s: string): string {
  const m = /^(.*?)<(.+)>k__BackingField$/.exec(s);
  return m ? m[1] + m[2] : s;
}

function reshape(flat: JVal[], dims: number[]): JVal[] {
  if (dims.length === 1) return flat;
  const step = flat.length / dims[0];
  const out: JVal[] = [];
  for (let k = 0; k < dims[0]; k++) out.push(reshape(flat.slice(k * step, (k + 1) * step), dims.slice(1)));
  return out;
}

const TICKS_1970 = 621355968000000000n;

/** DateTime: 62 bits of ticks (100 ns since 0001-01-01) and 2 bits of kind (1 = UTC). */
function dateTime(raw: bigint): JVal {
  const ticks = raw & 0x3fffffffffffffffn, kind = Number(raw >> 62n);
  const rel = ticks - TICKS_1970;
  const ms = rel >= 0n ? rel / 10000n : -((-rel + 9999n) / 10000n);
  const d = new Date(Number(ms));
  if (Number.isNaN(d.getTime())) return intLit(ticks);
  const frac = String(((rel % 10000000n) + 10000000n) % 10000000n).padStart(7, '0');
  return d.toISOString().slice(0, 19) + '.' + frac + (kind === 1 ? 'Z' : '');
}

/** TimeSpan as .NET prints it: [-][d.]hh:mm:ss[.fffffff]. */
function timeSpan(t: bigint): string {
  const neg = t < 0n; if (neg) t = -t;
  const f = t % 10000000n, s = t / 10000000n;
  const days = s / 86400n, h = (s / 3600n) % 24n, m = (s / 60n) % 60n, sec = s % 60n;
  const p2 = (x: bigint) => String(x).padStart(2, '0');
  return (neg ? '-' : '') + (days ? days + '.' : '') + `${p2(h)}:${p2(m)}:${p2(sec)}` + (f ? '.' + String(f).padStart(7, '0') : '');
}
