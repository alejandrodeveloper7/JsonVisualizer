// Codec layer: self-describing binary formats shown and edited as JSON.
// detect() turns the payload into JSON text and records a codec layer;
// reapply() turns the edited JSON back into the same binary format on save.

import type { PayloadKind } from './detect';
import { readJson, writeJson, JVal } from './jval';
import { decodeMsgpack, encodeMsgpack, unwrapLz4, wrapLz4, Lz4Mode } from './msgpack';
import { decodeBplist, encodeBplist } from './bplist';
import { decodeNrbf } from './nrbf';
import { Schema, decodeWithSchema, encodeWithSchema } from './schema';

export type CodecType = 'msgpack' | 'bplist' | 'nrbf' | 'schema';

/** What a codec layer needs to write the file back. `readOnly` codecs cannot be saved; `schema` is the user's BinaryWriter schema. */
export interface CodecParams { type: CodecType; f32: boolean; readOnly: boolean; schema?: Schema; lz4?: Lz4Mode; }

const enc = new TextEncoder();

/** JSON text of a binary payload, or null when the kind has no codec or the data does not decode. */
export function decodeCodec(kind: PayloadKind, b: Uint8Array): { params: CodecParams; json: Uint8Array } | null {
  try {
    let value: JVal, params: CodecParams;
    if (kind === 'messagepack') {
      let r = decodeMsgpack(b);
      const lz = unwrapLz4(r.value); // MessagePack-CSharp with Lz4BlockArray / Lz4Block compression
      if (lz) r = decodeMsgpack(lz.raw);
      value = r.value; params = { type: 'msgpack', f32: r.info.f32, readOnly: false, lz4: lz?.mode };
    }
    else if (kind === 'bplist') { const r = decodeBplist(b); value = r.value; params = { type: 'bplist', f32: r.info.f32, readOnly: false }; }
    else if (kind === 'binaryformatter') { value = decodeNrbf(b).value; params = { type: 'nrbf', f32: false, readOnly: true }; }
    else return null;
    return { params, json: enc.encode(writeJson(value)) };
  } catch {
    return null; // not decodable: the file stays in the hex view
  }
}

/** JSON text of a BinaryWriter payload read with the user's schema. Throws SchemaError (with the field and offset). */
export function decodeSchemaCodec(schema: Schema, b: Uint8Array): { params: CodecParams; json: Uint8Array } {
  return { params: { type: 'schema', f32: false, readOnly: false, schema }, json: enc.encode(writeJson(decodeWithSchema(schema, b))) };
}

/** Binary bytes of the edited JSON text. Throws `err_codec_*` messages the UI translates. */
export function encodeCodec(p: CodecParams, json: Uint8Array): Uint8Array {
  if (p.readOnly) throw new Error('err_codec_readonly');
  const v = readJson(json);
  if (p.type === 'schema') return encodeWithSchema(p.schema!, v);
  if (p.type === 'msgpack') { const raw = encodeMsgpack(v, p); return p.lz4 ? wrapLz4(raw, p.lz4) : raw; }
  return encodeBplist(v, p);
}
