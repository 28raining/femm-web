#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "[femm-web] Updating pinned upstream dcm3c/femm-qt submodule..."
git submodule update --remote third_party/femm-qt

echo "[femm-web] Upstream HEAD is now:"
git -C third_party/femm-qt log -1 --oneline

echo "[femm-web] Rebuilding WebAssembly modules from updated upstream..."
bash scripts/build-wasm.sh

if [ -f "$ROOT_DIR/scripts/verify-wasm.mjs" ]; then
  echo "[femm-web] Running WASM physics regression suite..."
  node "$ROOT_DIR/scripts/verify-wasm.mjs"
fi
