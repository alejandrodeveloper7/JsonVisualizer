// Encryption layers: one concrete scheme (algorithm + mode, key, IV, padding, MAC) that decrypts
// and re-encrypts. Which scheme a file uses is found by unlock.ts; this module only applies one.
import { aes, rijndael192, rijndael256 } from './aes';
import { tripleDes } from './des';
import { rc2 } from './rc2';
import { blowfish } from './blowfish';
import { rc4, xxteaDecrypt, xxteaEncrypt } from './stream';
import { BlockCipher, BlockMode, Padding, isStreamMode, modeDecrypt, modeEncrypt, pad, padUnit, unpad } from './block';

import type { BlockAlgo, CipherMode } from './types';
export type { CipherMode, Padding };

/** Where the IV (or GCM nonce) comes from. 'prefix': the first bytes of the file. */
export type IvSource = 'prefix' | 'given' | 'zero' | 'kdf' | 'key' | 'none';

/**
 * HMAC appended after the encrypted data (encrypt-then-MAC). `key` null: the MAC was found but
 * not its key, so the file can be read but not saved (the game would reject a wrong MAC).
 * `scope` 'all' covers IV + ciphertext as stored, 'body' only the ciphertext.
 */
export interface MacParams { hash: 'SHA-256' | 'SHA-1'; len: number; key: Uint8Array | null; scope: 'all' | 'body'; keyForm: string; }

export interface CipherParams {
  mode: CipherMode;
  key: Uint8Array;
  iv: Uint8Array | null;     // the IV used to decrypt; reused on save in CBC, fresh for GCM and stream modes
  ivSource: IvSource;
  padding: Padding;
  /** How the key was obtained from what the user typed, for display ("text", "SHA-256", "PBKDF2"…). */
  keyForm: string;
  mac?: MacParams;
}

const NONCE_LEN = 12, TAG_LEN = 16;

const buf = (u: Uint8Array) => u.slice().buffer as ArrayBuffer;

const BLOCK_SIZE: Record<BlockAlgo, number> = { aes: 16, r192: 24, r256: 32, tdes: 8, rc2: 8, bf: 8 };
const MAKE: Record<BlockAlgo, (k: Uint8Array) => BlockCipher> = { aes, r192: rijndael192, r256: rijndael256, tdes: tripleDes, rc2, bf: blowfish };

/** 'aes-cbc' → { algo: 'aes', bm: 'cbc' }; bm is null for GCM and the ciphers without modes. */
export function splitMode(mode: CipherMode): { algo: string; bm: BlockMode | null } {
  const [algo, bm] = mode.split('-');
  return { algo, bm: bm && bm !== 'gcm' ? bm as BlockMode : null };
}

/** The block cipher of a block mode, or null for GCM, RC4, XXTEA and XOR. */
export function blockCipher(mode: CipherMode, key: Uint8Array): BlockCipher | null {
  const { algo, bm } = splitMode(mode);
  return bm ? MAKE[algo as BlockAlgo](key) : null;
}
/** Block size of an algorithm or mode (= IV length): 0 for the ciphers without blocks. */
export const blockSize = (m: string) => BLOCK_SIZE[m.split('-')[0] as BlockAlgo] ?? 0;
/** Length of the IV or nonce a mode reads from the start of the file. */
export const ivLength = (mode: CipherMode) => (mode === 'aes-gcm' ? NONCE_LEN : splitMode(mode).bm && splitMode(mode).bm !== 'ecb' ? blockSize(mode) : 0);

/** Key lengths an algorithm accepts. */
export function keyOk(algo: string, n: number): boolean {
  switch (algo) {
    case 'aes': case 'r192': case 'r256': return n === 16 || n === 24 || n === 32;
    case 'tdes': return n === 8 || n === 16 || n === 24;
    case 'rc2': return n >= 5 && n <= 16;
    case 'bf': return n >= 4 && n <= 56;
    case 'rc4': return n >= 1 && n <= 256;
    default: return n >= 1; // XXTEA cuts or pads to 16, XOR repeats the key
  }
}
/** The usual key lengths of an algorithm, longest first: what a hash is cut to or a KDF is asked for. */
export const usualKeyLengths = (algo: string) =>
  ({ tdes: [24, 16, 8], rc2: [16, 8, 5], bf: [56, 32, 16], rc4: [32, 16], xxtea: [16], xor: [16] } as Record<string, number[]>)[algo] ?? [32, 24, 16];

function xor(data: Uint8Array, key: Uint8Array): Uint8Array {
  const o = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) o[i] = data[i] ^ key[i % key.length];
  return o;
}

/** Ciphertext body and IV for a scheme: a 'prefix' IV is cut from the start of the data. */
export function splitIv(p: Pick<CipherParams, 'mode' | 'ivSource'>, data: Uint8Array, iv: Uint8Array | null): { body: Uint8Array; iv: Uint8Array | null } {
  if (p.ivSource === 'prefix') {
    const n = ivLength(p.mode);
    return { body: data.subarray(n), iv: data.slice(0, n) };
  }
  return { body: data, iv };
}

export async function hmac(hash: MacParams['hash'], key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', buf(key.length ? key : new Uint8Array(1)), { name: 'HMAC', hash }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, buf(data)));
}

/** Decrypts with a known scheme. Returns null when the data does not fit it (length, padding, GCM tag). */
export async function decryptWith(p: CipherParams, data: Uint8Array, c?: BlockCipher | null): Promise<Uint8Array | null> {
  if (p.mac) data = data.subarray(0, data.length - p.mac.len); // checked by unlock.ts
  const { body, iv } = splitIv(p, data, p.iv);
  if (p.mode === 'xor') return xor(body, p.key);
  if (p.mode === 'rc4') return rc4(p.key, body);
  if (p.mode === 'xxtea') return xxteaDecrypt(body, p.key);
  if (p.mode === 'aes-gcm') {
    if (!iv || body.length < TAG_LEN) return null;
    try {
      const k = await crypto.subtle.importKey('raw', buf(p.key), 'AES-GCM', false, ['decrypt']);
      return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf(iv) }, k, buf(body)));
    } catch { return null; }
  }
  c ??= blockCipher(p.mode, p.key)!;
  const bm = splitMode(p.mode).bm!;
  if (!body.length || (!isStreamMode(bm) && body.length % c.size) || (bm !== 'ecb' && iv?.length !== c.size)) return null;
  return unpad(modeDecrypt(c, bm, body, iv), p.padding, padUnit(bm, c.size));
}

/** Encrypts for saving, in the same layout the file had (IV in front, MAC at the end when they were there). */
export async function encryptWith(p: CipherParams, plain: Uint8Array): Promise<Uint8Array> {
  if (p.mac && !p.mac.key) throw new Error('err_codec_mac');
  let iv = p.iv;
  let out: Uint8Array;
  if (p.mode === 'xor') out = xor(plain, p.key);
  else if (p.mode === 'rc4') out = rc4(p.key, plain);
  else if (p.mode === 'xxtea') out = xxteaEncrypt(plain, p.key);
  else if (p.mode === 'aes-gcm') {
    // never reuse a GCM nonce: a fresh one when the file carries it, the given one otherwise
    if (p.ivSource === 'prefix') iv = crypto.getRandomValues(new Uint8Array(NONCE_LEN));
    const k = await crypto.subtle.importKey('raw', buf(p.key), 'AES-GCM', false, ['encrypt']);
    out = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: buf(iv!) }, k, buf(plain)));
  } else {
    const c = blockCipher(p.mode, p.key)!;
    const bm = splitMode(p.mode).bm!;
    // stream modes leak plaintext XORs if an IV is reused: a fresh one when the file carries it
    if (isStreamMode(bm) && p.ivSource === 'prefix') iv = crypto.getRandomValues(new Uint8Array(c.size));
    out = modeEncrypt(c, bm, pad(plain, p.padding, padUnit(bm, c.size)), iv);
  }
  if (p.ivSource === 'prefix' && iv) {
    const o = new Uint8Array(iv.length + out.length);
    o.set(iv); o.set(out, iv.length);
    out = o;
  }
  if (!p.mac) return out;
  const ivLen = p.ivSource === 'prefix' ? iv!.length : 0;
  const tag = await hmac(p.mac.hash, p.mac.key!, p.mac.scope === 'all' ? out : out.subarray(ivLen));
  const o = new Uint8Array(out.length + tag.length);
  o.set(out); o.set(tag, out.length);
  return o;
}
