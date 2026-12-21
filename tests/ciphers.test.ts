// Every cipher, mode, padding and key derivation beyond AES-CBC/ECB, checked against saves and
// vectors made by .NET 8 and BouncyCastle (tests/fixtures/cipher-vectors.cs.txt) and, for XXTEA,
// by the reference C code of Wheeler and Needham.
import { createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { eq, done } from './harness';
import { aes, rijndael192 } from '../src/core/aes';
import { rc2 } from '../src/core/rc2';
import { blowfish } from '../src/core/blowfish';
import { tripleDes } from '../src/core/des';
import { rc4, xxteaEncrypt, xxteaDecrypt } from '../src/core/stream';
import { blocksEncrypt, modeDecrypt, modeDecryptAt, modeEncrypt, pad, unpad, paddingsFor } from '../src/core/block';
import { passwordDeriveBytes } from '../src/core/kdf';
import { msgpackScan } from '../src/core/msgpack';
import { detect } from '../src/core/detect';
import { unlockDetection, unlock } from '../src/core/unlock';
import { Doc } from '../src/core/doc';

const V: Record<string, string> = JSON.parse(readFileSync('tests/fixtures/cipher-vectors.json', 'utf8'));
// the vectors were made from the LF file; a Windows checkout (core.autocrlf) has CRLF
const SAVE = Buffer.from(readFileSync('tests/fixtures/save.json', 'utf8').replace(/\r\n/g, '\n'));
const enc = new TextEncoder(), dec = new TextDecoder();
const u8 = (b: Buffer | Uint8Array) => new Uint8Array(b);
const hex = (h: string) => u8(Buffer.from(h, 'hex'));
const toHex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const seq = (n: number, m = 1, a = 0) => Uint8Array.from({ length: n }, (_, i) => (i * m + a) & 255);

async function open(bytes: Uint8Array, key: string, extra: object = {}) {
  const u = await unlockDetection(await detect(bytes), { key, ...extra });
  if (!u) return null;
  const d = new Doc(); d.load('s', bytes.length, u.det);
  return { d, u };
}

/** Sets the root "version" to 13 through the normal edit path and returns the saved bytes. */
async function editVersion(d: Doc) {
  const id = [...d.children(0)].find(c => d.keyOf(c) === 'version')!;
  d.apply({ op: 'setValue', id, text: '13' });
  return d.output();
}

/**
 * Opens a saved vector with its key, checks the scheme found, that the plaintext is save.json, and
 * that an edited save opens again with the same scheme (and, when given, with an independent decrypter).
 */
async function roundTrip(name: string, key: string, extra: object, want: Record<string, unknown>, verify?: (out: Uint8Array) => string) {
  const file = hex(V[name]);
  const r = await open(file, key, extra);
  const p = r?.u.params as unknown as Record<string, unknown> | undefined;
  eq(p && Object.fromEntries(Object.keys(want).map(k => [k, p[k]])), want, `${name}: found ${Object.values(want).join(' / ')}`);
  if (!r) return;
  eq(Buffer.from(r.u.det.payload).equals(SAVE), true, `${name}: plaintext is the original save`);
  const out = await editVersion(r.d);
  const again = await open(out, key, extra);
  eq(again && [again.u.params.mode, dec.decode(again.u.det.payload).includes('"version": 13')], [want.mode, true], `${name}: edited save opens again with the edit`);
  if (verify) eq(verify(out).includes('"version": 13'), true, `${name}: edited save decrypts with an independent implementation`);
}

const nodeDec = (alg: string, key: Uint8Array, ivLen: number, pad = true) => (out: Uint8Array) => {
  const d = createDecipheriv(alg, key, out.subarray(0, ivLen)); d.setAutoPadding(pad);
  return Buffer.concat([d.update(out.subarray(ivLen)), d.final()]).toString();
};

(async () => {
  // block ciphers against BouncyCastle (Rijndael-192, Blowfish) and .NET (RC2)
  for (const k of [16, 24, 32]) eq(toHex(blocksEncrypt(rijndael192(seq(k)), seq(24, 7, 3), null)), V[`r192_${k}`], `Rijndael-192, ${k}-byte key`);
  for (const k of [5, 8, 16]) eq(toHex(blocksEncrypt(rc2(seq(k, 3, 1)), seq(16, 7, 3), null)), V[`rc2_${k}`], `RC2, ${k}-byte key`);
  for (const k of [4, 16, 56]) eq(toHex(blocksEncrypt(blowfish(seq(k, 5, 2)), seq(16, 7, 3), null)), V[`bf_${k}`], `Blowfish, ${k}-byte key`);
  eq(toHex(blocksEncrypt(blowfish(new Uint8Array(8)), new Uint8Array(8), null)), '4ef997456198dd78', 'Blowfish: Schneier zero vector');
  for (const [name, c] of [['Rijndael-192', rijndael192(seq(32))], ['RC2', rc2(seq(7))], ['Blowfish', blowfish(seq(20))], ['TripleDES', tripleDes(seq(24))]] as const) {
    const d = u8(randomBytes(c.size * 9)), iv = u8(randomBytes(c.size));
    const ok = (['ecb', 'cbc', 'cfb8', 'cfb', 'ofb', 'ctr'] as const).every(m => Buffer.from(modeDecrypt(c, m, modeEncrypt(c, m, d, iv), iv)).equals(Buffer.from(d)));
    eq(ok, true, `${name}: every mode decrypts what it encrypts`);
  }
  // modes against Node (AES), and decrypting from the middle
  {
    const k = u8(randomBytes(16)), iv = u8(randomBytes(16)), d = u8(randomBytes(1000)), c = aes(k);
    for (const [m, alg] of [['cfb8', 'aes-128-cfb8'], ['cfb', 'aes-128-cfb'], ['ofb', 'aes-128-ofb'], ['ctr', 'aes-128-ctr']] as const) {
      const ct = modeEncrypt(c, m, d, iv);
      eq(nodeDec(alg, k, 16, false)(new Uint8Array([...iv, ...ct])) === Buffer.from(d).toString(), true, `AES-${m.toUpperCase()} matches Node`);
    }
    const ivMax = new Uint8Array(16).fill(255);
    let ok = true;
    for (const m of ['ecb', 'cbc', 'cfb8', 'cfb', 'ofb', 'ctr'] as const) for (const off of [0, 5, 16, 333, 990]) {
      for (const v of [iv, ivMax]) ok &&= Buffer.from(modeDecryptAt(c, m, d, v, off, 10)).equals(Buffer.from(modeDecrypt(c, m, d, v).subarray(off, off + 10)));
    }
    eq(ok, true, 'modeDecryptAt equals a full decryption at every offset (CTR carry included)');
  }
  // paddings: .NET ANSI X.923 / ISO 10126, and which ones a buffer fits
  {
    const d = enc.encode('hello');
    eq([...pad(d, 'ansix923', 8)], [...d, 0, 0, 3], 'ANSI X.923 padding');
    eq(unpad(pad(d, 'iso10126', 8), 'iso10126', 8) && dec.decode(unpad(pad(d, 'iso10126', 8), 'iso10126', 8)!), 'hello', 'ISO 10126 padding round trip');
    eq(unpad(new Uint8Array([1, 2, 3, 4, 5, 9, 0, 3]), 'ansix923', 8), null, 'ANSI X.923 refuses non-zero filler');
    eq(paddingsFor(pad(d, 'pkcs7', 8), 8, false), ['pkcs7', 'iso10126', 'zeros'], 'PKCS#7 data: PKCS#7 first, never ANSI X.923 (its filler is not zeros)');
    eq(paddingsFor(pad(d, 'pkcs7', 1), 1, true), ['pkcs7', 'none'], 'CFB-8 (.NET pads to 1 byte)');
  }
  // RC4 (BouncyCastle) and XXTEA (reference C code, with the xxtea-dotnet length word)
  eq(Buffer.from(rc4(u8(createHash('md5').update('rc4pass').digest()), hex(V.rc4_md5))).equals(SAVE), true, 'RC4 matches BouncyCastle');
  eq(toHex(xxteaEncrypt(enc.encode('{"hello":"xxtea world, longer text 123"}'), enc.encode('xxteaKey'))),
    '659cc421de56d73f2890b222fd58299fbcd1ee7bc020e174d357c9e5e9e9735f11a8099d532ce5ca25aa2ac6', 'XXTEA matches the reference');
  eq(toHex(xxteaEncrypt(enc.encode('ab'), enc.encode('k'))), 'bf7593357d49f350', 'XXTEA: short data and key');
  eq(xxteaDecrypt(xxteaEncrypt(SAVE, enc.encode('k1')), enc.encode('k2')), null, 'XXTEA: wrong key fails the length word');
  // PasswordDeriveBytes against .NET 8 (same as .NET Framework, IV bug included)
  for (const [h, it] of [['SHA-1', 100], ['MD5', 2], ['SHA-1', 2]] as const) {
    const r = (await passwordDeriveBytes(enc.encode('Pas5pr@se'), enc.encode('s@1tValue'), h, it)).net(32, 16);
    eq(toHex(r.key) + ':' + toHex(r.iv), V[`pdb_${h.replace('-', '')}_${it}`], `PasswordDeriveBytes ${h}, ${it} iterations: key + IV as .NET`);
  }
  {
    const d = await passwordDeriveBytes(enc.encode('Pas5pr@se'), null, 'SHA-1', 100);
    eq(toHex(d.net(24, 8).key) + ':' + toHex(d.net(24, 8).iv), V.pdb_nosalt, 'PasswordDeriveBytes without salt');
    eq([toHex(d.mono(32, 16).key) === toHex(d.net(32, 16).key), toHex(d.mono(32, 16).iv) === toHex(d.net(32, 16).iv)], [true, false], 'Mono: same key, IV without the .NET bug');
  }
  // MessagePack walk: a long bin is skipped and the walk resumes after it
  {
    // { a: 1, blob: <3000-byte bin16>, z: 'end' }
    const m = u8(Buffer.concat([hex('83a161' + '01' + 'a4626c6f62' + 'c50bb8'), randomBytes(3000), hex('a17a' + 'a3656e64')]));
    const st = { stack: [] as number[] };
    const r1 = msgpackScan(m.subarray(0, 256), m.length, st);
    eq(typeof r1, 'number', 'msgpackScan stops at a bin longer than the prefix');
    eq(msgpackScan(m.subarray(r1 as number), m.length - (r1 as number), st), true, 'and accepts what follows it');
    eq(msgpackScan(hex('9f30c5ffff'), 1000), false, 'a random bin16 longer than the file is refused');
  }

  // whole saves made by .NET 8 / BouncyCastle: found, opened, edited, saved, opened again
  const K = enc.encode('MySecretKey12345');
  await roundTrip('aes_cfb8', 'MySecretKey12345', {}, { mode: 'aes-cfb8', ivSource: 'prefix', padding: 'pkcs7' }, nodeDec('aes-128-cfb8', K, 16, false));
  await roundTrip('aes_cfb128', 'MySecretKey12345', {}, { mode: 'aes-cfb', ivSource: 'prefix', padding: 'pkcs7' }, nodeDec('aes-128-cfb', K, 16, false));
  await roundTrip('aes_ctr', 'MySecretKey12345', {}, { mode: 'aes-ctr', ivSource: 'prefix', padding: 'none' }, nodeDec('aes-128-ctr', K, 16, false));
  await roundTrip('aes_ofb', 'MySecretKey12345', {}, { mode: 'aes-ofb', ivSource: 'prefix', padding: 'none' }, nodeDec('aes-128-ofb', K, 16, false));
  await roundTrip('tdes_cfb8', 'ThisIsA24ByteKeyForTDES!', {}, { mode: 'tdes-cfb8', ivSource: 'prefix', keyForm: 'text' });
  await roundTrip('aes_x923', 'MySecretKey12345', {}, { mode: 'aes-cbc', padding: 'ansix923' }, nodeDec('aes-128-cbc', K, 16, false));
  await roundTrip('aes_iso10126', 'MySecretKey12345', {}, { mode: 'aes-cbc', padding: 'iso10126' }, nodeDec('aes-128-cbc', K, 16, false));
  await roundTrip('aes_utf16', 'clave123', {}, { mode: 'aes-cbc', keyForm: 'utf16', ivSource: 'zero' });
  await roundTrip('aes_pdb', 'Pas5pr@se', { salt: 's@1tValue' }, { mode: 'aes-cbc', keyForm: 'pdb-sha1-2-net', ivSource: 'kdf' });
  await roundTrip('rc2_pdb', 'Pas5pr@se', { salt: 's@1tValue' }, { mode: 'rc2-cbc', keyForm: 'pdb-sha1-100-net', ivSource: 'kdf' });
  await roundTrip('rc2_cbc', 'rc2key!!', {}, { mode: 'rc2-cbc', keyForm: 'text', ivSource: 'prefix' });
  await roundTrip('aes_pbkdf2_512', 'Pas5pr@se', { salt: 's@1tValue' }, { mode: 'aes-cbc', keyForm: 'pbkdf2-sha512-10000', ivSource: 'kdf' });
  await roundTrip('bf_cbc', 'blowfish-key', {}, { mode: 'bf-cbc', keyForm: 'text', ivSource: 'prefix' });
  await roundTrip('bf_ecb', 'blowfish-key', {}, { mode: 'bf-ecb', keyForm: 'text' });
  await roundTrip('r192_cbc', 'unityKey', {}, { mode: 'r192-cbc', keyForm: 'sha256', ivSource: 'prefix' });
  await roundTrip('rc4_md5', 'rc4pass', {}, { mode: 'rc4', keyForm: 'md5' });
  // XXTEA as xxtea-dotnet writes it, with a key longer than 16 bytes (cut)
  {
    const file = xxteaEncrypt(SAVE, enc.encode('a-very-long-xxtea-key'));
    const r = await open(file, 'a-very-long-xxtea-key');
    eq(r && [r.u.params.mode, r.u.params.keyForm, Buffer.from(r.u.det.payload).equals(SAVE)], ['xxtea', 'text', true], 'XXTEA save opens');
    const out = await editVersion(r!.d);
    eq(dec.decode(xxteaDecrypt(out, enc.encode('a-very-long-xxtea-key'))!).includes('"version": 13'), true, 'XXTEA: edited save re-encrypted');
  }
  // a cut hash: AES-128 with the first 16 bytes of SHA-256 (Java-style ports)
  {
    const k = createHash('sha256').update('cutKey').digest().subarray(0, 16), iv = randomBytes(16);
    const c = (await import('node:crypto')).createCipheriv('aes-128-cbc', k, iv);
    const file = u8(Buffer.concat([iv, c.update(SAVE), c.final()]));
    const r = await open(file, 'cutKey');
    eq(r && [r.u.params.keyForm, r.d.info().cipher?.keyForm], ['sha256:16', 'sha256:16'], 'SHA-256 cut to 16 bytes');
  }
  // the search can be narrowed by algorithm and mode; a wrong narrowing finds nothing
  {
    const file = hex(V.bf_cbc);
    const t = performance.now();
    eq((await unlock(file, { key: 'blowfish-key', algo: 'bf', mode: 'cbc' }))?.params.mode, 'bf-cbc', 'narrowed to Blowfish-CBC');
    eq(await unlock(file, { key: 'blowfish-key', algo: 'aes' }), null, 'narrowed to AES: not found');
    eq(performance.now() - t < 5000, true, 'narrowed searches are quick');
  }
  // a wrong key on a 300 KB file is refused in reasonable time across every scheme
  {
    const big = Buffer.from(JSON.stringify({ items: Array.from({ length: 6000 }, (_, i) => ({ id: i, name: 'item' + i })) }));
    const iv = randomBytes(16), c = (await import('node:crypto')).createCipheriv('aes-128-cfb8', K, iv);
    const file = u8(Buffer.concat([iv, c.update(big), c.final()]));
    const t = performance.now();
    eq(await unlock(file, { key: 'WrongKey12345678' }), null, 'wrong key: nothing found');
    const ms = performance.now() - t;
    eq(ms < 8000, true, `wrong key on ${(big.length / 1024) | 0} KB in ${ms | 0} ms`);
  }

  done();
})();
