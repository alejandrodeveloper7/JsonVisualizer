// Layered format detection: peels wrappers (encoding, compression, Base64) until
// it reaches something it recognises. Layers are re-applied in reverse on save.

import { CipherMode, CipherParams, encryptWith } from './cipher';
import { looksLikeBase64, decodeBase64, encodeBase64 } from './base64';
import { CodecParams, CodecType, decodeCodec, encodeCodec } from './codec';
import { looksLikeMsgpackLz4 } from './msgpack';

export type LayerType = 'bom' | 'utf16le' | 'utf16be' | 'gzip' | 'zlib' | 'base64' | CipherMode | CodecType;
/**
 * `cipher` is set on encryption layers (added by unlock.ts) and never leaves the worker.
 * `codec` is set on the last layer when a binary payload (MessagePack, plist, BinaryFormatter) is shown as JSON.
 */
export interface Layer { type: LayerType; cipher?: CipherParams; codec?: CodecParams; }

export type PayloadKind =
  | 'json'
  | 'binaryformatter'
  | 'bplist'
  | 'xml'
  | 'messagepack'
  | 'encrypted'
  | 'text'
  | 'binary'
  | 'empty';

export interface Detection {
  layers: Layer[];
  payload: Uint8Array;
  kind: PayloadKind;
}

async function streamThrough(data: Uint8Array, ts: unknown): Promise<Uint8Array> {
  const out = new Response(new Blob([data as BlobPart]).stream().pipeThrough(ts as TransformStream<Uint8Array, Uint8Array>));
  return new Uint8Array(await out.arrayBuffer());
}

export const gunzip = (d: Uint8Array) => streamThrough(d, new DecompressionStream('gzip'));
export const inflate = (d: Uint8Array) => streamThrough(d, new DecompressionStream('deflate'));
export const gzip = (d: Uint8Array) => streamThrough(d, new CompressionStream('gzip'));
export const deflate = (d: Uint8Array) => streamThrough(d, new CompressionStream('deflate'));

function firstNonWs(b: Uint8Array, from = 0): number {
  let i = from;
  while (i < b.length && (b[i] === 0x20 || b[i] === 0x0a || b[i] === 0x0d || b[i] === 0x09)) i++;
  return i;
}

/** True when the first 4 KB hold more control bytes than a slightly damaged text would (random data: ~9 %). */
function looksBinary(b: Uint8Array): boolean {
  const lim = Math.min(b.length, 4096);
  let bad = 0;
  for (let i = 0; i < lim; i++) { const c = b[i]; if (c < 0x09 || (c > 0x0d && c < 0x20)) bad++; }
  return bad > Math.max(2, lim * 0.01);
}

/** Only number characters and whitespace in the first 64 KB, like a top-level JSON number. */
function isBareNumber(b: Uint8Array): boolean {
  const lim = Math.min(b.length, 1 << 16);
  for (let i = 0; i < lim; i++) if (!/[0-9eE.+\-\s]/.test(String.fromCharCode(b[i]))) return false;
  return true;
}

function looksLikeJsonStart(b: Uint8Array): boolean {
  const i = firstNonWs(b);
  if (i >= b.length) return false;
  // a leading '{' in random bytes is not JSON: allow a stray control byte, not binary noise
  if (looksBinary(b)) return false;
  const c = b[i];
  // Base64 can start with a digit, '-' or '//': only a bare number is JSON then (E-019)
  if ((c === 0x2d || c === 0x2f || (c >= 0x30 && c <= 0x39)) && looksLikeBase64(b) && !isBareNumber(b)) return false;
  // { [ " ' - digit t f n / (comment) N I
  if (c === 0x7b || c === 0x5b || c === 0x22 || c === 0x2d || (c >= 0x30 && c <= 0x39)) return true;
  if (c === 0x2f && (b[i + 1] === 0x2f || b[i + 1] === 0x2a)) return true;
  const w = String.fromCharCode(...b.subarray(i, i + 5));
  return w.startsWith('true') || w.startsWith('false') || w.startsWith('null');
}

function entropy(b: Uint8Array): number {
  const lim = Math.min(b.length, 1 << 16);
  if (lim < 64) return 0;
  const f = new Uint32Array(256);
  for (let i = 0; i < lim; i++) f[b[i]]++;
  let h = 0;
  for (let k = 0; k < 256; k++) if (f[k]) { const p = f[k] / lim; h -= p * Math.log2(p); }
  return h;
}

function isGzip(b: Uint8Array) { return b.length > 10 && b[0] === 0x1f && b[1] === 0x8b; }
function isZlib(b: Uint8Array) {
  return b.length > 2 && (b[0] & 0x0f) === 8 && (b[0] >> 4) <= 7 && ((b[0] << 8) | b[1]) % 31 === 0;
}

function decodeUtf16(b: Uint8Array, le: boolean): Uint8Array {
  const td = new TextDecoder(le ? 'utf-16le' : 'utf-16be');
  return new TextEncoder().encode(td.decode(b.subarray(2)));
}

export function encodeUtf16(utf8bytes: Uint8Array, le: boolean): Uint8Array {
  const s = new TextDecoder().decode(utf8bytes);
  const out = new Uint8Array(2 + s.length * 2);
  if (le) { out[0] = 0xff; out[1] = 0xfe; } else { out[0] = 0xfe; out[1] = 0xff; }
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (le) { out[2 + i * 2] = c & 0xff; out[3 + i * 2] = c >> 8; }
    else { out[2 + i * 2] = c >> 8; out[3 + i * 2] = c & 0xff; }
  }
  return out;
}

function isText(b: Uint8Array): boolean {
  const lim = Math.min(b.length, 1 << 14);
  let bad = 0;
  for (let i = 0; i < lim; i++) { const c = b[i]; if (c < 0x09 || (c > 0x0d && c < 0x20)) bad++; }
  return bad === 0;
}

function classify(b: Uint8Array): PayloadKind {
  if (b.length === 0) return 'empty';
  if (b.length >= 17 && b[0] === 0x00 && b[1] === 0x01 && b[2] === 0 && b[3] === 0 && b[4] === 0 && b[5] === 0xff && b[6] === 0xff && b[7] === 0xff && b[8] === 0xff) return 'binaryformatter';
  const head = String.fromCharCode(...b.subarray(0, 8));
  if (head === 'bplist00') return 'bplist';
  const i = firstNonWs(b);
  if (b[i] === 0x3c && !looksBinary(b)) return 'xml';
  if (isText(b)) return 'text';
  if (looksLikeMsgpackLz4(b)) return 'messagepack';
  // MessagePack map/array at top level (fixmap 0x80-0x8f, map16/32, fixarray, array16/32)
  const c = b[0];
  if (((c >= 0x80 && c <= 0x9f) || c === 0xde || c === 0xdf || c === 0xdc || c === 0xdd) && entropy(b) < 7.2) return 'messagepack';
  if (entropy(b) > 7.5) return 'encrypted';
  return 'binary';
}

export async function detect(input: Uint8Array): Promise<Detection> {
  const layers: Layer[] = [];
  let b = input;
  for (let step = 0; step < 6; step++) {
    if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) { layers.push({ type: 'utf16le' }); b = decodeUtf16(b, true); continue; }
    if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) { layers.push({ type: 'utf16be' }); b = decodeUtf16(b, false); continue; }
    if (b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) { layers.push({ type: 'bom' }); b = b.subarray(3); continue; }
    if (isGzip(b)) {
      try { const d = await gunzip(b); layers.push({ type: 'gzip' }); b = d; continue; } catch { /* not gzip */ }
    }
    if (isZlib(b)) {
      try { const d = await inflate(b); layers.push({ type: 'zlib' }); b = d; continue; } catch { /* not zlib */ }
    }
    if (looksLikeJsonStart(b)) return { layers, payload: b, kind: 'json' };
    if (looksLikeBase64(b)) {
      const d = decodeBase64(b);
      if (d && d.length) {
        // accept the Base64 layer only if what's inside is recognisable
        const inner = await detect(d);
        if (inner.kind === 'json' || inner.layers.length || inner.kind === 'binaryformatter' || inner.kind === 'bplist' || inner.kind === 'messagepack' || inner.kind === 'encrypted') {
          return { layers: [...layers, { type: 'base64' }, ...inner.layers], payload: inner.payload, kind: inner.kind };
        }
      }
    }
    break;
  }
  const kind = classify(b);
  const c = decodeCodec(kind, b);
  if (c) return { layers: [...layers, { type: c.params.type, codec: c.params }], payload: c.json, kind: 'json' };
  return { layers, payload: b, kind };
}

export async function reapply(layers: Layer[], payload: Uint8Array): Promise<Uint8Array> {
  let b = payload;
  for (let k = layers.length - 1; k >= 0; k--) {
    const t = layers[k].type;
    const { cipher, codec } = layers[k];
    if (codec) { b = encodeCodec(codec, b); continue; }
    if (cipher) { b = await encryptWith(cipher, b); continue; }
    if (t === 'bom') { const o = new Uint8Array(b.length + 3); o.set([0xef, 0xbb, 0xbf]); o.set(b, 3); b = o; }
    else if (t === 'utf16le') b = encodeUtf16(b, true);
    else if (t === 'utf16be') b = encodeUtf16(b, false);
    else if (t === 'gzip') b = await gzip(b);
    else if (t === 'zlib') b = await deflate(b);
    else if (t === 'base64') b = encodeBase64(b);
  }
  return b;
}
