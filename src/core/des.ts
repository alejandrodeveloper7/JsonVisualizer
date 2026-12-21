// DES and TripleDES (EDE) block ciphers, 8-byte block (FIPS 46-3).
// Used by C# TripleDESCryptoServiceProvider / DESCryptoServiceProvider saves. Table driven:
// the permutations and S-boxes are turned into lookup tables once, rounds use 32-bit words.
import type { BlockCipher } from './block';

// Standard tables, 1-based bit numbers with bit 1 = most significant.
const IP = [58, 50, 42, 34, 26, 18, 10, 2, 60, 52, 44, 36, 28, 20, 12, 4, 62, 54, 46, 38, 30, 22, 14, 6, 64, 56, 48, 40, 32, 24, 16, 8,
  57, 49, 41, 33, 25, 17, 9, 1, 59, 51, 43, 35, 27, 19, 11, 3, 61, 53, 45, 37, 29, 21, 13, 5, 63, 55, 47, 39, 31, 23, 15, 7];
const P = [16, 7, 20, 21, 29, 12, 28, 17, 1, 15, 23, 26, 5, 18, 31, 10, 2, 8, 24, 14, 32, 27, 3, 9, 19, 13, 30, 6, 22, 11, 4, 25];
const PC1 = [57, 49, 41, 33, 25, 17, 9, 1, 58, 50, 42, 34, 26, 18, 10, 2, 59, 51, 43, 35, 27, 19, 11, 3, 60, 52, 44, 36,
  63, 55, 47, 39, 31, 23, 15, 7, 62, 54, 46, 38, 30, 22, 14, 6, 61, 53, 45, 37, 29, 21, 13, 5, 28, 20, 12, 4];
const PC2 = [14, 17, 11, 24, 1, 5, 3, 28, 15, 6, 21, 10, 23, 19, 12, 4, 26, 8, 16, 7, 27, 20, 13, 2,
  41, 52, 31, 37, 47, 55, 30, 40, 51, 45, 33, 48, 44, 49, 39, 56, 34, 53, 46, 42, 50, 36, 29, 32];
const SHIFTS = [1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1];
const S = [
  [14, 4, 13, 1, 2, 15, 11, 8, 3, 10, 6, 12, 5, 9, 0, 7, 0, 15, 7, 4, 14, 2, 13, 1, 10, 6, 12, 11, 9, 5, 3, 8,
    4, 1, 14, 8, 13, 6, 2, 11, 15, 12, 9, 7, 3, 10, 5, 0, 15, 12, 8, 2, 4, 9, 1, 7, 5, 11, 3, 14, 10, 0, 6, 13],
  [15, 1, 8, 14, 6, 11, 3, 4, 9, 7, 2, 13, 12, 0, 5, 10, 3, 13, 4, 7, 15, 2, 8, 14, 12, 0, 1, 10, 6, 9, 11, 5,
    0, 14, 7, 11, 10, 4, 13, 1, 5, 8, 12, 6, 9, 3, 2, 15, 13, 8, 10, 1, 3, 15, 4, 2, 11, 6, 7, 12, 0, 5, 14, 9],
  [10, 0, 9, 14, 6, 3, 15, 5, 1, 13, 12, 7, 11, 4, 2, 8, 13, 7, 0, 9, 3, 4, 6, 10, 2, 8, 5, 14, 12, 11, 15, 1,
    13, 6, 4, 9, 8, 15, 3, 0, 11, 1, 2, 12, 5, 10, 14, 7, 1, 10, 13, 0, 6, 9, 8, 7, 4, 15, 14, 3, 11, 5, 2, 12],
  [7, 13, 14, 3, 0, 6, 9, 10, 1, 2, 8, 5, 11, 12, 4, 15, 13, 8, 11, 5, 6, 15, 0, 3, 4, 7, 2, 12, 1, 10, 14, 9,
    10, 6, 9, 0, 12, 11, 7, 13, 15, 1, 3, 14, 5, 2, 8, 4, 3, 15, 0, 6, 10, 1, 13, 8, 9, 4, 5, 11, 12, 7, 2, 14],
  [2, 12, 4, 1, 7, 10, 11, 6, 8, 5, 3, 15, 13, 0, 14, 9, 14, 11, 2, 12, 4, 7, 13, 1, 5, 0, 15, 10, 3, 9, 8, 6,
    4, 2, 1, 11, 10, 13, 7, 8, 15, 9, 12, 5, 6, 3, 0, 14, 11, 8, 12, 7, 1, 14, 2, 13, 6, 15, 0, 9, 10, 4, 5, 3],
  [12, 1, 10, 15, 9, 2, 6, 8, 0, 13, 3, 4, 14, 7, 5, 11, 10, 15, 4, 2, 7, 12, 9, 5, 6, 1, 13, 14, 0, 11, 3, 8,
    9, 14, 15, 5, 2, 8, 12, 3, 7, 0, 4, 10, 1, 13, 11, 6, 4, 3, 2, 12, 9, 5, 15, 10, 11, 14, 1, 7, 6, 0, 8, 13],
  [4, 11, 2, 14, 15, 0, 8, 13, 3, 12, 9, 7, 5, 10, 6, 1, 13, 0, 11, 7, 4, 9, 1, 10, 14, 3, 5, 12, 2, 15, 8, 6,
    1, 4, 11, 13, 12, 3, 7, 14, 10, 15, 6, 8, 0, 5, 9, 2, 6, 11, 13, 8, 1, 4, 10, 7, 9, 5, 0, 15, 14, 2, 3, 12],
  [13, 2, 8, 4, 6, 15, 11, 1, 10, 9, 3, 14, 5, 0, 12, 7, 1, 15, 13, 8, 10, 3, 7, 4, 12, 5, 6, 11, 0, 14, 9, 2,
    7, 11, 4, 1, 9, 12, 14, 2, 0, 6, 10, 13, 15, 3, 5, 8, 2, 1, 14, 7, 4, 10, 8, 13, 15, 12, 9, 0, 3, 5, 6, 11],
];

// SP[i][x]: S-box i applied to the 6-bit chunk x, then P, as a 32-bit word
const SP = S.map((box, i) => {
  const t = new Uint32Array(64);
  for (let x = 0; x < 64; x++) {
    const v = box[(((x & 0x20) >> 4) | (x & 1)) * 16 + ((x >> 1) & 0xf)]; // row: outer bits, column: middle 4
    const pre = v << (28 - 4 * i);      // S-box output in its place before P
    let out = 0;
    for (let j = 0; j < 32; j++) if (pre & (1 << (32 - P[j]))) out |= 1 << (31 - j);
    t[x] = out >>> 0;
  }
  return t;
});

// byte tables for a 64-bit permutation: TAB[pos * 256 + v] = [hi, lo] contribution of input byte pos with value v
function byteTables(perm: number[]): Uint32Array {
  const t = new Uint32Array(8 * 256 * 2);
  for (let pos = 0; pos < 8; pos++) for (let v = 0; v < 256; v++) {
    let hi = 0, lo = 0;
    for (let j = 0; j < 64; j++) {
      const src = perm[j] - 1;
      if ((src >> 3) !== pos || !(v & (0x80 >> (src & 7)))) continue;
      if (j < 32) hi |= 1 << (31 - j); else lo |= 1 << (63 - j);
    }
    t[(pos * 256 + v) * 2] = hi >>> 0; t[(pos * 256 + v) * 2 + 1] = lo >>> 0;
  }
  return t;
}
const FP = IP.map((_, k) => IP.indexOf(k + 1) + 1); // inverse of IP
const IP_T = byteTables(IP), FP_T = byteTables(FP);

function permute64(t: Uint32Array, b: Uint8Array): [number, number] {
  let hi = 0, lo = 0;
  for (let pos = 0; pos < 8; pos++) { const k = (pos * 256 + b[pos]) * 2; hi |= t[k]; lo |= t[k + 1]; }
  return [hi >>> 0, lo >>> 0];
}

/** 16 round keys, each as 8 six-bit chunks. */
function schedule(key: Uint8Array): Uint8Array[] {
  const bit = (n: number) => (key[(n - 1) >> 3] >> (7 - ((n - 1) & 7))) & 1;
  let c = PC1.slice(0, 28).map(bit), d = PC1.slice(28).map(bit);
  return SHIFTS.map(sh => {
    c = [...c.slice(sh), ...c.slice(0, sh)]; d = [...d.slice(sh), ...d.slice(0, sh)];
    const cd = [...c, ...d];
    const k = new Uint8Array(8);
    for (let j = 0; j < 48; j++) k[j / 6 | 0] |= cd[PC2[j] - 1] << (5 - (j % 6));
    return k;
  });
}

function f(r: number, k: Uint8Array): number {
  const ror1 = ((r >>> 1) | (r << 31)) >>> 0;
  let out = 0;
  for (let i = 0; i < 7; i++) out |= SP[i][((ror1 >>> (26 - 4 * i)) & 0x3f) ^ k[i]];
  out |= SP[7][(((r & 0x1f) << 1) | (r >>> 31)) ^ k[7]];
  return out >>> 0;
}

function crypt(keys: Uint8Array[], s: Uint8Array, decrypt: boolean) {
  let [l, r] = permute64(IP_T, s);
  for (let n = 0; n < 16; n++) {
    const t = (l ^ f(r, keys[decrypt ? 15 - n : n])) >>> 0;
    l = r; r = t;
  }
  // last round without swap: output is R16 L16
  const pre = new Uint8Array(8);
  const dv = new DataView(pre.buffer);
  dv.setUint32(0, r); dv.setUint32(4, l);
  const [hi, lo] = permute64(FP_T, pre);
  const o = new DataView(s.buffer, s.byteOffset, 8);
  o.setUint32(0, hi); o.setUint32(4, lo);
}

/**
 * TripleDES (EDE) with a 16 or 24 byte key; an 8 byte key is single DES (K1 = K2 = K3).
 * As in .NET, a 16 byte key means K3 = K1.
 */
export function tripleDes(key: Uint8Array): BlockCipher {
  if (![8, 16, 24].includes(key.length)) throw new Error('DES key must be 8, 16 or 24 bytes');
  const k1 = schedule(key.subarray(0, 8));
  if (key.length === 8) return { size: 8, encrypt: s => crypt(k1, s, false), decrypt: s => crypt(k1, s, true) };
  const k2 = schedule(key.subarray(8, 16));
  const k3 = key.length === 24 ? schedule(key.subarray(16, 24)) : k1;
  return {
    size: 8,
    encrypt(s) { crypt(k1, s, false); crypt(k2, s, true); crypt(k3, s, false); },
    decrypt(s) { crypt(k3, s, true); crypt(k2, s, false); crypt(k1, s, true); },
  };
}
