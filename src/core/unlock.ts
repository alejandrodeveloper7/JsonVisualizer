// Finds how a save is encrypted, given only the key the user knows.
// Tries the schemes Unity tutorials and games use (AES-CBC/ECB/GCM with the IV in front, given,
// zero, derived or equal to the key; keys as text, hex, Base64, SHA-256 or PBKDF2; Easy Save 3; XOR) and keeps
// the first one whose output detect() recognises. Never runs anything from the file.
import { aesKey, aesDecryptBlocks } from './aes';
import { CipherMode, CipherParams, IvSource, Padding, decryptWith, splitIv } from './cipher';
import { detect, Detection, Layer } from './detect';
import { looksLikeBase64, decodeBase64 } from './base64';
import type { UnlockInput } from './types';

// UnlockInput (types.ts): salt = PBKDF2 / Rfc2898DeriveBytes salt, iv = fixed IV or GCM nonce
// (each as text, hex or Base64); without `iterations`, 1000 (the .NET default) and 10000 are tried.

export interface UnlockResult { params: CipherParams; inner: Detection; }

const enc = new TextEncoder();
const AES_LENS = [16, 24, 32];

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

interface KeyCand { keyForm: string; key: Uint8Array; kdfIv?: Uint8Array; }

async function sha256(b: Uint8Array) { return new Uint8Array(await crypto.subtle.digest('SHA-256', b.slice().buffer as ArrayBuffer)); }

async function pbkdf2(pass: Uint8Array, salt: Uint8Array, iterations: number, hash: 'SHA-1' | 'SHA-256', bytes: number) {
  const k = await crypto.subtle.importKey('raw', pass.slice().buffer as ArrayBuffer, 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: salt.slice().buffer as ArrayBuffer, iterations, hash }, k, bytes * 8));
}

async function aesKeys(inp: UnlockInput): Promise<KeyCand[]> {
  const out: KeyCand[] = [];
  for (const f of bytesForms(inp.key)) if (AES_LENS.includes(f.b.length)) out.push({ keyForm: f.form, key: f.b });
  out.push({ keyForm: 'sha256', key: await sha256(enc.encode(inp.key)) });
  if (inp.salt) {
    const iters = inp.iterations ? [inp.iterations] : [1000, 10000];
    for (const s of bytesForms(inp.salt)) for (const it of iters) for (const hash of ['SHA-1', 'SHA-256'] as const) {
      // Rfc2898DeriveBytes: Key = GetBytes(n), IV = GetBytes(16) right after it
      const d = await pbkdf2(enc.encode(inp.key), s.b, it, hash, 48);
      for (const n of [32, 16]) out.push({ keyForm: `pbkdf2-${hash.toLowerCase()}-${it}`, key: d.slice(0, n), kdfIv: d.slice(n, n + 16) });
    }
  }
  return out;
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
  for (; i < h.length; i++) { const c = h[i]; if (c < 0x09 || (c > 0x0d && c < 0x20) || c === 0x7f) return false; }
  return true;
}

const ACCEPT = new Set(['json', 'xml', 'bplist', 'binaryformatter', 'text']);

async function accept(p: CipherParams, data: Uint8Array): Promise<UnlockResult | null> {
  // keep the IV found in front of the data: saving reuses it (see cipher.ts)
  if (p.ivSource === 'prefix') p = { ...p, iv: splitIv(p, data, null).iv };
  const plain = await decryptWith(p, data);
  if (!plain || !plain.length) return null;
  const inner = await detect(plain);
  const ok = ACCEPT.has(inner.kind) || (inner.layers.length > 0 && !['encrypted', 'binary', 'empty'].includes(inner.kind));
  return ok ? { params: p, inner } : null;
}

/** Tries every scheme that fits the input; the first whose output is recognised wins (JSON first). */
export async function unlock(data: Uint8Array, inp: UnlockInput): Promise<UnlockResult | null> {
  const want = (m: CipherMode) => !inp.mode || inp.mode === 'auto' || inp.mode === m;
  const givenIvs = inp.iv ? bytesForms(inp.iv) : [];
  const found: UnlockResult[] = [];
  const tryOne = async (p: CipherParams) => {
    // block modes: decrypt two blocks first and skip schemes whose start is noise
    if (p.mode === 'aes-cbc' || p.mode === 'aes-ecb') {
      const { body, iv } = splitIv(p, data, p.iv);
      if (body.length < 16 || body.length % 16) return false;
      const head = aesDecryptBlocks(aesKey(p.key), body.subarray(0, 32), p.mode === 'aes-cbc' ? iv : null);
      if (!plausibleHead(head)) return false;
    }
    if (p.mode === 'xor' && !plausibleHead(splitIv(p, data, null).body.subarray(0, 32).map((c, i) => c ^ p.key[i % p.key.length]))) return false;
    const r = await accept(p, data);
    if (r) found.push(r);
    return !!r && r.inner.kind === 'json';
  };

  // Easy Save 3: AES-128-CBC, IV in front, key = Rfc2898DeriveBytes(password, IV as salt, 100 iterations)
  if (want('aes-cbc') && data.length >= 32 && data.length % 16 === 0) {
    const key = await pbkdf2(enc.encode(inp.key), data.subarray(0, 16), 100, 'SHA-1', 16);
    if (await tryOne({ mode: 'aes-cbc', key, iv: null, ivSource: 'prefix', padding: 'pkcs7', keyForm: 'es3' })) return found[found.length - 1];
  }
  for (const k of await aesKeys(inp)) {
    for (const padding of ['pkcs7', 'zeros'] as Padding[]) {
      if (want('aes-cbc')) {
        const ivs: [IvSource, Uint8Array | null][] = [['prefix', null]];
        for (const g of givenIvs) if (g.b.length === 16) ivs.push(['given', g.b]);
        if (k.kdfIv) ivs.push(['kdf', k.kdfIv]);
        if (k.key.length === 16) ivs.push(['key', k.key]);
        ivs.push(['zero', new Uint8Array(16)]);
        for (const [ivSource, iv] of ivs) if (await tryOne({ mode: 'aes-cbc', key: k.key, iv, ivSource, padding, keyForm: k.keyForm })) return found[found.length - 1];
      }
      if (want('aes-ecb') && await tryOne({ mode: 'aes-ecb', key: k.key, iv: null, ivSource: 'none', padding, keyForm: k.keyForm })) return found[found.length - 1];
    }
    if (want('aes-gcm')) {
      const nonces: [IvSource, Uint8Array | null][] = [['prefix', null]];
      for (const g of givenIvs) if (g.b.length === 12) nonces.push(['given', g.b]);
      for (const [ivSource, iv] of nonces) if (await tryOne({ mode: 'aes-gcm', key: k.key, iv, ivSource, padding: 'pkcs7', keyForm: k.keyForm })) return found[found.length - 1];
    }
  }
  if (want('xor')) {
    for (const f of bytesForms(inp.key)) {
      if (f.b.length && await tryOne({ mode: 'xor', key: f.b, iv: null, ivSource: 'none', padding: 'pkcs7', keyForm: f.form })) return found[found.length - 1];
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
