#!/usr/bin/env bash
# Cross-compiles the Windows exe from Linux (x86_64-pc-windows-gnu, MinGW).
# Needs: mingw-w64, Rust std sources for build-std. Output needs WebView2Loader.dll next to it.
set -euo pipefail
cd "$(dirname "$0")/.."
npm run build
cd src-tauri
RUSTC_BOOTSTRAP=1 cargo build --release --target x86_64-pc-windows-gnu -Zbuild-std=std,panic_abort --features tauri/custom-protocol
