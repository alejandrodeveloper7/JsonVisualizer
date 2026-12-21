// MessagePack ⇄ JVal. Bytes become {"$binary": base64}, extension types
// {"$ext": type, "$data": base64}, maps with non-string keys {"$map": [[key, value], …]}.
// Integers keep 64-bit precision; floats are written back as float32 when the file only had float32.

import { JVal, obj, isNum, isObj, intLit, floatLit, floatOf, intOf, isFloatLit, tagged, ByteReader, ByteWriter } from './jval';
import { fromBase64, toBase64 } from './base64';
import { lz4Compress, lz4Decompress } from './lz4';

const MAX_DEPTH = 512;
const utf8 = new TextDecoder('utf-8', { fatal: true });
const enc = new TextEncoder();

/** `lz4`: the payload was LZ4-compressed by MessagePack-CSharp and is compressed again on save. */
export interface MsgpackInfo { f32: boolean; lz4?: Lz4Mode; }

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

// ---- MessagePack-CSharp LZ4 compression ----
// Lz4BlockArray: [ext 98 (uncompressed length of each block, as MessagePack ints), bin, bin…]
// Lz4Block:      ext 99 = int32 uncompressed length (0xd2 + 4 bytes) + one LZ4 block
export type Lz4Mode = 'array' | 'block';
const EXT_ARRAY = 98, EXT_BLOCK = 99;

/** True when the bytes start like an LZ4-compressed MessagePack-CSharp payload (they look random otherwise). */
export function looksLikeMsgpackLz4(b: Uint8Array): boolean {
  if (b.length < 4) return false;
  const extType = (p: number) => (b[p] >= 0xd4 && b[p] <= 0xd8 ? b[p + 1] : b[p] === 0xc7 ? b[p + 2] : b[p] === 0xc8 ? b[p + 3] : b[p] === 0xc9 ? b[p + 5] : -1);
  const first = b[0] >= 0x92 && b[0] <= 0x9f ? 1 : b[0] === 0xdc ? 3 : b[0] === 0xdd ? 5 : 0;
  return (first > 0 && extType(first) === EXT_ARRAY) || extType(0) === EXT_BLOCK;
}

/** The plain MessagePack inside an LZ4 wrapper, or null when the value is not one. */
export function unwrapLz4(v: JVal): { raw: Uint8Array; mode: Lz4Mode } | null {
  const ext = (x: JVal | undefined, type: number) => {
    const e = x !== undefined ? tagged(x, '$ext', ['$data']) : null;
    return e && isNum(e.o[0][1]) && e.o[0][1].n === String(type) && typeof e.o[1][1] === 'string' ? fromBase64(e.o[1][1]) : null;
  };
  const blk = ext(v, EXT_BLOCK);
  if (blk) {
    if (blk.length < 5 || blk[0] !== 0xd2) throw new Error('lz4 header');
    const n = new DataView(blk.buffer, blk.byteOffset).getInt32(1);
    return { raw: lz4Decompress(blk.subarray(5), n), mode: 'block' };
  }
  if (!Array.isArray(v)) return null;
  const lens = ext(v[0], EXT_ARRAY);
  if (!lens) return null;
  const sizes: number[] = [];
  const r = decodeMsgpack(new Uint8Array([0xdc, (v.length - 1) >> 8, (v.length - 1) & 0xff, ...lens])).value; // the lengths, read as one array
  if (!Array.isArray(r)) throw new Error('lz4 lengths');
  for (const x of r) sizes.push(isNum(x) ? Number(x.n) : -1);
  const parts = v.slice(1).map((x, k) => {
    const bin = tagged(x, '$binary');
    if (!bin || typeof bin.o[0][1] !== 'string') throw new Error('lz4 block');
    return lz4Decompress(fromBase64(bin.o[0][1]), sizes[k]);
  });
  const raw = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) { raw.set(p, o); o += p.length; }
  return { raw, mode: 'array' };
}

/** Wraps plain MessagePack the way MessagePack-CSharp does (one block). */
export function wrapLz4(raw: Uint8Array, mode: Lz4Mode): Uint8Array {
  const block = lz4Compress(raw);
  const w = new ByteWriter();
  const extHead = (n: number, type: number) => {
    const fix = [1, 2, 4, 8, 16].indexOf(n);
    if (fix >= 0) w.u8(0xd4 + fix);
    else if (n < 0x100) { w.u8(0xc7); w.u8(n); } else if (n < 0x10000) { w.u8(0xc8); w.u16(n); } else { w.u8(0xc9); w.u32(n); }
    w.u8(type);
  };
  if (mode === 'block') {
    extHead(5 + block.length, EXT_BLOCK);
    w.u8(0xd2); w.u32(raw.length); w.bytes(block);
  } else {
    const len = encodeMsgpack(intLit(raw.length), { f32: false });
    w.u8(0x92);
    extHead(len.length, EXT_ARRAY); w.bytes(len);
    w.u8(0xc6); w.u32(block.length); w.bytes(block);
  }
  return w.out();
}

/** Walk state of `msgpackScan`, kept to resume after a value that runs past the bytes at hand. */
export interface MsgpackScanState { stack: number[]; /** bytes inside bin and ext values seen so far */ blob?: number; /** map keys that are strings */ strKeys?: number; }

/**
 * Cheap check that bytes could be (part of) a MessagePack document (used by the key search on
 * decrypted prefixes): walks the headers without building values, requires map keys to be strings
 * or integers and strings to be UTF-8. Returns false when the bytes cannot be MessagePack, true when
 * they fit (running out inside a string counts as fine), or, when a bin / ext / number runs past the
 * end, the offset (from the start of `b`) where the walk can resume with the same `st`. `total` is how
 * many bytes are left from the start of `b`: such a value must fit in it, and a long ext must be one
 * MessagePack-CSharp writes (98/99 LZ4, 100 typeless). Random bytes otherwise swallow the rest with a
 * huge bin length and pass.
 */
export function msgpackScan(b: Uint8Array, total = Infinity, st: MsgpackScanState = { stack: [] }): boolean | number {
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let p = 0;
  const stack = st.stack; // remaining items of open containers; maps count keys and values (odd = expecting a key)
  const isKeyPos = () => stack.length > 0 && stack[stack.length - 1] < 0 && (-stack[stack.length - 1]) % 2 === 0;
  const done = () => { while (stack.length) { const t = stack.length - 1; stack[t] += stack[t] < 0 ? 1 : -1; if (stack[t] !== 0) return; stack.pop(); } };
  const len = (n: number) => (p + n > b.length ? -1 : n === 1 ? dv.getUint8(p) : n === 2 ? dv.getUint16(p) : dv.getUint32(p));
  const resuming = stack.length > 0;
  while (p < b.length) {
    const c = b[p++];
    const key = isKeyPos();
    let skip = 0, str = -1, open = 0, isMap = false;
    if (c <= 0x7f || c >= 0xe0) { /* fixint */ }
    else if (c <= 0x8f) { open = c & 0x0f; isMap = true; }
    else if (c <= 0x9f) open = c & 0x0f;
    else if (c <= 0xbf) str = c & 0x1f;
    else switch (c) {
      case 0xc0: case 0xc2: case 0xc3: break;
      case 0xcc: case 0xd0: skip = 1; break;
      case 0xcd: case 0xd1: skip = 2; break;
      case 0xce: case 0xd2: case 0xca: skip = 4; break;
      case 0xcf: case 0xd3: case 0xcb: skip = 8; break;
      case 0xd9: case 0xda: case 0xdb: { const n = 1 << (c - 0xd9); str = len(n); if (str < 0) return true; p += n; break; }
      case 0xc4: case 0xc5: case 0xc6: { const n = 1 << (c - 0xc4); const l = len(n); if (l < 0) return true; skip = n + l; st.blob = (st.blob ?? 0) + l; if (p + skip > total) return false; break; }
      case 0xc7: case 0xc8: case 0xc9: {
        const n = 1 << (c - 0xc7); const l = len(n); if (l < 0) return true; skip = n + 1 + l; st.blob = (st.blob ?? 0) + l;
        if (p + skip > b.length && (p + skip > total || (p + n < b.length && ![98, 99, 100].includes(b[p + n])))) return false;
        break;
      }
      case 0xd4: case 0xd5: case 0xd6: case 0xd7: case 0xd8: skip = 1 + (1 << (c - 0xd4)); break;
      case 0xdc: case 0xdd: { const n = c === 0xdc ? 2 : 4; open = len(n); if (open < 0) return true; p += n; break; }
      case 0xde: case 0xdf: { const n = c === 0xde ? 2 : 4; open = len(n); if (open < 0) return true; p += n; isMap = true; break; }
      default: return false; // 0xc1 is never used
    }
    if (key && !(str >= 0 || c <= 0x7f || c >= 0xe0 || (c >= 0xcc && c <= 0xd3))) return false; // keys: strings or integers
    if (key && str >= 0) st.strKeys = (st.strKeys ?? 0) + 1;
    if (str >= 0) {
      if (p + str > b.length) { try { utf8.decode(b.subarray(p), { stream: true }); return true; } catch { return false; } }
      try { utf8.decode(b.subarray(p, p + str)); } catch { return false; }
      p += str;
    }
    p += skip;
    if (open) { stack.push(isMap ? -open * 2 : open); continue; }
    done();
    if (p > b.length) return stack.length ? p : true;  // the value runs past these bytes: resume after it
    if (!stack.length && p < b.length) return false;   // one document only
    if (!stack.length && resuming) return true;
  }
  return true;
}

/** `msgpackScan` of a prefix as a yes / no. */
export const msgpackPrefixOk = (b: Uint8Array, total = Infinity) => msgpackScan(b, total) !== false;
