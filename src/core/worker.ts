/// <reference lib="webworker" />
import { Doc } from './doc';
import { detect, Detection } from './detect';
import { unlockDetection } from './unlock';
import type { UnlockInput, DocInfo, SchemaFail } from './types';
import { parseSchema, SchemaError } from './schema';
import { decodeSchemaCodec } from './codec';

let doc: Doc | null = null;
/** What open() detected, kept so that unlock() can retry the same bytes with a key. */
let opened: { name: string; size: number; det: Detection } | null = null;
/** What the user typed to unlock the open file, so that the HMAC key can be added later (ADR-037). Memory only. */
let unlocked: UnlockInput | null = null;

type Msg = { id: number; m: string; a: any[] };

const api: Record<string, (...a: any[]) => any> = {
  async open(name: string, bytes: Uint8Array) {
    const det = await detect(bytes);
    const d = new Doc();
    d.load(name, bytes.length, det);
    doc = d;
    opened = { name, size: bytes.length, det };
    unlocked = null;
    return d.info();
  },
  /** Decrypts the opened file with the user's key; null when no scheme fits. */
  async unlock(inp: UnlockInput) {
    if (!opened) return null;
    const u = await unlockDetection(opened.det, inp);
    if (!u) return null;
    const d = new Doc();
    d.load(opened.name, opened.size, u.det);
    doc = d;
    unlocked = inp;
    return d.info();
  },
  /** Read-only because the HMAC key was not found: unlock again with `macKey` as the signature key.
   *  The document only changes if the signature verifies (it is read-only, so nothing is lost). */
  async addMacKey(macKey: string) {
    if (!opened || !unlocked || doc?.readOnly() !== 'readonly_mac') return null;
    const u = await unlockDetection(opened.det, { ...unlocked, salt: macKey });
    if (!u?.params.mac?.key) return null;
    const d = new Doc();
    d.load(opened.name, opened.size, u.det);
    doc = d;
    unlocked = { ...unlocked, salt: macKey };
    return d.info();
  },
  /** Reads the opened binary with a BinaryWriter schema: the document, or where the schema stops fitting. */
  readSchema(text: string): { info?: DocInfo; fail?: SchemaFail } | null {
    if (!opened) return null;
    try {
      const c = decodeSchemaCodec(parseSchema(text), opened.det.payload);
      const d = new Doc();
      d.load(opened.name, opened.size, { layers: [...opened.det.layers, { type: 'schema', codec: c.params }], payload: c.json, kind: 'json' });
      doc = d;
      return { info: d.info() };
    } catch (e) {
      if (!(e instanceof SchemaError)) throw e;
      return { fail: { code: e.code, line: e.line, path: e.path, offset: e.offset, extra: e.extra } };
    }
  },
  /** Back to the file as detected on open (to change the schema). */
  reopen() {
    if (!opened) return null;
    const d = new Doc();
    d.load(opened.name, opened.size, opened.det);
    doc = d;
    return d.info();
  },
  info: () => doc!.info(),
  rows: (s: number, c: number) => doc!.rows(s, c),
  toggle: (id: number, open?: boolean) => { doc!.toggle(id, open); return doc!.vis.length; },
  expandAll: (id: number, open: boolean) => { const ok = doc!.expandAll(id, open); return { ok, vis: doc!.vis.length }; },
  reveal: (id: number) => { const i = doc!.reveal(id); return { i, vis: doc!.vis.length }; },
  indexOf: (id: number) => doc!.indexOfId(id),
  detail: (id: number) => (id >= 0 && id < doc!.p.count ? doc!.detail(id) : null),
  raw: (id: number) => doc!.rawText(id),
  pretty: (id: number) => doc!.prettyText(id),
  resolveRef: (r: string) => doc!.resolveRef(r),
  search: (q: string, o: any) => doc!.search(q, o),
  tableInfo: (id: number) => doc!.tableInfo(id),
  tableRows: (id: number, s: number, c: number, cols: string[], sc: string | null, desc: boolean) => doc!.tableRows(id, s, c, cols, sc, desc),
  lines: (s: number, c: number) => doc!.lines(s, c),
  fullText: () => doc!.fullText(),
  hexRows: (s: number, c: number) => doc!.hexRows(s, c),
  validate: (t: string) => doc!.validateValue(t),
  apply: (op: any) => { const r = doc!.apply(op); return { ...r, info: doc!.info() }; },
  undo: () => { doc!.doUndo(); return doc!.info(); },
  redo: () => { doc!.doRedo(); return doc!.info(); },
  async output(plain?: boolean) { return await doc!.output(plain); },
  markSaved: () => { doc!.savedVersion = doc!.version; return doc!.info(); },
  formatText: (text: string, pretty: boolean) => {
    const d = new Doc();
    d.load('', text.length, { layers: [], payload: new TextEncoder().encode(text), kind: 'json' });
    if (d.p.error) return { ok: false, error: { code: d.p.error.code, line: d.p.error.line, col: d.p.error.col, extra: d.p.error.extra } };
    return { ok: true, text: new TextDecoder().decode(d.serialize(0, pretty ? (doc?.indentUnit || '  ') : null, '\n')) };
  },
  parent: (id: number) => doc!.p.parent[id],
  children: (id: number) => Array.from(doc!.children(id)),
};

self.onmessage = async (e: MessageEvent<Msg>) => {
  const { id, m, a } = e.data;
  try {
    const r = await api[m](...a);
    if (r instanceof Uint8Array) (self as unknown as Worker).postMessage({ id, r }, [r.buffer]);
    else (self as unknown as Worker).postMessage({ id, r });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, err: String((err as Error)?.stack || err) });
  }
};
