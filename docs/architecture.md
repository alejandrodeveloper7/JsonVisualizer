# Architecture

## Overview

```
┌──────────────── Tauri window (WebView2) ─────────────────┐
│  UI thread (React)                                       │
│   App.tsx ── components/* ── lib/i18n, lib/paths         │
│        │                                                 │
│        ├── lib/host.ts ──invoke──► Rust (src-tauri)      │
│        │                          read_file / write_file │
│        │                          startup_file, open_url │
│        └── lib/rpc.ts ──postMessage──► Web Worker        │
│                                   core/worker.ts         │
│                                   core/detect.ts, codec  │
│                                   core/parser.ts         │
│                                   core/doc.ts            │
└──────────────────────────────────────────────────────────┘
```

## Layers and dependency rules

| Layer | Folder | May import | Never imports |
|---|---|---|---|
| Native | `src-tauri/` | Tauri crates | — |
| Core | `src/core/` | only `src/core/` | React, `lib/`, `components/`, Tauri |
| Bridge | `src/lib/rpc.ts`, `src/lib/host.ts` | `core/types.ts` (types only), Tauri | `components/` |
| Common base | `src/common/` | nothing outside its folder | Anything of this app: it is copied unchanged between apps |
| UI helpers | `src/lib/` | `core/types.ts` (types), `core/parser.ts` (only `T_*` and `isContainer`) | `components/`, `hooks/`, React except types |
| Hooks | `src/hooks/` | `lib/`, React | `components/` |
| Interface | `src/components/`, `src/App.tsx` | `lib/`, `hooks/`, `core/types.ts`, `core/parser.ts` (only `T_*` and `isContainer`) | `core/doc.ts`, `core/detect.ts` |

- The **core** is pure TypeScript and runs in Node for the tests. All data logic lives here.
- **Rust** only reads and writes bytes. It does not interpret files (see ADR-003).
- The **UI** never holds the document in memory: it asks the worker for what it is about to draw (visible rows, cells, lines).

## Flow: open

1. `host.openDialog()` / drag and drop / `startupPath()` → bytes (`Uint8Array`).
2. `core.open(name, bytes)` transfers the buffer to the worker.
3. `detect()` peels layers (BOM, UTF-16, gzip, zlib, Base64) until it recognises the content → `{ layers, payload, kind }`.
4. If `kind === 'json'`, `Doc.load()` calls `parse()` and builds the index. Otherwise the UI shows the Hex view.
5. The UI receives `DocInfo` and asks for rows with `core.rows(start, count)` as it scrolls.

## Flow: open an encrypted save

1. `detect()` classifies the file as `encrypted` (or `binary`/`text` when it is small) and the Hex view shows `UnlockPanel`.
2. `core.unlock({ key, salt?, iv?, iterations?, algo?, mode? })` → the worker retries the bytes it kept from `open()` with `unlockDetection()`.
3. `unlock()` generates candidates (key form × cipher × mode × IV source; `kdf.ts` derives the keys), drops the noisy ones early (32 bytes, 256 bytes, 2 KB and what follows a long bin, the last byte of the last block; ADR-030, ADR-034), reads the padding from the data (ADR-032) and accepts the first one whose result `detect()` recognises and is convincing (JSON first). If the file is Base64 of something encrypted, the Base64 is removed first. If nothing fits, it tries removing an HMAC from the end (ADR-029).
   Block ciphers implement `BlockCipher` (`core/block.ts`, which also holds the modes and paddings); `cipher.ts` picks the right one from the mode (`algorithm-mode`); RC4 and XXTEA live in `stream.ts`. The interface names ciphers and layers with `lib/cipherText.ts`.
4. The resulting detection is `outer layers + { type: 'aes-cbc', cipher } + inner layers`, and it opens like any JSON.
   If an HMAC was found without its key, the file is read-only and `InfoBar` shows `MacKeyForm`: `core.addMacKey(text)` unlocks again with the same input and that text as the signature key, and swaps the document only if the signature verifies (ADR-037).
5. On save, `reapply()` calls `encryptWith()` for that layer. The key lives only in the worker (in the `Layer`, and the typed input in memory while the file is open, for `addMacKey`); `DocInfo.cipher` carries the scheme without the key.

## Flow: open a self-describing binary (MessagePack, plist, BinaryFormatter)

1. `classify()` recognises the format by its header (`bplist00`, the NRBF header) or its first byte (MessagePack map/array).
2. `decodeCodec()` turns it into a `JVal` and writes it as JSON indented with 2 spaces. If that fails (damaged file, unsupported record), it returns null and the file stays in the Hex view as before.
3. The detection becomes `outer layers + { type: 'msgpack' | 'bplist' | 'nrbf', codec }` with `kind: 'json'`: `Doc`, views, search, editing and undo work exactly as with JSON.
4. Values with no JSON equivalent become tagged objects: `{"$binary"}`, `{"$ext", "$data"}`, `{"$map"}`, `{"$date"}`, `{"$uid"}`, `{"$set"}` (ADR-022).
5. On save, `reapply()` calls `encodeCodec()`: `readJson()` reparses the edited text and the codec writes the binary. BinaryFormatter is read-only (`DocInfo.readOnly`): the UI swaps Save for Export JSON (`core.output(true)`).

## Flow: read BinaryWriter data with a schema

1. A file with no recognised format (`binary`, `encrypted`…) opens the Hex view with `SchemaPanel` (and `UnlockPanel` if it may be encrypted).
2. `core.readSchema(text)` → the worker runs `parseSchema()` and `decodeSchemaCodec()` on the payload it kept from `open()` (already without gzip/Base64). If it does not fit, it returns a `SchemaFail` with the schema line or the field path and byte; the UI shows it under the form.
3. If it fits, the detection becomes `outer layers + { type: 'schema', codec: { schema } }` and opens as JSON. The schema is stored in `jv.schemas[name]` and applied automatically the next time that file is opened.
4. On save, `encodeWithSchema()` writes the fields in order; fields that hold an array length are rewritten with the real length. "Change schema" (`core.reopen()`) goes back to the Hex view without applying the remembered schema.

## Node model (parser.ts)

A **pre-order** tree over typed arrays, with no object per node:

- `type`, `parent`, `end` (the subtree of `i` is `[i, end[i])`), `nchild`, `sib`, `depth`.
- `keyS/keyE`, `valS/valE`: byte offsets of the key and the value in the original buffer.
- Values are decoded on demand (`decodeStringToken`, `decodeRaw`).
- `lineStarts` maps an offset to a line/column in O(log n).

This way a file of hundreds of MB takes a few times its size in memory and is walked without creating objects.

## Flow: edit

1. The UI sends an `EditOp` (`setValue`, `rename`, `delete`, `add`, `replaceText`, `format`, `minify`).
2. `Doc.apply()` works out the affected byte range and calls `splice(s, e, newBytes, ...)`.
3. `doSplice()` builds the new buffer, **reparses** it and moves the expansion state (`expanded`) by shifting the later ids.
4. An `UndoEntry` is stored (bytes removed and inserted). Undo applies the inverse splice.
5. Not a single byte changes outside the edited range: formatting, key order and comments are kept.

## Flow: save

1. `core.output()` → `reapply(layers, bytes)` applies the layers again in reverse order (e.g. JSON → MessagePack → gzip → Base64). `core.output(true)` returns only the JSON (export).
2. `host.saveToPath(path, bytes, backup)` → Rust `write_file`: makes a `.bak` copy the first time in a session, writes to `.<name>.jv-tmp` and renames it over the file (atomic). If the rename fails, it writes directly.

## Interface composition

`App.tsx` holds the global state (document, selection, view, search) and wires the pieces together:

- **Hooks:** `useStoredState` (preferences in `localStorage`), `useRecentFiles`, `useToast` + `makeCopier`, `useGlobalShortcuts`.
- **Bars:** `InfoBar` (format and errors), `StatusBar`, `SearchBox`, `Welcome`; icons in `Icon.tsx`.
- **Views** (below) and `DetailPanel` receive callbacks; none of them calls another.

## Views

- `TreeView` and `TableView` use `VirtualList`: fixed row height and a scaled scrollbar when there are more rows than the browser can scroll (`MAX_H = 12 M px`).
- `TextView` shows the full text with line numbers and the error line marked.
- `HexView` (in `Misc.tsx`) for unrecognised binaries.
- `DetailPanel` shows and edits the selected node.

## Planned extension points

- **Phase 2 (encryption):** done as a new `LayerType` in `detect.ts` plus its inverse in `reapply()`. The UI asks for the key and it travels through `rpc`.
- **Phase 3 (self-describing binary):** done as a codec layer that produces JSON text (ADR-021), not as a `Parsed` of its own.
- **Phase 3b (BinaryWriter with a schema):** done as the `schema` codec (ADR-024). New schema types: one case in the read and write `prim()` of `schema.ts` and its alias in `ALIASES`.
