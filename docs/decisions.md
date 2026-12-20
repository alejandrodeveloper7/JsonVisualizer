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
