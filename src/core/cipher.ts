// Encryption layers: one concrete scheme (mode, key, IV, padding) that decrypts and re-encrypts.
// Which scheme a file uses is found by unlock.ts; this module only applies one.
import { aesKey, aesDecryptBlocks, aesEncryptBlocks, pkcs7Pad, pkcs7Unpad } from './aes';

import type { CipherMode } from './types';
export type { CipherMode };

/** Where the IV (or GCM nonce) comes from. 'prefix': the first bytes of the file. */
export type IvSource = 'prefix' | 'given' | 'zero' | 'kdf' | 'key' | 'none';
export type Padding = 'pkcs7' | 'zeros';

export interface CipherParams {
  mode: CipherMode;
  key: Uint8Array;
  iv: Uint8Array | null;     // the IV used to decrypt; reused on save except for GCM (fresh nonce)
  ivSource: IvSource;
  padding: Padding;
  /** How the key was obtained from what the user typed, for display ("text", "SHA-256", "PBKDF2"…). */
  keyForm: string;
}

const IV_LEN = 16, NONCE_LEN = 12, TAG_LEN = 16;

const buf = (u: Uint8Array) => u.slice().buffer as ArrayBuffer;

function xor(data: Uint8Array, key: Uint8Array): Uint8Array {
  const o = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) o[i] = data[i] ^ key[i % key.length];
  return o;
}

/** Removes zero padding (PaddingMode.Zeros): trailing 0x00 bytes of the last block. */
function unpadZeros(d: Uint8Array): Uint8Array {
  let n = d.length;
  while (n > 0 && d[n - 1] === 0 && d.length - n < 16) n--;
  return d.subarray(0, n);
}
function padZeros(d: Uint8Array): Uint8Array {
  if (d.length % 16 === 0 && d.length) return d;
  const o = new Uint8Array(Math.ceil(d.length / 16) * 16 || 16);
  o.set(d);
  return o;
}

/** Ciphertext body and IV for a scheme: a 'prefix' IV is cut from the start of the data. */
export function splitIv(p: Pick<CipherParams, 'mode' | 'ivSource'>, data: Uint8Array, iv: Uint8Array | null): { body: Uint8Array; iv: Uint8Array | null } {
  if (p.ivSource === 'prefix') {
    const n = p.mode === 'aes-gcm' ? NONCE_LEN : IV_LEN;
    return { body: data.subarray(n), iv: data.slice(0, n) };
  }
  return { body: data, iv };
}

/** Decrypts with a known scheme. Returns null when the data does not fit it (length, padding, GCM tag). */
export async function decryptWith(p: CipherParams, data: Uint8Array): Promise<Uint8Array | null> {
  const { body, iv } = splitIv(p, data, p.iv);
  if (p.mode === 'xor') return xor(body, p.key);
  if (p.mode === 'aes-gcm') {
    if (!iv || body.length < TAG_LEN) return null;
    try {
      const k = await crypto.subtle.importKey('raw', buf(p.key), 'AES-GCM', false, ['decrypt']);
      return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf(iv) }, k, buf(body)));
    } catch { return null; }
  }
  if (!body.length || body.length % 16) return null;
  const plain = aesDecryptBlocks(aesKey(p.key), body, p.mode === 'aes-cbc' ? iv : null);
  return p.padding === 'pkcs7' ? pkcs7Unpad(plain) : unpadZeros(plain);
}

/** Encrypts for saving, in the same layout the file had (IV in front when it was there). */
export async function encryptWith(p: CipherParams, plain: Uint8Array): Promise<Uint8Array> {
  if (p.mode === 'xor') return xor(plain, p.key);
  let iv = p.iv;
  let out: Uint8Array;
  if (p.mode === 'aes-gcm') {
    // never reuse a GCM nonce: a fresh one when the file carries it, the given one otherwise
    if (p.ivSource === 'prefix') iv = crypto.getRandomValues(new Uint8Array(NONCE_LEN));
    const k = await crypto.subtle.importKey('raw', buf(p.key), 'AES-GCM', false, ['encrypt']);
    out = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: buf(iv!) }, k, buf(plain)));
  } else {
    const padded = p.padding === 'pkcs7' ? pkcs7Pad(plain) : padZeros(plain);
    out = aesEncryptBlocks(aesKey(p.key), padded, p.mode === 'aes-cbc' ? iv : null);
  }
  if (p.ivSource !== 'prefix') return out;
  const o = new Uint8Array(iv!.length + out.length);
  o.set(iv!); o.set(out, iv!.length);
  return o;
}
