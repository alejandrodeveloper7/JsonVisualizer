# Errores ya cometidos

Cada entrada: qué pasó → causa → arreglo → cómo evitarlo. Léelo antes de empezar una tarea.

## E-001 · Guardar dejaba el documento sin datos (buffer "detached") — 2026-12-19
- **Qué pasó:** tras guardar, el documento en el worker quedaba vacío.
- **Causa:** `output()` devolvía el mismo `Uint8Array` que usaba el `Doc` cuando no había capas, y el worker lo **transfiere** al hilo de UI con `postMessage(..., [buffer])`, que deja el original inservible.
- **Arreglo:** `Doc.output()` devuelve una copia si el buffer es el propio (`out.slice()`).
- **Regla:** nunca transfieras un buffer que el núcleo sigue usando. Todo lo que devuelva el worker como `Uint8Array` debe ser un buffer nuevo.

## E-002 · La marca de error en el margen salía desalineada — 2026-12-19
- **Causa:** choque de nombres de clase CSS entre el margen de líneas y otro elemento.
- **Regla:** usa nombres de clase específicos por componente (prefijo del componente) y busca en `styles.css` antes de crear uno.

## E-003 · "Falta una coma" señalaba la línea siguiente — 2026-12-19
- **Causa:** el error se reportaba en el token inesperado (inicio de la línea siguiente) y no donde falta la coma.
- **Arreglo:** código `e_missing_comma_eol` que apunta al final de la línea anterior. Cubierto en `tests/core.test.ts` ("missing comma line/col").
- **Regla:** los mensajes de error deben apuntar donde el usuario tiene que escribir, no donde el parser se dio cuenta. Añade un test con línea y columna.

## E-004 · Las pruebas de interfaz buscaban textos en español — 2026-12-19
- **Causa:** los selectores de Playwright dependían de los textos visibles y la interfaz arrancó en inglés.
- **Regla:** fija el idioma en las pruebas (`localStorage jv.lang`) o usa selectores que no dependan del texto.

## E-005 · No se pudo probar el `.exe` en un emulador de Windows — 2026-12-19
- **Qué pasó:** Wine no logró arrancar la app en el entorno de desarrollo; se entregó sin haberla abierto en Windows.
- **Regla:** cualquier cambio en `src-tauri/` o en la build se considera sin verificar hasta que el usuario confirme que arranca. Dilo explícitamente al entregar. (La v0.1.0 arrancó bien en el Windows del usuario el 2026-12-20.)

## E-006 · Archivos grandes no se podían copiar al PC del usuario — 2026-12-19
- **Causa:** límite de tamaño al copiar archivos a la carpeta del usuario.
- **Arreglo:** el archivo de 100 MB se entregó comprimido (`.json.gz`), que la app abre directamente.
- **Regla:** entrega archivos grandes comprimidos.

## E-007 · Código duplicado entre componentes — detectado 2026-12-20
- **Qué pasó:** `fmtBytes` copiada en dos sitios y dos conversiones texto → JSON con reglas distintas (una acepta `NaN`, la otra no), así que la tabla y el panel se comportan diferente con el mismo valor.
- **Causa:** se escribió una utilidad local en cada componente en vez de buscar una existente.
- **Arreglo (2026-12-20):** todo unificado en `lib/format.ts`, `lib/jsonValue.ts`, `lib/drag.ts` y `hooks/` (ver `progress.md`).
- **Regla:** consulta `docs/catalog.md` → "Utilidades" antes de escribir un helper.

## E-008 · Un `sed` sobre un patrón con barras borró la línea equivocada — 2026-12-20
- **Qué pasó:** al quitar `baseName` de `host.ts` con `sed`, el patrón con `\\/` escapado a mano casó y reemplazó la línea entera por basura; lo detectó `tsc`.
- **Regla:** para cambios de varias líneas o con barras y comillas, edita con una herramienta de reemplazo exacto y ejecuta `npm run typecheck` justo después.

## E-009 · Una prueba "aleatoria" fallaba 1 de cada 10 veces y escondía un bug real — 2026-12-20
- **Qué pasó:** la prueba `entropy` genera 4 KB aleatorios. Si el primer byte salía `{`, `[` o `<`, el archivo se detectaba como JSON roto o XML en vez de cifrado. Un save cifrado de verdad podía abrirse como "JSON con error en la línea 1".
- **Causa:** `looksLikeJsonStart` y la detección de XML miraban solo el primer carácter.
- **Arreglo:** `looksBinary()` en `detect.ts`: si los primeros 4 KB tienen más bytes de control de los que tendría un texto algo dañado, no es JSON ni XML. Pruebas fijas para `{`, `[` y `<` delante de datos aleatorios; 1.000 ejecuciones seguidas sin fallo.
- **Regla:** una prueba que falla "a veces" es un bug hasta que se demuestre lo contrario. Repite la prueba en bucle para reproducirlo y añade el caso concreto como prueba fija.

## E-010 · Renombrar justo después de cambiar de nodo renombraba el nodo anterior — 2026-12-20
- **Qué pasó:** en la prueba de interfaz, clic en `playTimeSeconds` + F2 + escribir renombró `settingsJson`, el nodo seleccionado antes. Pasaba en 3 de cada 4 ejecuciones tras cerrar el diálogo de JSON embebido.
- **Causa:** el panel de detalles pide el nodo nuevo al worker de forma asíncrona; mientras llega sigue mostrando el anterior, y F2, el foco y "Aplicar" actuaban sobre ese.
- **Arreglo:** `DetailPanel` solo es editable cuando el detalle cargado es el del nodo seleccionado (`fresh`). Un F2 o Intro pedido antes espera a que llegue. Las teclas pulsadas en ese intervalo se pierden, pero nunca cambian otro nodo.
- **Regla:** todo lo que se edita a partir de una respuesta del worker comprueba que la respuesta corresponde a lo que el usuario tiene seleccionado ahora. En las pruebas de interfaz, espera a que el campo tenga el foco y el valor esperado antes de escribir.

## E-011 · Los saves cifrados pequeños en Base64 no se reconocían — 2026-12-20
- **Qué pasó:** `Convert.ToBase64String(IV + AES(json))` de ~100 bytes se detectaba como "texto", no como cifrado, y la clave no encontraba nada.
- **Causa:** `detect()` solo quita el Base64 si lo de dentro es reconocible, y la entropía de menos de 64 bytes no llega al umbral de "cifrado".
- **Arreglo:** `unlockDetection()` prueba también los bytes del Base64 decodificado. La vista Hex ofrece la clave en archivos `encrypted`, `binary` y `text`.
- **Regla:** las heurísticas de tamaño (entropía, proporciones) fallan en archivos pequeños: prueba siempre un caso de pocos bytes.

## E-012 · El filtro rápido de `unlock.ts` habría descartado saves binarios cifrados — 2026-12-21
- **Qué pasó:** al añadir MessagePack y plist, un MessagePack cifrado con AES-CBC no se habría abierto con la clave correcta.
- **Causa:** `plausibleHead()` descarta en dos bloques los esquemas cuyo principio no parece un formato conocido, y solo conocía texto, gzip, zlib y BinaryFormatter. El primer byte de un MessagePack (`0x80`–`0x9f`) parece ruido.
- **Arreglo:** `plausibleHead()` acepta también `bplist` y los primeros bytes de mapa/array de MessagePack; `crypto.test.ts` abre un MessagePack y un BinaryFormatter cifrados.
- **Regla:** cada formato nuevo que `detect()` reconoce se añade también a `plausibleHead()` y se prueba cifrado.

## E-013 · `useStoredState` perdía el valor si el componente se desmontaba justo después — 2026-12-21
- **Qué pasó:** al leer un archivo con esquema, el esquema no quedaba recordado: `SchemaPanel` guardaba y, en la misma acción, la app cambiaba a la vista de árbol y desmontaba el panel.
- **Causa:** el hook escribía en `localStorage` en un `useEffect`, que no llega a ejecutarse si el componente se desmonta en ese mismo render. Pasar la escritura al *updater* de `setState` tampoco sirve: React no lo ejecuta si el componente ya no se va a renderizar.
- **Arreglo:** `useStoredState` calcula el valor nuevo con un `ref` y lo escribe en el momento de llamar al setter.
- **Regla:** lo que tiene que persistir no puede depender de un efecto ni de un render posterior del componente que lo pide.

## E-014 · Con más candidatos, claves erróneas se aceptaban como "texto" — 2026-12-21
- **Qué pasó:** al añadir TripleDES, Rijndael-256, MD5 y la búsqueda sin HMAC, una clave equivocada abría a veces el archivo como texto basura, y una búsqueda fallida en 1 MB tardaba 25 s.
- **Causa:** `accept()` daba por bueno cualquier resultado que `detect()` llamara "texto" (bytes sin controles), y con cientos de candidatos alguno lo cumple por azar. Además, el filtro de dos bloques dejaba pasar ~4 % de candidatos que luego se descifraban enteros.
- **Arreglo:** "texto" solo vale si es UTF-8 estricto; tras quitar un HMAC solo se acepta con firma verificada o JSON; filtros de prefijo y de relleno (ADR-030). `crypto.test.ts` comprueba que la clave errónea se rechaza.
- **Regla:** cada vez que crece el número de candidatos, vuelve a medir los falsos positivos y el tiempo con una clave errónea.

## E-015 · Un MessagePack cifrado corto dejó de abrirse con el filtro de prefijo — 2026-12-21
- **Qué pasó:** `save.msgpack` cifrado con AES-CBC (187 bytes) no se encontraba con la clave correcta.
- **Causa:** el prefijo de 2 KB cubría el archivo entero, relleno PKCS#7 incluido, y `msgpackPrefixOk` rechaza bytes después del documento.
- **Arreglo:** si el prefijo es todo el cuerpo, se le quita el relleno (PKCS#7 o ceros) antes de comprobarlo.
- **Regla:** un filtro sobre "los primeros N bytes" debe probarse con archivos más cortos que N (ver E-011).

## E-016 · Con todos los cifrados, una clave errónea "abría" archivos pequeños — 2026-12-21
- **Qué pasó:** en una prueba con 300 archivos aleatorios de 32 a 680 bytes, 12 se abrían con una clave inventada: como texto de 4 bytes, como JSON que empezaba por un dígito o como un MessagePack `[127, 6, 85]`.
- **Causa:** miles de esquemas por archivo; los archivos cortos (y el resto tras quitar un supuesto HMAC) dejan pocas comprobaciones, y `detect()` llama JSON a cualquier cosa que empiece por un dígito. Los MessagePack aleatorios pasaban con un bin cuya longitud caía justo en el final.
- **Arreglo:** `convincing()` (ADR-034) y el recuento de bytes de bin en `msgpackScan`.
- **Regla:** al añadir esquemas a la búsqueda, pasa la prueba de archivos aleatorios con clave errónea (cientos, tamaños pequeños), no solo un caso.

## E-017 · El filtro de MessagePack dejaba pasar ruido con un bin largo, y cada paso costaba un descifrado entero — 2026-12-21
- **Qué pasó:** con CFB-8 una clave errónea en 210 KB tardaba 2 s por modo (65 s en total en 640 KB).
- **Causa:** `msgpackPrefixOk` daba por buena una cabecera bin16/bin32 que se salía de los 2 KB mirados; el 2 % de los candidatos llegaba a descifrar el archivo entero, y en CFB-8 eso es un cifrado de bloque por byte. Además, AES cifraba con `xtime` calculado en cada paso (los modos de flujo usan el cifrado, no el descifrado).
- **Arreglo:** el valor largo debe caber en el archivo y la comprobación continúa tras él con `modeDecryptAt`; tablas para `MixColumns` y `ShiftRows` junto con `SubBytes`.
- **Regla:** mide la clave errónea por modo (`algo`/`mode` en `UnlockInput`): un filtro que deja pasar poco puede seguir costando mucho si lo que viene detrás es caro.

## E-018 · Las pruebas con vectores de .NET fallaban solo en el CI de Windows — 2026-12-21
- **Qué pasó:** `ciphers.test.ts` pasaba en Linux y fallaba en GitHub Actions ("plaintext is the original save").
- **Causa:** los vectores se generaron con `save.json` en LF, y el checkout de Windows lo convierte a CRLF (`core.autocrlf`).
- **Arreglo:** la prueba normaliza a LF el archivo antes de compararlo.
- **Regla:** una prueba que compara bytes con un fixture de texto debe normalizar los saltos de línea (o usar un fixture binario).
