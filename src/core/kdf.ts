// Hashes and key derivation for encrypted saves: digests (WebCrypto + the pure MD5), PBKDF2
// (Rfc2898DeriveBytes) and PasswordDeriveBytes (PBKDF1 with Microsoft's extension), in its
// .NET and Mono flavours: they agree on the key and differ on the IV asked for right after it.
import { md5 } from './md5';

export type Hash = 'MD5' | 'SHA-1' | 'SHA-256' | 'SHA-512';

const ab = (u: Uint8Array) => u.slice().buffer as ArrayBuffer;

export async function digest(hash: Hash, data: Uint8Array): Promise<Uint8Array> {
  return hash === 'MD5' ? md5(data) : new Uint8Array(await crypto.subtle.digest(hash, ab(data)));
}

export async function pbkdf2(pass: Uint8Array, salt: Uint8Array, iterations: number, hash: Exclude<Hash, 'MD5'>, bytes: number): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', ab(pass), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: ab(salt), iterations, hash }, k, bytes * 8));
}

/** `GetBytes(n)` for the key, then `GetBytes(bs)` for the IV. */
export type KeyIvDeriver = (n: number, bs: number) => { key: Uint8Array; iv: Uint8Array };

/**
 * PasswordDeriveBytes(password, salt, hash, iterations). Output block k is hash("k" + base),
 * with no prefix for block 0. Mono hands out that stream in order. .NET (Framework and Core)
 * has a known bug on the second call: when the first call left fewer bytes than asked, it copies
 * them from the wrong offset. Games built with either runtime exist, so both are offered.
 */
export async function passwordDeriveBytes(pass: Uint8Array, salt: Uint8Array | null, hash: 'SHA-1' | 'MD5', iterations: number): Promise<{ net: KeyIvDeriver; mono: KeyIvDeriver }> {
  const first = new Uint8Array(pass.length + (salt?.length ?? 0));
  first.set(pass); if (salt) first.set(salt, pass.length);
  let base = await digest(hash, first);
  for (let i = 1; i < iterations - 1; i++) base = await digest(hash, base);
  const h = base.length, blocks = 8;   // 8 blocks: enough for a 56-byte key and a 32-byte IV with MD5
  const stream = new Uint8Array(h * blocks);
  for (let k = 0; k < blocks; k++) {
    const pre = k ? new TextEncoder().encode(String(k)) : new Uint8Array(0);
    const m = new Uint8Array(pre.length + h); m.set(pre); m.set(base, pre.length);
    stream.set(await digest(hash, m), k * h);
  }
  const mono: KeyIvDeriver = (n, bs) => ({ key: stream.slice(0, n), iv: stream.slice(n, n + bs) });
  const net: KeyIvDeriver = (n, bs) => {
    const got = Math.ceil(n / h) * h, left = got - n;
    if (left >= bs) return { key: stream.slice(0, n), iv: stream.slice(n, n + bs) };
    const iv = new Uint8Array(bs);
    iv.set(stream.subarray(left, 2 * left));                 // the bug: offset `left` instead of `n`
    iv.set(stream.subarray(got, got + bs - left), left);     // then fresh blocks
    return { key: stream.slice(0, n), iv };
  };
  return { net, mono };
}
