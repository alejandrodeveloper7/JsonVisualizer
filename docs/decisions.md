# Registro de decisiones

Formato: contexto → decisión → motivo → consecuencias. Las decisiones no se borran; si cambian, se añade una nueva que sustituye a la anterior.

## ADR-001 · Tauri 2 como plataforma (2026-12-19)
- **Alternativas:** Electron, .NET + Avalonia, app web de una página.
- **Decisión:** Tauri 2 con interfaz web.
- **Motivo:** tiene que ser portable y sin instalador; el `.exe` queda en ~4,5 MB frente a ~150 MB de Electron, y la interfaz web permite cuidar la UX, que es lo prioritario de la ficha.
- **Consecuencias:** depende de WebView2 (viene en Windows 10/11).

## ADR-002 · Solo Windows, interfaz en español e inglés (2026-12-19)
- **Motivo:** es la plataforma de desarrollo del usuario; el inglés por si se publica.
- **Consecuencias:** todo texto visible va en `lib/i18n.ts` con las dos lenguas.

## ADR-003 · El análisis se hace en un Web Worker en TypeScript, no en Rust (2026-12-19)
- **Plan inicial:** núcleo en Rust.
- **Decisión:** parser, detección y modelo en TypeScript dentro de un worker; Rust solo lee y escribe archivos.
- **Motivo:** el rendimiento es suficiente (114 MB en ~1,3 s) y permite probar todo el núcleo en Node y en navegador sin compilar para Windows.
- **Consecuencias:** el núcleo es independiente de la plataforma; la UI no se bloquea nunca.

## ADR-004 · Índice compacto en arrays tipados (2026-12-19)
- **Motivo:** el usuario no descarta archivos de más de 20 MB. Un árbol de objetos JS no escala a millones de nodos.
- **Decisión:** nodos en preorden con offsets sobre los bytes originales; valores decodificados bajo demanda; vistas virtualizadas.

## ADR-005 · Edición por splice de bytes (2026-12-19)
- **Alternativa:** modificar un árbol y re-serializar.
- **Decisión:** cada edición sustituye solo el rango de bytes del nodo y re-parsea.
- **Motivo:** guardar no debe "destrozar" el archivo: se conservan orden, formato, comentarios y números enormes sin redondear.
- **Consecuencias:** coste de re-parseo por edición (aceptable); deshacer es trivial (guardar bytes quitados y puestos).

## ADR-006 · Parser tolerante con avisos (2026-12-19)
- **Decisión:** aceptar comentarios, comas sobrantes, `NaN`/`Infinity`, comillas simples, claves sin comillas, hex, `+` inicial; cada caso genera un aviso con línea y columna.
- **Motivo:** Newtonsoft escribe `NaN`/`Infinity` y los archivos de configuración llevan comentarios.

## ADR-007 · Detección automática por capas reversibles (2026-12-19)
- **Decisión:** `detect()` pela capas (BOM, UTF-16, gzip, zlib, Base64) y `reapply()` las vuelve a poner al guardar. Base64 solo se acepta si lo de dentro es reconocible.
- **Motivo:** muchos saves de Unity no son JSON plano; el juego tiene que recibir el archivo en su formato original.

## ADR-008 · Newtonsoft como ciudadano de primera (2026-12-19)
- **Decisión:** `$type` se muestra como nombre corto de clase, `$id`/`$ref` son enlaces, `$values` se reconoce, y los strings que contienen JSON se pueden editar aparte.
- **Motivo:** es lo que más se usa en saves de Unity y normalmente se ve mal en otros visores.

## ADR-009 · Tres formatos de ruta en el menú contextual (2026-12-19)
- **Decisión:** JSONPath (por defecto), estilo C# y `SelectToken(...)`, todos en el clic derecho.
- **Motivo:** el usuario no tenía preferencia y cada uno sirve para algo distinto.

## ADR-010 · Guardado seguro en Rust (2026-12-19)
- **Decisión:** `.bak` del original la primera vez que se guarda en cada sesión, escritura a temporal y rename atómico, con escritura directa de respaldo.
- **Motivo:** un save corrupto es lo peor que puede pasar en una herramienta de depuración de partidas.

## ADR-011 · Desarrollo en el entorno de Claude y entrega por carpeta (2026-12-19) — sustituida por ADR-016
- **Decisión:** el código se desarrolla y compila fuera del PC del usuario (compilación cruzada MinGW, `scripts/build-windows-cross.sh`) y se entrega en `Json Visualizer\` como `.exe` + `codigo-fuente.zip`.
- **Motivo:** permite instalar, compilar y probar sin ir y venir con archivos.
- **Consecuencias:** la build MinGW necesita `WebView2Loader.dll` al lado; una build MSVC hecha en Windows no.

## ADR-012 · Harness de documentación (2026-12-20)
- **Decisión:** `CLAUDE.md` como entrada + `docs/` con progreso, arquitectura, catálogo, decisiones y errores.
- **Motivo:** regla del proyecto: que el código escale de forma limpia, sin duplicar y reutilizando sistemas. El catálogo se consulta antes de crear algo y se actualiza con cada cambio.

## ADR-013 · Mismas reglas para editar valores en todas las vistas (2026-12-20)
- **Contexto:** el panel aceptaba `NaN`/`Infinity` como número y la tabla no.
- **Decisión:** un único módulo, `lib/jsonValue.ts`, convierte el texto escrito en literal JSON. Se aceptan `NaN`, `Infinity` y `-Infinity` en todas partes.
- **Motivo:** el parser ya los acepta (con aviso) y Newtonsoft los escribe; una vista no debe rechazar lo que la otra permite.

## ADR-014 · Estructura de la interfaz en hooks y componentes pequeños (2026-12-20)
- **Decisión:** el estado global sigue en `App.tsx`; lo reutilizable va a `src/hooks/` (preferencias, recientes, avisos, atajos) y lo visual a componentes (`StatusBar`, `InfoBar`, `SearchBox`, `Welcome`, `Icon`).
- **Motivo:** sin una librería de estado, que no hace falta para una sola ventana, esto basta para que `App.tsx` no siga creciendo.
- **Consecuencias:** un hook no importa componentes; los componentes reciben callbacks y no se llaman entre sí.

## ADR-015 · Pruebas con un lanzador común (2026-12-20)
- **Decisión:** `npm test` ejecuta todos los `tests/*.test.ts` con esbuild y un `harness.ts` común; la interfaz se prueba con un único `tests/ui/run.py` que arranca Vite y comprueba resultados (contenido guardado, errores de página).
- **Motivo:** los scripts sueltos solo hacían capturas y había que mirarlas a mano.
- **Consecuencias:** `tsconfig` activa `noUnusedLocals`/`noUnusedParameters` para que el código muerto no compile.

## ADR-016 · Repositorio en GitHub y releases con GitHub Actions (2026-12-20)
- **Sustituye a:** ADR-011 (el código vivía solo en `codigo-fuente.zip`).
- **Decisión:** el código vive en `alejandrodeveloper7/JsonVisualizer` (privado). `.github/workflows/build-release.yml` compila en Windows con MSVC en cada PR y en cada push a `main`; si la versión de `tauri.conf.json` no tiene aún su etiqueta `v<versión>`, publica una Release con `JsonVisualizer-<versión>-portable-win64.zip`.
- **Motivo:** historial, copia de seguridad y builds reproducibles. Es el mismo flujo que HueGroups.
- **Consecuencias:** para publicar una versión basta con subir la versión en `package.json`, `tauri.conf.json` y `Cargo.toml` (el workflow falla si no coinciden) y fusionar en `main`. La build MSVC no necesita `WebView2Loader.dll`. `scripts/build-windows-cross.sh` queda para compilar desde Linux sin pasar por GitHub.

## ADR-017 · Fase 2: la app busca el esquema de cifrado, el usuario solo pone la clave (2026-12-20)
- **Alternativas:** pedir modo, IV y forma de clave explícitos; solo AES-CBC.
- **Decisión:** `unlock.ts` prueba los esquemas habituales en Unity (AES-CBC/ECB/GCM, IV delante/fijo/ceros/derivado/igual a la clave, clave en texto/hex/Base64/SHA-256/PBKDF2, relleno PKCS#7 o ceros, y XOR) y acepta el primero cuyo resultado reconoce `detect()`. Las opciones avanzadas (sal, IV, iteraciones, modo) solo acotan la búsqueda.
- **Motivo:** el usuario eligió "AES flexible + XOR". Quien depura un save suele saber la clave, pero no siempre el resto.
- **Consecuencias:** una clave mala no inventa nada: si ningún esquema da algo reconocible, se dice así. Se prueban dos bloques antes de descifrar entero, así que buscar es rápido incluso en archivos grandes.

## ADR-018 · AES puro en TypeScript para ECB/CBC; WebCrypto para GCM y PBKDF2 (2026-12-20)
- **Motivo:** WebCrypto no tiene ECB, lanza excepción con relleno incorrecto y no permite descifrar solo los primeros bloques. Una implementación de unas 150 líneas, comprobada con los vectores de FIPS-197 y contra Node, lo permite.
- **Consecuencias:** sin dependencias nuevas. GCM (autenticado) y PBKDF2 sí usan `crypto.subtle`.

## ADR-019 · Al guardar se reutiliza el IV en CBC y se genera un nonce nuevo en GCM (2026-12-20)
- **Decisión:** CBC/ECB/XOR vuelven a cifrar con el mismo IV, así que guardar sin cambios da el mismo archivo byte a byte. En GCM con el nonce delante se genera uno nuevo.
- **Motivo:** el juego lee el IV del propio archivo, así que cualquiera vale. En GCM reutilizar un nonce con la misma clave rompe la seguridad del esquema; en CBC solo revela si el principio del save cambió, aceptable en una herramienta de depuración.

## ADR-020 · La clave nunca se guarda (2026-12-20)
- **Decisión:** la clave vive en el estado de `UnlockPanel` mientras se escribe y en el `Layer` del worker mientras el archivo está abierto. No va a `localStorage`, ni a recientes, ni a `DocInfo`.
- **Consecuencias:** al volver a abrir el archivo hay que escribirla otra vez.

## ADR-021 · Fase 3: los binarios autodescriptivos se convierten en texto JSON con una capa de códec (2026-12-21)
- **Alternativas:** un lector por formato que construya el índice `Parsed` directamente (lo que preveía `architecture.md`); vistas propias por formato.
- **Decisión:** `codec.ts` decodifica MessagePack, plist binario y BinaryFormatter a texto JSON y añade una capa `codec` al final de `layers`. Al guardar, `reapply()` reparsea el JSON y lo vuelve a codificar.
- **Motivo:** el usuario eligió "Autodescriptivos primero". Así se reutiliza todo sin tocarlo: árbol, tabla, texto, búsqueda, rutas, Newtonsoft, edición por splice, deshacer y las capas externas (gzip, Base64, cifrado). Un `Parsed` propio habría obligado a reescribir la edición, que trabaja sobre bytes JSON.
- **Consecuencias:** el archivo ocupa más en memoria (texto JSON además del binario) y guardar cuesta un reparse completo; con saves de juego (KB a pocos MB) no se nota. Guardar MessagePack sin cambios da el mismo archivo byte a byte si el original usaba las codificaciones mínimas (lo normal); plist da un archivo equivalente pero no idéntico (sin deduplicar objetos).

## ADR-022 · Tipos sin equivalente JSON como objetos marcados con `$` (2026-12-21)
- **Decisión:** bytes → `{"$binary": base64}`; extensión MessagePack → `{"$ext": tipo, "$data": base64}`; mapas con claves no string → `{"$map": [[clave, valor], …]}`; fechas plist → `{"$date": "ISO"}` (o segundos desde 2001 si el ISO perdería precisión); UID → `{"$uid": n}`; set → `{"$set": […]}`.
- **Números:** se guarda el literal (`JNum`). Los enteros de 64 bits no pierden precisión (bigint) y los floats siempre llevan punto (`2.0`), así entero y float no se confunden al volver. Los float32 se muestran en su forma corta (`0.1`) y se escriben como float32 si el archivo solo tenía float32; si mezcla, como float64.
- **Alternativas:** guardar los tipos aparte por ruta (se rompe al añadir o mover nodos); mostrar bytes como arrays de números (ilegible).
- **Consecuencias:** un objeto real cuya única clave sea `$binary` (o `$date`…) se escribiría como ese tipo. Es improbable en un save y queda documentado.

## ADR-023 · BinaryFormatter solo en lectura, con exportar a JSON (2026-12-21)
- **Decisión:** `nrbf.ts` analiza los registros MS-NRBF sin cargar tipos ni ejecutar nada, con límites de profundidad, de elementos (16 M) y de bytes en cada lectura. La salida imita Newtonsoft (`$id`, `$type` sin versión ni clave pública, `$ref` para objetos compartidos o ciclos; `List<T>` como `$values`, `Dictionary<string,T>` como objeto; campos `<X>k__BackingField` como `X`; `byte[]` como `$binary`; `DateTime` en ISO con 7 decimales; `TimeSpan` como .NET lo imprime).
- **Motivo:** volver a escribir NRBF exige reconstruir metadatos de clases y bibliotecas que la vista JSON simplifica (listas, diccionarios, nombres); hacerlo mal rompería el save del juego. Leerlo ya resuelve el caso de uso principal (depurar qué guardó el juego).
- **Consecuencias:** `Doc.readOnly()` bloquea toda edición (también `replaceText`); la barra cambia Guardar por "Exportar JSON". Los registros de llamadas remotas (21/22) no se soportan y el archivo se queda en Hex. Los `.nrbf` de prueba se generan con .NET 8 (`tests/nrbf-gen/`), no a mano, para probar contra el formato real.

## ADR-024 · Fase 3b: esquema de texto propio para BinaryWriter (2026-12-21)
- **Alternativas:** pegar la clase C# y deducir el orden (los `Write` no siguen el orden de los campos, y la clase no dice los prefijos de longitud); un editor visual de campos; Kaitai Struct (dependencia grande y otro lenguaje que aprender).
- **Decisión:** un campo por línea (`nombre: tipo`), tipos con nombres cortos o de C#, arrays `[N]`, `[]` (int32 delante, lo que hace `writer.Write(list.Count)`), `[ushort]`/`[byte]`/`[7bit]`, `[campo]` y `[*]` hasta el final, y `struct X { … }`. Little endian y strings/char como `BinaryWriter` (longitud 7-bit + UTF-8).
- **Motivo:** se escribe en segundos mirando el código de guardado del juego, y los errores pueden decir dónde deja de encajar (campo y byte), que es lo que se necesita para ir ajustándolo. `rest: byte[*]` permite descubrir el formato por partes.
- **Consecuencias:** sin condicionales ni versiones (`if version > 2`); si hacen falta, se añadirán al lenguaje. Al guardar, las longitudes se recalculan, así que añadir o quitar elementos de un array funciona sin tocar el contador.

## ADR-025 · El esquema se recuerda por nombre de archivo (2026-12-21)
- **Decisión:** el último esquema que funcionó se guarda en `localStorage` (`jv.schemas`, por nombre de archivo) y se aplica solo al volver a abrir un archivo con ese nombre. Si deja de encajar, se ve el error y el formulario con el esquema.
- **Motivo:** los saves de un juego suelen llamarse igual (`slot1.dat`, `save.bin`) y el esquema describe el formato, no contiene nada secreto (a diferencia de la clave, ADR-020).
- **Alternativas:** archivo `.schema` junto al save (ensucia la carpeta del juego); no recordar (hay que pegarlo cada vez).

## ADR-026 · Easy Save 3 como un candidato más de la búsqueda de clave (2026-12-21)
- **Decisión:** `unlock()` prueba primero el esquema de Easy Save 3: AES-128-CBC con el IV delante y clave `Rfc2898DeriveBytes(contraseña, IV, 100)` (SHA-1). Es una sola derivación PBKDF2 barata (100 iteraciones), así que no ralentiza la búsqueda. Si el ES3 guarda con compresión, el gzip de dentro lo quita `detect()` como siempre.
- **Motivo:** Easy Save 3 es el asset de guardado más usado en Unity; su JSON sin cifrar ya se abría, el cifrado no, porque la sal es el IV de cada archivo y no algo que el usuario pueda escribir.
- **Consecuencias:** al guardar se reutiliza el IV (ADR-019), así que la clave derivada sigue valiendo y el juego lo lee.

## ADR-027 · LZ4 propio para MessagePack-CSharp (2026-12-21)
- **Decisión:** `core/lz4.ts` implementa el formato de bloque LZ4 (descompresión con límites y un compresor greedy sencillo). `msgpack.ts` reconoce `Lz4BlockArray` (array con ext 98 + bloques bin) y `Lz4Block` (ext 99), y al guardar vuelve a comprimir en el mismo modo con un solo bloque.
- **Motivo:** es la compresión por defecto que ofrece MessagePack-CSharp. Sin dependencias (ADR del proyecto: núcleo sin paquetes); el formato de bloque son ~80 líneas.
- **Alternativas:** paquete npm `lz4js` (dependencia por algo pequeño); solo lectura (impediría guardar).
- **Consecuencias:** el archivo guardado no es idéntico byte a byte al original (otro compresor), pero MessagePack-CSharp lo lee: comprobado con la librería real. Comprime algo menos que el LZ4 oficial.

## ADR-028 · Cifrados de bloque genéricos: TripleDES/DES y Rijndael-256 propios (2026-12-21)
- **Decisión:** `core/block.ts` define `BlockCipher` (`size`, `encrypt`, `decrypt` de un bloque) y los modos ECB/CBC y rellenos para cualquier tamaño de bloque. `aes.ts` pasa a ser Rijndael genérico (`nb` 4 = AES, 8 = Rijndael-256 de `RijndaelManaged` con `BlockSize = 256`), `des.ts` implementa DES/TripleDES EDE (clave de 8, 16 o 24 bytes, como .NET) y `md5.ts` el MD5 para las claves `MD5(contraseña)`. Todo puro, sin dependencias.
- **Motivo:** WebCrypto no tiene DES, TripleDES, Rijndael-256 ni MD5, y son los otros esquemas que aparecen en tutoriales de guardado de Unity. Con un `BlockCipher` común, `cipher.ts` y `unlock.ts` tratan los tres igual (tamaño de bloque, IV delante = un bloque).
- **Alternativas:** paquetes npm (`crypto-js`, `des.js`): dependencias por ~300 líneas y sin Rijndael-256; tablas de AES aparte de Rijndael-256: código duplicado.
- **Consecuencias:** verificado contra Node (`des-ede3`, `md5`) y contra BouncyCastle (Rijndael-256). DES simple es TripleDES con las tres claves iguales, así que no es un modo aparte en la interfaz.

## ADR-029 · HMAC al final: se verifica y se vuelve a firmar; sin su clave, solo lectura (2026-12-21)
- **Decisión:** si ningún esquema funciona con el archivo entero, `unlock()` prueba a quitar 32 (HMAC-SHA256) o 20 (HMAC-SHA1) bytes del final. La firma se busca sobre IV + cifrado o solo el cifrado, con la clave de cifrado, las otras formas de la clave o lo escrito en el campo de la sal. Si se verifica, al guardar se recalcula (`encryptWith`); si no aparece su clave pero el contenido es JSON, el archivo se abre solo para leer (`readonly_mac`) con exportar a JSON.
- **Motivo:** encrypt-then-MAC es el patrón recomendado para evitar trampas en los saves; guardar sin recalcular la firma rompería el archivo en el juego, y aceptar sin firma ni JSON daría falsos positivos.
- **Alternativas:** campo propio para la clave HMAC (otro campo para un caso raro; la sal ya es "otro secreto del juego"); ignorar la firma y guardar sin ella (el juego rechazaría el archivo).

## ADR-030 · Filtros de la búsqueda de clave: prefijo de 2 KB y relleno del último bloque (2026-12-21)
- **Decisión:** antes de descifrar todo, `tryOne()` exige (1) que los 32 primeros bytes descifrados parezcan un formato conocido, con UTF-8 válido si es texto; (2) que los primeros 2 KB pasen `plausiblePrefix` (UTF-8 estricto en streaming, o la estructura de MessagePack con `msgpackPrefixOk`); y (3) con PKCS#7, que el último bloque tenga relleno válido. La descifra de AES usa tablas para `InvMixColumns`.
- **Motivo:** con más modos y formas de clave los candidatos se multiplicaron (×3 cifrados, + MD5) y una clave errónea en 1 MB pasaba de 0,8 s a 25 s. Ahora 1 MB con clave errónea tarda ~0,5 s sin sal y ~1,2 s con sal.
- **Consecuencias:** un archivo corto entra entero en el prefijo: hay que quitarle el relleno antes de mirarlo (E-015).

## ADR-031 · Todos los cifrados simétricos habituales en Unity, sin dependencias (2026-12-21)
- **Decisión:** se añaden Rijndael-192, RC2 y Blowfish como `BlockCipher`, los modos CFB-8, CFB, OFB y CTR para cualquier cifrado de bloque (`block.ts`), los rellenos ANSI X.923 e ISO 10126, y RC4 y XXTEA (formato xxtea-dotnet) en `stream.ts`. Las tablas de Blowfish se calculan con BigInt (dígitos de pi) en vez de copiar 4 KB de constantes. El tipo `CipherMode` pasa a ser `algoritmo-modo` (`'bf-cfb8'`), y la interfaz elige algoritmo y modo por separado.
- **Motivo:** cubrir todo lo que ofrece `System.Security.Cryptography` (Aes, Rijndael con bloque de 128/192/256, DES, TripleDES, RC2; CBC, ECB, CFB; PKCS7, Zeros, ANSIX923, ISO10126) más lo que se usa con BouncyCastle o ports de C# en Unity (CTR, OFB, Blowfish, RC4, XXTEA).
- **Alternativas:** `crypto-js` o paquetes sueltos por cifrado (dependencias y sin Rijndael-192/256 ni RC2); una lista plana de modos en la interfaz (40 opciones).
- **Consecuencias:** verificado contra .NET 8, BouncyCastle 2.4 (programa en `tests/fixtures/cipher-vectors.cs.txt`) y la referencia en C de XXTEA. Fuera quedan ChaCha20/Salsa20 y Twofish: no se han visto en saves de Unity.

## ADR-032 · Rellenos leídos de los datos y IV nuevo en los modos de flujo (2026-12-21)
- **Decisión:** la búsqueda ya no prueba cada relleno por separado: descifra una vez y `paddingsFor()` dice cuáles encajan (PKCS#7, ANSI X.923, ISO 10126, ceros), y se queda con el primero tras el que el documento termina limpio (`}`, `]`, `>`). Al guardar en CFB/OFB/CTR con el IV delante se genera un IV nuevo, como en GCM; en CBC se sigue reutilizando (ADR-019).
- **Motivo:** probar 5 rellenos multiplicaba los candidatos; ISO 10126 encaja con cualquier último byte pequeño, así que sin la comprobación del final recortaría JSON con relleno a ceros. En modos de flujo reutilizar el IV con otro contenido revela el XOR de los dos textos.
- **Consecuencias:** un save en modo de flujo no queda idéntico byte a byte al guardarlo sin cambios; el juego lo lee igual porque toma el IV del archivo.

## ADR-033 · PasswordDeriveBytes en sus dos versiones, .NET y Mono (2026-12-21)
- **Decisión:** `kdf.ts` implementa PasswordDeriveBytes (PBKDF1 con la extensión de Microsoft) y ofrece dos candidatos: el de .NET (Framework y Core), que tiene un fallo conocido en la segunda llamada a `GetBytes` (el IV copia bytes de una posición equivocada), y el de Mono, que entrega el flujo seguido. Se prueba con la sal escrita o sin sal, SHA-1 y MD5, 100 o 2 iteraciones (o las indicadas).
- **Motivo:** es el "Rijndael + PasswordDeriveBytes" de muchos tutoriales antiguos de C# copiados en Unity; los juegos con Mono y con IL2CPP o .NET dan IVs distintos con el mismo código.
- **Consecuencias:** la clave es la misma en ambos; ECB se prueba una sola vez. Verificado contra .NET 8; la versión Mono sigue el código fuente de Mono.

## ADR-034 · La búsqueda solo cree resultados convincentes (2026-12-21)
- **Decisión:** `convincing()` exige al resultado de una clave: al menos 16 bytes; texto en UTF-8 válido y de 24 bytes o más; JSON que empiece por `{` o `[` y termine limpio; MessagePack (sin LZ4, menos de 64 KB) con menos de la mitad de bytes en bin/ext y, si es corto, alguna clave de texto. El filtro de MessagePack sigue más allá de un bin largo descifrando solo lo que viene después (`modeDecryptAt`), y zlib solo se acepta con la cabecera `0x78`. El IV "al principio del archivo" se prueba el último.
- **Motivo:** con ~40 formas de clave × 6 cifrados × 6 modos × 5 IVs, cada archivo prueba miles de esquemas, y 12 de 300 archivos aleatorios pequeños se "abrían" con una clave errónea (E-016). Probar el IV delante primero hacía que un archivo con IV derivado se abriera perdiendo su primer bloque.
- **Alternativas:** limitar los esquemas por defecto (el usuario tendría que saber cuál usa el juego); pedir confirmación al usuario (no sabe juzgar bytes).
- **Consecuencias:** 0 falsos positivos en 400 archivos aleatorios; 640 KB con clave errónea en ~0,5 s. Un MessagePack de menos de 64 bytes con claves enteras, o que sea casi todo un bin (una miniatura grande en un save de menos de 64 KB), ya no se reconoce cifrado.
