// Base64 (standard and URL-safe alphabets) on byte arrays: used by the layer
// detection, the key forms of unlock.ts and the binary codecs (bytes shown as Base64).

const B64 = new Uint8Array(256);
for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=-_') B64[ch.charCodeAt(0)] = 1;

export function looksLikeBase64(b: Uint8Array): boolean {
  if (b.length < 8) return false;
  let n = 0;
  const lim = Math.min(b.length, 1 << 16);
  for (let i = 0; i < lim; i++) {
    const c = b[i];
    if (c === 0x0a || c === 0x0d || c === 0x20 || c === 0x09) continue;
    if (!B64[c]) return false;
    n++;
  }
  return n >= 8;
}

export function decodeBase64(b: Uint8Array): Uint8Array | null {
  try {
    let s = new TextDecoder().decode(b).replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch { return null; }
}

export function encodeBase64(b: Uint8Array): Uint8Array {
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < b.length; i += CH) s += String.fromCharCode(...b.subarray(i, i + CH));
  return new TextEncoder().encode(btoa(s));
}

/** Base64 text of some bytes, as a string. */
export const toBase64 = (b: Uint8Array) => new TextDecoder().decode(encodeBase64(b));

/** Bytes of a Base64 string written by the user; throws (codec error) when it is not Base64. */
export function fromBase64(s: string): Uint8Array {
  if (!s) return new Uint8Array(0);
  const b = decodeBase64(new TextEncoder().encode(s));
  if (!b) throw new Error('err_codec_base64');
  return b;
}
