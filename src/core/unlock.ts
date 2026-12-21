// Finds how a save is encrypted, given only the key the user knows.
// Tries the schemes Unity tutorials and games use (AES-CBC/ECB/GCM, TripleDES/DES and Rijndael-256
// CBC/ECB with the IV in front, given, zero, derived or equal to the key; keys as text, hex, Base64,
// SHA-256, MD5 or PBKDF2; Easy Save 3; XOR; an HMAC at the end) and keeps the first one whose output
// detect() recognises. Never runs anything from the file.
import { blocksDecrypt, pkcs7Unpad, unpadZeros } from './block';
import { md5 } from './md5';
import { msgpackPrefixOk } from './msgpack';
import { CipherMode, CipherParams, IvSource, MacParams, Padding, blockCipher, blockSize, decryptWith, hmac, isCbc, keyLengths, splitIv } from './cipher';
import { detect, Detection, Layer } from './detect';
import { looksLikeBase64, decodeBase64 } from './base64';
import type { UnlockInput } from './types';

// UnlockInput (types.ts): salt = PBKDF2 / Rfc2898DeriveBytes salt, iv = fixed IV or GCM nonce
// (each as text, hex or Base64); without `iterations`, 1000 (the .NET default) and 10000 are tried.

export interface UnlockResult { params: CipherParams; inner: Detection; }

const enc = new TextEncoder();

interface Bytes { form: string; b: Uint8Array; }

/** The ways a typed string can mean bytes: as text, as hex, as Base64. */
export function bytesForms(s: string): Bytes[] {
  const out: Bytes[] = [{ form: 'text', b: enc.encode(s) }];
  const t = s.replace(/\s+/g, '');
  if (t.length && t.length % 2 === 0 && /^(0x)?[0-9a-fA-F]+$/.test(t)) {
    const h = t.replace(/^0x/, '');
    out.push({ form: 'hex', b: Uint8Array.from(h.match(/../g)!.map(x => parseInt(x, 16))) });
  }
  if (t.length >= 4 && t.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(t)) {
    try { out.push({ form: 'base64', b: Uint8Array.from(atob(t), c => c.charCodeAt(0)) }); } catch { /* not Base64 */ }
  }
  return out;
}

/** A key candidate. `kdf`: PBKDF2 output stream (key = first n bytes, IV = the block that follows). */
interface KeyCand { keyForm: string; key: Uint8Array; kdf?: Uint8Array; }

async function sha256(b: Uint8Array) { return new Uint8Array(await crypto.subtle.digest('SHA-256', b.slice().buffer as ArrayBuffer)); }

async function pbkdf2(pass: Uint8Array, salt: Uint8Array, iterations: number, hash: 'SHA-1' | 'SHA-256', bytes: number) {
  const k = await crypto.subtle.importKey('raw', pass.slice().buffer as ArrayBuffer, 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: salt.slice().buffer as ArrayBuffer, iterations, hash }, k, bytes * 8));
}

/** Every key the typed text can stand for; each algorithm keeps those of a length it accepts. */
async function keyCands(inp: UnlockInput): Promise<KeyCand[]> {
  const out: KeyCand[] = bytesForms(inp.key).map(f => ({ keyForm: f.form, key: f.b }));
  out.push({ keyForm: 'sha256', key: await sha256(enc.encode(inp.key)) });
  out.push({ keyForm: 'md5', key: md5(enc.encode(inp.key)) });
  if (inp.salt) {
    const iters = inp.iterations ? [inp.iterations] : [1000, 10000];
    for (const s of bytesForms(inp.salt)) for (const it of iters) for (const hash of ['SHA-1', 'SHA-256'] as const) {
      // Rfc2898DeriveBytes: Key = GetBytes(n), IV = GetBytes(block size) right after it
      out.push({ keyForm: `pbkdf2-${hash.toLowerCase()}-${it}`, key: new Uint8Array(0), kdf: await pbkdf2(enc.encode(inp.key), s.b, it, hash, 64) });
    }
  }
  return out;
}

/** (key, IV derived with it) pairs a candidate gives for one mode. */
function keysFor(mode: CipherMode, k: KeyCand): { key: Uint8Array; kdfIv?: Uint8Array }[] {
  const lens = keyLengths(mode), bs = blockSize(mode);
  if (k.kdf) return lens.map(n => ({ key: k.kdf!.slice(0, n), kdfIv: k.kdf!.slice(n, n + bs) }));
  return lens.includes(k.key.length) ? [{ key: k.key }] : [];
}

/** Cheap look at the first decrypted bytes: could this be a known format at all? */
function plausibleHead(h: Uint8Array): boolean {
  if (h.length < 2) return h.length > 0;
  if (h[0] === 0x1f && h[1] === 0x8b) return true;                          // gzip
  if ((h[0] & 0x0f) === 8 && ((h[0] << 8) | h[1]) % 31 === 0) return true;  // zlib
  if (h[0] === 0x00 && h[1] === 0x01) return true;                          // BinaryFormatter
  if (h[0] === 0x62 && h[1] === 0x70) return true;                          // bplist00
  if ((h[0] >= 0x80 && h[0] <= 0x9f) || (h[0] >= 0xdc && h[0] <= 0xdf)) return true; // MessagePack map/array
  if ((h[0] >= 0xc7 && h[0] <= 0xc9) || (h[0] >= 0xd4 && h[0] <= 0xd8)) return true; // MessagePack ext (Lz4Block)
  let i = h[0] === 0xef && h[1] === 0xbb ? 3 : 0;
  for (; i < h.length; i++) {
    const c = h[i];
    if (c < 0x09 || (c > 0x0d && c < 0x20) || c === 0x7f) return false;
    if (c < 0x80) continue;
    // text: a byte over 0x7f must start a valid UTF-8 sequence (random bytes almost never do)
    const n = c >= 0xc2 && c <= 0xdf ? 1 : c >= 0xe0 && c <= 0xef ? 2 : c >= 0xf0 && c <= 0xf4 ? 3 : -1;
    if (n < 0) return false;
    for (let k = 1; k <= n && i + k < h.length; k++) if ((h[i + k] & 0xc0) !== 0x80) return false;
    i += n;
  }
  return true;
}

const streamUtf8 = () => new TextDecoder('utf-8', { fatal: true });

/** Second look, on the first 2 KB: MessagePack must parse (running out of bytes is fine), text must be UTF-8. */
function plausiblePrefix(h: Uint8Array): boolean {
  if (h.length < 2) return true;
  const c = h[0];
  if ((c === 0x1f && h[1] === 0x8b) || (c === 0x00 && h[1] === 0x01) || (c === 0x62 && h[1] === 0x70)) return true;
  if ((c & 0x0f) === 8 && ((c << 8) | h[1]) % 31 === 0) return true;
  if (c >= 0x80 && !(c === 0xef && h[1] === 0xbb)) {
    return msgpackPrefixOk(h);
  }
  try { streamUtf8().decode(h, { stream: true }); return true; } catch { return false; }
}

const ACCEPT = new Set(['json', 'xml', 'bplist', 'binaryformatter', 'text']);

const strictUtf8 = new TextDecoder('utf-8', { fatal: true });

async function accept(p: CipherParams, data: Uint8Array): Promise<UnlockResult | null> {
  // keep the IV found in front of the data: saving reuses it (see cipher.ts)
  if (p.ivSource === 'prefix') p = { ...p, iv: splitIv(p, data, null).iv };
  const plain = await decryptWith(p, data);
  if (!plain || !plain.length) return null;
  const inner = await detect(plain);
  // "text" alone is weak evidence (a wrong key often gives bytes without control codes): it must be real UTF-8
  if (inner.kind === 'text' && !inner.layers.length) { try { strictUtf8.decode(plain); } catch { return null; } }
  const ok = ACCEPT.has(inner.kind) || (inner.layers.length > 0 && !['encrypted', 'binary', 'empty'].includes(inner.kind));
  return ok ? { params: p, inner } : null;
}

/** Tries every scheme that fits the input; the first whose output is recognised wins (JSON first). */
export async function unlock(data: Uint8Array, inp: UnlockInput): Promise<UnlockResult | null> {
  const cands = await keyCands(inp);
  const plainHit = await search(data, inp, cands);
  if (plainHit?.inner.kind === 'json') return plainHit;
  // encrypt-then-MAC: an HMAC-SHA256 (32 bytes) or HMAC-SHA1 (20 bytes) after the data
  for (const [len, hash] of [[32, 'SHA-256'], [20, 'SHA-1']] as const) {
    if (data.length <= len + 8) continue;
    const r = await search(data.subarray(0, data.length - len), inp, cands);
    if (!r) continue;
    const mac = await findMac(data, len, hash, r.params, inp, cands);
    // without a verified MAC, cutting bytes off the end must at least give JSON
    if (!mac.key && r.inner.kind !== 'json') continue;
    r.params = { ...r.params, mac };
    return r;
  }
  return plainHit;
}

/** Which key and range the MAC was made with; key null when none of the candidates matches. */
async function findMac(data: Uint8Array, len: number, hash: MacParams['hash'], p: CipherParams, inp: UnlockInput, cands: KeyCand[]): Promise<MacParams> {
  const tag = data.subarray(data.length - len), body = data.subarray(0, data.length - len);
  const ivLen = p.ivSource === 'prefix' ? (p.mode === 'aes-gcm' ? 12 : blockSize(p.mode)) : 0;
  const keys: [string, Uint8Array][] = [['cipher', p.key], ...cands.filter(k => k.key.length).map(k => [k.keyForm, k.key] as [string, Uint8Array])];
  if (inp.salt) keys.push(...bytesForms(inp.salt).map(f => ['salt-' + f.form, f.b] as [string, Uint8Array]));
  for (const [keyForm, key] of keys) for (const scope of ['all', 'body'] as const) {
    const t = await hmac(hash, key, scope === 'all' ? body : body.subarray(ivLen));
    if (t.every((x, i) => x === tag[i])) return { hash, len, key, scope, keyForm };
  }
  return { hash, len, key: null, scope: 'all', keyForm: '' };
}

async function search(data: Uint8Array, inp: UnlockInput, cands: KeyCand[]): Promise<UnlockResult | null> {
  const want = (m: CipherMode) => !inp.mode || inp.mode === 'auto' || inp.mode === m;
  const givenIvs = inp.iv ? bytesForms(inp.iv) : [];
  const found: UnlockResult[] = [];
  const tryOne = async (p: CipherParams) => {
    // block modes: decrypt two blocks first and skip schemes whose start is noise
    const c = blockCipher(p.mode, p.key);
    if (c) {
      const { body, iv } = splitIv(p, data, p.iv);
      if (body.length < c.size || body.length % c.size || (isCbc(p.mode) && !iv)) return false;
      if (!plausibleHead(blocksDecrypt(c, body.subarray(0, Math.max(32, c.size)), isCbc(p.mode) ? iv : null))) return false;
      // a few in a hundred wrong keys pass 32 bytes (a MessagePack-looking first byte): look at 2 KB before decrypting it all
      const pre = Math.min(body.length, 2048) - (Math.min(body.length, 2048) % c.size);
      let head = blocksDecrypt(c, body.subarray(0, pre), isCbc(p.mode) ? iv : null);
      // a short file fits whole in the prefix: drop its padding, or it reads as bytes after the document
      if (pre === body.length) head = (p.padding === 'pkcs7' ? pkcs7Unpad(head, c.size) : unpadZeros(head, c.size)) ?? head;
      if (!plausiblePrefix(head)) return false;
      // PKCS#7: the last block alone tells whether the padding is valid (wrong keys fail 255 times in 256)
      if (p.padding === 'pkcs7') {
        const n = c.size, last = body.subarray(body.length - n);
        const prev = !isCbc(p.mode) ? null : body.length > n ? body.subarray(body.length - 2 * n, body.length - n) : iv;
        if (!pkcs7Unpad(blocksDecrypt(c, last, prev), n)) return false;
      }
    }
    if (p.mode === 'xor' && !plausibleHead(splitIv(p, data, null).body.subarray(0, 32).map((c, i) => c ^ p.key[i % p.key.length]))) return false;
    const r = await accept(p, data);
    if (r) found.push(r);
    return !!r && r.inner.kind === 'json';
  };
  const hit = () => found[found.length - 1];

  // Easy Save 3: AES-128-CBC, IV in front, key = Rfc2898DeriveBytes(password, IV as salt, 100 iterations)
  if (want('aes-cbc') && data.length >= 32 && data.length % 16 === 0) {
    const key = await pbkdf2(enc.encode(inp.key), data.subarray(0, 16), 100, 'SHA-1', 16);
    if (await tryOne({ mode: 'aes-cbc', key, iv: null, ivSource: 'prefix', padding: 'pkcs7', keyForm: 'es3' })) return hit();
  }
  for (const [cbc, ecb] of [['aes-cbc', 'aes-ecb'], ['tdes-cbc', 'tdes-ecb'], ['r256-cbc', 'r256-ecb']] as const) {
    const bs = blockSize(cbc);
    for (const k of cands) for (const { key, kdfIv } of keysFor(cbc, k)) {
      for (const padding of ['pkcs7', 'zeros'] as Padding[]) {
        if (want(cbc)) {
          const ivs: [IvSource, Uint8Array | null][] = [['prefix', null]];
          for (const g of givenIvs) if (g.b.length === bs) ivs.push(['given', g.b]);
          if (kdfIv) ivs.push(['kdf', kdfIv]);
          if (key.length >= bs) ivs.push(['key', key.slice(0, bs)]);
          ivs.push(['zero', new Uint8Array(bs)]);
          for (const [ivSource, iv] of ivs) if (await tryOne({ mode: cbc, key, iv, ivSource, padding, keyForm: k.keyForm })) return hit();
        }
        if (want(ecb) && await tryOne({ mode: ecb, key, iv: null, ivSource: 'none', padding, keyForm: k.keyForm })) return hit();
      }
    }
  }
  if (want('aes-gcm')) {
    for (const k of cands) for (const { key } of keysFor('aes-gcm', k)) {
      const nonces: [IvSource, Uint8Array | null][] = [['prefix', null]];
      for (const g of givenIvs) if (g.b.length === 12) nonces.push(['given', g.b]);
      for (const [ivSource, iv] of nonces) if (await tryOne({ mode: 'aes-gcm', key, iv, ivSource, padding: 'pkcs7', keyForm: k.keyForm })) return hit();
    }
  }
  if (want('xor')) {
    for (const f of bytesForms(inp.key)) {
      if (f.b.length && await tryOne({ mode: 'xor', key: f.b, iv: null, ivSource: 'none', padding: 'pkcs7', keyForm: f.form })) return hit();
    }
  }
  return found[0] ?? null;
}

/** The detection of an encrypted file, unlocked: outer layers + the cipher layer + what was inside. */
export async function unlockDetection(det: Detection, inp: UnlockInput): Promise<{ det: Detection; params: CipherParams } | null> {
  let outer: Layer[] = det.layers;
  let r = await unlock(det.payload, inp);
  // small encrypted files are not random enough for detect() to peel their Base64: try it here
  if (!r && looksLikeBase64(det.payload)) {
    const raw = decodeBase64(det.payload);
    if (raw && raw.length) { r = await unlock(raw, inp); outer = [...det.layers, { type: 'base64' }]; }
  }
  if (!r) return null;
  return {
    params: r.params,
    det: { layers: [...outer, { type: r.params.mode, cipher: r.params }, ...r.inner.layers], payload: r.inner.payload, kind: r.inner.kind },
  };
}
