# Progress

_Last updated: 2026-12-31_

## State

**v0.9.0: background color.** Six dark backgrounds besides the accent, and no light theme (ADR-043). **v0.8.1: complete license file** (E-021). **v0.8.0: common base.** Settings with language, app color, notice of new versions and a link for bugs and ideas (ADR-040); MIT with the Commons Clause and the licenses of the libraries in the zip (ADR-041); Windows manifest in the `.exe` (ADR-042). To check by hand on Windows: opening and saving a file (the window now talks to Rust through its normal channel, ADR-042) and opening the download page. **v0.7.0: every common cipher.** Rijndael-192, RC2, Blowfish, RC4 and XXTEA; CFB-8, CFB, OFB and CTR modes; ANSI X.923 and ISO 10126 paddings; UTF-16, SHA-1, SHA-512 and cut-hash keys, PBKDF2-SHA512 and PasswordDeriveBytes (.NET and Mono); algorithm and mode selectors. **v0.6.0: more ciphers.** TripleDES/DES, Rijndael-256, MD5 keys and a trailing HMAC signature (verified and recalculated on save; without its key, read-only). **v0.5.0: encrypted Easy Save 3 and MessagePack with LZ4.** **Phase 3b (BinaryWriter with a schema): v0.4.0.** You write the fields and the app reads, edits and saves the binary byte for byte. **Phase 3a (self-describing binaries): v0.3.0.** MessagePack and binary plist open as a tree, are edited and saved in their format; BinaryFormatter is read without running anything and exported to JSON. **Phase 2 (encrypted saves): v0.2.0.** With the game's key it opens AES-CBC, ECB, GCM or XOR saves and finds the scheme on its own. On save it encrypts the same way again. Phase 1 (viewer and editor) finished in v0.1.x.

**README animation** (`docs/images/hero.gif`, ADR-038). **README:** five Highlights at the top, the full list under All features (ADR-038). **v0.7.4: the HMAC key can be added after opening**, from the bar, so a signed save does not have to be reopened with the key in Salt (ADR-037). **v0.7.3: sample files in every release** (`npm run samples`, ADR-036). **v0.7.2: Base64 saves that start with a digit are no longer taken for broken JSON (E-019).** **v0.7.1: English public-facing text.** All public-facing text in English (ADR-035): README, the zip's `README.txt` (was `LEEME.txt`), `.exe` description, `CLAUDE.md`, `docs/` and code comments. The UI is unchanged.

Every new version on `main` publishes its portable zip and the sample files zip in Releases (ADR-016, ADR-036).

## Done

- Tolerant parser with a compact index (114 MB / 6.8 M nodes in ~1 s).
- Errors with exact line and column; non-standard JSON opens with warnings.
- Virtualized tree, table view (sort, edit with double click), text view, hex view.
- Search in keys and values; copy path as JSONPath, C# and SelectToken.
- Newtonsoft: `$type` as a label, navigable `$id`/`$ref`, `$values`; JSON inside strings editable separately.
- Format-preserving editing (byte splice), undo/redo (200 steps), format/minify.
- Layered detection (BOM, UTF-16, gzip, zlib, Base64) and re-application on save; detection of BinaryFormatter, plist, MessagePack and encryption.
- Safe saving in Rust: `.bak` the first time per session and atomic write.
- UI in Spanish and English, dark theme with background and accent colors, drag and drop, "Open with".

## Next steps

1. ~~Confirm the `.exe` starts on Windows~~ (done, 2026-12-20).
2. ~~Phase 2: encrypted saves~~ (done in v0.2.0, 2026-12-20).
3. ~~Phase 3a: safe reading of BinaryFormatter, MessagePack and plist as a tree~~ (done in v0.3.0, 2026-12-21).
4. ~~Phase 3b: binary with a schema (BinaryWriter)~~ (done in v0.4.0, 2026-12-21).
5. ~~Easy Save 3 encryption and MessagePack with LZ4~~ (done in v0.5.0, 2026-12-21; ADR-026, ADR-027).
6. ~~More ciphers: TripleDES/DES, Rijndael-256, MD5 keys, trailing HMAC~~ (done in v0.6.0, 2026-12-21; ADR-028 to ADR-030).
7. ~~Every common symmetric cipher~~ (done in v0.7.0, 2026-12-21; ADR-031 to ADR-034). Left out, because they have not been seen in Unity saves: ChaCha20/Salsa20, Twofish.
8. ~~English public-facing text~~ (done in v0.7.1, 2026-12-21; ADR-035).
9. Next candidates: schema improvements (version conditionals, big endian, named enums); a schema inside a cipher.

## Phase 3b: what is there

- `core/schema.ts` (language, reading, writing), the `schema` codec in `codec.ts`, `readSchema`/`reopen` in the worker, `SchemaPanel` in the Hex view, a "Change schema" button in the format bar.
- Errors that guide: the schema line if it cannot be understood; field and byte (decimal and hex) if the data does not match; leftover bytes at the end.
- The schema is remembered by file name (ADR-025). It works inside gzip/zlib/Base64; not inside a cipher (the key search needs to recognize the content).

## Phase 3a: what is there

- `core/codec.ts` (registry), `core/msgpack.ts`, `core/bplist.ts`, `core/nrbf.ts`, shared tree `core/jval.ts`; Base64 moved to `core/base64.ts`.
- `msgpack`/`bplist`/`nrbf` layer at the end of `layers`: combines with gzip, Base64 and encryption (an encrypted MessagePack opens with the key and saves the same way).
- Types without JSON as `$binary`, `$ext`, `$map`, `$date`, `$uid`, `$set` objects (ADR-022). Exact 64-bit integers, float32 preserved.
- BinaryFormatter: Newtonsoft style (`$id`/`$ref`/`$type`), flattened `List<T>` and `Dictionary`, auto-properties with their name. Read-only (ADR-023); "Export JSON" replaces Save.
- Not supported yet: NRBF remote call records, writing BinaryFormatter.

## Phase 2: what is there

- `core/aes.ts` (pure AES, ECB/CBC, PKCS#7), `core/cipher.ts` (applies a concrete scheme), `core/unlock.ts` (finds the scheme from the key), `aes-*`/`xor` layer in `detect.ts` → `reapply()`.
- Key forms: text, hex, Base64, SHA-256 of the text, PBKDF2 (Rfc2898DeriveBytes: SHA-1/SHA-256, 1000/10000 iterations or the ones given, Key + IV derived).
- IV: in front of the file, fixed (given), zero, derived, equal to the key. PKCS#7 or zero padding.
- UI: `UnlockPanel` in the Hex view for encrypted, binary or text files; the layer shows with a padlock in the format bar.
- Added later: Easy Save 3 (v0.5.0); TripleDES/DES, Rijndael-256, MD5 keys and trailing HMAC-SHA256/SHA1 (v0.6.0); Rijndael-192, RC2, Blowfish, RC4, XXTEA, CFB/OFB/CTR, ANSI X.923/ISO 10126, PasswordDeriveBytes, UTF-16/SHA-1/SHA-512/cut keys (v0.7.0). For a new block cipher, see the Cipher row in `docs/catalog.md`.

## Technical debt

No open debt. Resolved on 2026-12-20:

- Duplicated `fmtBytes` → `src/lib/format.ts` (with `baseName` and `ellipsis`).
- Text → JSON literal conversion duplicated with different rules → `src/lib/jsonValue.ts`; table and panel accept the same numbers, `NaN`/`Infinity` included (ADR-013).
- Repeated path escaping → `dotted()` + `quotedKey()` in `src/lib/paths.ts`, and `PATH_FORMATS` as the single list of formats (menu and panel).
- Repeated byte splice in `Doc` → `spliceBytes()` and `commitStructure()`.
- `t === 5 || t === 6` repeated across the UI → `isContainer()` in `core/parser.ts`.
- Repeated splitter and column dragging → `src/lib/drag.ts`.
- Repeated copy + toast → `makeCopier()` in `hooks/useToast.ts`.
- Recent files list updated in three places → `hooks/useRecentFiles.ts`; preferences with `hooks/useStoredState.ts`.
- Repeated "unsaved changes" dialog → `askUnsaved()` in `App.tsx`.
- `App.tsx` 536 → 450 lines: shortcuts in `hooks/useGlobalShortcuts.ts`; `Icon`, `StatusBar`, `InfoBar`, `Welcome` and `SearchBox` as components.
- Detection: encrypted data starting with `{`, `[` or `<` was taken for broken JSON or XML (E-009).
- Detail panel: renaming or editing right after switching nodes could affect the previous node (E-010).
- `npm test` (core + utilities), `npm run perf` and `npm run test:ui` (single Playwright runner with real checks, replaces `ui.py`…`ui4.py`).
- `tsconfig` with `noUnusedLocals` and `noUnusedParameters`: dead code no longer compiles.

Candidates if the code grows (not debt today): move the toolbar out of `App.tsx` into its own component and move the tree's keyboard handling into a hook.
