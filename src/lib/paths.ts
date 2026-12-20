import type { PathSeg } from '../core/types';

const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const isIdx = (s: PathSeg): s is { i: number } => 'i' in s;

/** `['key with spaces']`, escaping backslashes and single quotes. */
const quotedKey = (k: string) => `['${k.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}']`;

/** Dotted path with `[i]` indexes; `badKey` writes the keys that are not plain identifiers. */
function dotted(segs: PathSeg[], isPlain: (k: string) => boolean, badKey: (k: string) => string): string {
  let out = '';
  for (const s of segs) {
    if (isIdx(s)) out += `[${s.i}]`;
    else if (isPlain(s.k)) out += (out ? '.' : '') + s.k;
    else out += badKey(s.k);
  }
  return out;
}

const plain = (k: string) => IDENT.test(k);

export function jsonPath(segs: PathSeg[]): string {
  const p = dotted(segs, plain, quotedKey);
  return p ? '$' + (p.startsWith('[') ? p : '.' + p) : '$';
}

export function csharpPath(segs: PathSeg[]): string {
  return dotted(segs, k => plain(k) && !k.startsWith('$'), k => `[${JSON.stringify(k)}]`) || 'root';
}

export function selectTokenPath(segs: PathSeg[]): string {
  // as a C# string literal, ready to paste into SelectToken(...)
  return `SelectToken(${JSON.stringify(dotted(segs, plain, quotedKey) || '$')})`;
}

export type PathFormat = 'jsonpath' | 'csharp' | 'selecttoken';

/** Every path format, in menu order: label, i18n key of its menu entry, formatter. */
export const PATH_FORMATS: { id: PathFormat; label: string; menuKey: string; fn: (s: PathSeg[]) => string }[] = [
  { id: 'jsonpath', label: 'JSONPath', menuKey: 'm_copy_jsonpath', fn: jsonPath },
  { id: 'csharp', label: 'C#', menuKey: 'm_copy_csharp', fn: csharpPath },
  { id: 'selecttoken', label: 'SelectToken', menuKey: 'm_copy_selecttoken', fn: selectTokenPath },
];

export function formatPath(f: PathFormat, segs: PathSeg[]) {
  return PATH_FORMATS.find(x => x.id === f)!.fn(segs);
}
