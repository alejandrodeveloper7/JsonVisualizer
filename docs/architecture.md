# Arquitectura

## Vista general

```
┌──────────────── Ventana Tauri (WebView2) ────────────────┐
│  Hilo de UI (React)                                      │
│   App.tsx ── components/* ── lib/i18n, lib/paths         │
│        │                                                 │
│        ├── lib/host.ts ──invoke──► Rust (src-tauri)      │
│        │                          read_file / write_file │
│        │                          startup_file           │
│        └── lib/rpc.ts ──postMessage──► Web Worker        │
│                                   core/worker.ts         │
│                                   core/detect.ts         │
│                                   core/parser.ts         │
│                                   core/doc.ts            │
└──────────────────────────────────────────────────────────┘
```

## Capas y reglas de dependencia

| Capa | Carpeta | Puede importar | Nunca importa |
|---|---|---|---|
| Nativa | `src-tauri/` | crates de Tauri | — |
| Núcleo | `src/core/` | solo `src/core/` | React, `lib/`, `components/`, Tauri |
| Puente | `src/lib/rpc.ts`, `src/lib/host.ts` | `core/types.ts` (solo tipos), Tauri | `components/` |
| Utilidades UI | `src/lib/` | `core/types.ts` (tipos), `core/parser.ts` (solo `T_*` e `isContainer`) | `components/`, `hooks/`, React salvo tipos |
| Hooks | `src/hooks/` | `lib/`, React | `components/` |
| Interfaz | `src/components/`, `src/App.tsx` | `lib/`, `hooks/`, `core/types.ts`, `core/parser.ts` (solo `T_*` e `isContainer`) | `core/doc.ts`, `core/detect.ts` |

- El **núcleo** es puro TypeScript y se puede ejecutar en Node para las pruebas. Toda la lógica de datos vive aquí.
- **Rust** solo lee y escribe bytes. No interpreta archivos (ver ADR-003).
- La **UI** nunca tiene el documento en memoria: pide al worker lo que va a dibujar (filas visibles, celdas, líneas).

## Flujo: abrir

1. `host.openDialog()` / arrastrar / `startupPath()` → bytes (`Uint8Array`).
2. `core.open(name, bytes)` transfiere el buffer al worker.
3. `detect()` quita capas (BOM, UTF-16, gzip, zlib, Base64) hasta reconocer el contenido → `{ layers, payload, kind }`.
4. Si `kind === 'json'`, `Doc.load()` llama a `parse()` y construye el índice. Si no, la UI muestra la vista Hex.
5. La UI recibe `DocInfo` y pide filas con `core.rows(start, count)` según el scroll.

## Flujo: abrir un save cifrado

1. `detect()` clasifica el archivo como `encrypted` (o `binary`/`text` si es pequeño) y la vista Hex muestra `UnlockPanel`.
2. `core.unlock({ key, salt?, iv?, iterations?, mode? })` → el worker reintenta los bytes que guardó en `open()` con `unlockDetection()`.
3. `unlock()` genera candidatos (forma de clave × modo × origen del IV × relleno), descarta en dos bloques los que dan ruido y acepta el primero cuyo resultado reconoce `detect()` (JSON primero). Si el archivo es Base64 de algo cifrado, quita antes el Base64.
4. La detección resultante es `capas externas + { type: 'aes-cbc', cipher } + capas internas`, y se abre como cualquier JSON.
5. Al guardar, `reapply()` llama a `encryptWith()` para esa capa. La clave vive solo en el worker (en el `Layer`); `DocInfo.cipher` lleva el esquema sin la clave.

## Modelo de nodos (parser.ts)

Árbol **en preorden** sobre arrays tipados, sin objetos por nodo:

- `type`, `parent`, `end` (el subárbol de `i` es `[i, end[i])`), `nchild`, `sib`, `depth`.
- `keyS/keyE`, `valS/valE`: offsets en bytes de la clave y del valor en el buffer original.
- Los valores se decodifican bajo demanda (`decodeStringToken`, `decodeRaw`).
- `lineStarts` permite pasar de offset a línea/columna en O(log n).

Así un archivo de cientos de MB ocupa unas pocas veces su tamaño y se recorre sin crear objetos.

## Flujo: editar

1. La UI envía un `EditOp` (`setValue`, `rename`, `delete`, `add`, `replaceText`, `format`, `minify`).
2. `Doc.apply()` calcula el rango de bytes afectado y llama a `splice(s, e, bytesNuevos, ...)`.
3. `doSplice()` construye el buffer nuevo, **re-parsea** y recoloca el estado de expansión (`expanded`) desplazando los ids posteriores.
4. Se guarda una `UndoEntry` (bytes quitados y puestos). Deshacer aplica el splice inverso.
5. Fuera del rango editado no cambia ni un byte: se conservan formato, orden de claves y comentarios.

## Flujo: guardar

1. `core.output()` → `reapply(layers, bytes)` vuelve a aplicar las capas en orden inverso (p. ej. JSON → gzip → Base64).
2. `host.saveToPath(path, bytes, backup)` → Rust `write_file`: copia `.bak` la primera vez por sesión, escribe en `.<nombre>.jv-tmp` y renombra encima (atómico). Si el rename falla, escribe directamente.

## Composición de la interfaz

`App.tsx` guarda el estado global (documento, selección, vista, búsqueda) y conecta las piezas:

- **Hooks:** `useStoredState` (preferencias en `localStorage`), `useRecentFiles`, `useToast` + `makeCopier`, `useGlobalShortcuts`.
- **Barras:** `InfoBar` (formato y errores), `StatusBar`, `SearchBox`, `Welcome`; iconos en `Icon.tsx`.
- **Vistas** (abajo) y `DetailPanel` reciben callbacks; ninguna llama a otra.

## Vistas

- `TreeView` y `TableView` usan `VirtualList`: altura fija por fila y barra de scroll escalada cuando hay más filas de las que el navegador puede desplazar (`MAX_H = 12 M px`).
- `TextView` muestra el texto completo con numeración y marca de línea de error.
- `HexView` (en `Misc.tsx`) para binarios no reconocidos.
- `DetailPanel` muestra y edita el nodo seleccionado.

## Puntos de extensión previstos

- **Fase 2 (cifrado):** nuevo `LayerType` (`aes`) en `detect.ts` + su inverso en `reapply()`. La clave la pide la UI y viaja por `rpc`.
- **Fase 3 (binario):** nuevos `PayloadKind` con un lector que produzca la misma estructura `Parsed`, para reutilizar `Doc` y todas las vistas.
