// Stream and word ciphers without a block mode: RC4 and XXTEA (the xxtea-dotnet / xxtea-nodejs
// format: the data length is stored in the last 32-bit word, the key is cut or zero-padded to 16 bytes).

/** RC4 keystream XOR: the same call encrypts and decrypts. */
export function rc4(key: Uint8Array, data: Uint8Array): Uint8Array {
  const S = new Uint8Array(256);
  for (let i = 0; i < 256; i++) S[i] = i;
  for (let i = 0, j = 0; i < 256; i++) { j = (j + S[i] + key[i % key.length]) & 255; const t = S[i]; S[i] = S[j]; S[j] = t; }
  const out = new Uint8Array(data.length);
  for (let n = 0, i = 0, j = 0; n < data.length; n++) {
    i = (i + 1) & 255; j = (j + S[i]) & 255;
    const t = S[i]; S[i] = S[j]; S[j] = t;
    out[n] = data[n] ^ S[(S[i] + S[j]) & 255];
  }
  return out;
}

const DELTA = 0x9e3779b9;

function words(b: Uint8Array, withLength: boolean): Uint32Array {
  const n = Math.ceil(b.length / 4);
  const v = new Uint32Array(withLength ? n + 1 : n);
  for (let i = 0; i < b.length; i++) v[i >> 2] |= b[i] << ((i & 3) * 8);
  if (withLength) v[n] = b.length;
  return v;
}
const xxKey = (key: Uint8Array) => { const k = new Uint8Array(16); k.set(key.subarray(0, 16)); return words(k, false); };
const mx = (sum: number, y: number, z: number, p: number, e: number, k: Uint32Array) =>
  ((((z >>> 5) ^ (y << 2)) + ((y >>> 3) ^ (z << 4))) ^ ((sum ^ y) + (k[(p & 3) ^ e] ^ z)));

const toBytes = (v: Uint32Array) => { const o = new Uint8Array(v.length * 4); for (let i = 0; i < o.length; i++) o[i] = v[i >> 2] >>> ((i & 3) * 8); return o; };

export function xxteaEncrypt(data: Uint8Array, key: Uint8Array): Uint8Array {
  if (!data.length) return data;
  const v = words(data, true), k = xxKey(key), n = v.length - 1;
  let z = v[n], y: number, sum = 0;
  for (let q = Math.floor(6 + 52 / (n + 1)); q > 0; q--) {
    sum = (sum + DELTA) >>> 0;
    const e = (sum >>> 2) & 3;
    let p = 0;
    for (; p < n; p++) { y = v[p + 1]; z = v[p] = (v[p] + mx(sum, y, z, p, e, k)) >>> 0; }
    y = v[0]; z = v[n] = (v[n] + mx(sum, y, z, p, e, k)) >>> 0;
  }
  return toBytes(v);
}

/** The original bytes, or null when the length word does not fit (wrong key or not XXTEA). */
export function xxteaDecrypt(data: Uint8Array, key: Uint8Array): Uint8Array | null {
  if (data.length < 8 || data.length % 4) return null;
  const v = new Uint32Array(data.length / 4);
  for (let i = 0; i < v.length; i++) v[i] = (data[4 * i] | (data[4 * i + 1] << 8) | (data[4 * i + 2] << 16) | (data[4 * i + 3] << 24)) >>> 0;
  const k = xxKey(key), n = v.length - 1;
  let y = v[0], z: number;
  let sum = (Math.floor(6 + 52 / (n + 1)) * DELTA) >>> 0;
  while (sum !== 0) {
    const e = (sum >>> 2) & 3;
    let p = n;
    for (; p > 0; p--) { z = v[p - 1]; y = v[p] = (v[p] - mx(sum, y, z, p, e, k)) >>> 0; }
    z = v[n]; y = v[0] = (v[0] - mx(sum, y, z, p, e, k)) >>> 0;
    sum = (sum - DELTA) >>> 0;
  }
  const len = v[n], max = n * 4;
  if (len < max - 3 || len > max) return null;
  return toBytes(v).subarray(0, len);
}
