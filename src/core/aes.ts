// Rijndael block cipher: AES (FIPS-197, 16-byte block) and Rijndael with a 24 or 32-byte block
// (RijndaelManaged with BlockSize = 192 / 256, still used by older Unity/Mono games).
// Keys of 16, 24 or 32 bytes. Modes and padding live in block.ts; GCM uses WebCrypto.
import type { BlockCipher } from './block';

const SBOX = new Uint8Array(256);
const INV = new Uint8Array(256);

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
// MixColumns multipliers as tables: encryption (stream modes) and decryption are the hot loops of the key search
const M9 = new Uint8Array(256), M11 = new Uint8Array(256), M13 = new Uint8Array(256), M14 = new Uint8Array(256);
const X2 = new Uint8Array(256);
for (let i = 0; i < 256; i++) { M9[i] = mul(i, 9); M11[i] = mul(i, 11); M13[i] = mul(i, 13); M14[i] = mul(i, 14); X2[i] = xtime(i); }
const RCON: number[] = [];
for (let r = 1, k = 0; k < 30; k++, r = xtime(r)) RCON.push(r);

/** Rijndael with `nb` columns (4 = AES, 6 = 192-bit block, 8 = 256-bit block). */
export function rijndael(key: Uint8Array, nb: 4 | 6 | 8): BlockCipher {
  const nk = key.length / 4;
  if (![4, 6, 8].includes(nk)) throw new Error('Rijndael key must be 16, 24 or 32 bytes');
  const rounds = Math.max(nk, nb) + 6;
  const bs = 4 * nb;
  const w = new Uint8Array(bs * (rounds + 1));
  w.set(key);
  for (let i = nk; i < nb * (rounds + 1); i++) {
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
  // row r moves left by SHIFT[r] columns (column-major state: byte c*4 + r)
  const SHIFT = nb === 8 ? [0, 1, 3, 4] : [0, 1, 2, 3];
  // SubBytes and ShiftRows commute: both are done in one pass through these source indexes
  const FWD = new Uint8Array(bs), BWD = new Uint8Array(bs);
  for (let c = 0; c < nb; c++) for (let r = 0; r < 4; r++) {
    FWD[c * 4 + r] = ((c + SHIFT[r]) % nb) * 4 + r;
    BWD[c * 4 + r] = ((c - SHIFT[r] + nb) % nb) * 4 + r;
  }
  const tmp = new Uint8Array(bs);
  const addRound = (s: Uint8Array, r: number) => { for (let i = 0; i < bs; i++) s[i] ^= w[bs * r + i]; };
  return {
    size: bs,
    encrypt(s) {
      addRound(s, 0);
      for (let r = 1; r <= rounds; r++) {
        tmp.set(s);
        for (let i = 0; i < bs; i++) s[i] = SBOX[tmp[FWD[i]]];
        if (r !== rounds) {
          for (let c = 0; c < bs; c += 4) {
            const a0 = s[c], a1 = s[c + 1], a2 = s[c + 2], a3 = s[c + 3], x = a0 ^ a1 ^ a2 ^ a3;
            s[c] ^= x ^ X2[a0 ^ a1]; s[c + 1] ^= x ^ X2[a1 ^ a2]; s[c + 2] ^= x ^ X2[a2 ^ a3]; s[c + 3] ^= x ^ X2[a3 ^ a0];
          }
        }
        addRound(s, r);
      }
    },
    decrypt(s) {
      addRound(s, rounds);
      for (let r = rounds - 1; r >= 0; r--) {
        tmp.set(s);
        for (let i = 0; i < bs; i++) s[i] = INV[tmp[BWD[i]]];
        addRound(s, r);
        if (r !== 0) {
          for (let c = 0; c < bs; c += 4) {
            const a0 = s[c], a1 = s[c + 1], a2 = s[c + 2], a3 = s[c + 3];
            s[c] = M14[a0] ^ M11[a1] ^ M13[a2] ^ M9[a3];
            s[c + 1] = M9[a0] ^ M14[a1] ^ M11[a2] ^ M13[a3];
            s[c + 2] = M13[a0] ^ M9[a1] ^ M14[a2] ^ M11[a3];
            s[c + 3] = M11[a0] ^ M13[a1] ^ M9[a2] ^ M14[a3];
          }
        }
      }
    },
  };
}

/** AES with a 16, 24 or 32 byte key. */
export const aes = (key: Uint8Array) => rijndael(key, 4);
/** Rijndael with a 256-bit block (RijndaelManaged BlockSize = 256). */
export const rijndael256 = (key: Uint8Array) => rijndael(key, 8);
/** Rijndael with a 192-bit block (RijndaelManaged BlockSize = 192). */
export const rijndael192 = (key: Uint8Array) => rijndael(key, 6);
