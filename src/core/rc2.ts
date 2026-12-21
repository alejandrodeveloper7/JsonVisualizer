// RC2 block cipher (RFC 2268), 8-byte block: RC2CryptoServiceProvider in .NET.
// Keys of 5 to 16 bytes; the effective key length is the key length, as .NET uses by default.
import type { BlockCipher } from './block';

const PITABLE = Uint8Array.from((
  'd978f9c419ddb5ed28e9fd794aa0d89dc67e37832b76538e624c6488448bfba2179a59f587b34f1361456d8d09817d32bd8f40eb86b77b0bf09521225c6b4e82' +
  '54d66593ce60b21c7356c014a78cf1dc1275ca1f3bbee4d1423dd430a33cb6266fbf0eda4669075727f21d9bbc944303f811c7f690ef3ee706c3d52fc8661ed7' +
  '08e8eade8052eef784aa72ac354d6a2a961ad2715a1549744b9fd05e0418a4ecc2e0416e0f51cbcc2491af50a1f47039997c3a8523b8b47afc02365b25559731' +
  '2d5dfa98e38a92ae05df2910676cbac9d300e6cfe19ea82c6316013f58e289a90d38341bab33ffb0bb480c5fb9b1cd2ec5f3db47e5a59c770aa62068fe7fc1ad'
).match(/../g)!.map(h => parseInt(h, 16)));

export function rc2(key: Uint8Array): BlockCipher {
  const t = key.length;
  if (t < 1 || t > 128) throw new Error('RC2 key must be 1 to 128 bytes');
  const L = new Uint8Array(128);
  L.set(key);
  for (let i = t; i < 128; i++) L[i] = PITABLE[(L[i - 1] + L[i - t]) & 255];
  const bits = t * 8, t8 = (bits + 7) >> 3, tm = 0xff >> (8 * t8 - bits);
  L[128 - t8] = PITABLE[L[128 - t8] & tm];
  for (let i = 127 - t8; i >= 0; i--) L[i] = PITABLE[L[i + 1] ^ L[i + t8]];
  const K = new Uint16Array(64);
  for (let i = 0; i < 64; i++) K[i] = L[2 * i] | (L[2 * i + 1] << 8);
  const R = new Uint16Array(4), SH = [1, 2, 3, 5];
  const load = (s: Uint8Array) => { for (let i = 0; i < 4; i++) R[i] = s[2 * i] | (s[2 * i + 1] << 8); };
  const store = (s: Uint8Array) => { for (let i = 0; i < 4; i++) { s[2 * i] = R[i] & 0xff; s[2 * i + 1] = R[i] >> 8; } };
  return {
    size: 8,
    encrypt(s) {
      load(s);
      let j = 0;
      for (let r = 0; r < 16; r++) {
        for (let i = 0; i < 4; i++) {
          const v = (R[i] + K[j++] + (R[(i + 3) & 3] & R[(i + 2) & 3]) + (~R[(i + 3) & 3] & R[(i + 1) & 3])) & 0xffff;
          R[i] = (v << SH[i]) | (v >> (16 - SH[i]));
        }
        if (r === 4 || r === 10) for (let i = 0; i < 4; i++) R[i] += K[R[(i + 3) & 3] & 63]; // mashing rounds
      }
      store(s);
    },
    decrypt(s) {
      load(s);
      let j = 63;
      for (let r = 0; r < 16; r++) {
        for (let i = 3; i >= 0; i--) {
          const v = R[i];
          R[i] = ((v >> SH[i]) | (v << (16 - SH[i]))) - K[j--] - (R[(i + 3) & 3] & R[(i + 2) & 3]) - (~R[(i + 3) & 3] & R[(i + 1) & 3]);
        }
        if (r === 4 || r === 10) for (let i = 3; i >= 0; i--) R[i] -= K[R[(i + 3) & 3] & 63];
      }
      store(s);
    },
  };
}
