import { parse } from '../src/core/parser';
import { Doc } from '../src/core/doc';
import { detect, reapply, gzip } from '../src/core/detect';
import { encodeBase64 } from '../src/core/base64';
const enc = new TextEncoder(), dec = new TextDecoder();
import { eq, done } from './harness';
async function mk(text: string) { const d = new Doc(); d.load('t.json', text.length, await detect(enc.encode(text))); return d; }
const txt = (d: Doc) => dec.decode(d.p.bytes);

(async () => {
  // strict
  let p = parse(enc.encode('{"a":1,"b":[true,false,null,"x\\n"],"c":{}}'));
  eq([p.count, p.error], [8, null], 'count strict');
  // errors
  p = parse(enc.encode('{\n  "a": 1\n  "b": 2\n}'));
  eq([p.error?.code, p.error?.line, p.error?.col], ['e_missing_comma_eol', 2, 9], 'missing comma line/col');
  p = parse(enc.encode('[1,2'));
  eq(p.error?.code, 'e_unexpected_end', 'unexpected end');
  p = parse(enc.encode('{"a":"x}'));
  eq(p.error?.code, 'e_unterminated_string', 'unterminated');
  p = parse(enc.encode('{"a":1} x'));
  eq(p.error?.code, 'e_trailing', 'trailing');
  // tolerant
  p = parse(enc.encode('// c\n{a:1, \'b\':NaN, "c":[1,2,],/*x*/ "d":-Infinity,}'));
  eq([p.error, p.nonStandard, p.count], [null, true, 7], 'tolerant');
  eq(p.issues.map(i => i.code), ['w_comment','w_unquoted_key','w_single_quote','w_nan','w_trailing_comma','w_comment','w_nan','w_trailing_comma'], 'warnings');

  // edits preserve formatting
  const src = '{\n    "name": "Bob", // player\n    "stats": [1, 2, 3],\n    "inv": []\n}\n';
  let d = await mk(src);
  const ch = d.children(0);
  eq(ch.length, 3, 'children');
  d.apply({ op: 'setValue', id: ch[0], text: '"Alice"' });
  eq(txt(d), src.replace('"Bob"', '"Alice"'), 'setValue keeps comments');
  d.apply({ op: 'rename', id: d.children(0)[0], key: 'nick' });
  eq(txt(d).includes('"nick": "Alice"'), true, 'rename');
  const stats = d.children(0)[1];
  d.apply({ op: 'delete', id: d.children(stats)[1] });
  eq(txt(d).includes('[1, 3]'), true, 'delete middle inline');
  d.apply({ op: 'add', parent: d.children(0)[1], text: '9' });
  eq(txt(d).includes('[1, 3, 9]'), true, 'add inline array');
  d.apply({ op: 'add', parent: d.children(0)[2], text: '{"id":1}' });
  eq(txt(d).includes('"inv": [\n        {"id":1}\n    ]'), true, 'add into empty array w/ indent');
  d.apply({ op: 'add', parent: 0, key: 'level', text: '5' });
  eq(txt(d).endsWith('    ],\n    "level": 5\n}\n'), true, 'add to object multiline');
  d.apply({ op: 'delete', id: d.children(0)[3] });
  d.apply({ op: 'delete', id: d.children(0)[0] });
  eq(txt(d).startsWith('{\n    "stats"'), true, 'delete first member');
  // undo all the way
  while (d.doUndo()) {}
  eq(txt(d), src, 'undo to original');
  while (d.doRedo()) {}
  eq(txt(d).startsWith('{\n    "stats"'), true, 'redo');
  d.apply({ op: 'add', parent: 0, key: 'stats', text: '1' });
  // dup key
  eq(d.apply({ op: 'add', parent: 0, key: 'stats', text: '1' }).ok, false, 'dup key rejected');
  // format/minify
  d = await mk('{"a":[1,{"b":null}],"c":"x"}');
  d.apply({ op: 'format', indent: '  ' });
  eq(txt(d), '{\n  "a": [\n    1,\n    {\n      "b": null\n    }\n  ],\n  "c": "x"\n}\n', 'format');
  d.apply({ op: 'minify' });
  eq(txt(d), '{"a":[1,{"b":null}],"c":"x"}', 'minify');
  // delete only child
  d = await mk('{"a":[ 1 ]}');
  d.apply({ op: 'delete', id: 2 });
  eq(txt(d), '{"a":[]}', 'delete only child');
  // expansion mapping
  d = await mk('{"a":{"x":1},"b":{"y":2},"c":{"z":3}}');
  const [A, B, C] = d.children(0);
  d.toggle(B, true); d.toggle(C, true);
  d.apply({ op: 'delete', id: A });
  const [B2, C2] = d.children(0);
  eq([!!d.expanded[B2], !!d.expanded[C2]], [true, true], 'expansion survives delete');
  // search
  d = await mk('{"Name":"sword","items":[{"name":"Shield"},{"other":"named"}]}');
  const r = d.search('name', { keys: true, values: false, caseSensitive: false });
  eq(r.ids.map(i => d.keyOf(i)), ['Name', 'name'], 'search keys');
  const r2 = d.search('name', { keys: true, values: true, caseSensitive: true });
  eq(r2.ids.length, 2, 'search case sensitive name keys+named value');
  // path & table
  const items = d.children(0)[1];
  eq(d.path(d.children(d.children(items)[0])[0]), [{ k: 'items' }, { i: 0 }, { k: 'name' }], 'path');
  eq(d.tableInfo(items).cols, ['name', 'other'], 'table cols');
  const tr = d.tableRows(items, 0, 10, ['name', 'other'], 'name', false);
  eq(tr.map(x => x.i), [0, 1], 'table sort with missing');
  // newtonsoft
  d = await mk('{"$id":"1","$type":"Game.PlayerData, Assembly-CSharp","friends":{"$type":"System.Collections.Generic.List`1[[Game.Friend, Assembly-CSharp]], mscorlib","$values":[{"$ref":"1"}]}}');
  const rw = d.row(0);
  eq([rw.nt, rw.nid], ['PlayerData', '1'], 'newtonsoft root');
  eq(d.row(d.children(0)[2]).nt, 'List<Friend>', 'generic type');
  eq(d.resolveRef('1'), 0, 'resolve ref');
  // layers
  const json = '{"coins":10}';
  const b64gz = encodeBase64(await gzip(enc.encode(json)));
  const det = await detect(b64gz);
  eq([det.kind, det.layers.map(l => l.type), dec.decode(det.payload)], ['json', ['base64', 'gzip'], json], 'detect base64+gzip');
  const back = await reapply(det.layers, det.payload);
  const det2 = await detect(back);
  eq(dec.decode(det2.payload), json, 'reapply roundtrip');
  eq((await detect(new Uint8Array([0xef,0xbb,0xbf, ...enc.encode('[1]')]))).layers.map(l=>l.type), ['bom'], 'bom');
  eq((await detect(new Uint8Array([0,1,0,0,0,255,255,255,255,1,0,0,0,0,0,0,0,0,0]))).kind, 'binaryformatter', 'nrbf');
  const rnd = new Uint8Array(4096); for (let i=0;i<rnd.length;i++) rnd[i]=(Math.random()*256)|0;
  eq((await detect(rnd)).kind, 'encrypted', 'entropy');
  // random data that happens to start with '{' or '[' is still encrypted, not broken JSON
  for (const first of [0x7b, 0x5b, 0x3c]) { rnd[0] = first; eq((await detect(rnd)).kind, 'encrypted', 'entropy, starts with ' + String.fromCharCode(first)); }
  eq((await detect(enc.encode('<save><a>1</a></save>'))).kind, 'xml', 'xml still detected');
  // Base64 that starts with a digit, '-' or '//' is not broken JSON (E-019)
  for (const start of ['3ZgeAwBD', '-Zge_wBD', '//8AwBDU']) {
    const s = start + 'UJIUXo0LiEPT/ay2Xwd0qs+g+sQtYiWffcx1n67uxSZz1npU4ZZo';
    eq((await detect(enc.encode(s))).kind === 'json', false, 'base64 starting with ' + start[0] + ' is not JSON');
  }
  eq((await detect(enc.encode('12345'))).kind, 'json', 'a bare number is still JSON');
  eq((await detect(enc.encode('-1.5e+10'))).kind, 'json', 'a negative number is still JSON');
  eq((await detect(enc.encode('{"a":"x\u0001y"}'))).kind, 'json', 'one stray control byte is still JSON');
  // shared splice: undo/redo restore the exact bytes
  {
    const src = '{\n  "a": 1,\n  // keep\n  "b": [1, 2]\n}';
    const d = await mk(src);
    const b = d.children(0)[1];
    d.apply({ op: 'setValue', id: d.children(b)[0], text: '10' });
    d.apply({ op: 'rename', id: d.children(0)[0], key: 'alpha' });
    const edited = txt(d);
    d.doUndo(); d.doUndo();
    eq(txt(d), src, 'undo x2 restores original bytes');
    d.doRedo(); d.doRedo();
    eq(txt(d), edited, 'redo x2 restores edited bytes');
  }
  done();
})();
