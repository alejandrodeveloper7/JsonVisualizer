# Mistakes already made

Each entry: what happened → cause → fix → how to avoid it. Read it before starting a task.

## E-001 · Saving left the document without data ("detached" buffer), 2026-12-19
- **What happened:** after saving, the document in the worker was empty.
- **Cause:** `output()` returned the same `Uint8Array` the `Doc` used when there were no layers, and the worker **transfers** it to the UI thread with `postMessage(..., [buffer])`, which makes the original unusable.
- **Fix:** `Doc.output()` returns a copy if the buffer is its own (`out.slice()`).
- **Rule:** never transfer a buffer the core is still using. Everything the worker returns as a `Uint8Array` must be a new buffer.

## E-002 · The error marker in the gutter was misaligned, 2026-12-19
- **Cause:** a CSS class name clash between the line gutter and another element.
- **Rule:** use component-specific class names (component prefix) and search `styles.css` before creating one.

## E-003 · "Missing comma" pointed at the next line, 2026-12-19
- **Cause:** the error was reported at the unexpected token (start of the next line), not where the comma is missing.
- **Fix:** an `e_missing_comma_eol` code that points at the end of the previous line. Covered in `tests/core.test.ts` ("missing comma line/col").
- **Rule:** error messages must point where the user has to type, not where the parser noticed. Add a test with line and column.

## E-004 · The UI tests looked for Spanish text, 2026-12-19
- **Cause:** the Playwright selectors depended on visible text, and the UI started in English.
- **Rule:** pin the language in tests (`localStorage jv.lang`) or use selectors that do not depend on text.

## E-005 · The `.exe` could not be tested in a Windows emulator, 2026-12-19
- **What happened:** Wine could not start the app in the development environment; it was delivered without having been opened on Windows.
- **Rule:** any change in `src-tauri/` or the build is unverified until it has been started on a real Windows machine. Say so explicitly when delivering. (v0.1.0 started fine on Windows on 2026-12-20.)

## E-006 · Large test files could not be copied to the test machine, 2026-12-19
- **Cause:** a size limit when copying files between machines.
- **Fix:** the 100 MB file was delivered compressed (`.json.gz`), which the app opens directly.
- **Rule:** deliver large files compressed.

## E-007 · Duplicated code between components, found 2026-12-20
- **What happened:** `fmtBytes` copied in two places, and two text → JSON conversions with different rules (one accepts `NaN`, the other does not), so the table and the panel behaved differently with the same value.
- **Cause:** a local utility was written in each component instead of looking for an existing one.
- **Fix (2026-12-20):** all unified in `lib/format.ts`, `lib/jsonValue.ts`, `lib/drag.ts` and `hooks/` (see `progress.md`).
- **Rule:** check `docs/catalog.md` → "Utilities" before writing a helper.

## E-008 · A `sed` on a pattern with slashes deleted the wrong line, 2026-12-20
- **What happened:** while removing `baseName` from `host.ts` with `sed`, the hand-escaped `\\/` pattern matched and replaced the whole line with garbage; `tsc` caught it.
- **Rule:** for multi-line changes, or ones with slashes and quotes, edit with an exact-replace tool and run `npm run typecheck` right after.

## E-009 · A "random" test failed 1 in 10 times and hid a real bug, 2026-12-20
- **What happened:** the `entropy` test generates 4 KB of random bytes. If the first byte was `{`, `[` or `<`, the file was detected as broken JSON or XML instead of encrypted. A real encrypted save could open as "JSON with an error on line 1".
- **Cause:** `looksLikeJsonStart` and the XML detection only looked at the first character.
- **Fix:** `looksBinary()` in `detect.ts`: if the first 4 KB have more control bytes than slightly damaged text would, it is not JSON or XML. Fixed tests for `{`, `[` and `<` in front of random data; 1,000 runs in a row without a failure.
- **Rule:** a test that fails "sometimes" is a bug until proven otherwise. Run it in a loop to reproduce it and add the concrete case as a fixed test.

## E-010 · Renaming right after switching nodes renamed the previous node, 2026-12-20
- **What happened:** in the UI test, click on `playTimeSeconds` + F2 + typing renamed `settingsJson`, the node selected before. It happened in 3 of 4 runs after closing the embedded JSON dialog.
- **Cause:** the detail panel asks the worker for the new node asynchronously; until it arrives it keeps showing the previous one, and F2, focus and "Apply" acted on that one.
- **Fix:** `DetailPanel` is only editable when the loaded detail is the selected node's (`fresh`). An F2 or Enter requested earlier waits for it. Keys pressed in that gap are lost, but they never change another node.
- **Rule:** anything edited from a worker response checks that the response matches what the user has selected now. In UI tests, wait for the field to have focus and the expected value before typing.

## E-011 · Small Base64 encrypted saves were not recognized, 2026-12-20
- **What happened:** `Convert.ToBase64String(IV + AES(json))` of ~100 bytes was detected as "text", not encrypted, and the key found nothing.
- **Cause:** `detect()` only strips Base64 if what is inside is recognizable, and the entropy of under 64 bytes does not reach the "encrypted" threshold.
- **Fix:** `unlockDetection()` also tries the decoded Base64 bytes. The Hex view offers the key on `encrypted`, `binary` and `text` files.
- **Rule:** size heuristics (entropy, ratios) fail on small files: always test a case of a few bytes.

## E-012 · The `unlock.ts` quick filter would have rejected encrypted binary saves, 2026-12-21
- **What happened:** when MessagePack and plist were added, a MessagePack encrypted with AES-CBC would not have opened with the right key.
- **Cause:** `plausibleHead()` rejects, within two blocks, the schemes whose start does not look like a known format, and it only knew text, gzip, zlib and BinaryFormatter. The first byte of a MessagePack (`0x80`–`0x9f`) looks like noise.
- **Fix:** `plausibleHead()` also accepts `bplist` and the first bytes of a MessagePack map/array; `crypto.test.ts` opens an encrypted MessagePack and an encrypted BinaryFormatter.
- **Rule:** every new format `detect()` recognizes is also added to `plausibleHead()` and tested encrypted.

## E-013 · `useStoredState` lost the value if the component unmounted right after, 2026-12-21
- **What happened:** when reading a file with a schema, the schema was not remembered: `SchemaPanel` saved it and, in the same action, the app switched to the tree view and unmounted the panel.
- **Cause:** the hook wrote to `localStorage` in a `useEffect`, which never runs if the component unmounts in that same render. Moving the write into the `setState` *updater* does not work either: React does not run it if the component will not render again.
- **Fix:** `useStoredState` computes the new value with a `ref` and writes it at the moment the setter is called.
- **Rule:** whatever must persist cannot depend on an effect or on a later render of the component that asks for it.

## E-014 · With more candidates, wrong keys were accepted as "text", 2026-12-21
- **What happened:** after adding TripleDES, Rijndael-256, MD5 and the HMAC-stripped search, a wrong key sometimes opened the file as garbage text, and a failed search on 1 MB took 25 s.
- **Cause:** `accept()` took any result that `detect()` called "text" (bytes without control characters), and with hundreds of candidates one meets that by chance. Also, the two-block filter let ~4% of candidates through, which were then fully decrypted.
- **Fix:** "text" only counts if it is strict UTF-8; after stripping an HMAC, a result is only accepted with a verified signature or JSON; prefix and padding filters (ADR-030). `crypto.test.ts` checks that a wrong key is rejected.
- **Rule:** every time the number of candidates grows, measure false positives and wrong-key time again.

## E-015 · A short encrypted MessagePack stopped opening with the prefix filter, 2026-12-21
- **What happened:** `save.msgpack` encrypted with AES-CBC (187 bytes) was not found with the right key.
- **Cause:** the 2 KB prefix covered the whole file, PKCS#7 padding included, and `msgpackPrefixOk` rejects bytes after the document.
- **Fix:** if the prefix is the whole body, its padding (PKCS#7 or zeros) is removed before checking.
- **Rule:** a filter on "the first N bytes" must be tested with files shorter than N (see E-011).

## E-016 · With every cipher, a wrong key "opened" small files, 2026-12-21
- **What happened:** in a test with 300 random files of 32 to 680 bytes, 12 opened with a made-up key: as 4-byte text, as JSON starting with a digit, or as a MessagePack `[127, 6, 85]`.
- **Cause:** thousands of schemes per file; short files (and what remains after stripping a supposed HMAC) leave few checks, and `detect()` calls anything that starts with a digit JSON. Random MessagePacks got through with a bin whose length landed exactly at the end.
- **Fix:** `convincing()` (ADR-034) and the bin byte count in `msgpackScan`.
- **Rule:** when adding schemes to the search, run the random-files test with a wrong key (hundreds, small sizes), not just one case.

## E-017 · The MessagePack filter let noise through with a long bin, and each step cost a full decryption, 2026-12-21
- **What happened:** with CFB-8, a wrong key on 210 KB took 2 s per mode (65 s in total on 640 KB).
- **Cause:** `msgpackPrefixOk` accepted a bin16/bin32 header that ran past the 2 KB checked; 2% of candidates went on to decrypt the whole file, and in CFB-8 that is one block encryption per byte. Also, AES encryption computed `xtime` at every step (stream modes use encryption, not decryption).
- **Fix:** the long value must fit in the file and the check continues after it with `modeDecryptAt`; tables for `MixColumns` and `ShiftRows` together with `SubBytes`.
- **Rule:** measure the wrong key per mode (`algo`/`mode` in `UnlockInput`): a filter that lets little through can still cost a lot if what comes after it is expensive.

## E-018 · The tests with .NET vectors failed only on Windows CI, 2026-12-21
- **What happened:** `ciphers.test.ts` passed on Linux and failed on GitHub Actions ("plaintext is the original save").
- **Cause:** the vectors were generated with `save.json` in LF, and the Windows checkout converts it to CRLF (`core.autocrlf`).
- **Fix:** the test normalizes the file to LF before comparing.
- **Rule:** a test that compares bytes against a text fixture must normalize line endings (or use a binary fixture).

## E-019 · A Base64 save that starts with a digit opened as broken JSON, 2026-12-22
- **What happened:** while preparing manual test files, `Base64(IV + AES(json))` starting with `9` was detected as JSON with an error on line 1, so the key panel was never offered.
- **Cause:** `looksLikeJsonStart` treats any leading digit or `-` (and `//`) as JSON. Standard Base64 starts with a digit about one time in six.
- **Fix:** if the text is all Base64 and is not a bare number (`isBareNumber`), it is not JSON; detection goes on to the Base64 and entropy checks. Fixed tests in `core.test.ts`.
- **Rule:** format sniffing by the first byte must be tested with every first character the other formats can produce, not only the common ones (see E-009).

## E-020 · The check for new versions ran twice at start, 2026-12-31
- **What happened:** in development, GitHub was asked twice at every first start.
- **Cause:** the check was in an effect, and React's `StrictMode` runs effects twice.
- **Fix:** it starts once in `lib/base.ts` (`startCheck`); the effect only waits for its result.
- **Rule:** work that must happen once per start goes in a module, not in an effect.

## E-021 · The new LICENSE lost the MIT text, 2026-12-31
- **What happened:** v0.8.0 shipped a license file with the Commons Clause but without the MIT text it refers to.
- **Cause:** the clause was added on top of a copy that was cut too short.
- **Fix:** the MIT text is back (v0.8.1).
- **Rule:** `common.test.ts` looks for both parts of the license.
