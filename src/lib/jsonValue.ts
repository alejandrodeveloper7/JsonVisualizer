// The one place that turns what the user typed into a JSON literal.
// Used by the detail panel (explicit type) and by table cells (type inferred).
import { T_NULL, T_FALSE, T_TRUE, T_NUM, T_STR, T_ARR } from '../core/parser';

export type EType = 'string' | 'number' | 'boolean' | 'null' | 'object' | 'array';
export const ETYPES: EType[] = ['string', 'number', 'boolean', 'null', 'object', 'array'];

/** Numbers as the parser accepts them, including NaN/Infinity (Newtonsoft writes them). See ADR-013. */
export const NUM_RE = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$|^-?Infinity$|^NaN$/;
export const isNumberText = (s: string) => NUM_RE.test(s.trim());

/** Editor type of a parser node type. */
export function etypeOf(t: number): EType {
  switch (t) {
    case T_STR: return 'string';
    case T_NUM: return 'number';
    case T_NULL: return 'null';
    case T_FALSE: case T_TRUE: return 'boolean';
    case T_ARR: return 'array';
    default: return 'object';
  }
}

/** i18n key of the type's name ("t0"…"t6"). */
export function etypeLabelKey(e: EType): string {
  return { string: 't4', number: 't3', boolean: 't1', null: 't0', array: 't5', object: 't6' }[e];
}

/** Literal for a value of a chosen type, or null when the text is not valid for it. */
export function toJsonLiteral(type: EType, text: string): string | null {
  switch (type) {
    case 'string': return JSON.stringify(text);
    case 'number': return isNumberText(text) ? text.trim() : null;
    case 'boolean': return text.trim() === 'true' ? 'true' : 'false';
    case 'null': return 'null';
    case 'object': return '{}';
    case 'array': return '[]';
  }
}

/**
 * Literal for a value typed in place of an existing one (table cells): a string stays a string;
 * anything else may become a number, true, false or null.
 */
export function inferJsonLiteral(nodeType: number, text: string): string | null {
  if (nodeType === T_STR) return JSON.stringify(text);
  const s = text.trim();
  if (s === 'true' || s === 'false' || s === 'null') return s;
  return isNumberText(s) ? s : null;
}
