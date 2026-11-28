#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FEMM_DIR="$ROOT_DIR/third_party/femm-qt"
WASM_SRC="$ROOT_DIR/wasm"
BUILD_DIR="$WASM_SRC/build"
OUT_WASM="$ROOT_DIR/public/wasm"
OUT_DATA="$ROOT_DIR/public/femm-data"
OUT_LIC="$ROOT_DIR/public/licenses"

# Locate Emscripten if not already on PATH
if ! command -v emcmake >/dev/null 2>&1; then
  for candidate in "$HOME/emsdk/emsdk_env.sh" "/opt/emsdk/emsdk_env.sh"; do
    if [ -f "$candidate" ]; then
      # shellcheck disable=SC1090
      EMSDK_QUIET=1 source "$candidate"
      break
    fi
  done
fi

if ! command -v emcmake >/dev/null 2>&1; then
  echo "Error: emcmake not found. Install and activate Emscripten SDK (emsdk) first." >&2
  exit 1
fi

if [ ! -f "$FEMM_DIR/CMakeLists.txt" ]; then
  echo "Error: third_party/femm-qt submodule not initialized. Run: git submodule update --init --recursive" >&2
  exit 1
fi

mkdir -p "$BUILD_DIR" "$OUT_WASM" "$OUT_DATA/matlibs" "$OUT_DATA/examples" "$OUT_LIC"

echo "[femm-web] Configuring Emscripten CMake build..."
emcmake cmake -S "$WASM_SRC" -B "$BUILD_DIR" -DCMAKE_BUILD_TYPE=Release

JOBS="$(nproc 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null || echo 4)"
echo "[femm-web] Building 5 WASM modules with $JOBS parallel jobs..."
cmake --build "$BUILD_DIR" --parallel "$JOBS"

echo "[femm-web] Copying WASM artifacts to public/wasm/..."
for target in femm_core fkn belasolv hsolv csolv; do
  cp "$BUILD_DIR/${target}.mjs" "$OUT_WASM/${target}.mjs"
  cp "$BUILD_DIR/${target}.wasm" "$OUT_WASM/${target}.wasm"
done

echo "[femm-web] Staging upstream material libraries, curated examples, and licenses..."
cp "$FEMM_DIR/matlibs/matlib.dat" "$OUT_DATA/matlibs/"
cp "$FEMM_DIR/matlibs/statlib.dat" "$OUT_DATA/matlibs/"
cp "$FEMM_DIR/matlibs/heatlib.dat" "$OUT_DATA/matlibs/"
cp "$FEMM_DIR/matlibs/condlib.dat" "$OUT_DATA/matlibs/"

CURATED_EXAMPLES=(
  "my_SPM_motor_AGB.fem"
  "CoggingTorque.fem"
  "lrk.fem"
  "2horse.fem"
  "SpeakerMotor.fem"
  "coil.fem"
  "tutorial.fem"
  "bdemo1.fee"
  "bdemo2.fee"
  "htutor.feh"
  "cdemo2.fec"
  "ACElec2.fec"
)
for ex in "${CURATED_EXAMPLES[@]}"; do
  if [ -f "$FEMM_DIR/examples/$ex" ]; then
    cp "$FEMM_DIR/examples/$ex" "$OUT_DATA/examples/$ex"
  fi
done

cp "$FEMM_DIR/LICENSE-MIT" "$OUT_LIC/LICENSE-FEMM-MIT.txt"
cp "$FEMM_DIR/solvers/COPYING" "$OUT_LIC/LICENSE-FEMM-SOLVERS-GPLv3.txt"

echo "[femm-web] Build complete. Artifact sizes:"
ls -lh "$OUT_WASM"/*.wasm "$OUT_WASM"/*.mjs
