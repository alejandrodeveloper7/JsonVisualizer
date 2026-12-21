import { eq, done } from './harness';
import { jsonPath, csharpPath, selectTokenPath, formatPath, PATH_FORMATS } from '../src/lib/paths';
import { toJsonLiteral, inferJsonLiteral, etypeOf, isNumberText } from '../src/lib/jsonValue';
import { fmtBytes, baseName, ellipsis, withExt } from '../src/lib/format';
import { T_STR, T_NUM, T_TRUE, T_NULL, T_ARR, T_OBJ, isContainer } from '../src/core/parser';
import type { PathSeg } from '../src/core/types';
import { cipherLabel, layerLabel, keyFormLabel, describeCipher } from '../src/lib/cipherText';
import { translate } from '../src/lib/i18n';

// paths
const p1: PathSeg[] = [{ k: 'player' }, { k: 'inventory' }, { i: 3 }, { k: 'id' }];
eq(jsonPath(p1), '$.player.inventory[3].id', 'jsonPath plain');
eq(csharpPath(p1), 'player.inventory[3].id', 'csharp plain');
eq(selectTokenPath(p1), 'SelectToken("player.inventory[3].id")', 'selectToken plain');
const p2: PathSeg[] = [{ k: "it's here" }, { k: '$type' }, { k: 'a\\b' }];
eq(jsonPath(p2), "$['it\\'s here'].$type['a\\\\b']", 'jsonPath quoting');
eq(csharpPath(p2), '["it\'s here"]["$type"]["a\\\\b"]', 'csharp quoting');
eq(jsonPath([{ i: 0 }, { k: 'x' }]), '$[0].x', 'jsonPath leading index');
eq(jsonPath([]), '$', 'jsonPath root');
eq(csharpPath([]), 'root', 'csharp root');
eq(selectTokenPath([]), 'SelectToken("$")', 'selectToken root');
eq(PATH_FORMATS.map(f => formatPath(f.id, p1)), [jsonPath(p1), csharpPath(p1), selectTokenPath(p1)], 'formatPath = PATH_FORMATS');

// json literals: one rule set for panel and table
eq(['1', '-2.5e3', 'NaN', '-Infinity', ' 7 ', '01', '1.', 'abc'].map(isNumberText), [true, true, true, true, true, false, false, false], 'number text');
eq(toJsonLiteral('string', 'a"b'), '"a\\"b"', 'literal string');
eq(toJsonLiteral('number', ' 42 '), '42', 'literal number');
eq(toJsonLiteral('number', 'x'), null, 'literal bad number');
eq(toJsonLiteral('boolean', 'true'), 'true', 'literal bool');
eq([toJsonLiteral('null', ''), toJsonLiteral('object', ''), toJsonLiteral('array', '')], ['null', '{}', '[]'], 'literal empty values');
eq(inferJsonLiteral(T_STR, '12'), '"12"', 'cell: string stays string');
eq(inferJsonLiteral(T_NUM, 'NaN'), 'NaN', 'cell: NaN accepted like the panel');
eq(inferJsonLiteral(T_NUM, 'null'), 'null', 'cell: number to null');
eq(inferJsonLiteral(T_TRUE, 'maybe'), null, 'cell: invalid');
eq([T_STR, T_NUM, T_TRUE, T_NULL, T_ARR, T_OBJ].map(etypeOf), ['string', 'number', 'boolean', 'null', 'array', 'object'], 'etypeOf');
eq([T_ARR, T_OBJ, T_STR].map(isContainer), [true, true, false], 'isContainer');

// format
eq([fmtBytes(512), fmtBytes(2048), fmtBytes(5 * 1024 * 1024), fmtBytes(3 * 1024 ** 3)], ['512 B', '2.0 KB', '5.0 MB', '3.00 GB'], 'fmtBytes');
eq([baseName('C:\\a\\b.json'), baseName('/x/y.sav'), baseName('z')], ['b.json', 'y.sav', 'z'], 'baseName');
eq([withExt('C:\\saves.v2\\slot1.dat', '.json'), withExt('save', '.json'), withExt('a.b.sav', '.json')], ['C:\\saves.v2\\slot1.json', 'save.json', 'a.b.json'], 'withExt');
eq([ellipsis('abc', 5), ellipsis('abcdefgh', 5)], ['abc', 'abcde…'], 'ellipsis');

// cipher names
const tes = (k: string, v?: Record<string, string | number>) => translate('es', k, v);
eq([cipherLabel('bf-cfb8', tes), cipherLabel('aes-gcm', tes), cipherLabel('xxtea', tes), cipherLabel('tdes-cbc', tes)], ['Blowfish-CFB-8', 'AES-GCM', 'XXTEA', 'TripleDES/DES-CBC'], 'cipherLabel');
eq([layerLabel('r256-ctr', tes), layerLabel('gzip', tes), layerLabel('rc4', tes)], ['Rijndael-256-CTR', 'gzip', 'RC4'], 'layerLabel: ciphers and other layers');
eq([keyFormLabel('sha256:16', tes), keyFormLabel('pbkdf2-sha512-10000', tes), keyFormLabel('pdb-sha1-100-mono', tes), keyFormLabel('utf16', tes)],
  ['SHA-256 de la clave (primeros 16 bytes)', 'PBKDF2 (SHA512, 10000)', 'PasswordDeriveBytes (SHA1, 100, Mono)', 'clave como texto UTF-16'], 'keyFormLabel');
eq(describeCipher({ mode: 'aes-cbc', keyForm: 'text', ivSource: 'prefix', padding: 'ansix923', mac: 'unknown-sha256' }, (k, v) => translate('en', k, v)),
  'AES-CBC · key as text · IV at the start of the file · ANSI X.923 padding · HMAC-SHA-256 (key not found)', 'describeCipher');
eq(describeCipher({ mode: 'rc4', keyForm: 'md5', ivSource: 'none', padding: 'none', mac: null }, tes), 'RC4 · MD5 de la clave', 'describeCipher without IV or padding');

done();
