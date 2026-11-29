# FEMM Web — Serverless FEMM 5.0 Multi-Physics Studio

A 100% client-side, browser-executed multi-physics Finite Element Method studio powered by unmodified upstream **[FEMM 5.0 (`dcm3c/femm-qt`)](https://github.com/dcm3c/femm-qt)** compiled to WebAssembly via Emscripten and running inside parallel browser Web Workers.

## Features

- **Full 4-Physics FEMM 5.0 Parity**:
  - **Magnetics** (`.fem` / `.ans` via `fkn.wasm`) — nonlinear B-H, permanent magnets, laminations, harmonic AC, air-gap sliding band (`AGB`) torque/force, circuits & flux linkage.
  - **Electrostatics** (`.fee` / `.res` via `belasolv.wasm`) — permittivity, fixed voltages, floating conductors, capacitance, stored energy, Maxwell stress force.
  - **Heat Flow** (`.feh` / `.anh` via `hsolv.wasm`) — anisotropic thermal conductivity, convection, radiation, heat generation, boundary flux integrals.
  - **Current Flow** (`.fec` / `.anc` via `csolv.wasm`) — DC & AC conduction, conductivity & permittivity, Joule losses, conductor current/voltage.
- **Zero-Patch Upstream Tracking**:
  - `third_party/femm-qt` is a clean, unmodified git submodule pinned to upstream FEMM 5.0.
  - All Emscripten CMake build logic and Embind wrappers live outside the submodule in `wasm/`.
  - Pull upstream FEMM 5.0 fixes and rebuild all WASM modules with a single command: `npm run update:upstream`.
- **Modern Interactive WebGL2 + Canvas2D CAD & Post-Processor**:
  - GPU-accelerated triangular density plots, iso-contour lines, mesh wireframes, vector arrows, AC complex phase slider, live cursor field probe, block integrals, air-gap Br/Bθ plots, and contour line integrals with CSV export.
  - Interactive CAD drafting (nodes, segments, arcs, block labels, contours) with snapping, transforms, PSLG enforcement, Open Boundary (`makeabc`) wizard, and DXF import/export.
- **Motor-Design Workbench, Material Library, Parallel Sweeps & Browser MCP**:
  - Built-in parametric Surface Permanent Magnet (SPM/BLDC/PMSM) motor generator plus electrostatics, heat flow, and current flow starters and 11 bundled upstream FEMM 5.0 examples.
  - Color-coded CAD region fills by material and circuit (e.g., distinct colors per phase winding, magnets, steel, and air) with collision-decluttered labels.
  - Searchable upstream material library (`matlib.dat`, `statlib.dat`, `heatlib.dat`, `condlib.dat`) with interactive nonlinear B-H curve plotting.
  - Multi-worker parallel parametric & rotor-angle sweep studio (sliding-band load torque, cogging torque, group rotation, current/voltage/temperature sweeps) fanning out across browser CPU cores.
  - Sandboxed JS automation console exposing async FEMM-style scripting verbs (`mi_*`, `mo_*`).
  - **Browser MCP & WebMCP API (`window.femm` + `navigator.modelContext`)**: Exposes 15 JSON-Schema-described tools (`femm_get_state`, `femm_generate_motor`, `femm_edit_geometry`, `femm_set_circuit`, `femm_mesh`, `femm_solve`, `femm_probe_point`, `femm_block_integrals`, `femm_contour_integral`, `femm_run_sweep`, `femm_set_view`, `femm_export_model`, etc.) so LLMs connected via Playwright/Chrome DevTools MCP or WebMCP can drive the live static GitHub Pages app directly.

## Hosting on GitHub Pages

A GitHub Actions workflow (`.github/workflows/deploy-pages.yml`) is included for zero-backend static deployment:

1. In your GitHub repository settings, go to **Pages** and set **Source** to **GitHub Actions**.
2. Push to `main` (or trigger the **Deploy FEMM Web to GitHub Pages** workflow manually).
3. To test a GitHub Pages static export locally:

```bash
NEXT_STATIC_EXPORT=1 NEXT_PUBLIC_BASE_PATH=/femm-web npm run build
```

## Running Locally

```bash
npm install
npm run dev
```

Pre-compiled WebAssembly modules (`public/wasm/*.wasm` & `*.mjs`) and upstream FEMM 5.0 material libraries/examples (`public/femm-data/`) are checked in so `npm run dev` and `npm run build` work without requiring Emscripten installed.

### Rebuilding WebAssembly Modules

Requires Emscripten SDK (`emcmake`/`emcc`) and CMake:

```bash
git submodule update --init --recursive
npm run build:wasm
npm run verify:wasm
```

### Updating to a Newer Upstream FEMM 5.0 Release

```bash
npm run update:upstream
```

## Architecture & Licensing

The WebAssembly build preserves upstream FEMM 5.0's clean license boundary:

- **`public/wasm/femm_core.wasm`** (tangle mesher, common math, `libfemm` document model, DXF I/O, `makeabc`, and all four post-processors): **MIT License** (`public/licenses/LICENSE-FEMM-MIT.txt`).
- **`public/wasm/fkn.wasm`, `belasolv.wasm`, `hsolv.wasm`, `csolv.wasm`** (upstream FEMM 5.0 finite element solvers): **GPL-3.0-or-later** (`public/licenses/LICENSE-FEMM-SOLVERS-GPLv3.txt`).
