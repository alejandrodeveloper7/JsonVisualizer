// Tolerant JSON parser that builds a compact, index-based tree over the raw bytes.
// Nodes are stored in preorder: the subtree of node i spans ids [i, end[i]).
// Accepts (with warnings): comments, trailing commas, NaN/Infinity, single-quoted
// strings, unquoted keys, leading zeros, hex numbers, leading '+'.

export const T_NULL = 0, T_FALSE = 1, T_TRUE = 2, T_NUM = 3, T_STR = 4, T_ARR = 5, T_OBJ = 6;
export type NodeType = 0 | 1 | 2 | 3 | 4 | 5 | 6;
/** Arrays and objects: the node types that have children. */
export const isContainer = (t: number) => t === T_ARR || t === T_OBJ;

export interface Issue {
  kind: 'error' | 'warning';
  code: string;          // i18n key
  offset: number;        // byte offset
  line: number;          // 1-based
  col: number;           // 1-based (characters)
  extra?: string;
}

export interface Parsed {
  bytes: Uint8Array;
  count: number;
  type: Uint8Array;
  parent: Int32Array;
  end: Int32Array;
  nchild: Int32Array;
  sib: Int32Array;      // index within parent
  depth: Uint16Array;
  keyS: Int32Array;     // -1 when the node has no key (array element / root)
  keyE: Int32Array;
  valS: Int32Array;
  valE: Int32Array;
  lineStarts: Int32Array;
  issues: Issue[];
  error: Issue | null;
  warningCount: number;
  nonStandard: boolean;
}

const MAX_ISSUES = 500;

function isWs(c: number) { return c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09; }
function isDigit(c: number) { return c >= 0x30 && c <= 0x39; }
function isIdStart(c: number) { return (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a) || c === 0x5f || c === 0x24 || c >= 0x80; }
function isIdPart(c: number) { return isIdStart(c) || isDigit(c); }
function isHex(c: number) { return isDigit(c) || (c >= 0x41 && c <= 0x46) || (c >= 0x61 && c <= 0x66); }

export function computeLineStarts(bytes: Uint8Array): Int32Array {
  let n = 1;
  for (let i = 0; i < bytes.length; i++) if (bytes[i] === 0x0a) n++;
  const ls = new Int32Array(n);
  let k = 1;
  for (let i = 0; i < bytes.length; i++) if (bytes[i] === 0x0a) ls[k++] = i + 1;
  return ls;
}

export function lineOf(lineStarts: Int32Array, offset: number): number {
  let lo = 0, hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid] <= offset) lo = mid; else hi = mid - 1;
  }
  return lo + 1;
}

const utf8 = new TextDecoder('utf-8');

export function colOf(bytes: Uint8Array, lineStarts: Int32Array, line: number, offset: number): number {
  const s = lineStarts[line - 1];
  if (offset - s > 4096) return offset - s + 1;
  return utf8.decode(bytes.subarray(s, offset)).length + 1;
}

class ParseError extends Error {
  constructor(public code: string, public offset: number, public extra?: string) { super(code); }
}

export function parse(bytes: Uint8Array): Parsed {
  const len = bytes.length;
  let cap = Math.max(256, Math.min(len >> 2, 1 << 22));
  let type = new Uint8Array(cap), parent = new Int32Array(cap), end = new Int32Array(cap),
    nchild = new Int32Array(cap), sib = new Int32Array(cap), depth = new Uint16Array(cap),
    keyS = new Int32Array(cap), keyE = new Int32Array(cap), valS = new Int32Array(cap), valE = new Int32Array(cap);
  let count = 0;
  const lineStarts = computeLineStarts(bytes);
  const issues: Issue[] = [];
  let warningCount = 0;
  let nonStandard = false;

  const grow = () => {
    const nc = cap * 2;
    const g8 = (a: Uint8Array) => { const b = new Uint8Array(nc); b.set(a); return b; };
    const g16 = (a: Uint16Array) => { const b = new Uint16Array(nc); b.set(a); return b; };
    const g32 = (a: Int32Array) => { const b = new Int32Array(nc); b.set(a); return b; };
    type = g8(type); depth = g16(depth);
    parent = g32(parent); end = g32(end); nchild = g32(nchild); sib = g32(sib);
    keyS = g32(keyS); keyE = g32(keyE); valS = g32(valS); valE = g32(valE);
    cap = nc;
  };

  const mkIssue = (kind: 'error' | 'warning', code: string, offset: number, extra?: string): Issue => {
    const line = lineOf(lineStarts, offset);
    return { kind, code, offset, line, col: colOf(bytes, lineStarts, line, offset), extra };
  };
  const warn = (code: string, offset: number, extra?: string) => {
    nonStandard = true;
    warningCount++;
    if (issues.length < MAX_ISSUES) issues.push(mkIssue('warning', code, offset, extra));
  };

  let i = 0;
  if (len >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) i = 3;

  const skip = () => {
    for (;;) {
      while (i < len && isWs(bytes[i])) i++;
      if (i < len - 1 && bytes[i] === 0x2f) {
        const n = bytes[i + 1];
        if (n === 0x2f) { warn('w_comment', i); i += 2; while (i < len && bytes[i] !== 0x0a) i++; continue; }
        if (n === 0x2a) {
          const st = i; warn('w_comment', i); i += 2;
          while (i < len - 1 && !(bytes[i] === 0x2a && bytes[i + 1] === 0x2f)) i++;
          if (i >= len - 1) throw new ParseError('e_unterminated_comment', st);
          i += 2; continue;
        }
      }
      break;
    }
  };

  const scanString = (): void => {
    const q = bytes[i];
    if (q === 0x27) warn('w_single_quote', i);
    const st = i;
    i++;
    for (;;) {
      if (i >= len) throw new ParseError('e_unterminated_string', st);
      const c = bytes[i];
      if (c === q) { i++; return; }
      if (c === 0x5c) {
        const e = bytes[i + 1];
        if (e === 0x75) {
          for (let k = 2; k < 6; k++) if (!isHex(bytes[i + k])) throw new ParseError('e_bad_escape', i);
          i += 6; continue;
        }
        if (e === 0x22 || e === 0x5c || e === 0x2f || e === 0x62 || e === 0x66 || e === 0x6e || e === 0x72 || e === 0x74) { i += 2; continue; }
        if (e === 0x27 && q === 0x27) { i += 2; continue; }
        if (e === 0x0a || e === 0x0d) { warn('w_line_continuation', i); i += 2; continue; }
        if (i + 1 >= len) throw new ParseError('e_unterminated_string', st);
        warn('w_bad_escape', i); i += 2; continue;
      }
      if (c === 0x0a || c === 0x0d) throw new ParseError('e_newline_in_string', i);
      if (c < 0x20 && c !== 0x09) { warn('w_control_char', i); }
      else if (c === 0x09) { warn('w_control_char', i); }
      i++;
    }
  };

  const matchWord = (w: string): boolean => {
    for (let k = 0; k < w.length; k++) if (bytes[i + k] !== w.charCodeAt(k)) return false;
    const n = bytes[i + w.length];
    return !(n !== undefined && isIdPart(n));
  };

  // Scans a primitive at i; returns type.
  const scanPrimitive = (): NodeType => {
    const c = bytes[i];
    if (c === 0x22 || c === 0x27) { scanString(); return T_STR; }
    if (c === 0x74 && matchWord('true')) { i += 4; return T_TRUE; }
    if (c === 0x66 && matchWord('false')) { i += 5; return T_FALSE; }
    if (c === 0x6e && matchWord('null')) { i += 4; return T_NULL; }
    if (c === 0x4e && matchWord('NaN')) { warn('w_nan', i); i += 3; return T_NUM; }
    if (c === 0x49 && matchWord('Infinity')) { warn('w_nan', i); i += 8; return T_NUM; }
    if (c === 0x2d || c === 0x2b || isDigit(c) || c === 0x2e) {
      const st = i;
      if (c === 0x2b) { warn('w_plus', i); i++; }
      else if (c === 0x2d) i++;
      if (bytes[i] === 0x49 && matchWord('Infinity')) { warn('w_nan', st); i += 8; return T_NUM; }
      if (bytes[i] === 0x4e && matchWord('NaN')) { warn('w_nan', st); i += 3; return T_NUM; }
      if (bytes[i] === 0x30 && (bytes[i + 1] === 0x78 || bytes[i + 1] === 0x58)) {
        warn('w_hex', st); i += 2;
        if (!isHex(bytes[i])) throw new ParseError('e_bad_number', st);
        while (isHex(bytes[i])) i++;
        return T_NUM;
      }
      let intDigits = 0;
      const intStart = i;
      while (isDigit(bytes[i])) { i++; intDigits++; }
      if (intDigits > 1 && bytes[intStart] === 0x30) warn('w_leading_zero', st);
      if (bytes[i] === 0x2e) {
        i++;
        let frac = 0;
        while (isDigit(bytes[i])) { i++; frac++; }
        if (intDigits === 0 || frac === 0) warn('w_number_dot', st);
        if (intDigits === 0 && frac === 0) throw new ParseError('e_bad_number', st);
      } else if (intDigits === 0) throw new ParseError('e_bad_number', st);
      if (bytes[i] === 0x65 || bytes[i] === 0x45) {
        i++;
        if (bytes[i] === 0x2b || bytes[i] === 0x2d) i++;
        if (!isDigit(bytes[i])) throw new ParseError('e_bad_number', st);
        while (isDigit(bytes[i])) i++;
      }
      if (i < len && isIdPart(bytes[i])) throw new ParseError('e_bad_number', st);
      return T_NUM;
    }
    if (i >= len) throw new ParseError('e_unexpected_end', i);
    throw new ParseError('e_unexpected_char', i, describeChar(bytes, i));
  };

  // stack of open container node ids
  const stack: number[] = [];

  const newNode = (t: number, ks: number, ke: number, vs: number) => {
    if (count >= cap) grow();
    const id = count++;
    const p = stack.length ? stack[stack.length - 1] : -1;
    type[id] = t; parent[id] = p; keyS[id] = ks; keyE[id] = ke; valS[id] = vs; valE[id] = vs;
    end[id] = id + 1; nchild[id] = 0; depth[id] = stack.length;
    if (p >= 0) { sib[id] = nchild[p]; nchild[p]++; } else sib[id] = 0;
    return id;
  };

  let error: Issue | null = null;

  try {
    skip();
    if (i >= len) throw new ParseError('e_empty', i);
    let pendKS = -1, pendKE = -1;
    // mode: 0 = expect value, 1 = after value, 2 = expect key (or close) in object, 3 = after open array (value or close)
    let mode = 0;
    for (;;) {
      if (mode === 0 || mode === 3) {
        skip();
        if (mode === 3 && bytes[i] === 0x5d) { // empty array or trailing comma close
          const id = stack.pop()!; valE[id] = i + 1; end[id] = count; i++; mode = 1; continue;
        }
        const c = bytes[i];
        if (c === 0x7b || c === 0x5b) {
          const id = newNode(c === 0x7b ? T_OBJ : T_ARR, pendKS, pendKE, i);
          pendKS = pendKE = -1;
          stack.push(id); i++;
          mode = c === 0x7b ? 2 : 3;
          continue;
        }
        const vs = i;
        const t = scanPrimitive();
        const id = newNode(t, pendKS, pendKE, vs);
        valE[id] = i;
        pendKS = pendKE = -1;
        mode = 1;
        continue;
      }
      if (mode === 2) {
        skip();
        const c = bytes[i];
        if (c === 0x7d) { const id = stack.pop()!; valE[id] = i + 1; end[id] = count; i++; mode = 1; continue; }
        if (c === 0x22 || c === 0x27) { pendKS = i; scanString(); pendKE = i; }
        else if (c !== undefined && isIdStart(c)) {
          warn('w_unquoted_key', i);
          pendKS = i; while (i < len && isIdPart(bytes[i])) i++; pendKE = i;
        } else if (i >= len) throw new ParseError('e_unexpected_end', i);
        else throw new ParseError('e_expected_key', i, describeChar(bytes, i));
        skip();
        if (bytes[i] !== 0x3a) throw new ParseError(i >= len ? 'e_unexpected_end' : 'e_expected_colon', i, describeChar(bytes, i));
        i++;
        mode = 0;
        continue;
      }
      // mode 1: after value
      if (stack.length === 0) {
        skip();
        if (i < len) throw new ParseError('e_trailing', i, describeChar(bytes, i));
        break;
      }
      skip();
      const top = stack[stack.length - 1];
      const isObj = type[top] === T_OBJ;
      const c = bytes[i];
      if (c === 0x2c) {
        const commaAt = i;
        i++; skip();
        const n = bytes[i];
        if ((isObj && n === 0x7d) || (!isObj && n === 0x5d)) { warn('w_trailing_comma', commaAt); }
        mode = isObj ? 2 : 3;
        continue;
      }
      if ((isObj && c === 0x7d) || (!isObj && c === 0x5d)) {
        const id = stack.pop()!; valE[id] = i + 1; end[id] = count; i++; mode = 1; continue;
      }
      if (i >= len) throw new ParseError('e_unexpected_end', i);
      // A value starting on a later line usually means a comma is missing at the end of the previous one
      let back = i - 1;
      while (back > 0 && isWs(bytes[back])) back--;
      const c2 = bytes[i];
      if (lineOf(lineStarts, back) < lineOf(lineStarts, i) && (c2 === 0x22 || c2 === 0x27 || c2 === 0x7b || c2 === 0x5b || isDigit(c2) || c2 === 0x2d || isIdStart(c2))) {
        throw new ParseError('e_missing_comma_eol', back + 1);
      }
      throw new ParseError(isObj ? 'e_expected_comma_obj' : 'e_expected_comma_arr', i, describeChar(bytes, i));
    }
  } catch (e) {
    if (!(e instanceof ParseError)) throw e;
    error = mkIssue('error', e.code, Math.min(e.offset, len), e.extra);
    // close open containers so the partial tree is navigable
    while (stack.length) { const id = stack.pop()!; valE[id] = Math.min(i, len); end[id] = count; }
    issues.unshift(error);
  }

  return {
    bytes, count, type, parent, end, nchild, sib, depth, keyS, keyE, valS, valE,
    lineStarts, issues, error, warningCount, nonStandard,
  };
}

function describeChar(bytes: Uint8Array, i: number): string {
  if (i >= bytes.length) return '';
  const c = bytes[i];
  if (c >= 0x21 && c < 0x7f) return String.fromCharCode(c);
  return '0x' + c.toString(16).padStart(2, '0');
}

// ---- value decoding ----

export function decodeRaw(bytes: Uint8Array, s: number, e: number): string {
  return utf8.decode(bytes.subarray(s, e));
}

export function decodeStringToken(bytes: Uint8Array, s: number, e: number): string {
  const q = bytes[s];
  if (q !== 0x22 && q !== 0x27) return utf8.decode(bytes.subarray(s, e)); // unquoted key
  let hasEsc = false;
  for (let k = s + 1; k < e - 1; k++) if (bytes[k] === 0x5c) { hasEsc = true; break; }
  const raw = utf8.decode(bytes.subarray(s + 1, e - 1));
  if (!hasEsc) return raw;
  let out = '';
  for (let k = 0; k < raw.length; k++) {
    const ch = raw[k];
    if (ch !== '\\') { out += ch; continue; }
    const n = raw[++k];
    switch (n) {
      case 'n': out += '\n'; break;
      case 't': out += '\t'; break;
      case 'r': out += '\r'; break;
      case 'b': out += '\b'; break;
      case 'f': out += '\f'; break;
      case 'u': out += String.fromCharCode(parseInt(raw.substr(k + 1, 4), 16)); k += 4; break;
      case '\n': break;
      case '\r': if (raw[k + 1] === '\n') k++; break;
      default: out += n;
    }
  }
  return out;
}

export function quoteJson(s: string): string {
  return JSON.stringify(s);
}
