// Block cipher modes shared by AES, Rijndael-256 and (Triple)DES: ECB and CBC over whole
// blocks, PKCS#7 and zero padding. Pure and synchronous so unlock.ts can try many keys
// on the first blocks only.

export interface BlockCipher {
  /** Block size in bytes: 8 (DES), 16 (AES), 32 (Rijndael-256). */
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
