# Catálogo

Inventario de todo lo que usa y ofrece el proyecto. **Consúltalo antes de crear algo nuevo** y actualízalo en el mismo cambio que añada, mueva o borre una pieza. Marca con ⚠️ lo que tenga duplicados pendientes (ver deuda en `progress.md`). Hoy no hay ninguno.

## Dependencias

### JavaScript (`package.json`)
| Paquete | Versión | Uso |
|---|---|---|
| `react`, `react-dom` | ^18.3 | Interfaz |
| `@tauri-apps/api` | ^2.13 | `invoke`, ventana, webview (solo desde `lib/host.ts`) |
| `@tauri-apps/plugin-dialog` | ^2.9 | Diálogos abrir/guardar (solo desde `lib/host.ts`) |
| `vite`, `@vitejs/plugin-react` | ^6.4 / ^4.7 | Dev server y build (puerto 1420) |
| `typescript` | ^7.1 | Tipado (`npm run build` hace `tsc --noEmit`) |
| `@tauri-apps/cli` | ^2.13 | `npm run tauri dev/build` |

| `esbuild` | ^0.25 | Empaqueta las pruebas para Node (`scripts/test.mjs`, `scripts/perf.mjs`) |

Fuera de `package.json`: Python 3 + `playwright` (pip) y Chrome para `tests/ui/run.py`.

### Rust (`src-tauri/Cargo.toml`)
| Crate | Uso |
|---|---|
| `tauri` 2 | Shell nativo, IPC |
| `tauri-plugin-dialog` 2 | Diálogos nativos |
| `tauri-build` 2 | Build script |

APIs del navegador en las que se apoya el núcleo: `crypto.subtle` (AES-GCM, PBKDF2, SHA-256), `CompressionStream`/`DecompressionStream` (gzip, deflate), `TextEncoder`/`TextDecoder`, Web Workers con buffers transferibles.

## Sistemas

| Sistema | Dónde | Qué ofrece | Reutilízalo para |
|---|---|---|---|
| Parser tolerante | `core/parser.ts` → `parse(bytes)` | Índice `Parsed` en arrays tipados, `Issue[]` con línea/columna | Cualquier validación de texto JSON (también valores sueltos: `Doc.validateValue`) |
| Detección por capas | `core/detect.ts` → `detect()`, `reapply()` | Quita y repone BOM, UTF-16, gzip, zlib, Base64; clasifica el payload (`looksBinary` evita tomar datos cifrados por texto) | Añadir capas nuevas (AES en fase 2) |
| Códecs binarios | `core/codec.ts` → `decodeCodec`, `encodeCodec`; `core/msgpack.ts`, `core/bplist.ts`, `core/nrbf.ts`; árbol común en `core/jval.ts` | MessagePack y plist binario ⇄ JSON (lectura y guardado), BinaryFormatter → JSON (solo lectura, sin ejecutar nada). Capa `codec` al final de `layers` | Cualquier formato binario autodescriptivo nuevo: un `decodeX`/`encodeX` a `JVal` y su caso en `codec.ts` |
| Cifrado | `core/block.ts`, `core/aes.ts`, `core/des.ts`, `core/rc2.ts`, `core/blowfish.ts`, `core/stream.ts`, `core/md5.ts`, `core/kdf.ts`, `core/cipher.ts`, `core/unlock.ts`; textos en `lib/cipherText.ts` | Cifrados de bloque puros (AES, Rijndael-192/256, DES/TripleDES, RC2, Blowfish) con ECB, CBC, CFB-8, CFB, OFB y CTR, rellenos de .NET; AES-GCM con WebCrypto; RC4, XXTEA, XOR; hashes, PBKDF2 y PasswordDeriveBytes; HMAC al final; búsqueda del esquema con la clave | Un cifrado de bloque nuevo: su `BlockCipher`, su entrada en `BLOCK_SIZE`/`MAKE` de `cipher.ts`, en `BlockAlgo`/`CIPHER_ALGOS` de `types.ts` y en `BLOCK_ALGOS` de `unlock.ts`, y su nombre `alg_*` en i18n |
| Modelo de documento | `core/doc.ts` → `class Doc` | Filas visibles, expansión, búsqueda, tablas, rutas, Newtonsoft, edición por splice, deshacer/rehacer, serializar | Cualquier operación sobre el documento abierto |
| RPC con el worker | `core/worker.ts` + `lib/rpc.ts` → `core.*` | Llamadas asíncronas tipadas al `Doc`, transfiere `Uint8Array` | Toda nueva operación del núcleo: añadir en `api` (worker) **y** en `core` (rpc) |
| Host | `lib/host.ts` | Abrir, guardar, guardar como, archivo de arranque, título, arrastrar, cierre, portapapeles, `store` | Todo lo que dependa de Tauri o del navegador |
| Persistencia ligera | `lib/host.ts` → `store`; `hooks/useStoredState` | `localStorage` con prefijo `jv.` (tema, idioma, ancho del panel, recientes) | Cualquier preferencia: usa `useStoredState`, no `store` a mano |
| Valores JSON escritos por el usuario | `lib/jsonValue.ts` | Tipos de editor (`EType`), validación de números, texto → literal | Todo campo que edite un valor |
| Avisos | `hooks/useToast.ts` | `useToast()`, `makeCopier()` | Mensajes breves y "copiado" |
| i18n | `lib/i18n.ts` → `translate`, `useT`, `LangCtx` | Diccionarios `es`/`en` con variables `{n}` | Todo texto visible |
| Lista virtual | `components/VirtualList.tsx` | Filas de altura fija, scroll escalado para millones de filas, cabecera fija | Cualquier lista o tabla larga |
| Temas | `src/styles.css` | Variables CSS (`--bg`, `--k`, `--str`…) y `data-theme` en `<html>` | Colores nuevos: añadir variable, no hex sueltos |
| Guardado seguro | `src-tauri/src/main.rs` → `write_file` | `.bak`, temporal + rename atómico | Cualquier escritura a disco |

## Módulos y API pública

### `src/core/`
- **`types.ts`**: `CipherMode`, `CIPHER_MODES` (único valor del archivo), `CipherInfo`, `UnlockInput`, `SchemaFail`, `PathSeg`, `Row`, `NodeDetail`, `DocInfo`, `EditOp`, `SearchOpts`, `SearchResult`, `Cell`, `TableInfo`, `TableRow`, `Issue`. Contrato entre worker y UI: todo tipo que cruce `rpc` va aquí.
- **`parser.ts`**: `T_NULL…T_OBJ`, `isContainer`, `parse`, `computeLineStarts`, `lineOf`, `colOf`, `decodeRaw`, `decodeStringToken`, `quoteJson`.
- **`block.ts`**: `BlockCipher` (interfaz de un cifrado de bloque), `BlockMode`, `isStreamMode`, `padUnit`; `blocksEncrypt`, `blocksDecrypt` (ECB/CBC), `modeEncrypt`, `modeDecrypt` (cualquier modo), `modeDecryptAt` (descifra un trozo del medio sin lo anterior); `Padding`, `pad`, `unpad`, `paddingsFor` (qué rellenos encajan con unos datos), `pkcs7Pad`, `pkcs7Unpad`, `padZeros`, `unpadZeros`.
- **`aes.ts`**: `rijndael(key, nb)` genérico, `aes(key)` (bloque 16), `rijndael192(key)` (bloque 24), `rijndael256(key)` (bloque 32, `RijndaelManaged`).
- **`des.ts`**: `tripleDes(key)`: DES (8 bytes), TripleDES de 2 claves (16) o 3 claves (24).
- **`rc2.ts`**: `rc2(key)` (RFC 2268, claves de 5 a 16 bytes como .NET).
- **`blowfish.ts`**: `blowfish(key)` (claves de 4 a 56 bytes; las tablas iniciales se calculan con los dígitos de pi).
- **`stream.ts`**: `rc4(key, data)`, `xxteaEncrypt`, `xxteaDecrypt` (formato xxtea-dotnet con la longitud al final).
- **`md5.ts`**: `md5(data)`.
- **`kdf.ts`**: `Hash`, `digest(hash, data)`, `pbkdf2`, `passwordDeriveBytes(pass, salt, hash, iterations)` → `{ net, mono }` (`KeyIvDeriver`: clave y el IV pedido justo después).
- **`cipher.ts`**: `CipherParams`, `MacParams`, `IvSource`, `splitMode`, `blockCipher(mode, key)`, `blockSize`, `ivLength`, `keyOk`, `usualKeyLengths`, `splitIv`, `hmac`, `decryptWith`, `encryptWith` (IV nuevo en GCM y modos de flujo; recalcula el HMAC; sin su clave lanza `err_codec_mac`).
- **`unlock.ts`**: `unlock(data, input)`, `unlockDetection(det, input)`, `bytesForms(s)` (texto/hex/Base64). `UnlockInput.algo` y `.mode` acotan la búsqueda.
- **`detect.ts`**: `LayerType` (incluye los modos de cifrado y los códecs), `Layer.cipher`, `Layer.codec`, `PayloadKind`, `Detection`, `detect`, `reapply`, `gzip`/`gunzip`, `deflate`/`inflate`, `encodeUtf16`.
- **`base64.ts`**: `looksLikeBase64`, `decodeBase64` (null si no es Base64), `encodeBase64`, `toBase64` (a string), `fromBase64` (de string; lanza `err_codec_base64`).
- **`jval.ts`**: `JVal` (`JNum` guarda el literal, `JObj` los miembros en orden), `num`, `obj`, `isNum`, `isObj`, `isFloatLit`, `intLit`, `floatLit` (forma corta, float32 incluido), `floatOf`, `intOf` (bigint), `tagged` (objetos `{"$binary": …}`), `writeJson`, `readJson` (con `parse()`), `ByteWriter`, `ByteReader`.
- **`codec.ts`**: `CodecType` (`msgpack`, `bplist`, `nrbf`, `schema`), `CodecParams` (`f32`, `readOnly`, `schema`, `lz4`), `decodeCodec(kind, bytes)` (null si no decodifica), `decodeSchemaCodec(schema, bytes)` (lanza `SchemaError`), `encodeCodec(params, json)` (lanza `err_codec_*`).
- **`schema.ts`**: `parseSchema(text)` → `Schema` (`Field`, `Count`), `decodeWithSchema`, `encodeWithSchema` (los campos de longitud se reescriben con la longitud real de su array), `SchemaError` (`code`, `line`, `path`, `offset`, `extra`). Decimal de .NET (16 bytes) incluido.
- **`msgpack.ts`**: `decodeMsgpack`, `encodeMsgpack`; LZ4 de MessagePack-CSharp: `looksLikeMsgpackLz4`, `unwrapLz4` (Lz4BlockArray / Lz4Block), `wrapLz4`, `Lz4Mode`; `msgpackScan(b, total, st)` (¿pueden ser estos bytes MessagePack? Devuelve dónde seguir tras un bin/ext largo; cuenta bytes de bin y claves de texto) y `msgpackPrefixOk(b, total)`; los usa el filtro de `unlock.ts`.
- **`lz4.ts`**: `lz4Decompress(src, outLen)` (bloque LZ4, con límites), `lz4Compress(src)` (greedy, LZ4 válido). **`bplist.ts`**: `decodeBplist`, `encodeBplist`. **`nrbf.ts`**: `decodeNrbf` (solo lectura; `List<T>` y `Dictionary<K,V>` aplanados).
- **`doc.ts`** (`Doc`): `load`, `children`, `keyOf`, `isTable`, `rows`, `row`, `indexOfId`, `toggle`, `expandAll`, `reveal`, `path`, `detail`, `rawText`, `prettyText`, `resolveRef`, `search`, `tableInfo`, `tableRows`, `lines`, `fullText`, `hexRows`, `serialize`, `validateValue`, `apply`, `doUndo`, `doRedo`, `output(plain?)` (`plain`: solo el JSON, para exportar), `readOnly()` (clave i18n si el formato es de solo lectura), `info`. Internos útiles: `shortTypeName` (`$type` → nombre corto), `spliceBytes` (función del módulo), `skipWsComments`, `splice`/`doSplice`, `commitStructure` (tras cada reparse).
- **`worker.ts`**: tabla `api` de métodos expuestos; `readSchema(text)` (lee el archivo abierto con un esquema: `{ info }` o `{ fail }`), `reopen()` (vuelve a la detección original); `formatText` crea un `Doc` temporal para formatear texto suelto.

### `src/lib/`
- **`rpc.ts`**: objeto `core` con un método por cada entrada de `api`.
- **`host.ts`**: `isTauri`, `readPath`, `openDialog`, `saveToPath`, `saveAsDialog`, `webDownload`, `startupPath`, `setTitle`, `onNativeDrop`, `onCloseRequested`, `forceClose`, `copyText`, `store`.
- **`paths.ts`**: `jsonPath`, `csharpPath`, `selectTokenPath`, `formatPath`, `PathFormat`, `PATH_FORMATS` (lista única para menús y panel; un formato nuevo se añade solo aquí).
- **`format.ts`**: `fmtBytes`, `baseName`, `ellipsis`.
- **`jsonValue.ts`**: `EType`, `ETYPES`, `NUM_RE`, `isNumberText`, `etypeOf`, `etypeLabelKey`, `toJsonLiteral` (tipo elegido), `inferJsonLiteral` (tipo deducido, celdas).
- **`drag.ts`**: `startHorizontalDrag(e, onMove)`.
- **`i18n.ts`**: `Lang`, `TKey`, `translate`, `LangCtx`, `useT`.
- **`cipherText.ts`**: `cipherLabel(mode, t)` ("Blowfish-CFB-8"), `layerLabel(layer, t)` (nombre de una capa en la barra de formato), `keyFormLabel`, `describeCipher(info, t)`.

### `src/hooks/`
- **`useStoredState(key, init)`**: `useState` persistente.
- **`useRecentFiles()`**: `{ recent, add, remove }`, máximo 8.
- **`useToast()`** y **`makeCopier(show, label)`**.
- **`useGlobalShortcuts({ open, save, find, findNext, undo, redo })`**: Ctrl+O/S/F/Z/Y, F3.

### `src/components/`
| Componente | Qué es |
|---|---|
| `TreeView` | Árbol virtualizado con teclado; handle `TreeHandle` |
| `TableView` | Tabla de un array de objetos, orden por columna, edición en celda |
| `TextView` | Texto completo con números de línea y error; handle `gotoLine` |
| `DetailPanel` | Panel del nodo seleccionado: valor, tipo, clave, ruta, Newtonsoft |
| `VirtualList` | Ver Sistemas |
| `Highlight` | Resalta coincidencias de búsqueda en un texto |
| `Modal`, `ConfirmModal`, `JsonEditModal` | Diálogos; `JsonEditModal` valida JSON en vivo |
| `UnlockPanel` | Formulario de clave de los archivos cifrados, con selectores de algoritmo y modo (`CIPHER_ALGOS`, `BLOCK_MODES`) |
| `SchemaPanel` | Formulario del esquema BinaryWriter en la vista Hex; recuerda el esquema por nombre de archivo (`jv.schemas`) y lo aplica al abrir. Los formularios de la vista Hex comparten la clase CSS `.hexform` |
| `HexView`, `IssuesPanel`, `ContextMenu` (`Misc.tsx`) | Vista hex, lista de errores/avisos, menú contextual (`MenuItem`) |
| `Icon` (`Icon.tsx`) | `Icon` + diccionario de trazos `I` |
| `StatusBar`, `InfoBar`, `SearchBox`, `Welcome` | Barra inferior, barra de formato/errores, buscador, pantalla inicial |
| `App.tsx` | Estado global, barra de herramientas, abrir/guardar, navegación, menú contextual, teclado del árbol |

### `src-tauri/src/main.rs`
Comandos: `read_file(path)`, `write_file(request)` (cuerpo crudo + cabeceras `path`, `backup`), `startup_file()`. Permisos en `capabilities/default.json`.

## Utilidades (busca aquí antes de escribir una)

| Necesito… | Usa | Dónde |
|---|---|---|
| Formatear un tamaño en bytes | `fmtBytes` | `lib/format.ts` |
| Nombre de archivo de una ruta | `baseName` | `lib/format.ts` |
| Recortar un texto con "…" | `ellipsis` | `lib/format.ts` |
| Cambiar la extensión de una ruta | `withExt` | `lib/format.ts` |
| Convertir texto del usuario a literal JSON | `toJsonLiteral` / `inferJsonLiteral` | `lib/jsonValue.ts` |
| Saber si un nodo es array u objeto | `isContainer(t)` | `core/parser.ts` |
| Arrastrar para redimensionar | `startHorizontalDrag` | `lib/drag.ts` |
| Copiar y avisar | `makeCopier` | `hooks/useToast.ts` |
| Guardar una preferencia en estado React | `useStoredState` | `hooks/useStoredState.ts` |
| Recorrer los formatos de ruta | `PATH_FORMATS` | `lib/paths.ts` |
| Validar un trozo de JSON | `core.validate(text)` | `rpc.ts` → `Doc.validateValue` |
| Formatear/minificar texto suelto | `core.formatText(text, pretty)` | `rpc.ts` → `worker.ts` |
| Escapar un string a JSON | `quoteJson` | `core/parser.ts` |
| Decodificar un string del buffer | `decodeStringToken` | `core/parser.ts` |
| Offset → línea / columna | `lineOf`, `colOf` | `core/parser.ts` |
| Nombre corto de un `$type` | `shortTypeName` | `core/doc.ts` (privado) |
| Sustituir un rango de bytes | `spliceBytes` | `core/doc.ts` (privado) |
| Ruta de un nodo como texto | `formatPath(f, segs)` | `lib/paths.ts` |
| Cifrar / descifrar con un esquema conocido | `encryptWith`, `decryptWith` | `core/cipher.ts` |
| Cifrado de bloque por modo y clave | `blockCipher`, `modeEncrypt`/`modeDecrypt`, `pad`/`unpad` | `core/cipher.ts`, `core/block.ts` |
| Hash o derivar clave e IV de una contraseña | `digest`, `pbkdf2`, `passwordDeriveBytes` | `core/kdf.ts` |
| Nombre visible de un cifrado o una capa | `cipherLabel`, `layerLabel`, `describeCipher` | `lib/cipherText.ts` |
| Interpretar lo que el usuario escribe como bytes | `bytesForms` | `core/unlock.ts` |
| Comprimir / descomprimir | `gzip`, `gunzip`, `deflate`, `inflate` | `core/detect.ts` |
| LZ4 en bloque | `lz4Compress`, `lz4Decompress` | `core/lz4.ts` |
| Base64 | `encodeBase64`, `decodeBase64`, `toBase64`, `fromBase64`, `looksLikeBase64` | `core/base64.ts` |
| UTF-16 | `encodeUtf16` | `core/detect.ts` |
| Leer un binario sin formato propio | un esquema: `parseSchema` + `decodeSchemaCodec` | `core/schema.ts`, `core/codec.ts` |
| Leer o escribir binario con límites | `ByteReader`, `ByteWriter` | `core/jval.ts` |
| Número JSON ⇄ entero de 64 bits / float | `intLit`, `floatLit`, `intOf`, `floatOf`, `isFloatLit` | `core/jval.ts` |
| Árbol JSON genérico desde/hacia texto | `readJson`, `writeJson` | `core/jval.ts` |
| Copiar al portapapeles | `copyText` | `lib/host.ts` |
| Guardar una preferencia | `store.get/set` | `lib/host.ts` |
| Traducir un texto | `useT()` / `translate` | `lib/i18n.ts` |

## Pruebas y scripts

| Archivo | Qué hace | Cómo se lanza |
|---|---|---|
| `tests/harness.ts` | `eq()` y `done()` comunes a todas las pruebas | — |
| `tests/core.test.ts` | Núcleo: parser, errores, edición, capas, deshacer/rehacer, detección | `npm test` |
| `tests/crypto.test.ts` | Cifrado: vectores FIPS-197, y saves hechos como en C# (CBC+IV+Base64, Rfc2898, ECB+SHA-256, GCM, gzip dentro, XOR, IV fijo con relleno a ceros, clave errónea, MessagePack y BinaryFormatter cifrados, Easy Save 3 con y sin gzip, TripleDES/DES contra Node, Rijndael-256 contra BouncyCastle, MD5, HMAC-SHA256/SHA1 verificado y recalculado, HMAC sin clave = solo lectura) con ida y vuelta | `npm test` |
| `tests/lib.test.ts` (cifrados) | Nombres de cifrados, capas y formas de clave de `lib/cipherText.ts` | `npm test` |
| `tests/ciphers.test.ts` | El resto de cifrados contra .NET 8, BouncyCastle y la referencia en C de XXTEA (`fixtures/cipher-vectors.json`, generado con `fixtures/cipher-vectors.cs.txt`): Rijndael-192, RC2, Blowfish, RC4, XXTEA, CFB-8/CFB/OFB/CTR (y contra Node), ANSI X.923/ISO 10126, PasswordDeriveBytes .NET/Mono, PBKDF2-SHA512, clave UTF-16 y hash recortado; 16 saves abiertos, editados y guardados; búsqueda acotada; clave errónea en 170 KB | `npm test` |
| `tests/codec.test.ts` | Códecs: MessagePack (ida y vuelta idéntica, float32, enteros de 64 bits, `$map`, dentro de gzip+Base64, LZ4 de MessagePack-CSharp en los dos modos), LZ4 en bloque, plist binario, BinaryFormatter contra el JSON esperado, solo lectura, exportar, fuzzing de archivos dañados | `npm test` |
| `tests/schema.test.ts` | Esquemas BinaryWriter: lenguaje y errores con línea, save real de .NET 8 idéntico byte a byte, edición con longitudes sincronizadas, valores fuera de rango, errores de lectura con ruta y byte, gzip alrededor, fuzzing | `npm test` |
| `tests/lib.test.ts` | Utilidades: rutas, literales JSON, formato | `npm test` |
| `tests/perf.ts` + `tests/gen.cjs` | Rendimiento con un archivo generado (400.000 jugadores ≈ 114 MB) | `npm run perf` |
| `tests/ui/run.py` | Interfaz con Playwright: editar y guardar, capas y binario, archivo roto, save cifrado, formatos binarios, esquema BinaryWriter, save firmado con HMAC, Blowfish con el selector de algoritmo (`--big`: 114 MB) | `npm run test:ui` |
| `tests/fixtures/` | `save.json`, `broken.json`, `save_b64gz.sav`, `binary.sav`, `save_aes_cbc.sav` (clave `MySecretKey12345`), `save_aes_hmac.sav` (misma clave + HMAC-SHA256 con clave `MacKey-2024`), `save_blowfish.sav` (Blowfish-CBC, clave `blowfish-key`), `cipher-vectors.json` + `cipher-vectors.cs.txt` (vectores y saves de .NET 8 / BouncyCastle y el programa que los genera), `save.msgpack`, `intkeys.msgpack`, `prefs.plist` (hechos con Python `msgpack`/`plistlib`), `save.nrbf` y `collections.nrbf` + su `.expected.json` (hechos con .NET 8), `save_binarywriter.dat` + `save_binarywriter.schema` (BinaryWriter de .NET 8), `save_lz4array.msgpack`, `save_lz4block.msgpack`, `save_lz4plain.msgpack` (MessagePack-CSharp 2.5) | — |
| `tests/msgpack-lz4-gen/` | Programa C# que genera los `save_lz4*.msgpack` con MessagePack-CSharp (paquete NuGet solo para este generador, no para la app) | — |
| `tests/binarywriter-gen/` | Programa C# que genera `save_binarywriter.dat`: `dotnet run -- tests/fixtures` | — |
| `tests/nrbf-gen/` | Programa C# (.NET 8, BinaryFormatter activado a propósito) que genera los `.nrbf` de prueba: `dotnet run -- tests/fixtures`. Solo para regenerarlos, no forma parte de la app ni del CI | — |
| `scripts/test.mjs`, `scripts/perf.mjs` | Lanzadores de las pruebas con esbuild | — |
| `scripts/build-windows-cross.sh` | Compilación cruzada del `.exe` desde Linux (MinGW; necesita `WebView2Loader.dll` al lado) | — |
| `.github/workflows/build-release.yml` | CI en Windows: typecheck, pruebas, build MSVC, metadatos del `.exe`, zip portable y Release | PR y push a `main` |
| `packaging/LEEME.txt` | LEEME del zip portable (`{{VERSION}}` se sustituye) | — |

Un archivo `tests/<nombre>.test.ts` nuevo entra solo en `npm test`; un escenario de interfaz nuevo es una función más en `SCENARIOS` de `tests/ui/run.py`.

Archivos de prueba para el usuario (fuera del repo): `Json Visualizer\Pruebas\01…15` + `LEEME_PRUEBAS.txt`.
