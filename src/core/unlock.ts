// Finds how a save is encrypted, given only the key the user knows.
// Tries the schemes Unity tutorials and games use: AES, Rijndael-192/256, TripleDES/DES, RC2 and
// Blowfish in CBC, ECB, CFB-8, CFB, OFB and CTR (IV in front, given, zero, derived or equal to the
// key; PKCS#7, zeros, ANSI X.923 or ISO 10126 padding), AES-GCM, RC4, XXTEA and XOR; keys as text
// (UTF-8 or UTF-16), hex, Base64, a hash (MD5, SHA-1, SHA-256, SHA-512, whole or cut), PBKDF2 or
// PasswordDeriveBytes; Easy Save 3; an HMAC at the end. Keeps the first one whose output detect()
// recognises. Never runs anything from the file.
import { BlockCipher, BlockMode, isStreamMode, modeDecrypt, modeDecryptAt, padUnit, paddingsFor, unpad } from './block';
import { digest, pbkdf2, passwordDeriveBytes, KeyIvDeriver } from './kdf';
import { msgpackPrefixOk, msgpackScan, MsgpackScanState } from './msgpack';
import { CipherMode, CipherParams, IvSource, MacParams, blockCipher, blockSize, decryptWith, hmac, ivLength, keyOk, splitIv, splitMode, usualKeyLengths } from './cipher';
import { detect, Detection, Layer } from './detect';
import { looksLikeBase64, decodeBase64 } from './base64';
import type { BlockAlgo, UnlockInput } from './types';

// UnlockInput (types.ts): salt = PBKDF2 / Rfc2898DeriveBytes / PasswordDeriveBytes salt or HMAC key,
// iv = fixed IV or GCM nonce (each as text, hex or Base64); without `iterations`, the defaults
// (PBKDF2: 1000, 10000 and 100; PasswordDeriveBytes: 100 and 2) are tried.

export interface UnlockResult { params: CipherParams; inner: Detection; }

const enc = new TextEncoder();
const utf16 = (s: string) => { const b = new Uint8Array(s.length * 2); for (let i = 0; i < s.length; i++) { b[2 * i] = s.charCodeAt(i) & 0xff; b[2 * i + 1] = s.charCodeAt(i) >> 8; } return b; };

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

/**
 * A key candidate: raw bytes (used only at a length the algorithm accepts), a hash (also cut to the
 * usual lengths) or a KDF that gives the key and, right after it, an IV.
 */
interface KeyCand { keyForm: string; key?: Uint8Array; hashed?: boolean; derive?: KeyIvDeriver; }

/** Every key the typed text can stand for. */
async function keyCands(inp: UnlockInput): Promise<KeyCand[]> {
  const text = enc.encode(inp.key), wide = utf16(inp.key);
  const out: KeyCand[] = bytesForms(inp.key).map(f => ({ keyForm: f.form, key: f.b }));
  out.push({ keyForm: 'utf16', key: wide });
  for (const [form, h, b] of [['sha256', 'SHA-256', text], ['md5', 'MD5', text], ['sha1', 'SHA-1', text], ['sha512', 'SHA-512', text], ['sha256_utf16', 'SHA-256', wide], ['md5_utf16', 'MD5', wide]] as const) {
    out.push({ keyForm: form, key: await digest(h, b), hashed: true });
  }
  const salts = inp.salt ? bytesForms(inp.salt) : [];
  for (const s of salts) for (const it of inp.iterations ? [inp.iterations] : [1000, 10000, 100]) for (const hash of ['SHA-1', 'SHA-256', 'SHA-512'] as const) {
    // Rfc2898DeriveBytes: Key = GetBytes(n), IV = GetBytes(block size) right after it
    const kdf = await pbkdf2(text, s.b, it, hash, 96);
    out.push({ keyForm: `pbkdf2-${hash.replace('-', '').toLowerCase()}-${it}`, derive: (n, bs) => ({ key: kdf.slice(0, n), iv: kdf.slice(n, n + bs) }) });
  }
  // PasswordDeriveBytes: with the salt given, or none (a salt of null is allowed and seen in tutorials)
  for (const s of [...salts.map(x => x.b), null]) for (const it of inp.iterations ? [inp.iterations] : [100, 2]) for (const hash of ['SHA-1', 'MD5'] as const) {
    const d = await passwordDeriveBytes(text, s, hash, it);
    const name = `pdb-${hash.replace('-', '').toLowerCase()}-${it}`;
    out.push({ keyForm: name + '-net', derive: d.net }, { keyForm: name + '-mono', derive: d.mono });
  }
  return out;
}

/** (key, IV derived with it) pairs a candidate gives for one algorithm. Cut hashes are marked `form:n`. */
function keysFor(algo: string, k: KeyCand): { key: Uint8Array; kdfIv?: Uint8Array; keyForm: string }[] {
  const bs = blockSize(algo);
  if (k.derive) return usualKeyLengths(algo).filter(n => keyOk(algo, n)).map(n => { const d = k.derive!(n, bs); return { key: d.key, kdfIv: bs ? d.iv : undefined, keyForm: k.keyForm }; });
  const key = k.key!, out: { key: Uint8Array; keyForm: string }[] = [];
  if (keyOk(algo, key.length) && !(algo === 'xxtea' && key.length > 16 && k.hashed)) out.push({ key, keyForm: k.keyForm });
  if (k.hashed) for (const n of usualKeyLengths(algo)) if (n < key.length && keyOk(algo, n)) out.push({ key: key.slice(0, n), keyForm: `${k.keyForm}:${n}` });
  return out;
}

/** Cheap look at the first decrypted bytes: could this be a known format at all? */
function plausibleHead(h: Uint8Array, total = Infinity): boolean {
  if (h.length < 2) return h.length > 0;
  if (h[0] === 0x1f && h[1] === 0x8b) return true;                          // gzip
  if (h[0] === 0x78 && ((h[0] << 8) | h[1]) % 31 === 0) return true;        // zlib (every library writes 0x78: 32 KB window)
  if (h[0] === 0x00 && h[1] === 0x01) return true;                          // BinaryFormatter
  if (h[0] === 0x62 && h[1] === 0x70) return true;                          // bplist00
  // MessagePack map/array or ext (Lz4Block): its first headers must already make sense
  if ((h[0] >= 0x80 && h[0] <= 0x9f) || (h[0] >= 0xdc && h[0] <= 0xdf) || (h[0] >= 0xc7 && h[0] <= 0xc9) || (h[0] >= 0xd4 && h[0] <= 0xd8)) return msgpackPrefixOk(h, total);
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

/**
 * Second look, on the first 2 KB: MessagePack must parse (running out of bytes is fine), text must be
 * UTF-8. A number: MessagePack whose walk stopped at a long value, to resume at that offset with `st`.
 */
function plausiblePrefix(h: Uint8Array, total: number, st: MsgpackScanState): boolean | number {
  if (h.length < 2) return true;
  const c = h[0];
  if ((c === 0x1f && h[1] === 0x8b) || (c === 0x00 && h[1] === 0x01) || (c === 0x62 && h[1] === 0x70)) return true;
  if (c === 0x78 && ((c << 8) | h[1]) % 31 === 0) return true;
  if (c >= 0x80 && !(c === 0xef && h[1] === 0xbb)) {
    return msgpackScan(h, total, st);
  }
  try { streamUtf8().decode(h, { stream: true }); return true; } catch { return false; }
}

const ACCEPT = new Set(['json', 'xml', 'bplist', 'binaryformatter', 'text']);

const strictUtf8 = new TextDecoder('utf-8', { fatal: true });

async function accept(p: CipherParams, data: Uint8Array, c?: BlockCipher | null): Promise<UnlockResult | null> {
  // keep the IV found in front of the data: saving reuses it (see cipher.ts)
  if (p.ivSource === 'prefix') p = { ...p, iv: splitIv(p, data, null).iv };
  const raw = await decryptWith({ ...p, padding: 'none' }, data, c);
  if (!raw || !raw.length) return null;
  const bm = splitMode(p.mode).bm;
  // block modes: the padding is read from the data (PKCS#7, ANSI X.923, ISO 10126 or zeros)
  const pads = bm && c ? paddingsFor(raw, padUnit(bm, c.size), isStreamMode(bm)) : ['none' as const];
  let first: UnlockResult | null = null;
  for (const padding of pads) {
    const plain = bm && c ? unpad(raw, padding, padUnit(bm, c.size)) : raw;
    if (!plain || !plain.length) continue;
    const inner = await detect(plain);
    const ok = ACCEPT.has(inner.kind) || (inner.layers.length > 0 && !['encrypted', 'binary', 'empty'].includes(inner.kind));
    if (!ok || !convincing(inner, plain)) continue;
    const r = { params: { ...p, padding }, inner };
    // ISO 10126 fits any last byte up to the block size: keep the padding after which the document ends cleanly
    if (pads.length === 1 || endsClean(inner)) return r;
    first ??= r;
  }
  return first;
}

/**
 * Is a decrypted result clear enough to believe? Thousands of schemes are tried on every file, so a
 * short or loose result appears by chance (E-016): text must be real UTF-8 and not tiny, JSON must be
 * an object or array that ends where the data ends, and MessagePack must be mostly structure.
 */
function convincing(inner: Detection, plain: Uint8Array): boolean {
  if (plain.length < 16) return false;
  if (!inner.layers.length && (inner.kind === 'text' || inner.kind === 'json' || inner.kind === 'xml')) {
    try { strictUtf8.decode(plain); } catch { return false; }
    if (inner.kind === 'text') return plain.length >= 24;
    let i = 0;
    while (i < plain.length && (plain[i] <= 0x20 || plain[i] === 0xef || plain[i] === 0xbb || plain[i] === 0xbf)) i++;
    if (inner.kind === 'json' && plain[i] !== 0x7b && plain[i] !== 0x5b) return false;
    return endsClean(inner);
  }
  // MessagePack that is mostly bin values is what random bytes look like when they happen to parse: a bin8 or
  // bin16 whose length lands on the end of the file. Under 64 KB, plain MessagePack must be mostly structure
  // (beyond that a bin32 would be needed, 1 chance in 2^32), and a short one needs a string key. LZ4 inside
  // was checked by decompressing it.
  const last = inner.layers[inner.layers.length - 1];
  if (last?.codec?.type === 'msgpack' && !last.codec.lz4 && inner.layers.length === 1 && plain.length < 0x10100) {
    const st: MsgpackScanState = { stack: [] };
    if (msgpackScan(plain, plain.length, st) === false || (st.blob ?? 0) * 2 > plain.length) return false;
    if (plain.length < 64 && !st.strKeys) return false;
  }
  return true;
}

/** Does the payload end like a whole document (`}` or `]` for JSON, `>` for XML)? */
function endsClean(d: Detection): boolean {
  if (d.kind !== 'json' && d.kind !== 'xml') return true;
  let i = d.payload.length - 1;
  while (i >= 0 && (d.payload[i] <= 0x20)) i--;
  const c = d.payload[i];
  return d.kind === 'xml' ? c === 0x3e : c === 0x7d || c === 0x5d;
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
  const ivLen = p.ivSource === 'prefix' ? ivLength(p.mode) : 0;
  const keys: [string, Uint8Array][] = [['cipher', p.key], ...cands.filter(k => k.key).map(k => [k.keyForm, k.key!] as [string, Uint8Array])];
  if (inp.salt) keys.push(...bytesForms(inp.salt).map(f => ['salt-' + f.form, f.b] as [string, Uint8Array]));
  for (const [keyForm, key] of keys) for (const scope of ['all', 'body'] as const) {
    const t = await hmac(hash, key, scope === 'all' ? body : body.subarray(ivLen));
    if (t.every((x, i) => x === tag[i])) return { hash, len, key, scope, keyForm };
  }
  return { hash, len, key: null, scope: 'all', keyForm: '' };
}

/** Block ciphers in the order they are tried: the common ones first. */
const BLOCK_ALGOS: BlockAlgo[] = ['aes', 'tdes', 'r256', 'r192', 'rc2', 'bf'];
const BLOCK_MODES: BlockMode[] = ['cbc', 'ecb', 'cfb8', 'cfb', 'ctr', 'ofb'];

async function search(data: Uint8Array, inp: UnlockInput, cands: KeyCand[]): Promise<UnlockResult | null> {
  const wantAlgo = (a: string) => !inp.algo || inp.algo === 'auto' || inp.algo === a;
  const wantMode = (m: string) => !inp.mode || inp.mode === 'auto' || inp.mode === m;
  const givenIvs = inp.iv ? bytesForms(inp.iv) : [];
  const found: UnlockResult[] = [];
  const tryOne = async (p: CipherParams, c: BlockCipher | null) => {
    if (c) {
      // block modes: decrypt the first bytes and skip schemes whose start is noise
      const bm = splitMode(p.mode).bm!, stream = isStreamMode(bm), unit = padUnit(bm, c.size);
      const { body, iv } = splitIv(p, data, p.iv);
      if (!body.length || (!stream && body.length % c.size) || (bm !== 'ecb' && !iv)) return false;
      const first = stream ? Math.min(body.length, 32) : Math.max(32, c.size);
      if (!plausibleHead(modeDecrypt(c, bm, body.subarray(0, first), iv), body.length)) return false;
      // a few wrong keys in a thousand pass 32 bytes (MessagePack-looking headers): look at 256 bytes, then 2 KB, before decrypting it all
      // a short file fits whole: drop its padding, or it reads as bytes after the document
      const tail = (d: Uint8Array) => unpad(d, paddingsFor(d, unit, stream)[0], unit) ?? d;
      let st: MsgpackScanState = { stack: [] }, res: boolean | number = true;
      for (const want of [256, 2048]) {
        const pre = stream ? Math.min(body.length, want) : Math.min(body.length, want) - (Math.min(body.length, want) % c.size);
        let head = modeDecrypt(c, bm, body.subarray(0, pre), iv);
        if (pre === body.length) head = tail(head);
        st = { stack: [] };
        res = plausiblePrefix(head, body.length, st);
        if (res === false) return false;
        if (pre === body.length) break;
      }
      // MessagePack stopped at a long bin or ext: decrypt just what follows it and keep walking
      for (let off = 0, k = 0; typeof res === 'number' && k < 16; k++) {
        off += res;
        if (off >= body.length) break;
        const n = Math.min(256, body.length - off);
        let seg = modeDecryptAt(c, bm, body, iv, off, n);
        if (off + n === body.length) seg = tail(seg);
        res = msgpackScan(seg, body.length - off, st);
        if (res === false) return false;
      }
      // ECB/CBC: the last byte of the last block is a padding count (1..block size) or a zero (zero padding)
      if (!stream) {
        const n = c.size, last = body.subarray(body.length - n);
        const prev = bm === 'ecb' ? null : body.length > n ? body.subarray(body.length - 2 * n, body.length - n) : iv;
        if (modeDecrypt(c, bm, last, prev)[n - 1] > n) return false;
      }
    } else if (p.mode === 'xor' || p.mode === 'rc4') {
      const d = await decryptWith(p, data.subarray(0, 32));
      if (!d || !plausibleHead(d)) return false;
    }
    const r = await accept(p, data, c);
    if (r) found.push(r);
    return !!r && r.inner.kind === 'json';
  };
  const hit = () => found[found.length - 1];

  // Easy Save 3: AES-128-CBC, IV in front, key = Rfc2898DeriveBytes(password, IV as salt, 100 iterations)
  if (wantAlgo('aes') && wantMode('cbc') && data.length >= 32 && data.length % 16 === 0) {
    const key = await pbkdf2(enc.encode(inp.key), data.subarray(0, 16), 100, 'SHA-1', 16);
    const p: CipherParams = { mode: 'aes-cbc', key, iv: null, ivSource: 'prefix', padding: 'pkcs7', keyForm: 'es3' };
    if (await tryOne(p, blockCipher(p.mode, key))) return hit();
  }
  for (const algo of BLOCK_ALGOS) {
    if (!wantAlgo(algo)) continue;
    const bs = blockSize(algo);
    for (const k of cands) for (const { key, kdfIv, keyForm } of keysFor(algo, k)) {
      // the .NET and Mono PasswordDeriveBytes keys are the same: ECB once is enough
      const ecbToo = !keyForm.endsWith('-mono');
      const c = blockCipher(`${algo}-ecb` as CipherMode, key);
      // IV in front last: with the wrong IV only the first block is garbage, so taking the first block of a
      // file whose IV is elsewhere as "the IV" decrypts the rest and loses the start of the document
      const ivs: [IvSource, Uint8Array | null][] = [];
      for (const g of givenIvs) if (g.b.length === bs) ivs.push(['given', g.b]);
      if (kdfIv) ivs.push(['kdf', kdfIv]);
      if (key.length >= bs) ivs.push(['key', key.slice(0, bs)]);
      ivs.push(['zero', new Uint8Array(bs)], ['prefix', null]);
      for (const bm of BLOCK_MODES) {
        if (!wantMode(bm)) continue;
        const mode = `${algo}-${bm}` as CipherMode;
        if (bm === 'ecb') { if (ecbToo && await tryOne({ mode, key, iv: null, ivSource: 'none', padding: 'pkcs7', keyForm }, c)) return hit(); continue; }
        for (const [ivSource, iv] of ivs) if (await tryOne({ mode, key, iv, ivSource, padding: 'pkcs7', keyForm }, c)) return hit();
      }
    }
  }
  if (wantAlgo('aes') && wantMode('gcm')) {
    for (const k of cands) for (const { key, keyForm } of keysFor('aes', k)) {
      const nonces: [IvSource, Uint8Array | null][] = [['prefix', null]];
      for (const g of givenIvs) if (g.b.length === 12) nonces.push(['given', g.b]);
      for (const [ivSource, iv] of nonces) if (await tryOne({ mode: 'aes-gcm', key, iv, ivSource, padding: 'none', keyForm }, null)) return hit();
    }
  }
  // ciphers without modes; XOR only with the key as typed
  for (const mode of ['rc4', 'xxtea', 'xor'] as const) {
    if (!wantAlgo(mode) || (inp.mode && inp.mode !== 'auto')) continue;
    for (const k of cands) {
      if (mode === 'xor' && (k.hashed || k.derive || k.keyForm === 'utf16')) continue;
      for (const { key, keyForm } of keysFor(mode, k)) if (await tryOne({ mode, key, iv: null, ivSource: 'none', padding: 'none', keyForm }, null)) return hit();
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
