# Catalog

An inventory of everything the project uses and offers. **Check it before you create anything new**, and update it in the same change that adds, moves or deletes a piece. Mark with ⚠️ anything that has pending duplicates (see the debt section in `progress.md`). There are none today.

## Dependencies

### JavaScript (`package.json`)
| Package | Version | Use |
|---|---|---|
| `react`, `react-dom` | ^18.3 | Interface |
| `@tauri-apps/api` | ^2.13 | `invoke`, window, webview (only from `lib/host.ts`) |
| `@tauri-apps/plugin-dialog` | ^2.9 | Open/save dialogs (only from `lib/host.ts`) |
| `vite`, `@vitejs/plugin-react` | ^6.4 / ^4.7 | Dev server and build (port 1420) |
| `typescript` | ^7.1 | Types (`npm run build` runs `tsc --noEmit`) |
| `@tauri-apps/cli` | ^2.13 | `npm run tauri dev/build` |
| `esbuild` | ^0.25 | Bundles the tests for Node (`scripts/test.mjs`, `scripts/perf.mjs`, `scripts/samples.mjs`) |

Outside `package.json`: Python 3 + `playwright` (pip) and Chrome for `tests/ui/run.py`.

### Rust (`src-tauri/Cargo.toml`)
| Crate | Use |
|---|---|
| `tauri` 2 | Native shell, IPC |
| `tauri-plugin-dialog` 2 | Native dialogs |
| `tauri-build` 2 | Build script |

Browser APIs the core relies on: `crypto.subtle` (AES-GCM, PBKDF2, SHA, HMAC), `CompressionStream`/`DecompressionStream` (gzip, deflate), `TextEncoder`/`TextDecoder`, Web Workers with transferable buffers.

## Systems

| System | Where | What it offers | Reuse it for |
|---|---|---|---|
| Tolerant parser | `core/parser.ts` → `parse(bytes)` | `Parsed` index in typed arrays, `Issue[]` with line/column | Any validation of JSON text (also single values: `Doc.validateValue`) |
| Layer detection | `core/detect.ts` → `detect()`, `reapply()` | Removes and restores BOM, UTF-16, gzip, zlib, Base64; classifies the payload (`looksBinary` keeps encrypted data from being taken for text; `isBareNumber` keeps Base64 that starts with a digit from being taken for JSON) | New layers |
| Binary codecs | `core/codec.ts` → `decodeCodec`, `encodeCodec`; `core/msgpack.ts`, `core/bplist.ts`, `core/nrbf.ts`; shared tree in `core/jval.ts` | MessagePack and binary plist ⇄ JSON (read and save), BinaryFormatter → JSON (read only, nothing is run). A `codec` layer at the end of `layers` | Any new self-describing binary format: a `decodeX`/`encodeX` to `JVal` and its case in `codec.ts` |
| Encryption | `core/block.ts`, `core/aes.ts`, `core/des.ts`, `core/rc2.ts`, `core/blowfish.ts`, `core/stream.ts`, `core/md5.ts`, `core/kdf.ts`, `core/cipher.ts`, `core/unlock.ts`; display text in `lib/cipherText.ts` | Pure block ciphers (AES, Rijndael-192/256, DES/TripleDES, RC2, Blowfish) with ECB, CBC, CFB-8, CFB, OFB and CTR and the .NET paddings; AES-GCM with WebCrypto; RC4, XXTEA, XOR; hashes, PBKDF2 and PasswordDeriveBytes; HMAC at the end; finding the scheme from the key | A new block cipher: its `BlockCipher`, its entry in `BLOCK_SIZE`/`MAKE` in `cipher.ts`, in `BlockAlgo`/`CIPHER_ALGOS` in `types.ts` and in `BLOCK_ALGOS` in `unlock.ts`, and its `alg_*` name in i18n |
| Document model | `core/doc.ts` → `class Doc` | Visible rows, expansion, search, tables, paths, Newtonsoft, editing by splice, undo/redo, serialization | Any operation on the open document |
| Worker RPC | `core/worker.ts` + `lib/rpc.ts` → `core.*` | Typed async calls to the `Doc`, transfers `Uint8Array` | Every new core operation: add it to `api` (worker) **and** to `core` (rpc) |
| Host | `lib/host.ts` | Open, save, save as, startup file, title, drag and drop, close, clipboard, `store` | Anything that depends on Tauri or the browser |
| Light persistence | `lib/host.ts` → `store`; `hooks/useStoredState` | `localStorage` with the `jv.` prefix (panel width, recent files). Language and colors belong to the common base | Any preference: use `useStoredState`, not `store` by hand |
| JSON values typed by the user | `lib/jsonValue.ts` | Editor types (`EType`), number validation, text → literal | Every field that edits a value |
| Toasts | `hooks/useToast.ts` | `useToast()`, `makeCopier()` | Short messages and "copied" |
| i18n | `lib/i18n.ts` → `translate`, `useT`, `LangCtx` | `es`/`en` dictionaries with `{n}` variables | All visible text |
| Virtual list | `components/VirtualList.tsx` | Fixed-height rows, scaled scrolling for millions of rows, sticky header | Any long list or table |
| Common base | `src/common/` (the same folder in several apps, see its `README.md`), `src/lib/base.ts` → `base`, `baseLang`, `onBaseChange`, `startCheck` | Language, background and accent colors (`GREYS`: the variables that follow the background), new versions, bugs and ideas. Its texts are `base.t()`; the ones that differ here are `BASE_TEXTS` in `lib/i18n.ts` | Any setting that all apps should have |
| Colors | `src/styles.css` | CSS variables (`--bg`, `--k`, `--str`…), one dark theme | New colors: add a variable, not loose hex values. A grey also goes in `GREYS` (`lib/base.ts`) |
| Safe saving | `src-tauri/src/main.rs` → `write_file` | `.bak`, temp file + atomic rename | Any write to disk |

## Modules and public API

### `src/core/`
- **`types.ts`**: `BlockAlgo`, `CipherAlgo`, `CipherMode`; the only values in the file are `CIPHER_ALGOS`, `BLOCK_MODES` and `isCipherLayer`; `CipherInfo`, `UnlockInput`, `SchemaFail`, `PathSeg`, `Row`, `NodeDetail`, `DocInfo`, `EditOp`, `SearchOpts`, `SearchResult`, `Cell`, `TableInfo`, `TableRow`, `Issue`. The contract between worker and UI: every type that crosses `rpc` lives here.
- **`parser.ts`**: `T_NULL…T_OBJ`, `isContainer`, `parse`, `computeLineStarts`, `lineOf`, `colOf`, `decodeRaw`, `decodeStringToken`, `quoteJson`.
- **`block.ts`**: `BlockCipher` (the interface of a block cipher), `BlockMode`, `isStreamMode`, `padUnit`; `blocksEncrypt`, `blocksDecrypt` (ECB/CBC), `modeEncrypt`, `modeDecrypt` (any mode), `modeDecryptAt` (decrypts a piece in the middle without what comes before); `Padding`, `pad`, `unpad`, `paddingsFor` (which paddings fit some data), `pkcs7Pad`, `pkcs7Unpad`, `padZeros`, `unpadZeros`.
- **`aes.ts`**: generic `rijndael(key, nb)`, `aes(key)` (16-byte block), `rijndael192(key)` (24-byte block), `rijndael256(key)` (32-byte block, `RijndaelManaged`).
- **`des.ts`**: `tripleDes(key)`: DES (8 bytes), two-key (16) or three-key (24) TripleDES.
- **`rc2.ts`**: `rc2(key)` (RFC 2268, keys of 5 to 16 bytes as in .NET).
- **`blowfish.ts`**: `blowfish(key)` (keys of 4 to 56 bytes; the initial tables are computed from the digits of pi).
- **`stream.ts`**: `rc4(key, data)`, `xxteaEncrypt`, `xxteaDecrypt` (xxtea-dotnet format with the length at the end).
- **`md5.ts`**: `md5(data)`.
- **`kdf.ts`**: `Hash`, `digest(hash, data)`, `pbkdf2`, `passwordDeriveBytes(pass, salt, hash, iterations)` → `{ net, mono }` (`KeyIvDeriver`: the key and the IV asked for right after it).
- **`cipher.ts`**: `CipherParams`, `MacParams`, `IvSource`, `splitMode`, `blockCipher(mode, key)`, `blockSize`, `ivLength`, `keyOk`, `usualKeyLengths`, `splitIv`, `hmac`, `decryptWith`, `encryptWith` (a fresh IV in GCM and the stream modes; recomputes the HMAC; throws `err_codec_mac` without its key).
- **`unlock.ts`**: `unlock(data, input)`, `unlockDetection(det, input)`, `bytesForms(s)` (text/hex/Base64). `UnlockInput.algo` and `.mode` narrow the search.
- **`detect.ts`**: `LayerType` (includes the cipher modes and the codecs), `Layer.cipher`, `Layer.codec`, `PayloadKind`, `Detection`, `detect`, `reapply`, `gzip`/`gunzip`, `deflate`/`inflate`, `encodeUtf16`.
- **`base64.ts`**: `looksLikeBase64`, `decodeBase64` (null if it is not Base64), `encodeBase64`, `toBase64` (to a string), `fromBase64` (from a string; throws `err_codec_base64`).
- **`jval.ts`**: `JVal` (`JNum` keeps the literal, `JObj` keeps the members in order), `num`, `obj`, `isNum`, `isObj`, `isFloatLit`, `intLit`, `floatLit` (short form, float32 included), `floatOf`, `intOf` (bigint), `tagged` (`{"$binary": …}` objects), `writeJson`, `readJson` (with `parse()`), `ByteWriter`, `ByteReader`.
- **`codec.ts`**: `CodecType` (`msgpack`, `bplist`, `nrbf`, `schema`), `CodecParams` (`f32`, `readOnly`, `schema`, `lz4`), `decodeCodec(kind, bytes)` (null if it does not decode), `decodeSchemaCodec(schema, bytes)` (throws `SchemaError`), `encodeCodec(params, json)` (throws `err_codec_*`).
- **`schema.ts`**: `parseSchema(text)` → `Schema` (`Field`, `Count`), `decodeWithSchema`, `encodeWithSchema` (length fields are rewritten with the real length of their array), `SchemaError` (`code`, `line`, `path`, `offset`, `extra`). .NET decimal (16 bytes) included.
- **`msgpack.ts`**: `decodeMsgpack`, `encodeMsgpack`; MessagePack-CSharp LZ4: `looksLikeMsgpackLz4`, `unwrapLz4` (Lz4BlockArray / Lz4Block), `wrapLz4`, `Lz4Mode`; `msgpackScan(b, total, st)` (could these bytes be MessagePack? Returns where to resume after a long bin/ext; counts bin bytes and string keys) and `msgpackPrefixOk(b, total)`; both are used by the `unlock.ts` filter.
- **`lz4.ts`**: `lz4Decompress(src, outLen)` (LZ4 block, bounds-checked), `lz4Compress(src)` (greedy, valid LZ4). **`bplist.ts`**: `decodeBplist`, `encodeBplist`. **`nrbf.ts`**: `decodeNrbf` (read only; `List<T>` and `Dictionary<K,V>` flattened).
- **`doc.ts`** (`Doc`): `load`, `children`, `keyOf`, `isTable`, `rows`, `row`, `indexOfId`, `toggle`, `expandAll`, `reveal`, `path`, `detail`, `rawText`, `prettyText`, `resolveRef`, `search`, `tableInfo`, `tableRows`, `lines`, `fullText`, `hexRows`, `serialize`, `validateValue`, `apply`, `doUndo`, `doRedo`, `output(plain?)` (`plain`: only the JSON, for export), `readOnly()` (an i18n key when the format is read only), `info`. Useful internals: `shortTypeName` (`$type` → short name), `spliceBytes` (module function), `skipWsComments`, `splice`/`doSplice`, `commitStructure` (after each reparse).
- **`worker.ts`**: the `api` table of exposed methods; `readSchema(text)` (reads the open file with a schema: `{ info }` or `{ fail }`), `reopen()` (back to the original detection); `addMacKey(text)` (a read-only HMAC file: unlock again with that signature key, `null` if it does not verify); `formatText` creates a temporary `Doc` to format loose text.

### `src/lib/`
- **`rpc.ts`**: the `core` object, with one method for each `api` entry.
- **`host.ts`**: `isTauri`, `readPath`, `openDialog`, `saveToPath`, `saveAsDialog`, `webDownload`, `startupPath`, `setTitle`, `onNativeDrop`, `onCloseRequested`, `forceClose`, `copyText`, `store`.
- **`paths.ts`**: `jsonPath`, `csharpPath`, `selectTokenPath`, `formatPath`, `PathFormat`, `PATH_FORMATS` (the single list for menus and panel; a new format is added only here).
- **`format.ts`**: `fmtBytes`, `baseName`, `ellipsis`, `withExt`.
- **`jsonValue.ts`**: `EType`, `ETYPES`, `NUM_RE`, `isNumberText`, `etypeOf`, `etypeLabelKey`, `toJsonLiteral` (chosen type), `inferJsonLiteral` (inferred type, table cells).
- **`drag.ts`**: `startHorizontalDrag(e, onMove)`.
- **`i18n.ts`**: `Lang`, `TKey`, `translate`, `LangCtx`, `useT`.
- **`cipherText.ts`**: `cipherLabel(mode, t)` ("Blowfish-CFB-8"), `layerLabel(layer, t)` (the name of a layer in the format bar), `keyFormLabel`, `describeCipher(info, t)`.

### `src/hooks/`
- **`useStoredState(key, init)`**: persistent `useState`.
- **`useRecentFiles()`**: `{ recent, add, remove }`, 8 at most.
- **`useToast()`** and **`makeCopier(show, label)`**.
- **`useGlobalShortcuts({ open, save, find, findNext, undo, redo })`**: Ctrl+O/S/F/Z/Y, F3.

### `src/components/`
| Component | What it is |
|---|---|
| `TreeView` | Virtualized tree with keyboard support; `TreeHandle` handle |
| `TableView` | Table of an array of objects, sort by column, in-cell editing |
| `TextView` | Full text with line numbers and the error; `gotoLine` handle |
| `DetailPanel` | Panel of the selected node: value, type, key, path, Newtonsoft |
| `VirtualList` | See Systems |
| `Highlight` | Highlights search matches in a string |
| `Modal`, `ConfirmModal`, `JsonEditModal` | Dialogs; `JsonEditModal` validates JSON live |
| `SettingsModal`, `UpdateModal` (`BaseDialogs.tsx`) | The contents made by the common base (plain DOM) inside `Modal` |
| `UnlockPanel` | Key form for encrypted files, with algorithm and mode selectors (`CIPHER_ALGOS`, `BLOCK_MODES`) |
| `MacKeyForm` | In `InfoBar` while a file is `readonly_mac`: the HMAC signature key, sent with `core.addMacKey` |
| `SchemaPanel` | BinaryWriter schema form in the Hex view; remembers the schema by file name (`jv.schemas`) and applies it on open. The Hex view forms share the `.hexform` CSS class |
| `HexView`, `IssuesPanel`, `ContextMenu` (`Misc.tsx`) | Hex view, list of errors/warnings, context menu (`MenuItem`) |
| `Icon` (`Icon.tsx`) | `Icon` + the `I` dictionary of paths |
| `StatusBar`, `InfoBar`, `SearchBox`, `Welcome` | Bottom bar, format/error bar, search box, start screen |
| `App.tsx` | Global state, toolbar, open/save, navigation, context menu, tree keyboard |

### `src-tauri/src/main.rs`
Commands: `read_file(path)`, `write_file(request)` (raw body + `path`, `backup` headers), `startup_file()`. Permissions in `capabilities/default.json`.

## Helpers (look here before writing one)

| I need to… | Use | Where |
|---|---|---|
| Format a size in bytes | `fmtBytes` | `lib/format.ts` |
| Get the file name from a path | `baseName` | `lib/format.ts` |
| Cut a string with "…" | `ellipsis` | `lib/format.ts` |
| Change the extension of a path | `withExt` | `lib/format.ts` |
| Turn user text into a JSON literal | `toJsonLiteral` / `inferJsonLiteral` | `lib/jsonValue.ts` |
| Know whether a node is an array or object | `isContainer(t)` | `core/parser.ts` |
| Drag to resize | `startHorizontalDrag` | `lib/drag.ts` |
| Copy and show a toast | `makeCopier` | `hooks/useToast.ts` |
| Keep a preference in React state | `useStoredState` | `hooks/useStoredState.ts` |
| Loop over the path formats | `PATH_FORMATS` | `lib/paths.ts` |
| Validate a piece of JSON | `core.validate(text)` | `rpc.ts` → `Doc.validateValue` |
| Format/minify loose text | `core.formatText(text, pretty)` | `rpc.ts` → `worker.ts` |
| Escape a string as JSON | `quoteJson` | `core/parser.ts` |
| Decode a string from the buffer | `decodeStringToken` | `core/parser.ts` |
| Offset → line / column | `lineOf`, `colOf` | `core/parser.ts` |
| Short name of a `$type` | `shortTypeName` | `core/doc.ts` (private) |
| Replace a range of bytes | `spliceBytes` | `core/doc.ts` (private) |
| A node's path as text | `formatPath(f, segs)` | `lib/paths.ts` |
| Encrypt / decrypt with a known scheme | `encryptWith`, `decryptWith` | `core/cipher.ts` |
| A block cipher by mode and key | `blockCipher`, `modeEncrypt`/`modeDecrypt`, `pad`/`unpad` | `core/cipher.ts`, `core/block.ts` |
| Hash, or derive a key and IV from a password | `digest`, `pbkdf2`, `passwordDeriveBytes` | `core/kdf.ts` |
| The display name of a cipher or layer | `cipherLabel`, `layerLabel`, `describeCipher` | `lib/cipherText.ts` |
| Read what the user types as bytes | `bytesForms` | `core/unlock.ts` |
| Compress / decompress | `gzip`, `gunzip`, `deflate`, `inflate` | `core/detect.ts` |
| LZ4 block | `lz4Compress`, `lz4Decompress` | `core/lz4.ts` |
| Base64 | `encodeBase64`, `decodeBase64`, `toBase64`, `fromBase64`, `looksLikeBase64` | `core/base64.ts` |
| UTF-16 | `encodeUtf16` | `core/detect.ts` |
| Read a binary with no format of its own | a schema: `parseSchema` + `decodeSchemaCodec` | `core/schema.ts`, `core/codec.ts` |
| Read or write binary with bounds checks | `ByteReader`, `ByteWriter` | `core/jval.ts` |
| JSON number ⇄ 64-bit integer / float | `intLit`, `floatLit`, `intOf`, `floatOf`, `isFloatLit` | `core/jval.ts` |
| A generic JSON tree from/to text | `readJson`, `writeJson` | `core/jval.ts` |
| Copy to the clipboard | `copyText` | `lib/host.ts` |
| Store a preference | `store.get/set` | `lib/host.ts` |
| Open a page of the repository in the browser | `openUrl` | `lib/host.ts` |
| Translate a string | `useT()` / `translate` | `lib/i18n.ts` |

## Tests and scripts

| File | What it does | How it runs |
|---|---|---|
| `tests/harness.ts` | `eq()` and `done()`, shared by every test | — |
| `tests/core.test.ts` | Core: parser, errors, editing, layers, undo/redo, detection | `npm test` |
| `tests/crypto.test.ts` | Encryption: FIPS-197 vectors, and saves made as C# makes them (CBC+IV+Base64, Rfc2898, ECB+SHA-256, GCM, gzip inside, XOR, fixed IV with zero padding, wrong key, encrypted MessagePack and BinaryFormatter, Easy Save 3 with and without gzip, TripleDES/DES against Node, Rijndael-256 against BouncyCastle, MD5, HMAC-SHA256/SHA1 verified and recomputed, HMAC without its key = read only) with round trips | `npm test` |
| `tests/ciphers.test.ts` | The other ciphers against .NET 8, BouncyCastle and the XXTEA reference C code (`fixtures/cipher-vectors.json`, generated with `fixtures/cipher-vectors.cs.txt`): Rijndael-192, RC2, Blowfish, RC4, XXTEA, CFB-8/CFB/OFB/CTR (also against Node), ANSI X.923/ISO 10126, PasswordDeriveBytes .NET/Mono, PBKDF2-SHA512, UTF-16 key and cut hash; 16 saves opened, edited and saved; narrowed search; wrong key on 170 KB | `npm test` |
| `tests/codec.test.ts` | Codecs: MessagePack (identical round trip, float32, 64-bit integers, `$map`, inside gzip+Base64, MessagePack-CSharp LZ4 in both modes), LZ4 block, binary plist, BinaryFormatter against the expected JSON, read only, export, fuzzing of damaged files | `npm test` |
| `tests/schema.test.ts` | BinaryWriter schemas: language and errors with line, a real .NET 8 save identical byte for byte, editing with lengths kept in sync, out-of-range values, read errors with path and byte, gzip around it, fuzzing | `npm test` |
| `tests/lib.test.ts` | Helpers: paths, JSON literals, formatting, cipher and key-form names (`cipherText.ts`) | `npm test` |
| `tests/common.test.ts` | Common base, its texts, the only address allowed and the same version in every file | `npm test` |
| `tests/perf.ts` + `tests/gen.cjs` | Performance with a generated file (400,000 players ≈ 114 MB) | `npm run perf` |
| `tests/ui/run.py` | Interface with Playwright: settings and new version (with a fake Tauri), edit and save, layers and binary, broken file, encrypted save, binary formats, BinaryWriter schema, HMAC-signed save, Blowfish with the algorithm selector (`--big`: 114 MB) | `npm run test:ui` |
| `tests/fixtures/` | `save.json`, `broken.json`, `save_b64gz.sav`, `binary.sav`, `save_aes_cbc.sav` (key `MySecretKey12345`), `save_aes_hmac.sav` (same key + HMAC-SHA256 with key `MacKey-2024`), `save_blowfish.sav` (Blowfish-CBC, key `blowfish-key`), `cipher-vectors.json` + `cipher-vectors.cs.txt` (vectors and saves from .NET 8 / BouncyCastle and the program that makes them), `save.msgpack`, `intkeys.msgpack`, `prefs.plist` (made with Python `msgpack`/`plistlib`), `save.nrbf` and `collections.nrbf` + their `.expected.json` (made with .NET 8), `save_binarywriter.dat` + `save_binarywriter.schema` (.NET 8 BinaryWriter), `save_lz4array.msgpack`, `save_lz4block.msgpack`, `save_lz4plain.msgpack` (MessagePack-CSharp 2.5) | — |
| `tests/msgpack-lz4-gen/` | C# program that makes the `save_lz4*.msgpack` files with MessagePack-CSharp (a NuGet package only for this generator, not for the app) | — |
| `tests/binarywriter-gen/` | C# program that makes `save_binarywriter.dat`: `dotnet run -- tests/fixtures` | — |
| `tests/nrbf-gen/` | C# program (.NET 8, BinaryFormatter enabled on purpose) that makes the test `.nrbf` files: `dotnet run -- tests/fixtures`. Only for regenerating them; not part of the app or the CI | — |
| `scripts/test.mjs`, `scripts/perf.mjs` | Test launchers with esbuild | — |
| `scripts/samples.ts` + `scripts/samples.mjs` | The 36 sample files of the release (JSON, binaries from `tests/fixtures/`, one save per cipher, big files from `tests/gen.cjs`) and their `README.txt` with the keys. Checks each one with the core: detection, layers, parse errors, opens with its key and not with a wrong one (ADR-036). A new feature worth trying by hand = one more `add()` / `cipher()` | `npm run samples [-- outDir]`; CI |
| `scripts/notices.mjs` | Writes `THIRD-PARTY-NOTICES.txt` (Rust and npm libraries) for the zip | CI, or `node scripts/notices.mjs <file>` |
| `src-tauri/windows-app-manifest.xml` | Windows manifest of the `.exe`; its version changes with the others | — |
| `.github/ISSUE_TEMPLATE/` | Forms for bugs and ideas | — |
| `scripts/build-windows-cross.sh` | Cross-compiles the `.exe` from Linux (MinGW; needs `WebView2Loader.dll` next to it) | — |
| `.github/workflows/build-release.yml` | CI on Windows: typecheck, tests, sample files, MSVC build, `.exe` metadata, portable zip, sample files zip and Release | PRs and pushes to `main` |
| `packaging/README.txt` | README of the portable zip (`{{VERSION}}` is replaced) | — |
| `LICENSE` | MIT with the Commons Clause, licensor `alejandrodeveloper7` (ADR-041) | — |
| `docs/images/hero.gif`, `docs/images/hero.png` | Animation at the top of `README.md` (and still frame, 2×): a made-up one-line `enemies.json` opens as a tree, then as a table sorted by `hp`, one cell is edited and the save changes only that value. Illustration in the app's dark colors, not a screenshot | Regenerate with the throwaway HTML + Playwright page kept in the project files when the layout changes |
| `docs/screenshot.png` | Screenshot at the top of `README.md`: dark theme, English, sample `36_base64_aes_gzip.txt` unlocked, `player.gold` selected (1400×820 at 2×) | Retake by hand with Playwright when the UI changes |

A new `tests/<name>.test.ts` file joins `npm test` on its own; a new UI scenario is one more function in `SCENARIOS` in `tests/ui/run.py`.

Sample files for manual checks: `npm run samples`, and `JsonVisualizer-<version>-sample-files.zip` in every release.
