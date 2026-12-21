// Encryption layers: one concrete scheme (algorithm + mode, key, IV, padding, MAC) that decrypts
// and re-encrypts. Which scheme a file uses is found by unlock.ts; this module only applies one.
import { aes, rijndael256 } from './aes';
import { tripleDes } from './des';
import { BlockCipher, blocksDecrypt, blocksEncrypt, pkcs7Pad, pkcs7Unpad, padZeros, unpadZeros } from './block';

import type { CipherMode } from './types';
export type { CipherMode };

/** Where the IV (or GCM nonce) comes from. 'prefix': the first bytes of the file. */
export type IvSource = 'prefix' | 'given' | 'zero' | 'kdf' | 'key' | 'none';
export type Padding = 'pkcs7' | 'zeros';

/**
 * HMAC appended after the encrypted data (encrypt-then-MAC). `key` null: the MAC was found but
 * not its key, so the file can be read but not saved (the game would reject a wrong MAC).
 * `scope` 'all' covers IV + ciphertext as stored, 'body' only the ciphertext.
 */
export interface MacParams { hash: 'SHA-256' | 'SHA-1'; len: number; key: Uint8Array | null; scope: 'all' | 'body'; keyForm: string; }

export interface CipherParams {
  mode: CipherMode;
  key: Uint8Array;
  iv: Uint8Array | null;     // the IV used to decrypt; reused on save except for GCM (fresh nonce)
  ivSource: IvSource;
  padding: Padding;
  /** How the key was obtained from what the user typed, for display ("text", "SHA-256", "PBKDF2"…). */
  keyForm: string;
  mac?: MacParams;
}

const NONCE_LEN = 12, TAG_LEN = 16;

const buf = (u: Uint8Array) => u.slice().buffer as ArrayBuffer;

/** The block cipher of a block mode, or null for GCM / XOR. */
export function blockCipher(mode: CipherMode, key: Uint8Array): BlockCipher | null {
  if (mode.startsWith('aes-') && mode !== 'aes-gcm') return aes(key);
  if (mode.startsWith('tdes-')) return tripleDes(key);
  if (mode.startsWith('r256-')) return rijndael256(key);
  return null;
}
/** Block size of a mode (= IV length in CBC): 16 AES, 8 DES, 32 Rijndael-256; 0 for XOR. */
export const blockSize = (mode: CipherMode) => (mode.startsWith('tdes-') ? 8 : mode.startsWith('r256-') ? 32 : mode === 'xor' ? 0 : 16);
export const isCbc = (mode: CipherMode) => mode.endsWith('-cbc');
/** Key lengths each algorithm accepts, longest first. */
export const keyLengths = (mode: CipherMode) => (mode.startsWith('tdes-') ? [24, 16, 8] : [32, 24, 16]);

function xor(data: Uint8Array, key: Uint8Array): Uint8Array {
  const o = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) o[i] = data[i] ^ key[i % key.length];
  return o;
}

/** Ciphertext body and IV for a scheme: a 'prefix' IV is cut from the start of the data. */
export function splitIv(p: Pick<CipherParams, 'mode' | 'ivSource'>, data: Uint8Array, iv: Uint8Array | null): { body: Uint8Array; iv: Uint8Array | null } {
  if (p.ivSource === 'prefix') {
    const n = p.mode === 'aes-gcm' ? NONCE_LEN : blockSize(p.mode);
    return { body: data.subarray(n), iv: data.slice(0, n) };
  }
  return { body: data, iv };
}

export async function hmac(hash: MacParams['hash'], key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', buf(key.length ? key : new Uint8Array(1)), { name: 'HMAC', hash }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, buf(data)));
}

/** Decrypts with a known scheme. Returns null when the data does not fit it (length, padding, GCM tag). */
export async function decryptWith(p: CipherParams, data: Uint8Array): Promise<Uint8Array | null> {
  if (p.mac) data = data.subarray(0, data.length - p.mac.len); // checked by unlock.ts
  const { body, iv } = splitIv(p, data, p.iv);
  if (p.mode === 'xor') return xor(body, p.key);
  if (p.mode === 'aes-gcm') {
    if (!iv || body.length < TAG_LEN) return null;
    try {
      const k = await crypto.subtle.importKey('raw', buf(p.key), 'AES-GCM', false, ['decrypt']);
      return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf(iv) }, k, buf(body)));
    } catch { return null; }
  }
  const c = blockCipher(p.mode, p.key)!;
  if (!body.length || body.length % c.size || (isCbc(p.mode) && iv?.length !== c.size)) return null;
  const plain = blocksDecrypt(c, body, isCbc(p.mode) ? iv : null);
  return p.padding === 'pkcs7' ? pkcs7Unpad(plain, c.size) : unpadZeros(plain, c.size);
}

/** Encrypts for saving, in the same layout the file had (IV in front, MAC at the end when they were there). */
export async function encryptWith(p: CipherParams, plain: Uint8Array): Promise<Uint8Array> {
  if (p.mac && !p.mac.key) throw new Error('err_codec_mac');
  let iv = p.iv;
  let out: Uint8Array;
  if (p.mode === 'xor') out = xor(plain, p.key);
  else if (p.mode === 'aes-gcm') {
    // never reuse a GCM nonce: a fresh one when the file carries it, the given one otherwise
    if (p.ivSource === 'prefix') iv = crypto.getRandomValues(new Uint8Array(NONCE_LEN));
    const k = await crypto.subtle.importKey('raw', buf(p.key), 'AES-GCM', false, ['encrypt']);
    out = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: buf(iv!) }, k, buf(plain)));
  } else {
    const c = blockCipher(p.mode, p.key)!;
    const padded = p.padding === 'pkcs7' ? pkcs7Pad(plain, c.size) : padZeros(plain, c.size);
    out = blocksEncrypt(c, padded, isCbc(p.mode) ? iv : null);
  }
  if (p.ivSource === 'prefix' && p.mode !== 'xor') {
    const o = new Uint8Array(iv!.length + out.length);
    o.set(iv!); o.set(out, iv!.length);
    out = o;
  }
  if (!p.mac) return out;
  const ivLen = p.ivSource === 'prefix' ? iv!.length : 0;
  const tag = await hmac(p.mac.hash, p.mac.key!, p.mac.scope === 'all' ? out : out.subarray(ivLen));
  const o = new Uint8Array(out.length + tag.length);
  o.set(out); o.set(tag, out.length);
  return o;
}
