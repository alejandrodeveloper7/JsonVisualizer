# Json Visualizer

![A one-line JSON file opened as a readable tree, then as a sortable table, one value edited and the file saved with only that value changed](docs/images/hero.gif)

A portable Windows viewer and editor for JSON and save files, built for Unity developers. It opens huge files, and it opens compressed, encrypted and binary saves. It is a desktop app built with Tauri 2, React and TypeScript.

![Json Visualizer showing an encrypted save (Base64, AES-CBC, gzip) opened as a tree, with the detail panel](docs/screenshot.png)

**Download:** get the latest `JsonVisualizer-<version>-portable-win64.zip` from [Releases](../../releases), unzip it and run `Json Visualizer.exe`. There is nothing to install. To update, put the new `.exe` in the place of the old one: your settings are kept in your Windows user profile.

**Sample files:** each release also has `JsonVisualizer-<version>-sample-files.zip`: 36 files to try every feature (broken JSON, big files, MessagePack, BinaryFormatter, one save per cipher…), with the keys in its `README.txt`.

## Highlights

- **Encrypted saves with only the key:** type the key from the game's code and the app finds the cipher, mode and key form by itself. A wrong key opens nothing.
- **Layered and binary saves:** Base64, gzip, zlib, MessagePack, binary plist, .NET BinaryFormatter and custom BinaryWriter saves open as a readable tree.
- **Saves exactly as the game expects:** an edit changes only the bytes of that value, and every layer (compression, encryption, signature) is put back on save.
- **Huge files:** a 114 MB file with 6.8 M nodes opens in about a second, and the window never freezes.
- **Errors you can fix:** broken JSON still opens, with the exact line and column and a plain explanation.

## All features

- **Big files:** a tolerant parser builds a compact index over the bytes, so a 114 MB file with 6.8 M nodes opens in about a second.
- **Views:** a virtualized tree, a table for arrays of objects (sort by column, edit with a double click), a text view and a hex view.
- **Search and paths:**
  - Search keys and values.
  - Copy the path of any node as JSONPath, C# or `SelectToken`.
- **Validation:**
  - Errors show their exact line and column.
  - Non-standard JSON still opens, with a warning. That covers comments, trailing commas, NaN/Infinity, single quotes and unquoted keys.
- **Newtonsoft.Json:**
  - `$type` appears as a class-name tag.
  - `$id`/`$ref` links can be followed.
  - JSON stored inside strings, as is common in PlayerPrefs, can be opened and edited on its own.
- **Editing that keeps the format:** only the bytes of the edited node change. Formatting, order and comments are kept. Undo and redo go back 200 steps. Formatting and minifying are one click.
- **Safe saving:**
  - The first save in each session writes a `.bak` copy of the original.
  - Writes are atomic.
- **Layered saves:**
  - BOM, UTF-16, gzip, zlib and Base64 are detected, and the same layers are applied again on save.
  - MessagePack (including MessagePack-CSharp LZ4) and binary plist open as a tree and save back in their own format.
  - .NET BinaryFormatter opens read-only, without running anything from the file, and can be exported as JSON.
- **Encrypted saves:** type the game's key and the app finds the scheme.
  - Ciphers: AES, Rijndael-192/256, TripleDES/DES, RC2 and Blowfish (in CBC, ECB, CFB, OFB or CTR mode), AES-GCM, RC4, XXTEA and XOR.
  - Keys can be text (UTF-8 or UTF-16), hex, Base64, a hash (MD5, SHA-1, SHA-256 or SHA-512), a PBKDF2 or PasswordDeriveBytes password, or an Easy Save 3 password.
  - HMAC signatures are checked and recomputed.
  - Saving encrypts the file the same way again.
  - The key is never stored.
- **BinaryWriter saves:** describe the fields in a small schema (`version: int`, `items: Item[]` and so on). The app reads the file, edits it and writes it back byte for byte. When the schema does not fit, it says which field and byte failed.
- **Interface:** English and Spanish, light and dark themes, a color for the app of your choice, drag and drop, and "Open with".
- **New versions:** a notice inside the app when there is one. It can be turned off.
- **Private:** your files and keys never leave your PC. The only connection asks GitHub, once a day at most, whether there is a new version. The app keeps its settings, the paths of recent files and the schemas you write in your Windows user profile.

Requirements: Windows 10 or 11 with Microsoft Edge WebView2, which Windows already includes. The .exe is not signed, so SmartScreen may warn the first time. Choose "More info" and then "Run anyway".

Something does not work, or you have an idea? [Open an issue](../../issues/new/choose).

## Project layout

- `src/core/`: the core, with no UI dependencies (it runs in a Web Worker).
  - `parser.ts`: the tolerant JSON parser and its compact index.
  - `detect.ts`: layer detection, and re-applying the layers on save.
  - `doc.ts`: the document model. It covers visible rows, search, tables, paths, format-preserving edits, and undo/redo.
  - Codecs (`msgpack.ts`, `bplist.ts`, `nrbf.ts`, `schema.ts`) and ciphers (`cipher.ts`, `unlock.ts` and the pure cipher modules).
- `src/common/`: language, app color and new versions, shared by several apps.
- `src/lib/`: UI helpers without React (paths, formatting, JSON values, host, RPC, i18n).
- `src/hooks/`: reusable hooks (preferences, recent files, toasts, shortcuts).
- `src/components/`: the interface (virtualized tree, table, text, hex, detail panel, bars).
- `src-tauri/`: the native Rust wrapper. It reads and saves files (with a `.bak` copy and an atomic write) and opens files passed as arguments.
- `tests/`: core and helper tests, performance tests and UI tests (`tests/ui/run.py`).

## Building on Windows

1. Install [Node.js](https://nodejs.org) 20+ and [Rust](https://rustup.rs), with the Visual Studio Build Tools ("Desktop development with C++" workload).
2. In this folder, run `npm install`.
3. Run `npm run tauri dev` for development with live reload.
4. Run `npm run tauri build -- --no-bundle` for the final executable. It is written to `src-tauri/target/release/Json Visualizer.exe`.
   Built this way (MSVC), the .exe does not need `WebView2Loader.dll` next to it.

You can also try the interface in a browser with `npm run dev`. In the browser, Save downloads the file instead of writing it.

## Tests

- `npm test`: the core and the helpers (every `tests/*.test.ts`).
- `npm run typecheck`: strict TypeScript, with no dead code allowed.
- `npm run test:ui`: the interface, with Playwright (`pip install playwright`). It starts Vite by itself. Add `-- --big` to include the 114 MB file.
- `npm run perf`: core performance on a generated file.
- `npm run samples`: writes the sample files to `out/samples` and checks each one with the core.

## License

Json Visualizer is source available under the [MIT License with the Commons Clause](LICENSE) © alejandrodeveloper7. You can use it for free, also at work, read the code and change it. You cannot sell Json Visualizer, or a product or service whose value comes mostly from it.

The files you open and save are yours, with no conditions. The licenses of every library inside the app are in `THIRD-PARTY-NOTICES.txt` in the download.
