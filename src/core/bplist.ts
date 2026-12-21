// Binary property list (bplist00) ⇄ JVal. Data becomes {"$binary": base64}, dates
// {"$date": "ISO-8601"} (or seconds since 2001 when finer than a millisecond),
// UIDs {"$uid": n}, sets {"$set": […]}, dictionaries with non-string keys {"$map": [[k, v], …]}.

import { JVal, obj, isNum, isObj, intLit, floatLit, floatOf, intOf, isFloatLit, tagged, ByteWriter } from './jval';
import { fromBase64, toBase64 } from './base64';

const MAX_DEPTH = 512;
const EPOCH_2001 = 978307200; // seconds from 1970 to 2001-01-01, Apple's reference date
const MAGIC = 'bplist00';

export interface BplistInfo { f32: boolean; }

export function decodeBplist(b: Uint8Array): { value: JVal; info: BplistInfo } {
  if (b.length < 40 || String.fromCharCode(...b.subarray(0, 8)) !== MAGIC) throw new Error('not bplist');
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const t = b.length - 32;
  const offSize = b[t + 6], refSize = b[t + 7];
  const count = Number(dv.getBigUint64(t + 8)), top = Number(dv.getBigUint64(t + 16)), table = Number(dv.getBigUint64(t + 24));
  if (!offSize || !refSize || offSize > 8 || refSize > 8 || top >= count || table + count * offSize > t) throw new Error('bad trailer');
  const uintAt = (p: number, n: number): number => {
    if (p < 0 || p + n > t) throw new Error('truncated');
    let v = 0;
    for (let k = 0; k < n; k++) v = v * 256 + b[p + k];
    return v;
  };
  const offsetOf = (i: number) => { if (i >= count) throw new Error('bad ref'); return uintAt(table + i * offSize, offSize); };
  let f32 = 0, f64 = 0;
  const stack = new Set<number>();
  let made = 0; // shared objects are expanded at every use: cap the total so a crafted file cannot explode

  const obj_ = (i: number, d: number): JVal => {
    if (d > MAX_DEPTH || stack.has(i) || ++made > 5e6) throw new Error('cycle');
    stack.add(i);
    try { return read(offsetOf(i), d); } finally { stack.delete(i); }
  };
  // length of a variable-size object: low nibble, or an int object after the marker when it is 0xF
  const lenAt = (p: number): [number, number] => {
    const low = b[p] & 0x0f;
    if (low !== 0x0f) return [low, p + 1];
    const m = b[p + 1];
    if ((m & 0xf0) !== 0x10) throw new Error('bad length');
    const n = 1 << (m & 0x0f);
    return [uintAt(p + 2, n), p + 2 + n];
  };
  const read = (p: number, d: number): JVal => {
    if (p >= t) throw new Error('bad offset');
    const m = b[p], hi = m >> 4, low = m & 0x0f;
    switch (hi) {
      case 0x0:
        if (m === 0x00) return null;
        if (m === 0x08) return false;
        if (m === 0x09) return true;
        break;
      case 0x1: {
        const n = 1 << low;
        if (p + 1 + n > t) throw new Error('truncated');
        if (n <= 4) return intLit(uintAt(p + 1, n));
        if (n === 8) return intLit(dv.getBigInt64(p + 1));
        if (n === 16) return intLit((dv.getBigUint64(p + 1) << 64n) | dv.getBigUint64(p + 9));
        break;
      }
      case 0x2:
        if (low === 2 && p + 5 <= t) { f32++; return floatLit(dv.getFloat32(p + 1), true); }
        if (low === 3 && p + 9 <= t) { f64++; return floatLit(dv.getFloat64(p + 1)); }
        break;
      case 0x3:
        if (m === 0x33 && p + 9 <= t) return obj([['$date', dateOut(dv.getFloat64(p + 1))]]);
        break;
      case 0x4: { const [n, s] = lenAt(p); if (s + n > t) throw new Error('truncated'); return obj([['$binary', toBase64(b.subarray(s, s + n))]]); }
      case 0x5: { const [n, s] = lenAt(p); if (s + n > t) throw new Error('truncated'); return String.fromCharCode(...b.subarray(s, s + n)); }
      case 0x6: {
        const [n, s] = lenAt(p);
        if (s + n * 2 > t) throw new Error('truncated');
        let str = '';
        for (let k = 0; k < n; k++) str += String.fromCharCode(dv.getUint16(s + k * 2));
        return str;
      }
      case 0x7: { const [n, s] = lenAt(p); if (s + n > t) throw new Error('truncated'); return new TextDecoder().decode(b.subarray(s, s + n)); }
      case 0x8: return obj([['$uid', intLit(uintAt(p + 1, low + 1))]]);
      case 0xa: case 0xc: {
        const [n, s] = lenAt(p);
        const a: JVal[] = [];
        for (let k = 0; k < n; k++) a.push(obj_(uintAt(s + k * refSize, refSize), d + 1));
        return hi === 0xa ? a : obj([['$set', a]]);
      }
      case 0xd: {
        const [n, s] = lenAt(p);
        const pairs: [JVal, JVal][] = [];
        let allStr = true;
        for (let k = 0; k < n; k++) {
          const key = obj_(uintAt(s + k * refSize, refSize), d + 1);
          if (typeof key !== 'string') allStr = false;
          pairs.push([key, obj_(uintAt(s + (n + k) * refSize, refSize), d + 1)]);
        }
        return allStr ? obj(pairs as [string, JVal][]) : obj([['$map', pairs]]);
      }
    }
    throw new Error('bad marker');
  };
  return { value: obj_(top, 0), info: { f32: f32 > 0 && f64 === 0 } };
}

function dateOut(secs: number): JVal {
  const ms = Math.round((secs + EPOCH_2001) * 1000);
  // ISO text only when it reads back to the very same double; otherwise the raw seconds
  if (Number.isFinite(ms) && Math.abs(ms) < 8.64e15) {
    const iso = new Date(ms).toISOString();
    if (Date.parse(iso) / 1000 - EPOCH_2001 === secs) return iso;
  }
  return floatLit(secs);
}

function dateIn(v: JVal): number {
  if (typeof v === 'string') {
    const ms = Date.parse(v);
    if (Number.isNaN(ms)) throw new Error('err_codec_date');
    return ms / 1000 - EPOCH_2001;
  }
  if (isNum(v)) return floatOf(v.n);
  throw new Error('err_codec_date');
}

export function encodeBplist(root: JVal, info: BplistInfo): Uint8Array {
  // flatten in preorder; containers keep the indexes of their children
  type Node = { v: JVal; kids?: number[]; kind?: 'arr' | 'set' | 'dict' };
  const nodes: Node[] = [];
  const add = (v: JVal): number => {
    const i = nodes.length;
    const node: Node = { v };
    nodes.push(node);
    if (Array.isArray(v)) { node.kind = 'arr'; node.kids = v.map(add); return i; }
    if (!isObj(v) || tagged(v, '$binary') || tagged(v, '$date') || tagged(v, '$uid')) return i;
    const set = tagged(v, '$set');
    if (set && Array.isArray(set.o[0][1])) { node.kind = 'set'; node.kids = set.o[0][1].map(add); return i; }
    const m = tagged(v, '$map');
    const pairs: [JVal, JVal][] = m && Array.isArray(m.o[0][1])
      ? m.o[0][1].map(p => { if (!Array.isArray(p) || p.length !== 2) throw new Error('err_codec_map'); return [p[0], p[1]] as [JVal, JVal]; })
      : v.o;
    node.kind = 'dict';
    const keys = pairs.map(p => add(p[0]));
    node.kids = [...keys, ...pairs.map(p => add(p[1]))];
    return i;
  };
  add(root);
  const refSize = nodes.length < 0x100 ? 1 : nodes.length < 0x10000 ? 2 : 4;
  const w = new ByteWriter();
  for (const c of MAGIC) w.u8(c.charCodeAt(0));
  const offsets: number[] = [];
  const head = (hi: number, n: number) => {
    if (n < 15) { w.u8((hi << 4) | n); return; }
    w.u8((hi << 4) | 0xf);
    if (n < 0x100) { w.u8(0x10); w.u8(n); } else if (n < 0x10000) { w.u8(0x11); w.u16(n); } else { w.u8(0x12); w.u32(n); }
  };
  for (const node of nodes) {
    offsets.push(w.len);
    const v = node.v;
    if (node.kids) {
      const n = node.kind === 'dict' ? node.kids.length / 2 : node.kids.length;
      head(node.kind === 'arr' ? 0xa : node.kind === 'set' ? 0xc : 0xd, n);
      for (const k of node.kids) w.uint(k, refSize);
      continue;
    }
    if (v === null) w.u8(0x00);
    else if (v === false) w.u8(0x08);
    else if (v === true) w.u8(0x09);
    else if (typeof v === 'string') {
      if (/^[\x00-\x7f]*$/.test(v)) { head(0x5, v.length); for (let k = 0; k < v.length; k++) w.u8(v.charCodeAt(k)); }
      else { head(0x6, v.length); for (let k = 0; k < v.length; k++) w.u16(v.charCodeAt(k)); }
    } else if (isNum(v)) {
      const i = isFloatLit(v.n) ? null : intOf(v.n);
      if (i === null) { if (info.f32) { w.u8(0x22); w.f32(floatOf(v.n)); } else { w.u8(0x23); w.f64(floatOf(v.n)); } }
      else if (i < 0n) { if (i < -(1n << 63n)) throw new Error('err_codec_range'); w.u8(0x13); w.u64(i); }
      else if (i < 0x100n) { w.u8(0x10); w.u8(Number(i)); }
      else if (i < 0x10000n) { w.u8(0x11); w.u16(Number(i)); }
      else if (i < 0x100000000n) { w.u8(0x12); w.u32(Number(i)); }
      else if (i < 1n << 63n) { w.u8(0x13); w.u64(i); }
      else if (i < 1n << 64n) { w.u8(0x14); w.u64(0n); w.u64(i); }
      else throw new Error('err_codec_range');
    } else if (isObj(v)) {
      const tag = v.o[0][0], x = v.o[0][1];
      if (tag === '$binary' && typeof x === 'string') { const d = fromBase64(x); head(0x4, d.length); w.bytes(d); }
      else if (tag === '$date') { w.u8(0x33); w.f64(dateIn(x)); }
      else if (tag === '$uid' && isNum(x)) {
        const u = Number(x.n);
        const n = u < 0x100 ? 1 : u < 0x10000 ? 2 : 4;
        w.u8(0x80 | (n - 1)); w.uint(u, n);
      } else throw new Error('err_codec_tag');
    }
  }
  const table = w.len;
  const offSize = table < 0x100 ? 1 : table < 0x10000 ? 2 : table < 0x100000000 ? 4 : 8;
  for (const o of offsets) w.uint(o, offSize);
  for (let k = 0; k < 6; k++) w.u8(0);
  w.u8(offSize); w.u8(refSize);
  w.u64(BigInt(nodes.length)); w.u64(0n); w.u64(BigInt(table));
  return w.out();
}
