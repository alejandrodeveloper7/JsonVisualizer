# Json Visualizer

Visor y editor de JSON y partidas guardadas, pensado para devs de Unity. App de escritorio portable (Tauri 2 + React + TypeScript).

Antes de tocar el código, lee [`CLAUDE.md`](CLAUDE.md): la documentación del proyecto está en [`docs/`](docs/) (progreso, arquitectura, catálogo, decisiones y errores).

## Estructura

- `src/core/` — núcleo, sin dependencias de interfaz (se ejecuta en un Web Worker):
  - `parser.ts` — parser JSON tolerante que construye un índice compacto sobre los bytes (aguanta archivos de cientos de MB). Acepta comentarios, comas sobrantes, NaN/Infinity, comillas simples y claves sin comillas, avisando de cada caso con línea y columna.
  - `detect.ts` — detección por capas (BOM, UTF-16, gzip, zlib, Base64 → JSON; reconoce BinaryFormatter, plist, MessagePack y datos cifrados). Al guardar se reaplican las capas.
  - `doc.ts` — modelo del documento: filas visibles, búsqueda, tablas, rutas, edición que conserva el formato original (solo cambia los bytes del nodo editado) y deshacer/rehacer.
- `src/lib/` — utilidades de interfaz sin React (rutas, formato, valores JSON, host, RPC, i18n).
- `src/hooks/` — hooks reutilizables (preferencias, recientes, avisos, atajos).
- `src/components/` — interfaz (árbol virtualizado, tabla, texto, hex, panel de detalles, barras).
- `src-tauri/` — envoltorio nativo en Rust: leer y guardar archivos (copia `.bak` del original y escritura atómica), abrir archivos pasados por argumento.
- `tests/` — pruebas del núcleo y utilidades, de rendimiento y de interfaz (`tests/ui/run.py`).

## Versiones y descargas

Cada push a `main` compila en GitHub Actions (`.github/workflows/build-release.yml`). Si la versión de `src-tauri/tauri.conf.json` aún no tiene etiqueta, se publica una Release con `JsonVisualizer-<versión>-portable-win64.zip`. Para sacar una versión: sube la versión en `package.json`, `src-tauri/tauri.conf.json` y `src-tauri/Cargo.toml` (deben coincidir) y fusiona en `main`.

## Compilar en Windows (recomendado si tocas el código)

1. Instala [Node.js](https://nodejs.org) 20+ y [Rust](https://rustup.rs) (con las Build Tools de Visual Studio, carga "Desarrollo para escritorio con C++").
2. En esta carpeta: `npm install`
3. Desarrollo con recarga en vivo: `npm run tauri dev`
4. Ejecutable final: `npm run tauri build -- --no-bundle` → `src-tauri/target/release/Json Visualizer.exe`.
   Compilado así (MSVC) el .exe no necesita `WebView2Loader.dll` al lado.

También se puede probar la interfaz en el navegador con `npm run dev` (abrir y descargar en lugar de guardar).

## Pruebas

- `npm test`: núcleo y utilidades (todos los `tests/*.test.ts`).
- `npm run typecheck`: TypeScript estricto, sin código muerto.
- `npm run test:ui`: interfaz con Playwright (`pip install playwright`); arranca Vite solo. `-- --big` añade el archivo de 114 MB.
- `npm run perf`: rendimiento del núcleo con un archivo generado.
