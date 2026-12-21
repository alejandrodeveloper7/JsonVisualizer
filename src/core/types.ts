import type { Issue } from './parser';
import type { LayerType, PayloadKind } from './detect';
import type { IvSource, Padding } from './cipher';

export type CipherMode = 'aes-cbc' | 'aes-ecb' | 'aes-gcm' | 'tdes-cbc' | 'tdes-ecb' | 'r256-cbc' | 'r256-ecb' | 'xor';
/** The only value in this file: the cipher list shared by the worker and the key form. */
export const CIPHER_MODES: CipherMode[] = ['aes-cbc', 'aes-ecb', 'aes-gcm', 'tdes-cbc', 'tdes-ecb', 'r256-cbc', 'r256-ecb', 'xor'];

export type PathSeg = { k: string } | { i: number };

export interface Row {
  id: number;
  d: number;          // depth
  t: number;          // node type
  n: number;          // child count
  x: boolean;         // expanded
  k: string | null;   // key (object member)
  ix: number;         // index in array parent, -1 otherwise
  v: string;          // preview
  tb: boolean;        // array that looks like a table
  hit: boolean;       // search hit
  nt?: string;        // Newtonsoft $type (short)
  nid?: string;       // Newtonsoft $id
  nref?: string;      // Newtonsoft $ref
  nvals?: boolean;    // has $values
}

export interface NodeDetail {
  id: number;
  t: number;
  path: PathSeg[];
  size: number;
  n: number;
  line: number;
  col: number;
  key: string | null;
  inObject: boolean;
  isRoot: boolean;
  tb: boolean;
  value?: string;
  truncated?: boolean;
  embeddedJson?: boolean;
  nt?: string;
  nid?: string;
  nref?: string;
}

export interface DocInfo {
  name: string;
  fileSize: number;
  payloadSize: number;
  layers: LayerType[];
  kind: PayloadKind;
  count: number;
  error: Issue | null;
  issues: Issue[];
  warningCount: number;
  nonStandard: boolean;
  lineCount: number;
  parseMs: number;
  visCount: number;
  dirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  version: number;
  eol: 'CRLF' | 'LF';
  indent: string | null;
  editable: boolean;
  rootType: number;
  /** How the file was decrypted, when it was. Never carries the key. */
  cipher: CipherInfo | null;
  /** i18n key when the whole document is read only (BinaryFormatter); it can only be exported as JSON. */
  readOnly: string | null;
}

/** `mac`: 'sha256' / 'sha1' when an HMAC at the end was verified, 'unknown-…' when its key was not found (read only). */
export interface CipherInfo { mode: CipherMode; keyForm: string; ivSource: IvSource; padding: Padding; mac: string | null; }

/** Why a BinaryWriter schema did not fit: i18n `code`, schema `line`, data `path` and byte `offset`. */
export interface SchemaFail { code: string; line: number; path: string; offset: number; extra: string; }

/** What the user types to open an encrypted save. Only `key` is required. */
export interface UnlockInput {
  key: string;
  salt?: string;
  iv?: string;
  iterations?: number;
  mode?: CipherMode | 'auto';
}

export type EditOp =
  | { op: 'setValue'; id: number; text: string }
  | { op: 'rename'; id: number; key: string }
  | { op: 'delete'; id: number }
  | { op: 'add'; parent: number; key?: string; text: string }
  | { op: 'replaceText'; text: string }
  | { op: 'format'; indent?: string }
  | { op: 'minify' };

export interface SearchOpts { keys: boolean; values: boolean; caseSensitive: boolean; }
export interface SearchResult { ids: number[]; capped: boolean; }

export interface Cell { id: number; t: number; v: string; }
export interface TableInfo { id: number; rows: number; cols: string[]; hasValueCol: boolean; path: PathSeg[]; }
export interface TableRow { id: number; i: number; cells: (Cell | null)[]; value: Cell | null; }

export type { Issue };
