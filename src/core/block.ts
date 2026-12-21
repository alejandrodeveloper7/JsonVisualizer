// Block cipher modes shared by every block cipher (AES, Rijndael-192/256, (Triple)DES, RC2,
// Blowfish): ECB, CBC, CFB-8, CFB, OFB and CTR, and the .NET paddings. Pure and synchronous so
// unlock.ts can try many keys on the first blocks only.

export interface BlockCipher {
  /** Block size in bytes: 8 (DES, RC2, Blowfish), 16 (AES), 24 / 32 (Rijndael-192 / 256). */
  size: number;
  /** Encrypts / decrypts one block in place. */
  encrypt(s: Uint8Array): void;
  decrypt(s: Uint8Array): void;
}

/** Raw ECB/CBC decryption of whole blocks (no padding). `iv` null = ECB. */
export function blocksDecrypt(c: BlockCipher, data: Uint8Array, iv: Uint8Array | null): Uint8Array {
  const n = c.size;
  const out = new Uint8Array(data.length - (data.length % n));
  const s = new Uint8Array(n);
  let prev = iv;
  for (let o = 0; o < out.length; o += n) {
    s.set(data.subarray(o, o + n));
    c.decrypt(s);
    if (prev) for (let i = 0; i < n; i++) s[i] ^= prev[i];
    out.set(s, o);
    if (iv) prev = data.subarray(o, o + n);
  }
  return out;
}

/** Raw ECB/CBC encryption; `data` must be a whole number of blocks. */
export function blocksEncrypt(c: BlockCipher, data: Uint8Array, iv: Uint8Array | null): Uint8Array {
  const n = c.size;
  const out = new Uint8Array(data.length);
  const s = new Uint8Array(n);
  let prev: Uint8Array | null = iv;
  for (let o = 0; o < data.length; o += n) {
    s.set(data.subarray(o, o + n));
    if (prev) for (let i = 0; i < n; i++) s[i] ^= prev[i];
    c.encrypt(s);
    out.set(s, o);
    if (iv) prev = out.subarray(o, o + n);
  }
  return out;
}

export function pkcs7Pad(d: Uint8Array, bs = 16): Uint8Array {
  const n = bs - (d.length % bs);
  const o = new Uint8Array(d.length + n);
  o.set(d); o.fill(n, d.length);
  return o;
}

/** Data without its PKCS#7 padding, or null when the padding is not valid. */
export function pkcs7Unpad(d: Uint8Array, bs = 16): Uint8Array | null {
  if (!d.length || d.length % bs) return null;
  const n = d[d.length - 1];
  if (n < 1 || n > bs) return null;
  for (let i = d.length - n; i < d.length; i++) if (d[i] !== n) return null;
  return d.subarray(0, d.length - n);
}

/** Zero padding (PaddingMode.Zeros): pads only when the data is not a whole number of blocks. */
export function padZeros(d: Uint8Array, bs = 16): Uint8Array {
  if (d.length % bs === 0 && d.length) return d;
  const o = new Uint8Array(Math.ceil(d.length / bs) * bs || bs);
  o.set(d);
  return o;
}

/** Removes trailing 0x00 bytes of the last block. */
export function unpadZeros(d: Uint8Array, bs = 16): Uint8Array {
  let n = d.length;
  while (n > 0 && d[n - 1] === 0 && d.length - n < bs) n--;
  return d.subarray(0, n);
}

/** Block modes beyond ECB/CBC. CFB-8 and CFB (full block) as in .NET; OFB and CTR as in BouncyCastle (SIC: the whole IV block counts up). */
export type BlockMode = 'cbc' | 'ecb' | 'cfb8' | 'cfb' | 'ofb' | 'ctr';
/** Stream-like modes: any length, no padding needed (.NET still pads CFB to its segment size). */
export const isStreamMode = (m: BlockMode) => m === 'cfb8' || m === 'cfb' || m === 'ofb' || m === 'ctr';
/** Padding unit of a mode: the block, or the CFB segment (1 byte in CFB-8). */
export const padUnit = (m: BlockMode, bs: number) => (m === 'cfb8' ? 1 : bs);

function keystream(c: BlockCipher, data: Uint8Array, iv: Uint8Array, mode: BlockMode, enc: boolean): Uint8Array {
  const n = c.size, out = new Uint8Array(data.length);
  const reg = iv.slice(), ks = new Uint8Array(n);
  if (mode === 'cfb8') {
    for (let i = 0; i < data.length; i++) {
      ks.set(reg); c.encrypt(ks);
      out[i] = data[i] ^ ks[0];
      reg.copyWithin(0, 1); reg[n - 1] = enc ? out[i] : data[i];
    }
    return out;
  }
  for (let o = 0; o < data.length; o += n) {
    ks.set(reg); c.encrypt(ks);
    const m = Math.min(n, data.length - o);
    for (let i = 0; i < m; i++) out[o + i] = data[o + i] ^ ks[i];
    if (mode === 'cfb') reg.set((enc ? out : data).subarray(o, o + m));          // a short last segment is never fed back
    else if (mode === 'ofb') reg.set(ks);
    else for (let i = n - 1; i >= 0 && ++reg[i] === 256; i--) reg[i] = 0;        // ctr (Uint8Array wraps 256 to 0)
  }
  return out;
}

/** Decrypts with any block mode, without removing padding. `iv` is ignored in ECB. */
export function modeDecrypt(c: BlockCipher, mode: BlockMode, data: Uint8Array, iv: Uint8Array | null): Uint8Array {
  if (mode === 'ecb' || mode === 'cbc') return blocksDecrypt(c, data, mode === 'cbc' ? iv : null);
  return keystream(c, data, iv!, mode, false);
}
/** Encrypts already padded data with any block mode. */
export function modeEncrypt(c: BlockCipher, mode: BlockMode, data: Uint8Array, iv: Uint8Array | null): Uint8Array {
  if (mode === 'ecb' || mode === 'cbc') return blocksEncrypt(c, data, mode === 'cbc' ? iv : null);
  return keystream(c, data, iv!, mode, true);
}

/** PaddingMode of .NET plus 'none'. ANSI X.923: zeros then the count; ISO 10126: random bytes then the count. */
export type Padding = 'pkcs7' | 'zeros' | 'ansix923' | 'iso10126' | 'none';

export function pad(d: Uint8Array, p: Padding, unit: number): Uint8Array {
  if (p === 'none' || unit === 0) return d;
  if (p === 'pkcs7') return pkcs7Pad(d, unit);
  if (p === 'zeros') return padZeros(d, unit);
  const n = unit - (d.length % unit);
  const o = new Uint8Array(d.length + n);
  o.set(d);
  if (p === 'iso10126') crypto.getRandomValues(o.subarray(d.length, o.length - 1));
  o[o.length - 1] = n;
  return o;
}

/** Data without its padding, or null when it does not fit that padding. */
export function unpad(d: Uint8Array, p: Padding, unit: number): Uint8Array | null {
  if (p === 'none') return d;
  if (p === 'pkcs7') return pkcs7Unpad(d, unit);
  if (p === 'zeros') return unpadZeros(d, unit);
  if (!d.length || d.length % unit) return null;
  const n = d[d.length - 1];
  if (n < 1 || n > unit) return null;
  if (p === 'ansix923') for (let i = d.length - n; i < d.length - 1; i++) if (d[i]) return null;
  return d.subarray(0, d.length - n);
}

/** The paddings that fit decrypted data, most specific first (PKCS#7 is valid by chance 1 time in 256 otherwise). */
export function paddingsFor(d: Uint8Array, unit: number, stream: boolean): Padding[] {
  if (stream) return pkcs7Unpad(d, unit) ? ['pkcs7', 'none'] : ['none'];
  const out: Padding[] = [];
  for (const p of ['pkcs7', 'ansix923', 'iso10126'] as const) if (unpad(d, p, unit)) out.push(p);
  out.push('zeros');
  return out;
}

/**
 * Decrypts `len` bytes at `offset` of a ciphertext without decrypting what comes before (only OFB has
 * to run its keystream up to there). Lets the key search look past a long value in a decrypted prefix.
 */
export function modeDecryptAt(c: BlockCipher, mode: BlockMode, body: Uint8Array, iv: Uint8Array | null, offset: number, len: number): Uint8Array {
  const n = c.size;
  if (mode === 'cfb8') {
    const reg = offset >= n ? body.slice(offset - n, offset) : Uint8Array.from([...iv!.subarray(offset), ...body.subarray(0, offset)]);
    return keystream(c, body.subarray(offset, offset + len), reg, 'cfb8', false);
  }
  const a = offset - (offset % n), end = Math.min(body.length, offset + len);
  const blocks = mode === 'ctr' || mode === 'ofb' || mode === 'cfb' ? body.subarray(a, end) : body.subarray(a, end + ((n - ((end - a) % n)) % n));
  let reg: Uint8Array | null = iv;
  if (mode === 'cbc' || mode === 'cfb') reg = a ? body.slice(a - n, a) : iv;
  else if (mode === 'ctr') {
    reg = iv!.slice();
    for (let k = a / n, i = n - 1; k > 0 && i >= 0; i--) { const v = reg[i] + (k % 256); reg[i] = v & 255; k = Math.floor(k / 256) + (v >> 8); }
  } else if (mode === 'ofb') {
    reg = iv!.slice();
    for (let k = 0; k < a / n; k++) c.encrypt(reg);
  }
  const out = modeDecrypt(c, mode, blocks, reg);
  return out.subarray(offset - a, offset - a + len);
}
