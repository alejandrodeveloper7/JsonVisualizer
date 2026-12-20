# Json Visualizer: guía de trabajo

Visor y editor de JSON y partidas guardadas para devs de Unity (idea #24). App portable de Windows: Tauri 2 + React 18 + TypeScript.

Este archivo es la puerta de entrada al harness de documentación. Léelo entero antes de tocar código.

## Documentos

| Documento | Para qué | Cuándo se actualiza |
|---|---|---|
| [docs/progress.md](docs/progress.md) | Estado actual, lo hecho, siguientes pasos y deuda técnica | Al final de cada sesión de trabajo |
| [docs/architecture.md](docs/architecture.md) | Capas, flujo de datos, modelo de nodos, reglas de dependencia | Cuando cambia una capa, un flujo o una frontera |
| [docs/catalog.md](docs/catalog.md) | Inventario de dependencias, módulos, sistemas y utilidades reutilizables | Con **cada** cambio que añada, mueva o borre algo |
| [docs/decisions.md](docs/decisions.md) | Registro de decisiones (ADR) con su motivo | Cada vez que se elige entre alternativas |
| [docs/mistakes.md](docs/mistakes.md) | Errores ya cometidos, su causa y cómo evitarlos | Cada vez que se arregla un bug no trivial |

## Reglas

1. **Catálogo primero.** Antes de escribir una función, componente o sistema nuevo, búscalo en `docs/catalog.md` (y con `grep` en `src/`). Si existe algo parecido, reutilízalo o generalízalo; no lo copies.
2. **Una sola fuente por concepto.** Formatear bytes, convertir texto a valor JSON, escapar rutas, leer/guardar archivos: cada cosa vive en un sitio. Si encuentras un duplicado, muévelo a `src/lib/` (UI) o `src/core/` (núcleo) y anota el cambio en el catálogo.
3. **Respeta las capas** de `docs/architecture.md`: `core/` no importa nada de React ni de `lib/`; `hooks/` no importa componentes; los componentes no hablan con el worker salvo a través de `lib/rpc.ts`; solo `lib/host.ts` conoce Tauri.
4. **Editar = splice de bytes.** Toda modificación del documento pasa por `Doc.apply()` → `splice()`. Nunca se re-serializa el documento entero salvo en `format`/`minify`, para conservar el formato original.
5. **Textos de la interfaz** siempre en `src/lib/i18n.ts`, en español e inglés a la vez.
6. **Una decisión = una entrada** en `docs/decisions.md`. Un bug arreglado con una lección = una entrada en `docs/mistakes.md`.
7. **Claves y secretos:** la clave de un save cifrado no sale del worker ni se persiste (ADR-020). Nada de claves en `store`, logs, `DocInfo` ni mensajes de error.
8. **Pruebas:** todo cambio en `src/core/` o `src/lib/` añade o ajusta un caso en `tests/*.test.ts`; un flujo nuevo de interfaz, un escenario en `tests/ui/run.py`.

## Flujo de una tarea

1. Lee `docs/progress.md` (dónde estamos) y `docs/mistakes.md` (qué no repetir).
2. Busca en `docs/catalog.md` lo que puedas reutilizar.
3. Implementa respetando `docs/architecture.md`.
4. Ejecuta `npm run typecheck` y `npm test`; si tocaste la interfaz, `npm run test:ui`.
5. Actualiza catálogo, decisiones, errores y progreso en el mismo cambio.

## Comandos

- `npm install` · `npm run dev` (navegador) · `npm run tauri dev` (app nativa)
- `npm test`: núcleo y utilidades · `npm run typecheck` · `npm run test:ui`: interfaz con Playwright · `npm run perf`
- Build: `npm run tauri build -- --no-bundle` (Windows) o `scripts/build-windows-cross.sh` (desde Linux)
- Publicar: subir la versión en `package.json`, `src-tauri/tauri.conf.json` y `src-tauri/Cargo.toml` y fusionar en `main`; GitHub Actions crea la Release (ADR-016)
- Trabajo en ramas y PR contra `main`; el CI compila y prueba cada PR
