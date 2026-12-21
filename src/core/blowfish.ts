// Blowfish block cipher (Schneier 1993), 8-byte block, keys of 4 to 56 bytes, as in BouncyCastle
// and the usual C# ports. Its initial P-array and S-boxes are the hex digits of pi: they are
// computed once with BigInt (Machin's formula) instead of shipping 4 KB of constants.
import type { BlockCipher } from './block';

let PI_WORDS: Uint32Array | null = null;

/** The first `n` 32-bit words of the fractional part of pi. */
function piWords(n: number): Uint32Array {
  const bits = BigInt(n * 32 + 64);
  const one = 1n << bits;
  const atanInv = (x: bigint) => {          // atan(1/x) * 2^bits
    let sum = 0n, term = one / x, k = 1n, sign = 1n;
    const x2 = x * x;
    while (term) { sum += sign * (term / k); term /= x2; k += 2n; sign = -sign; }
    return sum;
  };
  const pi = 16n * atanInv(5n) - 4n * atanInv(239n);
  let frac = (pi & (one - 1n)) >> 64n;      // drop the integer part (3) and the guard bits
  const out = new Uint32Array(n);
  for (let i = n - 1; i >= 0; i--) { out[i] = Number(frac & 0xffffffffn); frac >>= 32n; }
  return out;
}

export function blowfish(key: Uint8Array): BlockCipher {
  if (key.length < 1 || key.length > 56) throw new Error('Blowfish key must be 1 to 56 bytes');
  PI_WORDS ??= piWords(18 + 1024);
  const P = PI_WORDS.slice(0, 18), S = PI_WORDS.slice(18);
  const F = (x: number) => ((((S[x >>> 24] + S[256 | ((x >>> 16) & 0xff)]) ^ S[512 | ((x >>> 8) & 0xff)]) + S[768 | (x & 0xff)]) >>> 0);
  const lr = [0, 0];
  const enc = () => {
    let l = lr[0], r = lr[1];
    for (let i = 0; i < 16; i += 2) { l = (l ^ P[i]) >>> 0; r = (r ^ F(l) ^ P[i + 1]) >>> 0; l = (l ^ F(r)) >>> 0; }
    lr[0] = (r ^ P[17]) >>> 0; lr[1] = (l ^ P[16]) >>> 0;
  };
  const dec = () => {
    let l = lr[0], r = lr[1];
    for (let i = 17; i > 1; i -= 2) { l = (l ^ P[i]) >>> 0; r = (r ^ F(l) ^ P[i - 1]) >>> 0; l = (l ^ F(r)) >>> 0; }
    lr[0] = (r ^ P[0]) >>> 0; lr[1] = (l ^ P[1]) >>> 0;
  };
  for (let i = 0, k = 0; i < 18; i++) {
    let w = 0;
    for (let b = 0; b < 4; b++, k++) w = (w << 8) | key[k % key.length];
    P[i] ^= w;
  }
  lr[0] = lr[1] = 0;
  for (let i = 0; i < 18; i += 2) { enc(); P[i] = lr[0]; P[i + 1] = lr[1]; }
  for (let i = 0; i < 1024; i += 2) { enc(); S[i] = lr[0]; S[i + 1] = lr[1]; }
  const load = (s: Uint8Array) => { lr[0] = ((s[0] << 24) | (s[1] << 16) | (s[2] << 8) | s[3]) >>> 0; lr[1] = ((s[4] << 24) | (s[5] << 16) | (s[6] << 8) | s[7]) >>> 0; };
  const store = (s: Uint8Array) => { for (let i = 0; i < 4; i++) { s[i] = lr[0] >>> (24 - 8 * i); s[4 + i] = lr[1] >>> (24 - 8 * i); } };
  return { size: 8, encrypt(s) { load(s); enc(); store(s); }, decrypt(s) { load(s); dec(); store(s); } };
}
