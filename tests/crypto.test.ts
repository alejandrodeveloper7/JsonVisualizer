// Encrypted saves made the way Unity/C# code makes them (Node's crypto plays the C# side).
import { createCipheriv, createDecipheriv, createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { eq, done } from './harness';
import { aes, rijndael256 } from '../src/core/aes';
import { tripleDes } from '../src/core/des';
import { md5 } from '../src/core/md5';
import { blocksEncrypt, blocksDecrypt, pkcs7Pad, pkcs7Unpad } from '../src/core/block';
import { detect } from '../src/core/detect';
import { unlockDetection, bytesForms } from '../src/core/unlock';
import { Doc } from '../src/core/doc';
import { readFileSync } from 'node:fs';

const enc = new TextEncoder(), dec = new TextDecoder();
const SAVE = '{\n  "version": 3,\n  "player": { "name": "Aria", "gold": 120 }\n}\n';
const u8 = (b: Buffer | Uint8Array) => new Uint8Array(b);
const hex = (h: string) => u8(Buffer.from(h, 'hex'));

function cbc(key: Buffer, iv: Buffer, data: Buffer, pad = true) {
  const c = createCipheriv(`aes-${key.length * 8}-cbc`, key, iv); c.setAutoPadding(pad);
  return Buffer.concat([c.update(data), c.final()]);
}
function decCbc(key: Buffer | Uint8Array, iv: Buffer | Uint8Array, data: Buffer | Uint8Array) {
  const d = createDecipheriv(`aes-${key.length * 8}-cbc`, key, iv);
  return Buffer.concat([d.update(data), d.final()]).toString();
}

async function open(bytes: Uint8Array, key: string, extra: object = {}) {
  const det = await detect(bytes);
  const u = await unlockDetection(det, { key, ...extra });
  if (!u) return null;
  const d = new Doc(); d.load('s', bytes.length, u.det);
  return { d, u, det };
}

/** Changes player.gold to 999 through the normal edit path and returns the saved bytes. */
async function editGold(d: Doc) {
  const player = d.children(0)[1];
  d.apply({ op: 'setValue', id: d.children(player)[1], text: '999' });
  return d.output();
}

(async () => {
  // AES primitives: FIPS-197 vectors and padding
  const pt = hex('00112233445566778899aabbccddeeff');
  eq(Buffer.from(blocksEncrypt(aes(hex('000102030405060708090a0b0c0d0e0f')), pt, null)).toString('hex'), '69c4e0d86a7b0430d8cdb78070b4c55a', 'AES-128 FIPS-197');
  eq(Buffer.from(blocksEncrypt(aes(hex('000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f')), pt, null)).toString('hex'), '8ea2b7ca516745bfeafc49904b496089', 'AES-256 FIPS-197');
  {
    const k = randomBytes(24), iv = randomBytes(16), d = randomBytes(1000);
    eq(Buffer.from(blocksEncrypt(aes(u8(k)), pkcs7Pad(u8(d)), u8(iv))).equals(cbc(k, iv, d)), true, 'AES-192-CBC matches Node');
    eq(Buffer.from(pkcs7Unpad(blocksDecrypt(aes(u8(k)), u8(cbc(k, iv, d)), u8(iv)))!).equals(d), true, 'CBC decrypt + unpad');
  }
  // TripleDES / DES against Node and the FIPS 46 example; Rijndael-256 against BouncyCastle; MD5 against Node
  for (const [alg, n] of [['des-ede3-ecb', 24], ['des-ede-ecb', 16]] as const) {
    const k = randomBytes(n), d = randomBytes(64);
    const c = createCipheriv(alg, k, null); c.setAutoPadding(false);
    eq(Buffer.from(blocksEncrypt(tripleDes(u8(k)), u8(d), null)).equals(Buffer.concat([c.update(d), c.final()])), true, `TripleDES ${n}-byte key matches Node`);
  }
  eq(Buffer.from(blocksEncrypt(tripleDes(hex('133457799bbcdff1')), hex('0123456789abcdef'), null)).toString('hex'), '85e813540f0ab405', 'DES known vector');
  {
    const k = Uint8Array.from({ length: 32 }, (_, i) => i), p32 = Uint8Array.from({ length: 32 }, (_, i) => (i * 7 + 3) & 255);
    const c = blocksEncrypt(rijndael256(k), p32, null);
    eq([Buffer.from(c).toString('hex'), Buffer.from(blocksDecrypt(rijndael256(k), c, null)).equals(Buffer.from(p32))],
      ['96ecca3c98985db3b9efbf0057211ca9e1d95f43ad64902825f27a75cd37048b', true], 'Rijndael-256 (BouncyCastle vector)');
    eq(Buffer.from(blocksEncrypt(rijndael256(k.subarray(0, 16)), p32, null)).toString('hex'), 'f312a165e0398d45a9ac7fb6502c04ad80d70e103c90ce3a5882c1e19b80561f', 'Rijndael-256 with a 128-bit key');
  }
  eq(Buffer.from(md5(enc.encode('MySecretKey'))).toString('hex'), createHash('md5').update('MySecretKey').digest('hex'), 'MD5 matches Node');
  eq(bytesForms('00ff').map(f => f.form), ['text', 'hex', 'base64'], 'key "00ff" can be text, hex or Base64');

  // 1. Convert.ToBase64String(IV + AES-CBC(json)), key = 16-char string
  {
    const key = Buffer.from('MySecretKey12345'), iv = randomBytes(16);
    const file = enc.encode(Buffer.concat([iv, cbc(key, iv, Buffer.from(SAVE))]).toString('base64'));
    const r = await open(file, 'MySecretKey12345');
    eq(r && [r.u.det.layers.map(l => l.type), r.u.params.ivSource, r.u.params.keyForm], [['base64', 'aes-cbc'], 'prefix', 'text'], 'base64(IV + CBC), text key');
    eq(r && dec.decode(await r.d.output()) === dec.decode(file), true, 'unchanged save is byte-identical');
    const out = Buffer.from(dec.decode(await editGold(r!.d)), 'base64');
    eq(JSON.parse(decCbc(key, out.subarray(0, 16), out.subarray(16))).player.gold, 999, 'edited save decrypts in "C#" with the edit');
  }
  // 2. Rfc2898DeriveBytes(password, salt, 1000) -> Key = GetBytes(32), IV = GetBytes(16)
  {
    const salt = Buffer.from('SaltySalt'), d = pbkdf2Sync('hunter2', salt, 1000, 48, 'sha1');
    const file = u8(cbc(d.subarray(0, 32), d.subarray(32, 48), Buffer.from(SAVE)));
    eq(await open(file, 'hunter2'), null, 'PBKDF2 file without salt: not found');
    const r = await open(file, 'hunter2', { salt: 'SaltySalt' });
    eq(r && [r.u.params.keyForm, r.u.params.ivSource], ['pbkdf2-sha-1-1000', 'kdf'], 'Rfc2898DeriveBytes key + IV');
    const out = await editGold(r!.d);
    eq(JSON.parse(decCbc(d.subarray(0, 32), d.subarray(32, 48), out)).player.gold, 999, 'PBKDF2 save round trip');
  }
  // 3. AES-ECB with Key = SHA256(password)
  {
    const key = createHash('sha256').update('pa55word').digest();
    const c = createCipheriv('aes-256-ecb', key, null);
    const file = u8(Buffer.concat([c.update(SAVE), c.final()]));
    const r = await open(file, 'pa55word');
    eq(r && [r.u.params.mode, r.u.params.keyForm], ['aes-ecb', 'sha256'], 'ECB with SHA-256 key');
  }
  // 4. AES-GCM: nonce(12) + ciphertext + tag(16)
  {
    const key = randomBytes(32), nonce = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', key, nonce);
    const file = u8(Buffer.concat([nonce, c.update(SAVE), c.final(), c.getAuthTag()]));
    const r = await open(file, key.toString('hex'));
    eq(r && [r.u.params.mode, r.u.params.keyForm], ['aes-gcm', 'hex'], 'GCM, hex key');
    const out = Buffer.from(await editGold(r!.d));
    const dd = createDecipheriv('aes-256-gcm', key, out.subarray(0, 12)); dd.setAuthTag(out.subarray(out.length - 16));
    eq(JSON.parse(Buffer.concat([dd.update(out.subarray(12, out.length - 16)), dd.final()]).toString()).player.gold, 999, 'GCM save round trip (fresh nonce)');
    eq(out.subarray(0, 12).equals(nonce), false, 'GCM nonce is not reused');
  }
  // 5. JSON -> gzip -> AES-CBC with a zero IV and a Base64 key
  {
    const key = randomBytes(16);
    const file = u8(cbc(key, Buffer.alloc(16), gzipSync(SAVE)));
    const r = await open(file, key.toString('base64'));
    eq(r && [r.u.det.layers.map(l => l.type), r.u.params.ivSource, r.u.det.kind], [['aes-cbc', 'gzip'], 'zero', 'json'], 'gzip inside AES, zero IV, Base64 key');
  }
  // 6. Simple XOR "encryption"
  {
    const key = enc.encode('k3y');
    const file = enc.encode(SAVE).map((c, i) => c ^ key[i % key.length]);
    const r = await open(file, 'k3y');
    eq(r && [r.u.params.mode, r.d.p.count > 0], ['xor', true], 'XOR');
    const out = await editGold(r!.d);
    eq(JSON.parse(dec.decode(out.map((c, i) => c ^ key[i % key.length]))).player.gold, 999, 'XOR round trip');
  }
  // 7. fixed IV given by the user, zero padding
  {
    const key = Buffer.from('0123456789abcdef0123456789abcdef'), iv = Buffer.from('fedcba9876543210');
    const data = Buffer.from(SAVE); const padded = Buffer.concat([data, Buffer.alloc((16 - data.length % 16) % 16)]);
    const file = u8(cbc(key, iv, padded, false));
    const r = await open(file, '0123456789abcdef0123456789abcdef', { iv: 'fedcba9876543210' });
    eq(r && [r.u.params.ivSource, r.u.params.padding, r.u.params.keyForm], ['given', 'zeros', 'text'], 'given IV, zero padding, 32-char key');
  }
  // 8. wrong key: nothing found, nothing invented
  {
    const key = Buffer.from('MySecretKey12345'), iv = randomBytes(16);
    const file = u8(Buffer.concat([iv, cbc(key, iv, Buffer.from(SAVE))]));
    eq(await open(file, 'WrongKey12345678'), null, 'wrong key is rejected');
  }
  // binary formats inside the encryption: MessagePack and BinaryFormatter
  for (const f of ['save.msgpack', 'save.nrbf']) {
    const plain = readFileSync('tests/fixtures/' + f);
    const key = Buffer.from('MySecretKey12345'), iv = randomBytes(16);
    const file = u8(Buffer.from(Buffer.concat([iv, cbc(key, iv, plain)]).toString('base64')));
    const r = await open(file, 'MySecretKey12345');
    eq(r?.d.info().layers, ['base64', 'aes-cbc', f.endsWith('msgpack') ? 'msgpack' : 'nrbf'], f + ' inside AES-CBC + Base64 opens as a tree');
    if (f.endsWith('msgpack')) eq(Buffer.from(await r!.d.output()).equals(Buffer.from(file)), true, f + ': unedited save re-encrypts to the same bytes');
  }

  // Easy Save 3: AES-128-CBC, IV in front, key = Rfc2898DeriveBytes(password, IV, 100) (SHA-1), optional gzip inside
  for (const zip of [false, true]) {
    const iv = randomBytes(16);
    const key = pbkdf2Sync('myES3password', iv, 100, 16, 'sha1');
    const body = Buffer.from(SAVE);
    const file = u8(Buffer.concat([iv, cbc(key, iv, zip ? gzipSync(body) : body)]));
    const r = await open(file, 'myES3password');
    eq([r?.u.params.keyForm, r?.d.info().layers], ['es3', zip ? ['aes-cbc', 'gzip'] : ['aes-cbc']], `Easy Save 3${zip ? ' + gzip' : ''} opens with the password`);
    if (!zip) eq(Buffer.from(await r!.d.output()).equals(Buffer.from(file)), true, 'Easy Save 3: unedited save re-encrypts to the same bytes');
    const out = await editGold(r!.d);
    const plain = createDecipheriv('aes-128-cbc', key, out.subarray(0, 16));
    const txt = Buffer.concat([plain.update(out.subarray(16)), plain.final()]);
    eq((zip ? gunzipSync(txt) : txt).toString().includes('999'), true, `Easy Save 3${zip ? ' + gzip' : ''}: edit saved and readable by the game's scheme`);
  }

  // TripleDES with an MD5 key (the classic C# tutorial): ECB, PKCS7, Base64
  {
    const key = createHash('md5').update('clave').digest();
    const c = createCipheriv('des-ede-ecb', key, null);
    const file = enc.encode(Buffer.concat([c.update(SAVE), c.final()]).toString('base64'));
    const r = await open(file, 'clave');
    eq(r && [r.u.params.mode, r.u.params.keyForm], ['tdes-ecb', 'md5'], 'TripleDES-ECB with MD5 key');
    eq(r && dec.decode(await r.d.output()) === dec.decode(file), true, 'TripleDES: unchanged save is byte-identical');
  }
  // TripleDES-CBC, 24-byte text key, IV in front
  {
    const key = Buffer.from('ThisIsA24ByteKeyForTDES!'), iv = randomBytes(8);
    const c = createCipheriv('des-ede3-cbc', key, iv);
    const file = u8(Buffer.concat([iv, c.update(SAVE), c.final()]));
    const r = await open(file, 'ThisIsA24ByteKeyForTDES!');
    eq(r && [r.u.params.mode, r.u.params.ivSource], ['tdes-cbc', 'prefix'], 'TripleDES-CBC with the IV in front');
    const out = await editGold(r!.d);
    const d2 = createDecipheriv('des-ede3-cbc', key, out.subarray(0, 8));
    eq(JSON.parse(Buffer.concat([d2.update(out.subarray(8)), d2.final()]).toString()).player.gold, 999, 'TripleDES: edit re-encrypted');
  }
  // DES (8-byte key), CBC with IV = key, as in many old tutorials
  {
    const key = Buffer.from('8bytekey');
    const c = createCipheriv('des-ede3-cbc', Buffer.concat([key, key, key]), key);
    const file = u8(Buffer.concat([c.update(SAVE), c.final()]));
    const r = await open(file, '8bytekey');
    eq(r && [r.u.params.mode, r.u.params.ivSource, r.u.params.key.length], ['tdes-cbc', 'key', 8], 'DES-CBC with IV = key');
  }
  // Rijndael-256 (RijndaelManaged BlockSize = 256), SHA-256 key, 32-byte IV in front
  {
    const key = createHash('sha256').update('unityKey').digest(), iv = randomBytes(32);
    const body = blocksEncrypt(rijndael256(u8(key)), pkcs7Pad(enc.encode(SAVE), 32), u8(iv));
    const file = u8(Buffer.concat([iv, body]));
    const r = await open(file, 'unityKey');
    eq(r && [r.u.params.mode, r.u.params.keyForm, r.u.params.ivSource], ['r256-cbc', 'sha256', 'prefix'], 'Rijndael-256-CBC with SHA-256 key');
    eq(r && Buffer.from(await r.d.output()).equals(Buffer.from(file)), true, 'Rijndael-256: unchanged save is byte-identical');
  }
  // encrypt-then-MAC: AES-CBC + HMAC-SHA256 over IV + data, MAC key = the same text key
  {
    const key = Buffer.from('MySecretKey12345'), iv = randomBytes(16);
    const ct = Buffer.concat([iv, cbc(key, iv, Buffer.from(SAVE))]);
    const file = u8(Buffer.concat([ct, createHmac('sha256', key).update(ct).digest()]));
    const r = await open(file, 'MySecretKey12345');
    eq(r && [r.u.params.mode, r.u.params.mac?.hash, r.u.params.mac?.scope, r.d.info().editable, r.d.info().cipher?.mac], ['aes-cbc', 'SHA-256', 'all', true, 'sha256'], 'HMAC-SHA256 found and verified');
    eq(r && Buffer.from(await r.d.output()).equals(Buffer.from(file)), true, 'HMAC: unchanged save is byte-identical');
    const out = Buffer.from(await editGold(r!.d));
    eq(createHmac('sha256', key).update(out.subarray(0, out.length - 32)).digest().equals(out.subarray(out.length - 32)), true, 'HMAC recomputed after an edit');
  }
  // HMAC-SHA1 over the ciphertext only, with a separate MAC key typed as the salt field: verified too
  {
    const key = Buffer.from('MySecretKey12345'), iv = randomBytes(16), mk = 'macKey!';
    const c = cbc(key, iv, Buffer.from(SAVE));
    const file = u8(Buffer.concat([iv, c, createHmac('sha1', mk).update(c).digest()]));
    const r = await open(file, 'MySecretKey12345', { salt: mk });
    eq(r && [r.u.params.mac?.hash, r.u.params.mac?.scope, r.d.info().editable], ['SHA-1', 'body', true], 'HMAC-SHA1 with its own key (salt field)');
  }
  // MAC whose key is unknown: opens read only, saving refuses
  {
    const key = Buffer.from('MySecretKey12345'), iv = randomBytes(16);
    const ct = Buffer.concat([iv, cbc(key, iv, Buffer.from(SAVE))]);
    const file = u8(Buffer.concat([ct, createHmac('sha256', 'secret pepper').update(ct).digest()]));
    const r = await open(file, 'MySecretKey12345');
    eq(r && [r.d.info().editable, r.d.info().readOnly, r.d.info().cipher?.mac], [false, 'readonly_mac', 'unknown-sha256'], 'unknown MAC key: read only');
  }

  done();
})();
