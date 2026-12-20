# Progreso

_Última actualización: 2026-12-20_

## Estado

**Fase 2 (saves cifrados): v0.2.0 hecha.** Con la clave del juego abre saves en AES-CBC, ECB, GCM o XOR, y busca solo el esquema. Al guardar vuelve a cifrar igual. Fase 1 (visor y editor) terminada en v0.1.x y probada en Windows por el usuario.

Código en GitHub: `alejandrodeveloper7/JsonVisualizer`; cada versión nueva en `main` publica su zip portable en Releases (ADR-016). Copia local del usuario en `Json Visualizer\App` y 15 archivos de prueba en `Json Visualizer\Pruebas` (con `LEEME_PRUEBAS.txt`).

## Hecho

- Parser tolerante con índice compacto (114 MB / 6,8 M nodos en ~1 s).
- Errores con línea y columna exactas; JSON no estándar se abre con avisos.
- Árbol virtualizado, vista de tabla (ordenar, editar con doble clic), vista de texto, vista hex.
- Búsqueda en claves y valores; copiar ruta en JSONPath, C# y SelectToken.
- Newtonsoft: `$type` como etiqueta, `$id`/`$ref` navegables, `$values`; JSON dentro de strings editable aparte.
- Edición que conserva el formato (splice de bytes), deshacer/rehacer (200 pasos), formatear/minificar.
- Detección por capas (BOM, UTF-16, gzip, zlib, Base64) y reaplicación al guardar; detección de BinaryFormatter, plist, MessagePack, cifrado.
- Guardado seguro en Rust: `.bak` la primera vez por sesión y escritura atómica.
- Interfaz en español e inglés, modo claro/oscuro, arrastrar y soltar, "Abrir con".

## Siguientes pasos

1. ~~Confirmar que el `.exe` arranca en Windows~~ (hecho, 2026-12-20; el usuario pasó los archivos de `Pruebas` sin problemas). La idea #24 está "En desarrollo" en la hoja de ideas.
2. ~~Fase 2: saves cifrados~~ (hecho en v0.2.0, 2026-12-20). Pendiente de que el usuario la pruebe con un save real de sus juegos.
3. Fase 3: binario con esquema (BinaryWriter) y lectura segura de BinaryFormatter, MessagePack y plist como árbol.

## Fase 2: lo que hay

- `core/aes.ts` (AES puro, ECB/CBC, PKCS#7), `core/cipher.ts` (aplica un esquema concreto), `core/unlock.ts` (busca el esquema con la clave), capa `aes-*`/`xor` en `detect.ts` → `reapply()`.
- Formas de clave: texto, hex, Base64, SHA-256 del texto, PBKDF2 (Rfc2898DeriveBytes: SHA-1/SHA-256, 1000/10000 iteraciones o las indicadas, Key + IV derivados).
- IV: delante del archivo, fijo (indicado), a ceros, derivado, igual a la clave. Relleno PKCS#7 o ceros.
- Interfaz: `UnlockPanel` en la vista Hex para archivos cifrados, binarios o de texto; la capa sale con candado en la barra de formato.
- No soportado todavía: TripleDES/DES, Rijndael con bloque de 256 bits, claves MD5, HMAC añadido al final, Easy Save 3 cifrado. Añadirlos = un candidato más en `unlock.ts` y su modo en `cipher.ts`.

## Deuda técnica

Sin deuda abierta. Resuelta el 2026-12-20:

- `fmtBytes` duplicada → `src/lib/format.ts` (con `baseName` y `ellipsis`).
- Conversión texto → literal JSON duplicada y con reglas distintas → `src/lib/jsonValue.ts`; tabla y panel aceptan los mismos números, `NaN`/`Infinity` incluidos (ADR-013).
- Escapado de rutas repetido → `dotted()` + `quotedKey()` en `src/lib/paths.ts`, y `PATH_FORMATS` como única lista de formatos (menú y panel).
- Splice de bytes repetido en `Doc` → `spliceBytes()` y `commitStructure()`.
- `t === 5 || t === 6` repetido por la UI → `isContainer()` en `core/parser.ts`.
- Arrastre del separador y de columnas repetido → `src/lib/drag.ts`.
- Copiar + aviso repetido → `makeCopier()` en `hooks/useToast.ts`.
- Lista de recientes actualizada en tres sitios → `hooks/useRecentFiles.ts`; preferencias con `hooks/useStoredState.ts`.
- Diálogo "cambios sin guardar" repetido → `askUnsaved()` en `App.tsx`.
- `App.tsx` 536 → 450 líneas: atajos en `hooks/useGlobalShortcuts.ts`; `Icon`, `StatusBar`, `InfoBar`, `Welcome` y `SearchBox` como componentes.
- Detección: datos cifrados que empezaban por `{`, `[` o `<` se tomaban por JSON roto o XML (E-009).
- Panel de detalles: renombrar o editar justo después de cambiar de nodo podía afectar al nodo anterior (E-010).
- `npm test` (núcleo + utilidades), `npm run perf` y `npm run test:ui` (runner único de Playwright con comprobaciones reales, sustituye a `ui.py`…`ui4.py`).
- `tsconfig` con `noUnusedLocals` y `noUnusedParameters`: el código muerto ya no compila.

Candidatos si el código crece (no son deuda hoy): sacar la barra de herramientas de `App.tsx` a su componente y mover el manejo de teclado del árbol a un hook.
