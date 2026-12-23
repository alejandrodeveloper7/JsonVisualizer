import type { UnlockInput, SchemaFail, Row, NodeDetail, DocInfo, EditOp, TableInfo, TableRow, SearchOpts, SearchResult } from '../core/types';

const worker = new Worker(new URL('../core/worker.ts', import.meta.url), { type: 'module' });
let seq = 0;
const pending = new Map<number, { res: (v: any) => void; rej: (e: any) => void }>();
worker.onmessage = (e) => {
  const { id, r, err } = e.data;
  const p = pending.get(id);
  if (!p) return;
  pending.delete(id);
  if (err) { console.error(err); p.rej(new Error(err)); } else p.res(r);
};

function call<T>(m: string, ...a: any[]): Promise<T> {
  const id = ++seq;
  return new Promise<T>((res, rej) => {
    pending.set(id, { res, rej });
    const tr = a.filter(x => x instanceof Uint8Array).map((x: Uint8Array) => x.buffer);
    worker.postMessage({ id, m, a }, tr);
  });
}

export const core = {
  open: (name: string, bytes: Uint8Array) => call<DocInfo>('open', name, bytes),
  unlock: (inp: UnlockInput) => call<DocInfo | null>('unlock', inp),
  addMacKey: (macKey: string) => call<DocInfo | null>('addMacKey', macKey),
  readSchema: (text: string) => call<{ info?: DocInfo; fail?: SchemaFail } | null>('readSchema', text),
  reopen: () => call<DocInfo | null>('reopen'),
  info: () => call<DocInfo>('info'),
  rows: (s: number, c: number) => call<Row[]>('rows', s, c),
  toggle: (id: number, open?: boolean) => call<number>('toggle', id, open),
  expandAll: (id: number, open: boolean) => call<{ ok: boolean; vis: number }>('expandAll', id, open),
  reveal: (id: number) => call<{ i: number; vis: number }>('reveal', id),
  indexOf: (id: number) => call<number>('indexOf', id),
  detail: (id: number) => call<NodeDetail | null>('detail', id),
  raw: (id: number) => call<string | null>('raw', id),
  pretty: (id: number) => call<string | null>('pretty', id),
  resolveRef: (r: string) => call<number>('resolveRef', r),
  search: (q: string, o: SearchOpts) => call<SearchResult>('search', q, o),
  tableInfo: (id: number) => call<TableInfo>('tableInfo', id),
  tableRows: (id: number, s: number, c: number, cols: string[], sc: string | null, desc: boolean) => call<TableRow[]>('tableRows', id, s, c, cols, sc, desc),
  lines: (s: number, c: number) => call<string[]>('lines', s, c),
  fullText: () => call<string | null>('fullText'),
  hexRows: (s: number, c: number) => call<{ off: number; hex: string; asc: string }[]>('hexRows', s, c),
  validate: (t: string) => call<{ ok: boolean; error?: { code: string; line: number; col: number; extra?: string } }>('validate', t),
  apply: (op: EditOp) => call<{ ok: boolean; error?: string; select?: number; info: DocInfo }>('apply', op),
  undo: () => call<DocInfo>('undo'),
  redo: () => call<DocInfo>('redo'),
  output: (plain = false) => call<Uint8Array>('output', plain),
  markSaved: () => call<DocInfo>('markSaved'),
  formatText: (text: string, pretty: boolean) => call<{ ok: boolean; text?: string; error?: { code: string; line: number; col: number; extra?: string } }>('formatText', text, pretty),
  parent: (id: number) => call<number>('parent', id),
  children: (id: number) => call<number[]>('children', id),
};
