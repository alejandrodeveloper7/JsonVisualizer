// AES block cipher (FIPS-197) with ECB and CBC modes and PKCS#7 padding.
// Pure and synchronous: WebCrypto has no ECB and throws on bad padding, and the scheme
// search in crypto.ts needs to try many keys on the first blocks only. GCM uses WebCrypto.

const SBOX = new Uint8Array(256);
const INV = new Uint8Array(256);
const RCON = [0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1b, 0x36];

const xtime = (a: number) => ((a << 1) ^ (a & 0x80 ? 0x1b : 0)) & 0xff;
function mul(a: number, b: number): number {
  let r = 0;
  while (b) { if (b & 1) r ^= a; a = xtime(a); b >>= 1; }
  return r;
}

// S-box: multiplicative inverse in GF(2^8) (x^254), then the affine transform.
for (let x = 0; x < 256; x++) {
  let inv = 1, base = x, e = 254;
  while (e) { if (e & 1) inv = mul(inv, base); base = mul(base, base); e >>= 1; }
  if (x === 0) inv = 0;
  const rot = (v: number, n: number) => ((v << n) | (v >> (8 - n))) & 0xff;
  SBOX[x] = inv ^ rot(inv, 1) ^ rot(inv, 2) ^ rot(inv, 3) ^ rot(inv, 4) ^ 0x63;
}
for (let i = 0; i < 256; i++) INV[SBOX[i]] = i;

export interface AesKey { rounds: number; enc: Uint8Array; }

/** Expands a 16, 24 or 32 byte key. */
export function aesKey(key: Uint8Array): AesKey {
  const nk = key.length / 4;
  if (![4, 6, 8].includes(nk)) throw new Error('AES key must be 16, 24 or 32 bytes');
  const rounds = nk + 6;
  const w = new Uint8Array(16 * (rounds + 1));
  w.set(key);
  for (let i = nk; i < 4 * (rounds + 1); i++) {
    let t0 = w[4 * i - 4], t1 = w[4 * i - 3], t2 = w[4 * i - 2], t3 = w[4 * i - 1];
    if (i % nk === 0) {
      const tmp = t0;
      t0 = SBOX[t1] ^ RCON[i / nk - 1]; t1 = SBOX[t2]; t2 = SBOX[t3]; t3 = SBOX[tmp];
    } else if (nk > 6 && i % nk === 4) {
      t0 = SBOX[t0]; t1 = SBOX[t1]; t2 = SBOX[t2]; t3 = SBOX[t3];
    }
    const j = 4 * (i - nk);
    w[4 * i] = w[j] ^ t0; w[4 * i + 1] = w[j + 1] ^ t1; w[4 * i + 2] = w[j + 2] ^ t2; w[4 * i + 3] = w[j + 3] ^ t3;
  }
  return { rounds, enc: w };
}

function addRound(s: Uint8Array, w: Uint8Array, r: number) { for (let i = 0; i < 16; i++) s[i] ^= w[16 * r + i]; }

function encryptBlock(k: AesKey, s: Uint8Array) {
  addRound(s, k.enc, 0);
  for (let r = 1; r <= k.rounds; r++) {
    for (let i = 0; i < 16; i++) s[i] = SBOX[s[i]];
    // shift rows (column-major state)
    let t = s[1]; s[1] = s[5]; s[5] = s[9]; s[9] = s[13]; s[13] = t;
    t = s[2]; s[2] = s[10]; s[10] = t; t = s[6]; s[6] = s[14]; s[14] = t;
    t = s[15]; s[15] = s[11]; s[11] = s[7]; s[7] = s[3]; s[3] = t;
    if (r !== k.rounds) {
      for (let c = 0; c < 16; c += 4) {
        const a0 = s[c], a1 = s[c + 1], a2 = s[c + 2], a3 = s[c + 3], x = a0 ^ a1 ^ a2 ^ a3;
        s[c] ^= x ^ xtime(a0 ^ a1); s[c + 1] ^= x ^ xtime(a1 ^ a2); s[c + 2] ^= x ^ xtime(a2 ^ a3); s[c + 3] ^= x ^ xtime(a3 ^ a0);
      }
    }
    addRound(s, k.enc, r);
  }
}

function decryptBlock(k: AesKey, s: Uint8Array) {
  addRound(s, k.enc, k.rounds);
  for (let r = k.rounds - 1; r >= 0; r--) {
    let t = s[13]; s[13] = s[9]; s[9] = s[5]; s[5] = s[1]; s[1] = t;
    t = s[2]; s[2] = s[10]; s[10] = t; t = s[6]; s[6] = s[14]; s[14] = t;
    t = s[3]; s[3] = s[7]; s[7] = s[11]; s[11] = s[15]; s[15] = t;
    for (let i = 0; i < 16; i++) s[i] = INV[s[i]];
    addRound(s, k.enc, r);
    if (r !== 0) {
      for (let c = 0; c < 16; c += 4) {
        const a0 = s[c], a1 = s[c + 1], a2 = s[c + 2], a3 = s[c + 3];
        s[c] = mul(a0, 14) ^ mul(a1, 11) ^ mul(a2, 13) ^ mul(a3, 9);
        s[c + 1] = mul(a0, 9) ^ mul(a1, 14) ^ mul(a2, 11) ^ mul(a3, 13);
        s[c + 2] = mul(a0, 13) ^ mul(a1, 9) ^ mul(a2, 14) ^ mul(a3, 11);
        s[c + 3] = mul(a0, 11) ^ mul(a1, 13) ^ mul(a2, 9) ^ mul(a3, 14);
      }
    }
  }
}

export function pkcs7Pad(d: Uint8Array): Uint8Array {
  const n = 16 - (d.length % 16);
  const o = new Uint8Array(d.length + n);
  o.set(d); o.fill(n, d.length);
  return o;
}

/** Data without its PKCS#7 padding, or null when the padding is not valid. */
export function pkcs7Unpad(d: Uint8Array): Uint8Array | null {
  if (!d.length || d.length % 16) return null;
  const n = d[d.length - 1];
  if (n < 1 || n > 16) return null;
  for (let i = d.length - n; i < d.length; i++) if (d[i] !== n) return null;
  return d.subarray(0, d.length - n);
}

/** Raw ECB/CBC over whole blocks (no padding). `iv` null = ECB. */
export function aesDecryptBlocks(k: AesKey, data: Uint8Array, iv: Uint8Array | null): Uint8Array {
  const out = new Uint8Array(data.length - (data.length % 16));
  const s = new Uint8Array(16);
  let prev = iv;
  for (let o = 0; o < out.length; o += 16) {
    s.set(data.subarray(o, o + 16));
    decryptBlock(k, s);
    if (prev) for (let i = 0; i < 16; i++) s[i] ^= prev[i];
    out.set(s, o);
    if (iv) prev = data.subarray(o, o + 16);
  }
  return out;
}

export function aesEncryptBlocks(k: AesKey, data: Uint8Array, iv: Uint8Array | null): Uint8Array {
  const out = new Uint8Array(data.length);
  const s = new Uint8Array(16);
  let prev: Uint8Array | null = iv;
  for (let o = 0; o < data.length; o += 16) {
    s.set(data.subarray(o, o + 16));
    if (prev) for (let i = 0; i < 16; i++) s[i] ^= prev[i];
    encryptBlock(k, s);
    out.set(s, o);
    if (iv) prev = out.subarray(o, o + 16);
  }
  return out;
}
