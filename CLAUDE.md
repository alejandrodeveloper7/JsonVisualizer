# Json Visualizer: working guide

JSON and save-file viewer and editor for Unity developers. Portable Windows app: Tauri 2 + React 18 + TypeScript.

This file is the entry point to the documentation harness. Read all of it before touching code.

## Documents

| Document | Purpose | When it is updated |
|---|---|---|
| [docs/progress.md](docs/progress.md) | Current state, what is done, next steps and technical debt | At the end of every work session |
| [docs/architecture.md](docs/architecture.md) | Layers, data flow, node model, dependency rules | When a layer, a flow or a boundary changes |
| [docs/catalog.md](docs/catalog.md) | Inventory of dependencies, modules, systems and reusable utilities | With **every** change that adds, moves or deletes something |
| [docs/decisions.md](docs/decisions.md) | Decision log (ADR) with the reasons | Every time a choice is made between alternatives |
| [docs/mistakes.md](docs/mistakes.md) | Mistakes already made, their cause and how to avoid them | Every time a non-trivial bug is fixed |

## Rules

1. **Catalog first.** Before writing a new function, component or system, look for it in `docs/catalog.md` (and with `grep` in `src/`). If something similar exists, reuse or generalize it; do not copy it.
2. **One source per concept.** Formatting bytes, turning text into a JSON value, escaping paths, reading/saving files: each lives in one place. If you find a duplicate, move it to `src/lib/` (UI) or `src/core/` (core) and note the change in the catalog.
3. **Respect the layers** in `docs/architecture.md`: `core/` imports nothing from React or `lib/`; `hooks/` does not import components; components only talk to the worker through `lib/rpc.ts`; only `lib/host.ts` knows about Tauri.
4. **Editing = byte splice.** Every change to the document goes through `Doc.apply()` → `splice()`. The whole document is never re-serialized except in `format`/`minify`, so the original formatting is kept.
5. **UI text** always in `src/lib/i18n.ts`, in Spanish and English at the same time. Everything else (docs, comments, README, PR titles) is in English (ADR-035).
   `src/common/` is the common base shared by several apps: never edit it for this app only, read its `README.md` first. Its texts that differ here are `BASE_TEXTS`.
6. **One decision = one entry** in `docs/decisions.md`. A fixed bug with a lesson = one entry in `docs/mistakes.md`.
7. **Keys and secrets:** an encrypted save's key never leaves the worker and is never persisted (ADR-020). No keys in `store`, logs, `DocInfo` or error messages.
   The only address the app contacts is `api.github.com` (`csp` in `tauri.conf.json`), and `open_url` opens only pages of this repository.
8. **Tests:** every change in `src/core/` or `src/lib/` adds or adjusts a case in `tests/*.test.ts`; a new UI flow adds a scenario in `tests/ui/run.py`.

9. **License:** MIT with the Commons Clause. Write "source available", never "open source".

## Task flow

1. Read `docs/progress.md` (where we are) and `docs/mistakes.md` (what not to repeat).
2. Look in `docs/catalog.md` for what you can reuse.
3. Implement following `docs/architecture.md`.
4. Run `npm run typecheck` and `npm test`; if you touched the UI, `npm run test:ui`.
5. Update catalog, decisions, mistakes and progress in the same change.

## Commands

- `npm install` · `npm run dev` (browser) · `npm run tauri dev` (native app)
- `npm test`: core and utilities · `npm run typecheck` · `npm run test:ui`: UI with Playwright · `npm run perf` · `npm run samples`: sample files for the release
- Build: `npm run tauri build -- --no-bundle` (Windows) or `scripts/build-windows-cross.sh` (from Linux)
- Release: bump the version in `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` and `src-tauri/windows-app-manifest.xml` (as X.Y.Z.0) and merge to `main`; GitHub Actions creates the Release (ADR-016). The release notes are built from PR titles, so write them in English.
- Work on branches with PRs against `main`; CI builds and tests every PR.
