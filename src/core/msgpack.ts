// MessagePack ⇄ JVal. Bytes become {"$binary": base64}, extension types
// {"$ext": type, "$data": base64}, maps with non-string keys {"$map": [[key, value], …]}.
// Integers keep 64-bit precision; floats are written back as float32 when the file only had float32.

import { JVal, obj, isNum, isObj, intLit, floatLit, floatOf, intOf, isFloatLit, tagged, ByteReader, ByteWriter } from './jval';
import { fromBase64, toBase64 } from './base64';

const MAX_DEPTH = 512;
const utf8 = new TextDecoder('utf-8', { fatal: true });
const enc = new TextEncoder();

export interface MsgpackInfo { f32: boolean; }

export function decodeMsgpack(b: Uint8Array): { value: JVal; info: MsgpackInfo } {
  const r = new ByteReader(b);
  let f32 = 0, f64 = 0;
  const uint = (n: number): number => {
    r.need(n);
    const p = r.pos; r.pos += n;
    return n === 1 ? r.dv.getUint8(p) : n === 2 ? r.dv.getUint16(p) : r.dv.getUint32(p);
  };
  const str = (n: number) => utf8.decode(r.take(n));
  const ext = (n: number): JVal => {
    r.need(1);
    const type = r.dv.getInt8(r.pos++);
    return obj([['$ext', intLit(type)], ['$data', toBase64(r.take(n))]]);
  };
  const val = (d: number): JVal => {
    if (d > MAX_DEPTH) throw new Error('too deep');
    const c = r.u8();
    if (c <= 0x7f) return intLit(c);
    if (c >= 0xe0) return intLit(c - 0x100);
    if (c <= 0x8f) return map(c & 0x0f, d);
    if (c <= 0x9f) return arr(c & 0x0f, d);
    if (c <= 0xbf) return str(c & 0x1f);
    const p = r.pos;
    switch (c) {
      case 0xc0: return null;
      case 0xc2: return false;
      case 0xc3: return true;
      case 0xc4: return { o: [['$binary', toBase64(r.take(uint(1)))]] };
      case 0xc5: return { o: [['$binary', toBase64(r.take(uint(2)))]] };
      case 0xc6: return { o: [['$binary', toBase64(r.take(uint(4)))]] };
      case 0xc7: return ext(uint(1));
      case 0xc8: return ext(uint(2));
      case 0xc9: return ext(uint(4));
      case 0xca: r.need(4); r.pos += 4; f32++; return floatLit(r.dv.getFloat32(p), true);
      case 0xcb: r.need(8); r.pos += 8; f64++; return floatLit(r.dv.getFloat64(p));
      case 0xcc: return intLit(uint(1));
      case 0xcd: return intLit(uint(2));
      case 0xce: return intLit(uint(4));
      case 0xcf: r.need(8); r.pos += 8; return intLit(r.dv.getBigUint64(p));
      case 0xd0: r.need(1); r.pos += 1; return intLit(r.dv.getInt8(p));
      case 0xd1: r.need(2); r.pos += 2; return intLit(r.dv.getInt16(p));
      case 0xd2: r.need(4); r.pos += 4; return intLit(r.dv.getInt32(p));
      case 0xd3: r.need(8); r.pos += 8; return intLit(r.dv.getBigInt64(p));
      case 0xd4: return ext(1);
      case 0xd5: return ext(2);
      case 0xd6: return ext(4);
      case 0xd7: return ext(8);
      case 0xd8: return ext(16);
      case 0xd9: return str(uint(1));
      case 0xda: return str(uint(2));
      case 0xdb: return str(uint(4));
      case 0xdc: return arr(uint(2), d);
      case 0xdd: return arr(uint(4), d);
      case 0xde: return map(uint(2), d);
      case 0xdf: return map(uint(4), d);
    }
    throw new Error('bad byte');
  };
  const arr = (n: number, d: number): JVal[] => {
    r.need(n); // every element takes at least one byte: rejects absurd counts before allocating
    const a: JVal[] = [];
    for (let k = 0; k < n; k++) a.push(val(d + 1));
    return a;
  };
  const map = (n: number, d: number): JVal => {
    r.need(n * 2);
    const pairs: [JVal, JVal][] = [];
    let allStr = true;
    for (let k = 0; k < n; k++) {
      const key = val(d + 1);
      if (typeof key !== 'string') allStr = false;
      pairs.push([key, val(d + 1)]);
    }
    return allStr ? obj(pairs as [string, JVal][]) : obj([['$map', pairs]]);
  };
  const value = val(0);
  if (r.pos !== b.length) throw new Error('trailing bytes');
  return { value, info: { f32: f32 > 0 && f64 === 0 } };
}

export function encodeMsgpack(v: JVal, info: MsgpackInfo): Uint8Array {
  const w = new ByteWriter();
  const len = (n: number, fix: number, fixMax: number, c8: number | null, c16: number, c32: number) => {
    if (n <= fixMax && fix >= 0) w.u8(fix | n);
    else if (c8 !== null && n < 0x100) { w.u8(c8); w.u8(n); }
    else if (n < 0x10000) { w.u8(c16); w.u16(n); }
    else { w.u8(c32); w.u32(n); }
  };
  const int = (i: bigint) => {
    if (i >= 0n) {
      if (i < 128n) w.u8(Number(i));
      else if (i < 0x100n) { w.u8(0xcc); w.u8(Number(i)); }
      else if (i < 0x10000n) { w.u8(0xcd); w.u16(Number(i)); }
      else if (i < 0x100000000n) { w.u8(0xce); w.u32(Number(i)); }
      else if (i < 1n << 64n) { w.u8(0xcf); w.u64(i); }
      else throw new Error('err_codec_range');
    } else {
      if (i >= -32n) w.u8(Number(i) & 0xff);
      else if (i >= -0x80n) { w.u8(0xd0); w.u8(Number(i)); }
      else if (i >= -0x8000n) { w.u8(0xd1); w.u16(Number(i) & 0xffff); }
      else if (i >= -0x80000000n) { w.u8(0xd2); w.u32(Number(i) >>> 0); }
      else if (i >= -(1n << 63n)) { w.u8(0xd3); w.u64(i); }
      else throw new Error('err_codec_range');
    }
  };
  const bin = (b: Uint8Array) => { len(b.length, -1, -1, 0xc4, 0xc5, 0xc6); w.bytes(b); };
  const val = (x: JVal) => {
    if (x === null) { w.u8(0xc0); return; }
    if (x === false) { w.u8(0xc2); return; }
    if (x === true) { w.u8(0xc3); return; }
    if (typeof x === 'string') { const b = enc.encode(x); len(b.length, 0xa0, 31, 0xd9, 0xda, 0xdb); w.bytes(b); return; }
    if (Array.isArray(x)) { len(x.length, 0x90, 15, null, 0xdc, 0xdd); x.forEach(val); return; }
    if (isNum(x)) {
      const i = isFloatLit(x.n) ? null : intOf(x.n);
      if (i !== null) int(i);
      else if (info.f32) { w.u8(0xca); w.f32(floatOf(x.n)); }
      else { w.u8(0xcb); w.f64(floatOf(x.n)); }
      return;
    }
    const b64 = tagged(x, '$binary');
    if (b64 && typeof b64.o[0][1] === 'string') { bin(fromBase64(b64.o[0][1])); return; }
    const ext = tagged(x, '$ext', ['$data']);
    if (ext && isNum(ext.o[0][1]) && typeof ext.o[1][1] === 'string') {
      const data = fromBase64(ext.o[1][1]);
      const type = Number(ext.o[0][1].n);
      const fix = [1, 2, 4, 8, 16].indexOf(data.length);
      if (fix >= 0) w.u8(0xd4 + fix); else len(data.length, -1, -1, 0xc7, 0xc8, 0xc9);
      w.u8(type & 0xff); w.bytes(data);
      return;
    }
    const m = tagged(x, '$map');
    if (m && Array.isArray(m.o[0][1])) {
      const pairs = m.o[0][1];
      len(pairs.length, 0x80, 15, null, 0xde, 0xdf);
      for (const p of pairs) {
        if (!Array.isArray(p) || p.length !== 2) throw new Error('err_codec_map');
        val(p[0]); val(p[1]);
      }
      return;
    }
    if (isObj(x)) { len(x.o.length, 0x80, 15, null, 0xde, 0xdf); for (const [k, e] of x.o) { val(k); val(e); } }
  };
  val(v);
  return w.out();
}
