# Decision log

Format: context → decision → reason → consequences. Decisions are never deleted; if one changes, a new entry is added that supersedes it.

## ADR-001 · Tauri 2 as the platform (2026-12-19)
- **Alternatives:** Electron, .NET + Avalonia, a single-page web app.
- **Decision:** Tauri 2 with a web UI.
- **Reason:** it has to be portable with no installer. The `.exe` is ~4.5 MB versus ~150 MB for Electron, and a web UI makes it easy to polish the UX, which is the top priority of the idea.
- **Consequences:** depends on WebView2 (ships with Windows 10/11).

## ADR-002 · Windows only, UI in Spanish and English (2026-12-19)
- **Reason:** Windows is where Unity developers debug most saves; English for everyone, Spanish as a second language.
- **Consequences:** every visible string lives in `lib/i18n.ts` in both languages.

## ADR-003 · Analysis runs in a TypeScript Web Worker, not in Rust (2026-12-19)
- **Initial plan:** a Rust core.
- **Decision:** parser, detection and model in TypeScript inside a worker; Rust only reads and writes files.
- **Reason:** performance is enough (114 MB in ~1.3 s) and the whole core can be tested in Node and in a browser without building for Windows.
- **Consequences:** the core is platform independent; the UI never blocks.

## ADR-004 · Compact index in typed arrays (2026-12-19)
- **Reason:** files over 20 MB must work. A tree of JS objects does not scale to millions of nodes.
- **Decision:** nodes in pre-order with offsets into the original bytes; values decoded on demand; virtualized views.

## ADR-005 · Editing by byte splice (2026-12-19)
- **Alternative:** modify a tree and re-serialize.
- **Decision:** each edit replaces only the node's byte range and re-parses.
- **Reason:** saving must not "wreck" the file: order, formatting, comments and huge numbers are kept without rounding.
- **Consequences:** a re-parse per edit (acceptable); undo is trivial (store the bytes removed and inserted).

## ADR-006 · Tolerant parser with warnings (2026-12-19)
- **Decision:** accept comments, trailing commas, `NaN`/`Infinity`, single quotes, unquoted keys, hex and a leading `+`; each case produces a warning with line and column.
- **Reason:** Newtonsoft writes `NaN`/`Infinity`, and config files carry comments.

## ADR-007 · Automatic detection by reversible layers (2026-12-19)
- **Decision:** `detect()` peels layers (BOM, UTF-16, gzip, zlib, Base64) and `reapply()` puts them back on save. Base64 is only accepted if what is inside is recognizable.
- **Reason:** many Unity saves are not plain JSON; the game must get the file back in its original format.

## ADR-008 · Newtonsoft as a first-class citizen (2026-12-19)
- **Decision:** `$type` is shown as the short class name, `$id`/`$ref` are links, `$values` is recognized, and strings that contain JSON can be edited separately.
- **Reason:** it is what Unity saves use most, and other viewers usually show it badly.

## ADR-009 · Three path formats in the context menu (2026-12-19)
- **Decision:** JSONPath (default), C# style and `SelectToken(...)`, all on right click.
- **Reason:** each one is useful for something different.

## ADR-010 · Safe saving in Rust (2026-12-19)
- **Decision:** a `.bak` of the original the first time a file is saved in each session, write to a temp file and rename atomically, with a direct write as fallback.
- **Reason:** a corrupted save is the worst thing that can happen in a save-debugging tool.

## ADR-011 · Cross-compiled builds from Linux (2026-12-19), superseded by ADR-016
- **Decision:** the `.exe` is cross-compiled on Linux with MinGW (`scripts/build-windows-cross.sh`) and shipped as a zip.
- **Reason:** allows building and testing without a Windows machine.
- **Consequences:** the MinGW build needs `WebView2Loader.dll` next to it; an MSVC build made on Windows does not.

## ADR-012 · Documentation harness (2026-12-20)
- **Decision:** `CLAUDE.md` as the entry point + `docs/` with progress, architecture, catalog, decisions and mistakes.
- **Reason:** the code should scale cleanly, without duplication and reusing systems. The catalog is checked before creating anything and updated with every change.

## ADR-013 · Same rules for editing values in every view (2026-12-20)
- **Context:** the detail panel accepted `NaN`/`Infinity` as numbers and the table did not.
- **Decision:** a single module, `lib/jsonValue.ts`, turns typed text into a JSON literal. `NaN`, `Infinity` and `-Infinity` are accepted everywhere.
- **Reason:** the parser already accepts them (with a warning) and Newtonsoft writes them; one view must not reject what another allows.

## ADR-014 · UI structured as hooks and small components (2026-12-20)
- **Decision:** global state stays in `App.tsx`; reusable logic goes to `src/hooks/` (preferences, recent files, toasts, shortcuts) and visuals to components (`StatusBar`, `InfoBar`, `SearchBox`, `Welcome`, `Icon`).
- **Reason:** without a state library, which a single window does not need, this is enough to stop `App.tsx` from growing.
- **Consequences:** a hook does not import components; components receive callbacks and do not call each other.

## ADR-015 · Tests with a shared runner (2026-12-20)
- **Decision:** `npm test` runs every `tests/*.test.ts` with esbuild and a shared `harness.ts`; the UI is tested by a single `tests/ui/run.py` that starts Vite and checks results (saved content, page errors).
- **Reason:** the old loose scripts only took screenshots that had to be checked by hand.
- **Consequences:** `tsconfig` enables `noUnusedLocals`/`noUnusedParameters` so dead code does not compile.

## ADR-016 · GitHub repository and releases with GitHub Actions (2026-12-20)
- **Supersedes:** ADR-011 (builds made by hand).
- **Decision:** the code lives in this GitHub repository. `.github/workflows/build-release.yml` builds on Windows with MSVC on every PR and every push to `main`; if the version in `tauri.conf.json` does not have its `v<version>` tag yet, it publishes a Release with `JsonVisualizer-<version>-portable-win64.zip`.
- **Reason:** history, backup and reproducible builds.
- **Consequences:** to publish a version, bump it in `package.json`, `tauri.conf.json` and `Cargo.toml` (the workflow fails if they differ) and merge to `main`. The MSVC build does not need `WebView2Loader.dll`. `scripts/build-windows-cross.sh` remains for building from Linux without GitHub.

## ADR-017 · Phase 2: the app searches for the cipher scheme, the user only types the key (2026-12-20)
- **Alternatives:** ask for an explicit mode, IV and key form; AES-CBC only.
- **Decision:** `unlock.ts` tries the schemes common in Unity (AES-CBC/ECB/GCM; IV in front/fixed/zero/derived/equal to the key; key as text/hex/Base64/SHA-256/PBKDF2; PKCS#7 or zero padding; and XOR) and accepts the first one whose result `detect()` recognizes. The advanced options (salt, IV, iterations, mode) only narrow the search.
- **Reason:** someone debugging a save usually knows the key, but not always the rest.
- **Consequences:** a wrong key does not invent anything: if no scheme gives something recognizable, the app says so. Two blocks are tried before decrypting everything, so the search is fast even on big files.

## ADR-018 · Pure TypeScript AES for ECB/CBC; WebCrypto for GCM and PBKDF2 (2026-12-20)
- **Reason:** WebCrypto has no ECB, throws on bad padding and cannot decrypt only the first blocks. An implementation of about 150 lines, checked against the FIPS-197 vectors and against Node, can.
- **Consequences:** no new dependencies. GCM (authenticated) and PBKDF2 do use `crypto.subtle`.

## ADR-019 · On save, CBC reuses the IV and GCM gets a new nonce (2026-12-20)
- **Decision:** CBC/ECB/XOR re-encrypt with the same IV, so saving without changes gives a byte-identical file. GCM with the nonce in front generates a new one.
- **Reason:** the game reads the IV from the file itself, so any IV works. In GCM, reusing a nonce with the same key breaks the scheme's security; in CBC it only reveals whether the start of the save changed, which is acceptable in a debugging tool.

## ADR-020 · The key is never stored (2026-12-20)
- **Decision:** the key lives in `UnlockPanel` state while it is typed and in the worker's `Layer` while the file is open. It does not go to `localStorage`, recent files or `DocInfo`.
- **Consequences:** reopening the file means typing it again.

## ADR-021 · Phase 3: self-describing binaries become JSON text through a codec layer (2026-12-21)
- **Alternatives:** a reader per format that builds the `Parsed` index directly (what `architecture.md` had planned); dedicated views per format.
- **Decision:** `codec.ts` decodes MessagePack, binary plist and BinaryFormatter to JSON text and adds a `codec` layer at the end of `layers`. On save, `reapply()` re-parses the JSON and encodes it again.
- **Reason:** self-describing formats come first because they need no schema. This reuses everything untouched: tree, table, text, search, paths, Newtonsoft, splice editing, undo and the outer layers (gzip, Base64, encryption). A dedicated `Parsed` would have meant rewriting editing, which works on JSON bytes.
- **Consequences:** the file takes more memory (JSON text on top of the binary) and saving costs a full re-parse; with game saves (KB to a few MB) it is not noticeable. Saving MessagePack without changes gives a byte-identical file if the original used minimal encodings (the usual case); plist gives an equivalent but not identical file (no object deduplication).

## ADR-022 · Types without a JSON equivalent as `$`-tagged objects (2026-12-21)
- **Decision:** bytes → `{"$binary": base64}`; MessagePack extension → `{"$ext": type, "$data": base64}`; maps with non-string keys → `{"$map": [[key, value], …]}`; plist dates → `{"$date": "ISO"}` (or seconds since 2001 if ISO would lose precision); UID → `{"$uid": n}`; set → `{"$set": […]}`.
- **Numbers:** the literal is kept (`JNum`). 64-bit integers keep full precision (bigint) and floats always carry a point (`2.0`), so integer and float are not confused on the way back. float32 values are shown in their short form (`0.1`) and written as float32 if the file only had float32; if it mixes, as float64.
- **Alternatives:** storing types separately by path (breaks when nodes are added or moved); showing bytes as arrays of numbers (unreadable).
- **Consequences:** a real object whose only key is `$binary` (or `$date`…) would be written as that type. Unlikely in a save, and documented.

## ADR-023 · BinaryFormatter read-only, with Export JSON (2026-12-21)
- **Decision:** `nrbf.ts` parses MS-NRBF records without loading types or running anything, with limits on depth, element count (16 M) and bytes per read. The output mimics Newtonsoft (`$id`, `$type` without version or public key, `$ref` for shared objects or cycles; `List<T>` as `$values`, `Dictionary<string,T>` as an object; `<X>k__BackingField` fields as `X`; `byte[]` as `$binary`; `DateTime` in ISO with 7 decimals; `TimeSpan` as .NET prints it).
- **Reason:** writing NRBF back requires rebuilding class and library metadata that the JSON view simplifies (lists, dictionaries, names); doing it wrong would break the game's save. Reading it already covers the main use case (debugging what the game saved).
- **Consequences:** `Doc.readOnly()` blocks every edit (including `replaceText`); the toolbar swaps Save for "Export JSON". Remote call records (21/22) are not supported and the file stays in Hex. The test `.nrbf` files are generated with .NET 8 (`tests/nrbf-gen/`), not by hand, so tests run against the real format.

## ADR-024 · Phase 3b: a custom text schema for BinaryWriter (2026-12-21)
- **Alternatives:** paste the C# class and infer the order (the `Write` calls do not follow field order, and the class does not say the length prefixes); a visual field editor; Kaitai Struct (a big dependency and another language to learn).
- **Decision:** one field per line (`name: type`), types with short or C# names, arrays `[N]`, `[]` (int32 in front, which is what `writer.Write(list.Count)` does), `[ushort]`/`[byte]`/`[7bit]`, `[field]` and `[*]` until the end, and `struct X { … }`. Little endian, and strings/char as `BinaryWriter` writes them (7-bit length + UTF-8).
- **Reason:** it can be written in seconds while looking at the game's save code, and errors can say where it stops matching (field and byte), which is what you need to keep adjusting it. `rest: byte[*]` lets you discover the format piece by piece.
- **Consequences:** no conditionals or versions (`if version > 2`); they will be added to the language if needed. On save, lengths are recalculated, so adding or removing array elements works without touching the counter.

## ADR-025 · The schema is remembered by file name (2026-12-21)
- **Decision:** the last schema that worked is stored in `localStorage` (`jv.schemas`, by file name) and applied automatically when a file with that name is opened again. If it stops matching, the error and the schema form are shown.
- **Reason:** a game's saves usually have the same name (`slot1.dat`, `save.bin`), and the schema describes the format; it holds nothing secret (unlike the key, ADR-020).
- **Alternatives:** a `.schema` file next to the save (clutters the game folder); not remembering (it has to be pasted every time).

## ADR-026 · Easy Save 3 as one more key-search candidate (2026-12-21)
- **Decision:** `unlock()` tries the Easy Save 3 scheme first: AES-128-CBC with the IV in front and key `Rfc2898DeriveBytes(password, IV, 100)` (SHA-1). It is a single cheap PBKDF2 derivation (100 iterations), so it does not slow the search down. If ES3 saved with compression, `detect()` strips the inner gzip as usual.
- **Reason:** Easy Save 3 is the most used save asset in Unity; its unencrypted JSON already opened but the encrypted form did not, because the salt is each file's IV and not something anyone can type.
- **Consequences:** saving reuses the IV (ADR-019), so the derived key stays valid and the game reads the file.

## ADR-027 · Own LZ4 for MessagePack-CSharp (2026-12-21)
- **Decision:** `core/lz4.ts` implements the LZ4 block format (bounded decompression and a simple greedy compressor). `msgpack.ts` recognizes `Lz4BlockArray` (array with ext 98 + bin blocks) and `Lz4Block` (ext 99), and on save compresses again in the same mode with a single block.
- **Reason:** it is the default compression offered by MessagePack-CSharp. No dependencies (project rule: the core has no packages); the block format is ~80 lines.
- **Alternatives:** the `lz4js` npm package (a dependency for something small); read-only (would block saving).
- **Consequences:** the saved file is not byte-identical to the original (a different compressor), but MessagePack-CSharp reads it: checked with the real library. It compresses slightly less than the official LZ4.

## ADR-028 · Generic block ciphers: own TripleDES/DES and Rijndael-256 (2026-12-21)
- **Decision:** `core/block.ts` defines `BlockCipher` (`size`, one-block `encrypt` and `decrypt`) and the ECB/CBC modes and paddings for any block size. `aes.ts` becomes a generic Rijndael (`nb` 4 = AES, 8 = Rijndael-256 from `RijndaelManaged` with `BlockSize = 256`), `des.ts` implements DES/TripleDES EDE (8, 16 or 24-byte key, as in .NET) and `md5.ts` provides MD5 for `MD5(password)` keys. All pure, no dependencies.
- **Reason:** WebCrypto has no DES, TripleDES, Rijndael-256 or MD5, and those are the other schemes that show up in Unity save tutorials. With a shared `BlockCipher`, `cipher.ts` and `unlock.ts` handle all three the same way (block size, IV in front = one block).
- **Alternatives:** npm packages (`crypto-js`, `des.js`): dependencies for ~300 lines, and no Rijndael-256; separate AES tables apart from Rijndael-256: duplicated code.
- **Consequences:** verified against Node (`des-ede3`, `md5`) and against BouncyCastle (Rijndael-256). Single DES is TripleDES with the three keys equal, so it is not a separate mode in the UI.

## ADR-029 · Trailing HMAC: verified and re-signed; without its key, read-only (2026-12-21)
- **Decision:** if no scheme works with the whole file, `unlock()` tries stripping 32 (HMAC-SHA256) or 20 (HMAC-SHA1) bytes from the end. The signature is searched over IV + ciphertext or the ciphertext alone, with the encryption key, the other key forms or whatever was typed in the salt field. If it verifies, it is recalculated on save (`encryptWith`); if its key is not found but the content is JSON, the file opens read-only (`readonly_mac`) with Export JSON.
- **Reason:** encrypt-then-MAC is the pattern recommended to stop save tampering; saving without recalculating the signature would break the file in the game, and accepting without a signature or JSON would give false positives.
- **Alternatives:** a dedicated field for the HMAC key (another field for a rare case; the salt is already "another game secret"); ignoring the signature and saving without it (the game would reject the file).

## ADR-030 · Key-search filters: 2 KB prefix and last-block padding (2026-12-21)
- **Decision:** before decrypting everything, `tryOne()` requires (1) that the first 32 decrypted bytes look like a known format, with valid UTF-8 if it is text; (2) that the first 2 KB pass `plausiblePrefix` (strict streaming UTF-8, or MessagePack structure with `msgpackPrefixOk`); and (3) with PKCS#7, that the last block has valid padding. AES decryption uses tables for `InvMixColumns`.
- **Reason:** with more modes and key forms the candidates multiplied (×3 ciphers, + MD5), and a wrong key on 1 MB went from 0.8 s to 25 s. Now 1 MB with a wrong key takes ~0.5 s without salt and ~1.2 s with salt.
- **Consequences:** a short file fits entirely in the prefix, so its padding must be removed before checking it (E-015).

## ADR-031 · Every symmetric cipher common in Unity, no dependencies (2026-12-21)
- **Decision:** Rijndael-192, RC2 and Blowfish are added as `BlockCipher`s; the CFB-8, CFB, OFB and CTR modes for any block cipher (`block.ts`); the ANSI X.923 and ISO 10126 paddings; and RC4 and XXTEA (xxtea-dotnet format) in `stream.ts`. The Blowfish tables are computed with BigInt (digits of pi) instead of copying 4 KB of constants. The `CipherMode` type becomes `algorithm-mode` (`'bf-cfb8'`), and the UI picks algorithm and mode separately.
- **Reason:** cover everything `System.Security.Cryptography` offers (Aes, Rijndael with 128/192/256 block, DES, TripleDES, RC2; CBC, ECB, CFB; PKCS7, Zeros, ANSIX923, ISO10126) plus what is used with BouncyCastle or C# ports in Unity (CTR, OFB, Blowfish, RC4, XXTEA).
- **Alternatives:** `crypto-js` or one package per cipher (dependencies, and no Rijndael-192/256 or RC2); a flat list of modes in the UI (40 options).
- **Consequences:** verified against .NET 8, BouncyCastle 2.4 (program in `tests/fixtures/cipher-vectors.cs.txt`) and the XXTEA reference C code. Left out: ChaCha20/Salsa20 and Twofish, which have not been seen in Unity saves.

## ADR-032 · Paddings read from the data, and a new IV in stream modes (2026-12-21)
- **Decision:** the search no longer tries each padding separately: it decrypts once and `paddingsFor()` says which ones fit (PKCS#7, ANSI X.923, ISO 10126, zeros), and it keeps the first one after which the document ends cleanly (`}`, `]`, `>`). When saving in CFB/OFB/CTR with the IV in front, a new IV is generated, as in GCM; CBC still reuses it (ADR-019).
- **Reason:** trying 5 paddings multiplied the candidates; ISO 10126 fits any small last byte, so without the end check it would cut zero-padded JSON. In stream modes, reusing the IV with different content reveals the XOR of the two plaintexts.
- **Consequences:** a stream-mode save is not byte-identical after saving it without changes; the game reads it anyway because it takes the IV from the file.

## ADR-033 · PasswordDeriveBytes in both versions, .NET and Mono (2026-12-21)
- **Decision:** `kdf.ts` implements PasswordDeriveBytes (PBKDF1 with Microsoft's extension) and offers two candidates: the .NET one (Framework and Core), which has a known bug in the second `GetBytes` call (the IV copies bytes from the wrong position), and the Mono one, which returns the stream in sequence. It is tried with the typed salt or no salt, SHA-1 and MD5, 100 or 2 iterations (or the ones given).
- **Reason:** it is the "Rijndael + PasswordDeriveBytes" of many old C# tutorials copied into Unity; games on Mono and on IL2CPP or .NET get different IVs from the same code.
- **Consequences:** the key is the same in both; ECB is tried only once. Verified against .NET 8; the Mono version follows Mono's source code.

## ADR-034 · The search only believes convincing results (2026-12-21)
- **Decision:** `convincing()` requires a key's result to be: at least 16 bytes; valid UTF-8 text of 24 bytes or more; JSON that starts with `{` or `[` and ends cleanly; MessagePack (without LZ4, under 64 KB) with less than half its bytes in bin/ext and, if short, some text key. The MessagePack filter continues past a long bin by decrypting only what comes after it (`modeDecryptAt`), and zlib is only accepted with the `0x78` header. The "IV at the start of the file" is tried last.
- **Reason:** with ~40 key forms × 6 ciphers × 6 modes × 5 IVs, each file tries thousands of schemes, and 12 of 300 small random files "opened" with a wrong key (E-016). Trying the IV in front first made a file with a derived IV open while losing its first block.
- **Alternatives:** limiting the default schemes (you would have to know which one the game uses); asking for confirmation (nobody can judge bytes).
- **Consequences:** 0 false positives in 400 random files; 640 KB with a wrong key in ~0.5 s. A MessagePack under 64 bytes with integer keys, or one that is almost all a bin (a big thumbnail in a save under 64 KB), is no longer recognized when encrypted.

## ADR-035 · Public-facing text in English (2026-12-21)
- **Context:** the repository, README, zip readme, `.exe` metadata and release notes were in Spanish.
- **Decision:** everything outside the app's UI is written in English: `README.md`, the zip's `README.txt` (renamed from `LEEME.txt`), the `.exe` file description, `CLAUDE.md`, `docs/`, code comments, and PR titles (the release notes are generated from them). The UI stays bilingual (ADR-002) and still starts in the system language.
- **Reason:** the app is for anyone, so its names and text are in English.
- **Alternatives:** bilingual docs (twice the upkeep, and they drift apart).
- **Consequences:** Spanish sample strings in the tests (`ñandú`, `Héroe`) stay on purpose: they test non-ASCII text. The `es` dictionary in `i18n.ts` stays in Spanish.

## ADR-036 · Sample files generated in CI and attached to every release (2026-12-22)
- **Context:** manual test files should always be at hand. They were made by hand once and lived outside the repository.
- **Decision:** `scripts/samples.ts` (`npm run samples`) writes 36 sample files and a `README.txt` with their keys, and checks each one with the real core (detection, layers, parse errors, right key opens it, wrong key does not). CI runs it on every build and attaches `JsonVisualizer-<version>-sample-files.zip` to the release.
- **Reason:** generated files cannot drift from the app: a change that breaks one fails CI. The big files (20 MB and 100 MB) would bloat the repo; generating them costs ~10 s.
- **Alternatives:** committing the files to the repo (25 MB, and stale when formats change); putting them inside the portable zip (most users do not want 25 MB of test data next to the `.exe`).
- **Consequences:** IVs are random, so the encrypted files differ on every release; the keys stay the same. Binary samples are copies of `tests/fixtures/`.

## ADR-037 · The HMAC key can be typed after opening, in the format bar (2026-12-23)
- **Context:** a signed save opened with only the encryption key is read-only (ADR-029). The only way to edit it was to reopen the file and type the signature key in Salt, under Advanced options, before decrypting. Trying sample 31 showed it was hard to find.
- **Decision:** while the file is `readonly_mac`, `InfoBar` shows a "HMAC signature key" field (`MacKeyForm`). `core.addMacKey(text)` runs `unlockDetection()` again with what the user typed to unlock plus that text as the salt, and only replaces the document if the signature verifies. The worker keeps the typed `UnlockInput` in memory while the file is open; it is cleared on the next `open()`.
- **Reason:** the message already says the file is read-only because of the signature; the fix belongs next to it, not behind a collapsed section of a panel that is gone once the file opens.
- **Alternatives:** keeping `UnlockPanel` open after unlocking (more clutter for every encrypted file); verifying only the MAC with the layer's derived key (needs the cipher input bytes, which `unlockDetection` already rebuilds); storing the key in the UI (breaks ADR-020).
- **Consequences:** ADR-020 still holds: the key never leaves the worker and is never persisted. Nothing is lost on swap, because a read-only file has no edits.

## ADR-038 · The README is for users; the working docs stay in the repo (2026-12-25)
- **Decision:** `README.md` covers what the app does, how to download, build and test it. How releases are cut, the documentation harness and the working rules live only in `CLAUDE.md` and `docs/`, written without personal details.
- **Reason:** the repository is public; visitors want the app, not the internal process.
- **Layout:** the README opens with five **Highlights** (the same points as the portfolio page), followed by the complete **All features** list. A new feature goes in All features; it only goes in Highlights if it replaces one of the five.
- **Top image:** an animation of the everyday flow (unformatted JSON → tree → table → edit → saved with only that value changed). Encryption is left out of it: it is the deeper feature, but a raw block turning readable is what a visitor gets at first sight. It comes first because it says what the app does in a few seconds; the real screenshot follows the intro. The animation is an illustration, not a capture, so it stays readable at README width.

## ADR-039 · MIT license (2026-12-25, replaced by ADR-041)
- **Decision:** the code is under the MIT license, with the GitHub username `alejandrodeveloper7` as the copyright holder. `LICENSE` at the root, a License section in the README and `license = "MIT"` in `package.json` and `Cargo.toml`.
- **Reason:** the repository is public and the code may be reused freely as long as the notice is kept. MIT is the most common choice for that.
- **Rejected:** no license (code visible but not reusable); GPL/Apache (more conditions than needed).

## ADR-040 · Common base as a copied folder, shown inside React (2026-12-31)
- **Decision:** language, app color, new versions and the link for bugs come from `src/common/`, the same folder in several apps, written in plain JavaScript. `lib/base.ts` creates it and `BaseDialogs.tsx` puts its contents in the app's `Modal`. The language button of the toolbar became the Settings button; the theme button stays.
- **Reason:** one behavior in every app, and one place to fix it. Plain DOM works the same with and without React.
- **Details:** the language chosen in earlier versions (`jv.lang`) is copied once. App colors are made for dark themes, so on the light theme `<body>` gets a darker one (`--accent-light`). The app only tells about new versions: updating by itself would need a signed package.
- **Rejected:** rewriting the base as React components (two versions to keep equal); a package or submodule (one repository should be enough to build).

## ADR-041 · MIT with the Commons Clause (2026-12-31)
- **Decision:** anyone can use, read and change the app, also at work, but not sell it. It is "source available", not open source. The zip carries `LICENSE.txt` and `THIRD-PARTY-NOTICES.txt`.
- **Reason:** plain MIT (ADR-039) allows reselling the app. The libraries inside keep their own licenses, which ask for their notices.

## ADR-042 · Connections of the window and Windows manifest (2026-12-31)
- **Decision:** `connect-src` allows the app itself, `https://api.github.com` and Tauri's own channel (`ipc:`). `open_url` in Rust opens only pages of this repository. The `.exe` has a full manifest (normal user, Windows 10/11, per-monitor DPI, long paths).
- **Reason:** without a `connect-src`, the policy blocked Tauri's normal channel and it used a slower one. An explicit manifest makes the `.exe` less suspicious to antivirus programs.

## ADR-043 · One dark theme with a background color (2026-12-31)
- **Decision:** the light theme and its button are gone. Settings has the background color, six dark ones besides the original, next to the accent. It replaces what ADR-040 says about themes.
- **Reason:** the sibling apps are dark, and two themes meant checking every color twice. A background color gives more to choose with one set of rules.
- **Details:** only the hue of the background is used. Every grey in `GREYS` (`lib/base.ts`) keeps its place between dark and light and gets a bit more light, so text stays readable. The colors of keys and values do not change. Styles load before the app, because the base reads the original greys when it starts.
