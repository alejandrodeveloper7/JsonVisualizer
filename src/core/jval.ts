// Value tree shared by the binary codecs (MessagePack, binary plist, BinaryFormatter).
// Decoders build a JVal and print it as JSON text; encoders read the edited JSON text
// back into a JVal with the regular parser. Numbers keep their literal so that
// 64-bit integers and the int/float distinction survive the round trip.

import { parse, decodeStringToken, decodeRaw, quoteJson, T_NULL, T_FALSE, T_TRUE, T_NUM, T_STR, T_ARR, T_OBJ } from './parser';

/** A number as written in JSON: "12", "-3", "1.5", "2.0", "1e+21", "NaN"… */
export interface JNum { n: string; }
/** An object: members in file order (duplicate keys kept). */
export interface JObj { o: [string, JVal][]; }
export type JVal = null | boolean | string | JNum | JObj | JVal[];

export const num = (n: string): JNum => ({ n });
export const obj = (o: [string, JVal][]): JObj => ({ o });
export const isNum = (v: JVal): v is JNum => typeof v === 'object' && v !== null && !Array.isArray(v) && 'n' in v;
export const isObj = (v: JVal): v is JObj => typeof v === 'object' && v !== null && !Array.isArray(v) && 'o' in v;

/** A literal with a dot, an exponent or NaN/Infinity is a float; the rest are integers. */
export const isFloatLit = (s: string) => /[.eEN]|Infinity/.test(s);

/** JSON literal of an integer (number or bigint). */
export const intLit = (v: number | bigint) => num(String(v));

/** JSON literal of a float: always looks like a float ("2.0"), shortest form that reads back the same. */
export function floatLit(v: number, f32 = false): JNum {
  if (Number.isNaN(v)) return num('NaN');
  if (!Number.isFinite(v)) return num(v > 0 ? 'Infinity' : '-Infinity');
  let s = String(v);
  if (f32) {
    for (let p = 1; p <= 9; p++) {
      const t = v.toPrecision(p);
      if (Math.fround(Number(t)) === v) { s = String(Number(t)); break; }
    }
  }
  if (Object.is(v, -0)) s = '-0';
  return num(/[.eE]/.test(s) ? s : s + '.0');
}

/** Value of a float literal (NaN/Infinity included). */
export function floatOf(s: string): number {
  const t = s.replace(/^\+/, '');
  if (t === 'NaN' || t === '-NaN') return NaN;
  if (t === 'Infinity') return Infinity;
  if (t === '-Infinity') return -Infinity;
  return Number(t);
}

/** Value of an integer literal; null when it is not one (hex, too big for 64 bits is the caller's check). */
export function intOf(s: string): bigint | null {
  try { return BigInt(s.replace(/^\+/, '')); } catch { return null; }
}

/** Members of a tagged object such as {"$binary": "..."}: the value of `tag` when it is the only key (or `extra` keys too). */
export function tagged(v: JVal, tag: string, extra: string[] = []): JObj | null {
  if (!isObj(v) || v.o.length !== 1 + extra.length || v.o[0][0] !== tag) return null;
  for (let k = 0; k < extra.length; k++) if (v.o[k + 1][0] !== extra[k]) return null;
  return v;
}

export function writeJson(v: JVal, indent = '  '): string {
  const out: string[] = [];
  const w = (x: JVal, pad: string) => {
    if (x === null) out.push('null');
    else if (x === true) out.push('true');
    else if (x === false) out.push('false');
    else if (typeof x === 'string') out.push(quoteJson(x));
    else if (Array.isArray(x)) {
      if (!x.length) { out.push('[]'); return; }
      const inner = pad + indent;
      out.push('[');
      x.forEach((e, k) => { out.push(k ? ',\n' : '\n', inner); w(e, inner); });
      out.push('\n', pad, ']');
    } else if ('n' in x) out.push(x.n);
    else {
      if (!x.o.length) { out.push('{}'); return; }
      const inner = pad + indent;
      out.push('{');
      x.o.forEach(([k, e], i) => { out.push(i ? ',\n' : '\n', inner, quoteJson(k), ': '); w(e, inner); });
      out.push('\n', pad, '}');
    }
  };
  w(v, '');
  out.push('\n');
  return out.join('');
}

/** Reads JSON text (the document being saved) into a JVal. Throws on a syntax error. */
export function readJson(bytes: Uint8Array): JVal {
  const p = parse(bytes);
  if (p.error) throw new Error(`err_codec_syntax:${p.error.line}`);
  if (!p.count) return null;
  const val = (id: number): JVal => {
    const s = p.valS[id], e = p.valE[id];
    switch (p.type[id]) {
      case T_NULL: return null;
      case T_FALSE: return false;
      case T_TRUE: return true;
      case T_NUM: return num(decodeRaw(bytes, s, e));
      case T_STR: return decodeStringToken(bytes, s, e);
      case T_ARR: {
        const a: JVal[] = [];
        for (let c = id + 1; c < p.end[id]; c = p.end[c]) a.push(val(c));
        return a;
      }
      case T_OBJ: {
        const o: [string, JVal][] = [];
        for (let c = id + 1; c < p.end[id]; c = p.end[c]) o.push([decodeStringToken(bytes, p.keyS[c], p.keyE[c]), val(c)]);
        return obj(o);
      }
    }
    return null;
  };
  return val(0);
}

/** Little helper for the binary writers: a growable byte buffer. */
export class ByteWriter {
  buf = new Uint8Array(1024);
  len = 0;
  private dv = new DataView(this.buf.buffer);
  private room(n: number) {
    if (this.len + n <= this.buf.length) return;
    let cap = this.buf.length * 2;
    while (cap < this.len + n) cap *= 2;
    const b = new Uint8Array(cap); b.set(this.buf.subarray(0, this.len));
    this.buf = b; this.dv = new DataView(b.buffer);
  }
  u8(v: number) { this.room(1); this.buf[this.len++] = v & 0xff; }
  bytes(b: Uint8Array) { this.room(b.length); this.buf.set(b, this.len); this.len += b.length; }
  u16(v: number) { this.room(2); this.dv.setUint16(this.len, v); this.len += 2; }
  u32(v: number) { this.room(4); this.dv.setUint32(this.len, v); this.len += 4; }
  u64(v: bigint) { this.room(8); this.dv.setBigUint64(this.len, BigInt.asUintN(64, v)); this.len += 8; }
  f32(v: number) { this.room(4); this.dv.setFloat32(this.len, v); this.len += 4; }
  f64(v: number) { this.room(8); this.dv.setFloat64(this.len, v); this.len += 8; }
  /** Big-endian unsigned integer of `n` bytes (1, 2, 4 or 8). */
  uint(v: number | bigint, n: number) {
    if (n === 1) this.u8(Number(v)); else if (n === 2) this.u16(Number(v)); else if (n === 4) this.u32(Number(v)); else this.u64(BigInt(v));
  }
  out() { return this.buf.slice(0, this.len); }
}

/** Bounds-checked reader over the binary input; every overrun throws instead of reading garbage. */
export class ByteReader {
  dv: DataView;
  pos = 0;
  constructor(public b: Uint8Array) { this.dv = new DataView(b.buffer, b.byteOffset, b.byteLength); }
  need(n: number) { if (n < 0 || this.pos + n > this.b.length) throw new Error('truncated'); }
  u8() { this.need(1); return this.b[this.pos++]; }
  take(n: number) { this.need(n); const s = this.b.subarray(this.pos, this.pos + n); this.pos += n; return s; }
}
