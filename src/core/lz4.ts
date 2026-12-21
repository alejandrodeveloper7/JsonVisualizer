// LZ4 block format (no frame): what MessagePack-CSharp uses for Lz4Block / Lz4BlockArray.
// Decompression checks every bound; compression is a simple greedy matcher (valid LZ4, decent ratio).

/** Decompresses one LZ4 block whose uncompressed size is known. Throws on malformed input. */
export function lz4Decompress(src: Uint8Array, outLen: number): Uint8Array {
  if (outLen < 0 || outLen > 1 << 30) throw new Error('lz4 size');
  const out = new Uint8Array(outLen);
  let ip = 0, op = 0;
  const len = (base: number) => {
    let n = base;
    if (base === 15) for (;;) { if (ip >= src.length) throw new Error('lz4'); const c = src[ip++]; n += c; if (c !== 255) break; }
    return n;
  };
  while (ip < src.length) {
    const token = src[ip++];
    const lit = len(token >> 4);
    if (ip + lit > src.length || op + lit > outLen) throw new Error('lz4 literals');
    out.set(src.subarray(ip, ip + lit), op); ip += lit; op += lit;
    if (ip >= src.length) break; // the last sequence has literals only
    if (ip + 2 > src.length) throw new Error('lz4');
    const off = src[ip] | (src[ip + 1] << 8); ip += 2;
    const m = len(token & 15) + 4;
    if (off === 0 || off > op || op + m > outLen) throw new Error('lz4 match');
    for (let k = 0; k < m; k++, op++) out[op] = out[op - off]; // byte by byte: matches may overlap
  }
  if (op !== outLen) throw new Error('lz4 short');
  return out;
}

const MIN_MATCH = 4, LAST_LITERALS = 5, MF_LIMIT = 12, HASH_BITS = 16;

export function lz4Compress(src: Uint8Array): Uint8Array {
  const n = src.length;
  const out = new Uint8Array(n + Math.ceil(n / 255) + 16);
  const table = new Int32Array(1 << HASH_BITS).fill(-1);
  const dv = new DataView(src.buffer, src.byteOffset, src.byteLength);
  const hash = (p: number) => (Math.imul(dv.getUint32(p, true), 2654435761) >>> (32 - HASH_BITS));
  let op = 0, anchor = 0, ip = 0;
  const putLen = (l: number) => { while (l >= 255) { out[op++] = 255; l -= 255; } out[op++] = l; };
  const seq = (litEnd: number, off: number, mlen: number) => {
    const lit = litEnd - anchor;
    const tokenPos = op++;
    out[tokenPos] = (Math.min(lit, 15) << 4) | (mlen >= 0 ? Math.min(mlen - MIN_MATCH, 15) : 0);
    if (lit >= 15) putLen(lit - 15);
    out.set(src.subarray(anchor, litEnd), op); op += lit;
    if (mlen < 0) return;
    out[op++] = off & 0xff; out[op++] = off >> 8;
    if (mlen - MIN_MATCH >= 15) putLen(mlen - MIN_MATCH - 15);
  };
  if (n >= MF_LIMIT + 1) {
    const limit = n - MF_LIMIT;
    while (ip < limit) {
      const h = hash(ip), cand = table[h];
      table[h] = ip;
      if (cand >= 0 && ip - cand <= 0xffff && dv.getUint32(cand, true) === dv.getUint32(ip, true)) {
        let m = MIN_MATCH;
        while (ip + m < n - LAST_LITERALS && src[cand + m] === src[ip + m]) m++;
        seq(ip, ip - cand, m);
        ip += m; anchor = ip;
        continue;
      }
      ip++;
    }
  }
  seq(n, 0, -1);
  return out.slice(0, op);
}
