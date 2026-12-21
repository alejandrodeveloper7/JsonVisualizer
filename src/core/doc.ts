import {
  parse, Parsed, T_ARR, T_OBJ, T_STR, T_NUM, T_NULL, T_TRUE, T_FALSE,
  decodeStringToken, decodeRaw, lineOf, colOf, isContainer,
} from './parser';
import { Detection, Layer, PayloadKind, reapply } from './detect';
import type { CipherInfo, Row, NodeDetail, DocInfo, PathSeg, EditOp, TableInfo, TableRow, SearchOpts, SearchResult, Cell } from './types';

const enc = new TextEncoder();
const MAX_PREVIEW_BYTES = 1200;

function shortTypeName(t: string): string {
  // "Game.Data.PlayerData, Assembly-CSharp" -> "PlayerData"
  // "System.Collections.Generic.List`1[[Game.Item, Assembly-CSharp]], mscorlib" -> "List<Item>"
  let depth = 0, cut = t.length;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '[') depth++; else if (c === ']') depth--;
    else if (c === ',' && depth === 0) { cut = i; break; }
  }
  const full = t.slice(0, cut).trim();
  const br = full.indexOf('[');
  const base = br >= 0 ? full.slice(0, br) : full;
  let name = base.slice(base.lastIndexOf('.') + 1).replace(/`\d+$/, '');
  name = name.slice(name.lastIndexOf('+') + 1);
  if (br >= 0) {
    const inner = full.slice(br).replace(/^\[\[|\]\]$/g, '').split('],[').map(s => shortTypeName(s));
    name += '<' + inner.join(', ') + '>';
  }
  return name || t;
}

/** New buffer with `removedLen` bytes at `start` replaced by `inserted`. */
function spliceBytes(old: Uint8Array, start: number, removedLen: number, inserted: Uint8Array): Uint8Array {
  const nb = new Uint8Array(old.length - removedLen + inserted.length);
  nb.set(old.subarray(0, start));
  nb.set(inserted, start);
  nb.set(old.subarray(start + removedLen), start + inserted.length);
  return nb;
}

interface UndoEntry {
  start: number;
  removed: Uint8Array;
  inserted: Uint8Array;
  regionA: number;   // first id affected (in pre-edit numbering)
  regionB: number;   // end of affected id range (pre-edit numbering)
  full: boolean;     // whole-document change; structure may differ entirely
  expandedBefore: Int32Array;
}

export class Doc {
  name = '';
  fileSize = 0;
  layers: Layer[] = [];
  kind: PayloadKind = 'json';
  p!: Parsed;
  parseMs = 0;
  expanded!: Uint8Array;
  vis: number[] = [];
  childCache = new Map<number, Int32Array>();
  idMap: Map<string, number> | null = null;
  undo: UndoEntry[] = [];
  redo: UndoEntry[] = [];
  version = 0;
  savedVersion = 0;
  indentUnit = '  ';
  minified = false;
  eol = '\n';
  rawPayload: Uint8Array = new Uint8Array();
  searchHits: Set<number> = new Set();
  tableSort = new Map<string, Int32Array>();

  load(name: string, fileSize: number, det: Detection) {
    this.name = name;
    this.fileSize = fileSize;
    this.layers = det.layers;
    this.kind = det.kind;
    this.rawPayload = det.payload;
    this.undo = []; this.redo = [];
    this.version = 0; this.savedVersion = 0;
    this.searchHits = new Set();
    if (det.kind === 'json') {
      this.reparse(det.payload);
      this.expanded = new Uint8Array(this.p.count);
      if (this.p.count) this.expanded[0] = 1;
      // open the first level of a small document a bit more
      this.rebuildVis();
    } else {
      this.p = parse(new Uint8Array(0));
      this.expanded = new Uint8Array(0);
      this.vis = [];
    }
  }

  private reparse(bytes: Uint8Array) {
    const t0 = performance.now();
    this.p = parse(bytes);
    this.parseMs = performance.now() - t0;
    this.childCache.clear();
    this.idMap = null;
    this.tableSort.clear();
    this.detectStyle();
  }

  private detectStyle() {
    const b = this.p.bytes;
    const lim = Math.min(b.length, 1 << 20);
    let lines = 0, crlf = 0;
    let unit: string | null = null;
    for (let i = 0; i < lim; i++) {
      if (b[i] === 0x0a) {
        lines++;
        if (i > 0 && b[i - 1] === 0x0d) crlf++;
        if (unit === null) {
          let j = i + 1, s = '';
          while (j < lim && (b[j] === 0x20 || b[j] === 0x09)) { s += String.fromCharCode(b[j]); j++; }
          if (s.length && j < lim && b[j] !== 0x0a && b[j] !== 0x0d) unit = s;
        }
      }
    }
    this.indentUnit = unit ?? '  ';
    this.eol = crlf > lines / 2 && crlf > 0 ? '\r\n' : '\n';
    this.minified = lines === 0 || (b.length > 4096 && lines < 3);
  }

  // ---------- structure helpers ----------

  children(id: number): Int32Array {
    const c = this.childCache.get(id);
    if (c) return c;
    const p = this.p;
    const out = new Int32Array(p.nchild[id]);
    let k = 0, x = id + 1;
    while (x < p.end[id]) { out[k++] = x; x = p.end[x]; }
    if (this.childCache.size > 64) this.childCache.delete(this.childCache.keys().next().value!);
    this.childCache.set(id, out);
    return out;
  }

  keyOf(id: number): string | null {
    const p = this.p;
    if (p.keyS[id] < 0) return null;
    return decodeStringToken(p.bytes, p.keyS[id], p.keyE[id]);
  }

  private keyIs(id: number, lit: string): boolean {
    // lit is the quoted form e.g. "$type"
    const p = this.p, s = p.keyS[id], e = p.keyE[id];
    if (s < 0 || e - s !== lit.length) return false;
    for (let k = 0; k < lit.length; k++) if (p.bytes[s + k] !== lit.charCodeAt(k)) return false;
    return true;
  }

  private strValue(id: number, maxBytes = Infinity): string {
    const p = this.p;
    const s = p.valS[id], e = p.valE[id];
    if (e - s > maxBytes) {
      // decode a prefix, tolerant of a cut escape sequence
      return decodeStringToken(p.bytes, s, s + maxBytes).replace(/\\[^]?$/, '') ;
    }
    return decodeStringToken(p.bytes, s, e);
  }

  private preview(id: number): string {
    const p = this.p, t = p.type[id];
    if (t === T_STR) {
      const len = p.valE[id] - p.valS[id];
      if (len > MAX_PREVIEW_BYTES) {
        const raw = decodeRaw(p.bytes, p.valS[id] + 1, p.valS[id] + MAX_PREVIEW_BYTES);
        return raw + '…';
      }
      return this.strValue(id);
    }
    if (t === T_OBJ) {
      const ch = this.firstChildren(id, 6);
      const keys: string[] = [];
      for (const c of ch) { const k = this.keyOf(c); if (k !== null && !k.startsWith('$')) keys.push(k); if (keys.length >= 5) break; }
      return keys.length ? keys.join(', ') + (p.nchild[id] > keys.length ? ', …' : '') : '';
    }
    if (t === T_ARR) return '';
    return decodeRaw(p.bytes, p.valS[id], Math.min(p.valE[id], p.valS[id] + 200));
  }

  private firstChildren(id: number, n: number): number[] {
    const p = this.p, out: number[] = [];
    let x = id + 1;
    while (x < p.end[id] && out.length < n) { out.push(x); x = p.end[x]; }
    return out;
  }

  private newtonsoft(id: number): { nt?: string; nid?: string; nref?: string; nvals?: boolean } {
    const p = this.p;
    if (p.type[id] !== T_OBJ) return {};
    const r: { nt?: string; nid?: string; nref?: string; nvals?: boolean } = {};
    for (const c of this.firstChildren(id, 6)) {
      if (p.keyS[c] < 0 || p.bytes[p.keyS[c] + 1] !== 0x24) continue; // '$'
      if (this.keyIs(c, '"$type"') && p.type[c] === T_STR) r.nt = shortTypeName(this.strValue(c, 2000));
      else if (this.keyIs(c, '"$id"')) r.nid = p.type[c] === T_STR ? this.strValue(c, 200) : decodeRaw(p.bytes, p.valS[c], p.valE[c]);
      else if (this.keyIs(c, '"$ref"')) r.nref = p.type[c] === T_STR ? this.strValue(c, 200) : decodeRaw(p.bytes, p.valS[c], p.valE[c]);
      else if (this.keyIs(c, '"$values"')) r.nvals = true;
    }
    return r;
  }

  isTable(id: number): boolean {
    const p = this.p;
    if (p.type[id] !== T_ARR || p.nchild[id] < 2) return false;
    let objs = 0, seen = 0;
    let x = id + 1;
    while (x < p.end[id] && seen < 50) { if (p.type[x] === T_OBJ) objs++; seen++; x = p.end[x]; }
    return objs >= seen * 0.8;
  }

  // ---------- visible rows ----------

  rebuildVis() {
    const p = this.p, ex = this.expanded;
    const vis: number[] = [];
    if (!p.count) { this.vis = vis; return; }
    // iterative DFS over expanded containers
    let x = 0;
    while (x < p.count) {
      vis.push(x);
      const t = p.type[x];
      if (isContainer(t) && !ex[x]) x = p.end[x];
      else x++;
    }
    this.vis = vis;
  }

  row(id: number): Row {
    const p = this.p;
    const par = p.parent[id];
    const t = p.type[id];
    const r: Row = {
      id, d: p.depth[id], t, n: p.nchild[id], x: !!this.expanded[id],
      k: this.keyOf(id), ix: par >= 0 && p.type[par] === T_ARR ? p.sib[id] : -1,
      v: this.preview(id), tb: t === T_ARR && this.isTable(id),
      hit: this.searchHits.has(id),
    };
    if (t === T_OBJ) Object.assign(r, this.newtonsoft(id));
    return r;
  }

  rows(start: number, count: number): Row[] {
    const out: Row[] = [];
    const endR = Math.min(this.vis.length, start + count);
    for (let r = Math.max(0, start); r < endR; r++) out.push(this.row(this.vis[r]));
    return out;
  }

  indexOfId(id: number): number {
    // vis is sorted ascending (preorder) -> binary search
    const v = this.vis;
    let lo = 0, hi = v.length - 1;
    while (lo <= hi) {
      const m = (lo + hi) >> 1;
      if (v[m] === id) return m;
      if (v[m] < id) lo = m + 1; else hi = m - 1;
    }
    return -1;
  }

  toggle(id: number, open?: boolean) {
    const p = this.p;
    const t = p.type[id];
    if (t !== T_ARR && t !== T_OBJ) return;
    const want = open ?? !this.expanded[id];
    if (want === !!this.expanded[id]) return;
    const r = this.indexOfId(id);
    this.expanded[id] = want ? 1 : 0;
    if (r < 0) return;
    if (want) {
      const add: number[] = [];
      let x = id + 1;
      while (x < p.end[id]) {
        add.push(x);
        const tx = p.type[x];
        if (isContainer(tx) && !this.expanded[x]) x = p.end[x]; else x++;
      }
      this.vis = this.vis.slice(0, r + 1).concat(add, this.vis.slice(r + 1));
    } else {
      let k = r + 1;
      while (k < this.vis.length && this.vis[k] < p.end[id]) k++;
      this.vis = this.vis.slice(0, r + 1).concat(this.vis.slice(k));
    }
  }

  expandAll(id: number, open: boolean): boolean {
    const p = this.p;
    if (open && p.end[id] - id > 2_000_000) return false;
    for (let x = id; x < p.end[id]; x++) {
      const t = p.type[x];
      if (isContainer(t)) this.expanded[x] = open ? 1 : 0;
    }
    if (!open && id === 0) this.expanded[0] = 1;
    this.rebuildVis();
    return true;
  }

  reveal(id: number): number {
    const p = this.p;
    let a = p.parent[id], changed = false;
    while (a >= 0) { if (!this.expanded[a]) { this.expanded[a] = 1; changed = true; } a = p.parent[a]; }
    if (changed) this.rebuildVis();
    return this.indexOfId(id);
  }

  path(id: number): PathSeg[] {
    const p = this.p, segs: PathSeg[] = [];
    let x = id;
    while (x > 0 || (x === 0 && false)) {
      const par = p.parent[x];
      if (par < 0) break;
      if (p.type[par] === T_ARR) segs.push({ i: p.sib[x] });
      else segs.push({ k: this.keyOf(x) ?? '' });
      x = par;
    }
    return segs.reverse();
  }

  detail(id: number): NodeDetail {
    const p = this.p;
    const t = p.type[id];
    const size = p.valE[id] - p.valS[id];
    const line = lineOf(p.lineStarts, p.valS[id]);
    const par = p.parent[id];
    const d: NodeDetail = {
      id, t, path: this.path(id), size, n: p.nchild[id],
      line, col: colOf(p.bytes, p.lineStarts, line, p.valS[id]),
      key: this.keyOf(id), inObject: par >= 0 && p.type[par] === T_OBJ, isRoot: par < 0,
      tb: this.isTable(id),
      ...this.newtonsoft(id),
    };
    if (t === T_STR) {
      d.value = size > 4_000_000 ? this.strValue(id, 4_000_000) : this.strValue(id);
      d.truncated = size > 4_000_000;
      const v = d.value.trimStart();
      d.embeddedJson = (v.startsWith('{') || v.startsWith('[')) && size < 50_000_000;
    } else if (t !== T_ARR && t !== T_OBJ) {
      d.value = decodeRaw(p.bytes, p.valS[id], p.valE[id]);
    }
    return d;
  }

  rawText(id: number, max = 64 * 1024 * 1024): string | null {
    const p = this.p;
    if (p.valE[id] - p.valS[id] > max) return null;
    return decodeRaw(p.bytes, p.valS[id], p.valE[id]);
  }

  // Pretty-printed text of a subtree (for "edit as JSON" and copying).
  prettyText(id: number, max = 16 * 1024 * 1024): string | null {
    const p = this.p;
    if (p.valE[id] - p.valS[id] > max) return null;
    return new TextDecoder().decode(this.serialize(id, this.minified ? '  ' : this.indentUnit, '\n'));
  }

  resolveRef(ref: string): number {
    if (!this.idMap) {
      const m = new Map<string, number>();
      const p = this.p;
      for (let x = 0; x < p.count; x++) {
        if (p.keyS[x] >= 0 && p.bytes[p.keyS[x] + 1] === 0x24 && this.keyIs(x, '"$id"')) {
          const v = p.type[x] === T_STR ? this.strValue(x, 200) : decodeRaw(p.bytes, p.valS[x], p.valE[x]);
          m.set(v, p.parent[x]);
        }
      }
      this.idMap = m;
    }
    return this.idMap.get(ref) ?? -1;
  }

  // ---------- search ----------

  search(q: string, opts: SearchOpts): SearchResult {
    this.searchHits = new Set();
    if (!q) return { ids: [], capped: false };
    const p = this.p, b = p.bytes;
    const needle = enc.encode(q);
    const ci = !opts.caseSensitive;
    const lower = (c: number) => (c >= 0x41 && c <= 0x5a ? c + 32 : c);
    const n0 = ci ? lower(needle[0]) : needle[0];
    const nl = needle.length;
    const nd = ci ? needle.map(lower) : needle;
    const ids: number[] = [];
    const CAP = 20000;
    let last = -1, capped = false;
    const startOf = (x: number) => (p.keyS[x] >= 0 ? p.keyS[x] : p.valS[x]);
    for (let i = 0; i + nl <= b.length; i++) {
      const c = ci ? lower(b[i]) : b[i];
      if (c !== n0) continue;
      let ok = true;
      for (let k = 1; k < nl; k++) { const ck = ci ? lower(b[i + k]) : b[i + k]; if (ck !== nd[k]) { ok = false; break; } }
      if (!ok) continue;
      // map offset -> node
      let lo = 0, hi = p.count - 1;
      while (lo < hi) { const m = (lo + hi + 1) >> 1; if (startOf(m) <= i) lo = m; else hi = m - 1; }
      const x = lo;
      let hit = false;
      if (opts.keys && p.keyS[x] >= 0 && i >= p.keyS[x] && i + nl <= p.keyE[x]) hit = true;
      else if (opts.values && p.type[x] !== T_ARR && p.type[x] !== T_OBJ && i >= p.valS[x] && i + nl <= p.valE[x]) hit = true;
      if (hit && x !== last) {
        ids.push(x); last = x; this.searchHits.add(x);
        if (ids.length >= CAP) { capped = true; break; }
      }
    }
    return { ids, capped };
  }

  // ---------- tables ----------

  tableInfo(id: number): TableInfo {
    const p = this.p;
    const cols: string[] = [];
    const seen = new Set<string>();
    let hasPrim = false;
    const ch = this.children(id);
    const lim = Math.min(ch.length, 200_000);
    for (let r = 0; r < lim && cols.length < 300; r++) {
      const c = ch[r];
      if (p.type[c] !== T_OBJ) { hasPrim = true; continue; }
      let x = c + 1;
      while (x < p.end[c]) {
        const k = this.keyOf(x)!;
        if (!seen.has(k)) { seen.add(k); cols.push(k); }
        x = p.end[x];
      }
    }
    return { id, rows: ch.length, cols, hasValueCol: hasPrim, path: this.path(id) };
  }

  private cellOf(x: number): Cell {
    const p = this.p, t = p.type[x];
    let v: string;
    if (t === T_OBJ) {
      const nt = this.newtonsoft(x).nt;
      v = nt ? nt : '{' + p.nchild[x] + '}';
    } else if (t === T_ARR) v = '[' + p.nchild[x] + ']';
    else v = this.preview(x);
    return { id: x, t, v };
  }

  private sortKey(x: number): number | string {
    const p = this.p, t = p.type[x];
    if (t === T_NUM) { const n = Number(decodeRaw(p.bytes, p.valS[x], p.valE[x])); return isNaN(n) ? -Infinity : n; }
    if (t === T_STR) return this.strValue(x, 400).toLowerCase();
    if (t === T_TRUE) return 1;
    if (t === T_FALSE) return 0;
    if (t === T_NULL) return -Infinity;
    return p.nchild[x];
  }

  tableRows(id: number, start: number, count: number, cols: string[], sortCol: string | null, desc: boolean): TableRow[] {
    const p = this.p;
    const ch = this.children(id);
    let order: Int32Array | null = null;
    if (sortCol !== null) {
      const key = id + '|' + sortCol + '|' + desc;
      order = this.tableSort.get(key) ?? null;
      if (!order) {
        const keys: (number | string | null)[] = new Array(ch.length);
        for (let r = 0; r < ch.length; r++) {
          const c = ch[r];
          let found: number | string | null = null;
          if (sortCol === '' ) { if (p.type[c] !== T_OBJ) found = this.sortKey(c); }
          else if (p.type[c] === T_OBJ) {
            let x = c + 1;
            while (x < p.end[c]) { if (this.keyOf(x) === sortCol) { found = this.sortKey(x); break; } x = p.end[x]; }
          }
          keys[r] = found;
        }
        const idx = Array.from({ length: ch.length }, (_, k) => k);
        const cmp = (a: number, b: number) => {
          const ka = keys[a], kb = keys[b];
          if (ka === null && kb === null) return a - b;
          if (ka === null) return 1;
          if (kb === null) return -1;
          let r = 0;
          if (typeof ka === 'number' && typeof kb === 'number') r = ka - kb;
          else r = String(ka) < String(kb) ? -1 : String(ka) > String(kb) ? 1 : 0;
          if (desc) r = -r;
          return r || a - b;
        };
        idx.sort(cmp);
        order = Int32Array.from(idx);
        this.tableSort.set(key, order);
      }
    }
    const out: TableRow[] = [];
    const endR = Math.min(ch.length, start + count);
    const colIdx = new Map(cols.map((k, i) => [k, i]));
    for (let r = start; r < endR; r++) {
      const ri = order ? order[r] : r;
      const c = ch[ri];
      const cells: (Cell | null)[] = new Array(cols.length).fill(null);
      let value: Cell | null = null;
      if (p.type[c] === T_OBJ) {
        let x = c + 1;
        while (x < p.end[c]) {
          const k = this.keyOf(x)!;
          const ci = colIdx.get(k);
          if (ci !== undefined) cells[ci] = this.cellOf(x);
          x = p.end[x];
        }
      } else value = this.cellOf(c);
      out.push({ id: c, i: ri, cells, value });
    }
    return out;
  }

  // ---------- text access ----------

  lineCount() { return this.p.lineStarts.length; }

  lines(start: number, count: number): string[] {
    const p = this.p, ls = p.lineStarts, out: string[] = [];
    const endL = Math.min(ls.length, start + count);
    for (let l = start; l < endL; l++) {
      const s = ls[l];
      let e = l + 1 < ls.length ? ls[l + 1] - 1 : p.bytes.length;
      if (e > s && p.bytes[e - 1] === 0x0d) e--;
      out.push(decodeRaw(p.bytes, s, Math.min(e, s + 4000)) + (e - s > 4000 ? ' …' : ''));
    }
    return out;
  }

  fullText(): string | null {
    if (this.p.bytes.length > 16 * 1024 * 1024) return null;
    return decodeRaw(this.p.bytes, 0, this.p.bytes.length);
  }

  hexRows(start: number, count: number): { off: number; hex: string; asc: string }[] {
    const b = this.rawPayload, out = [];
    for (let r = start; r < start + count; r++) {
      const off = r * 16;
      if (off >= b.length) break;
      let hex = '', asc = '';
      for (let k = 0; k < 16; k++) {
        if (off + k < b.length) {
          const c = b[off + k];
          hex += c.toString(16).padStart(2, '0') + (k === 7 ? '  ' : ' ');
          asc += c >= 0x20 && c < 0x7f ? String.fromCharCode(c) : '·';
        } else hex += '   ';
      }
      out.push({ off, hex, asc });
    }
    return out;
  }

  // ---------- serialization ----------

  serialize(root: number, indent: string | null, eol: string): Uint8Array {
    const p = this.p, b = p.bytes;
    let buf = new Uint8Array(Math.max(1024, (p.valE[root] - p.valS[root]) * (indent === null ? 1 : 2)));
    let n = 0;
    const ensure = (k: number) => {
      if (n + k <= buf.length) return;
      let nl = buf.length * 2; while (nl < n + k) nl *= 2;
      const nb = new Uint8Array(nl); nb.set(buf.subarray(0, n)); buf = nb;
    };
    const put = (s: number, e: number) => { ensure(e - s); buf.set(b.subarray(s, e), n); n += e - s; };
    const putStr = (s: string) => { const u = enc.encode(s); ensure(u.length); buf.set(u, n); n += u.length; };
    const putKey = (x: number) => {
      const s = p.keyS[x], e = p.keyE[x];
      if (b[s] === 0x22) put(s, e); else putStr(JSON.stringify(decodeStringToken(b, s, e)));
    };
    const putPrim = (x: number) => {
      if (p.type[x] === T_STR && b[p.valS[x]] === 0x27) putStr(JSON.stringify(decodeStringToken(b, p.valS[x], p.valE[x])));
      else put(p.valS[x], p.valE[x]);
    };
    const nlIndent = (d: number) => { if (indent === null) return; putStr(eol); for (let k = 0; k < d; k++) putStr(indent); };
    const baseDepth = p.depth[root];
    // iterative walk
    const stack: { id: number; next: number; first: boolean }[] = [];
    const open = (x: number) => {
      const t = p.type[x];
      if (isContainer(t)) {
        putStr(t === T_OBJ ? '{' : '[');
        if (p.nchild[x] === 0) { putStr(t === T_OBJ ? '}' : ']'); return; }
        stack.push({ id: x, next: x + 1, first: true });
      } else putPrim(x);
    };
    open(root);
    while (stack.length) {
      const top = stack[stack.length - 1];
      if (top.next >= p.end[top.id]) {
        stack.pop();
        nlIndent(p.depth[top.id] - baseDepth);
        putStr(p.type[top.id] === T_OBJ ? '}' : ']');
        continue;
      }
      const x = top.next;
      top.next = p.end[x];
      if (!top.first) putStr(',');
      top.first = false;
      nlIndent(p.depth[x] - baseDepth);
      if (p.type[top.id] === T_OBJ) { putKey(x); putStr(indent === null ? ':' : ': '); }
      open(x);
    }
    return buf.slice(0, n);
  }

  // ---------- editing ----------

  canEdit() { return this.kind === 'json' && !this.p.error && !this.readOnly(); }

  /** i18n key explaining why the document cannot be changed at all (a read-only codec), or null. */
  readOnly(): string | null {
    if (this.layers.some(l => l.codec?.readOnly)) return 'readonly_nrbf';
    if (this.layers.some(l => l.cipher?.mac && !l.cipher.mac.key)) return 'readonly_mac';
    return null;
  }

  private expandedIds(): Int32Array {
    const out: number[] = [];
    for (let x = 0; x < this.expanded.length; x++) if (this.expanded[x]) out.push(x);
    return Int32Array.from(out);
  }

  private memberStart(x: number) { return this.p.keyS[x] >= 0 ? this.p.keyS[x] : this.p.valS[x]; }

  private lineIndentAt(off: number): string | null {
    const p = this.p;
    const l = lineOf(p.lineStarts, off);
    const s = p.lineStarts[l - 1];
    let ind = '';
    for (let k = s; k < off; k++) {
      const c = p.bytes[k];
      if (c === 0x20 || c === 0x09) ind += String.fromCharCode(c); else return null;
    }
    return ind;
  }

  private skipWsComments(i: number): number {
    const b = this.p.bytes;
    for (;;) {
      while (i < b.length && (b[i] === 0x20 || b[i] === 0x0a || b[i] === 0x0d || b[i] === 0x09)) i++;
      if (b[i] === 0x2f && b[i + 1] === 0x2f) { while (i < b.length && b[i] !== 0x0a) i++; continue; }
      if (b[i] === 0x2f && b[i + 1] === 0x2a) { i += 2; while (i < b.length - 1 && !(b[i] === 0x2a && b[i + 1] === 0x2f)) i++; i += 2; continue; }
      return i;
    }
  }

  validateValue(text: string): { ok: boolean; error?: { code: string; line: number; col: number; extra?: string } } {
    const r = parse(enc.encode(text));
    if (r.error) return { ok: false, error: { code: r.error.code, line: r.error.line, col: r.error.col, extra: r.error.extra } };
    return { ok: true };
  }

  apply(op: EditOp): { ok: boolean; error?: string; select?: number } {
    if (op.op === 'replaceText') {
      if (this.readOnly()) return { ok: false, error: 'err_cannot_edit' };
      const ins = enc.encode(op.text);
      return this.splice(0, this.p.bytes.length, ins, 0, this.p.count, true);
    }
    if (!this.canEdit()) return { ok: false, error: 'err_cannot_edit' };
    const p = this.p;
    switch (op.op) {
      case 'format': {
        const ins = this.serialize(0, op.indent ?? this.indentUnit, this.eol);
        const out = new Uint8Array(ins.length + this.eol.length); out.set(ins); out.set(enc.encode(this.eol), ins.length);
        return this.splice(0, p.bytes.length, out, 0, 0, false, true);
      }
      case 'minify': {
        const ins = this.serialize(0, null, '');
        return this.splice(0, p.bytes.length, ins, 0, 0, false, true);
      }
      case 'setValue': {
        const v = this.validateValue(op.text);
        if (!v.ok) return { ok: false, error: 'err_invalid_value' };
        let text = op.text;
        if (text.includes('\n')) {
          const ind = this.lineIndentAt(this.memberStart(op.id));
          if (ind !== null) text = text.replace(/\r?\n/g, this.eol + ind);
        }
        return this.splice(p.valS[op.id], p.valE[op.id], enc.encode(text), op.id, p.end[op.id], false, false, op.id, true);
      }
      case 'rename': {
        if (p.keyS[op.id] < 0) return { ok: false, error: 'err_cannot_edit' };
        const par = p.parent[op.id];
        for (const c of this.children(par)) if (c !== op.id && this.keyOf(c) === op.key) return { ok: false, error: 'err_dup_key' };
        return this.splice(p.keyS[op.id], p.keyE[op.id], enc.encode(JSON.stringify(op.key)), 0, 0, false, true, op.id);
      }
      case 'delete': {
        const id = op.id, par = p.parent[id];
        if (par < 0) return { ok: false, error: 'err_cannot_edit' };
        const sibs = this.children(par);
        const k = p.sib[id];
        let s: number, e: number;
        if (k + 1 < sibs.length) { s = this.memberStart(id); e = this.memberStart(sibs[k + 1]); }
        else if (k > 0) { s = p.valE[sibs[k - 1]]; e = p.valE[id]; }
        else { s = p.valS[par] + 1; e = p.valE[par] - 1; }
        const sel = k + 1 < sibs.length ? id : k > 0 ? sibs[k - 1] : par;
        return this.splice(s, e, new Uint8Array(0), id, p.end[id], false, false, sel);
      }
      case 'add': {
        const par = op.parent;
        const t = p.type[par];
        if (t !== T_OBJ && t !== T_ARR) return { ok: false, error: 'err_cannot_edit' };
        const v = this.validateValue(op.text);
        if (!v.ok) return { ok: false, error: 'err_invalid_value' };
        if (t === T_OBJ) {
          if (op.key === undefined) return { ok: false, error: 'err_cannot_edit' };
          for (const c of this.children(par)) if (this.keyOf(c) === op.key) return { ok: false, error: 'err_dup_key' };
        }
        const sep = this.minified ? ':' : ': ';
        let member = (t === T_OBJ ? JSON.stringify(op.key) + sep : '') + op.text;
        const sibs = this.children(par);
        let s: number, e: number, ins: string;
        if (sibs.length) {
          const last = sibs[sibs.length - 1];
          const ms = this.memberStart(last);
          const ind = this.lineIndentAt(ms);
          const inline = ind === null || lineOf(p.lineStarts, ms) === lineOf(p.lineStarts, p.valS[par]);
          if (!inline && member.includes('\n')) member = member.replace(/\r?\n/g, this.eol + ind);
          const after = this.skipWsComments(p.valE[last]);
          const glue = inline ? (this.minified ? '' : ' ') : this.eol + ind;
          if (p.bytes[after] === 0x2c) { s = e = after + 1; ins = glue + member + ','; }
          else { s = e = p.valE[last]; ins = ',' + glue + member; }
        } else {
          s = p.valS[par] + 1; e = p.valE[par] - 1;
          if (this.minified) ins = member;
          else {
            const own = this.lineIndentAt(this.memberStart(par)) ?? '';
            const ind = own + this.indentUnit;
            member = member.replace(/\r?\n/g, this.eol + ind);
            ins = this.eol + ind + member + this.eol + own;
          }
        }
        // new node will get id = old end[par]
        const newId = p.end[par];
        const r = this.splice(s, e, enc.encode(ins), newId, newId, false, false, newId);
        if (r.ok) this.toggle(par, true);
        return r;
      }
    }
    return { ok: false, error: 'err_cannot_edit' };
  }

  private splice(s: number, e: number, ins: Uint8Array, a: number, b: number, full: boolean, sameShape = false, select?: number, keepA = false): { ok: boolean; select?: number } {
    const old = this.p.bytes;
    const entry: UndoEntry = {
      start: s, removed: old.slice(s, e), inserted: ins, regionA: a, regionB: b, full,
      expandedBefore: this.expandedIds(),
    };
    this.doSplice(entry, sameShape, keepA);
    this.undo.push(entry);
    if (this.undo.length > 200) this.undo.shift();
    this.redo = [];
    return { ok: true, select: select !== undefined && select < this.p.count ? select : undefined };
  }

  /** After a reparse: new expansion state, new version, stale search hits dropped. */
  private commitStructure(expanded: Uint8Array) {
    this.expanded = expanded;
    this.version++;
    this.searchHits = new Set();
    this.rebuildVis();
  }

  private doSplice(en: UndoEntry, sameShape: boolean, keepA: boolean) {
    const old = this.p.bytes;
    const oldCount = this.p.count;
    const oldExp = this.expanded;
    this.reparse(spliceBytes(old, en.start, en.removed.length, en.inserted));
    const count = this.p.count;
    const ex = new Uint8Array(count);
    if (en.full) {
      if (count) ex[0] = 1;
    } else if (sameShape) {
      ex.set(oldExp.subarray(0, Math.min(count, oldExp.length)));
    } else {
      const delta = count - oldCount;
      const A = en.regionA, B = en.regionB;
      for (let x = 0; x < Math.min(A, oldExp.length); x++) ex[x] = oldExp[x];
      if (keepA && A < count && oldExp[A]) ex[A] = 1;
      for (let x = B; x < oldExp.length; x++) if (oldExp[x] && x + delta < count && x + delta >= 0) ex[x + delta] = 1;
    }
    this.commitStructure(ex);
  }

  doUndo(): boolean {
    const en = this.undo.pop();
    if (!en) return false;
    const inv: UndoEntry = { ...en, removed: en.inserted, inserted: en.removed };
    this.reparse(spliceBytes(this.p.bytes, inv.start, inv.removed.length, inv.inserted));
    const ex = new Uint8Array(this.p.count);
    for (const x of en.expandedBefore) if (x < ex.length) ex[x] = 1;
    if (ex.length) ex[0] = 1;
    this.commitStructure(ex);
    this.redo.push(en);
    return true;
  }

  doRedo(): boolean {
    const en = this.redo.pop();
    if (!en) return false;
    en.expandedBefore = this.expandedIds();
    const sameShape = !en.full && en.regionA === 0 && en.regionB === 0;
    this.doSplice(en, sameShape, true);
    this.undo.push(en);
    return true;
  }

  /** The file to save. `plain` gives the JSON text alone (export of a read-only binary format). */
  async output(plain = false): Promise<Uint8Array> {
    const out = plain ? this.p.bytes : await reapply(this.layers, this.p.bytes);
    // the result is transferred to the UI thread: never hand over our own buffer
    return out.buffer === this.p.bytes.buffer ? out.slice() : out;
  }

  info(): DocInfo {
    const p = this.p;
    return {
      name: this.name, fileSize: this.fileSize, payloadSize: p.bytes.length || this.rawPayload.length,
      layers: this.layers.map(l => l.type), kind: this.kind, count: p.count,
      error: p.error, issues: p.issues, warningCount: p.warningCount, nonStandard: p.nonStandard,
      lineCount: p.lineStarts.length, parseMs: Math.round(this.parseMs), visCount: this.vis.length,
      dirty: this.version !== this.savedVersion, canUndo: this.undo.length > 0, canRedo: this.redo.length > 0,
      version: this.version, eol: this.eol === '\r\n' ? 'CRLF' : 'LF', indent: this.minified ? null : this.indentUnit,
      editable: this.canEdit(), rootType: p.count ? p.type[0] : -1,
      cipher: this.cipherInfo(), readOnly: this.readOnly(),
    };
  }

  private cipherInfo(): CipherInfo | null {
    const c = this.layers.find(l => l.cipher)?.cipher;
    return c ? { mode: c.mode, keyForm: c.keyForm, ivSource: c.ivSource, padding: c.padding, mac: c.mac ? (c.mac.key ? '' : 'unknown-') + c.mac.hash.replace('-', '').toLowerCase() : null } : null;
  }
}
