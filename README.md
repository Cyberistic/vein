# Vein

Open-source, ultra-scale headless node graph engine written in [Blood](https://github.com/anomalyco/blood), licensed under **Apache-2.0**.

Vein separates all graph storage, hierarchical LOD, spatial indexing, layout, edge routing, reactive/circuit/DSP/statechart execution, CRDT multiplayer sync, fluid/buoyancy physics, 3D geometry/OpenPBR math, and PCB/city domain simulation into **25 pure, capability-safe Blood packages** (`caps: []`, **0 `unsafe`**). The engine compiles to native libraries and freestanding WebAssembly (`0` host imports) while **zero-Three.js** TypeScript/React/WebGL2 adapters stay thin shells over zero-copy linear-memory display lists.

> **Project Status (2026-12-25):**
> - **Pure-Blood Kernel (`packages/`):** **25 pure-Blood packages** pass `blood check`, `blood lint` (**0 findings**), `blood test` (**301/301 passed**), and 64-seed property fuzz sweeps (**54 suites × 64 = 3,456 cases**) with **0 `unsafe`**.
> - **Freestanding WASM & 5 Publishable JS SDKs (`js/`):** Zero-copy `vein-core.wasm` (**44.8 KiB brotli** / `55.9 KiB` gz, `0` host imports), `vein-3d.wasm` (pure-Blood 3D camera, rays, 6 strict outward-CCW procedural meshes `box`/`beveled_slab`/`sphere`/`cylinder`/`torus`/`tube`, OpenPBR presets — running **live** in Chrome across `blood-compiler-explainer`, `shader-nodes`, and `life-city`), and full `vein.wasm` (`30` exports, `10` kernels) power **`@vein/wasm`**, **`@vein/core`**, **`@vein/gl3d`** (~`10 KiB` Vite gz, **0 Three.js**, **0 runtime deps**), **`@vein/react`** (with declarative infinite **`portalZoom`**, 5 decoupled wire drivers, Manim `Blackboard`/`Paper` themes, and a first-class Transition Engine), and **`@vein/sync`**.
> - **Native MCP CLI, `< 80 LOC` Starter & Unified Showcase:** Native **`794 KiB` arm64** `apps/vein-mcp` binary E2E stdio-verified across all 10 tools; **`78`-LOC** `examples/minimal-starter/` copy-pasteable React starter; and unified showcase site (`sh scripts/build-showcase-site.sh`).

---

## Architecture & Repository Layout

### Separation of Concerns

```text
Pure Blood Core (packages/*, 25 pkgs, caps: [], 0 unsafe)
  └─▶ Freestanding WASM / C-ABI (vein-core.wasm · vein-3d.wasm · vein.wasm, 0 host imports)
        └─▶ Decoupled Drivers (5 Wire Drivers · Manim Transition Engine · @vein/gl3d WebGL2 PBR)
              └─▶ Any UI Surface (@vein/react <VeinFlow portalZoom /> · WebGL2 10-SDF · Native)
```

### Pure-Blood Engine (`packages/` — 25 Packages)

| Package | Responsibility |
|---|---|
| `packages/core` | Generational handles, `HandleTable`, `f64` world / `f32` local math, Morton codes, `VeinClock` / `VeinRng` effects |
| `packages/schema` | Typed port/value/constraint/coercion schema, versioned catalogs, and `.vn` graph DSL |
| `packages/spatial` | Flat BVH spatial index, zero-alloc frustum/point/nearest queries, Bezier hit-testing |
| `packages/graph` | SoA `GraphStore`, CoW overrides, atomic validation, immutable CSR snapshots |
| `packages/lod` | Hierarchical compound cluster tree, screen-error LOD cuts, aggregated `BusProxy` edges |
| `packages/layout` | Layered Sugiyama/Brandes-Köpf DAG layout, Buchheim tidy trees, SGD stress & force shake |
| `packages/routing` | BVH obstacle-avoiding Manhattan & Round-Taxi routing, parallel bus nudging, jump-overs, Verlet rope physics |
| `packages/exec` | 64-lane 4-state `CircuitSim`, incremental glitch-free `ReactiveGraph`, switch-level CMOS & time-travel |
| `packages/cpu6502` | Gate-level 6502 silicon simulator with 64-lane stuck-at fault injection & freestanding `vein-cpu6502.wasm` |
| `packages/crdt` | Hybrid Logical Clocks, LWW registers, Kleppmann cycle-free `MoveTree`, `FracKey` ordering |
| `packages/sync` | Spatial viewport subscriptions, `ReplicaState` convergence, 32-byte binary presence & `VGP2` codecs |
| `packages/session` | Floating-origin `f64` 2D/3D camera, gesture FSM, magnetic snap guides, involution undo/redo |
| `packages/render` | `@repr(C)` zero-copy `DrawList`, 10-shape SDF packing, `<= 64` DOM leases, zero-alloc Transition Engine (`RateFunc`, `Spring1D`, van Wijk `CameraFlight`, arc-length polyline morph) |
| `packages/render3d` | Pure-Blood 3D camera, ray casting, 6 outward-CCW procedural meshes (`box`, `beveled_slab`, `sphere`, `cylinder`, `torus`, `tube`), OpenPBR presets + freestanding `vein-3d.wasm` |
| `packages/fluid` | Toroidal camera-following viscous shallow-water blood heightfield & 4-corner 3D node buoyancy |
| `packages/cnn` | Pure-Blood 8×8 digit-classifier CNN (`Conv2d → MaxPool → Dense → Softmax`, zero-alloc `forward_into`) |
| `packages/pcb` | Declarative PCB footprints, capacity-mesh 45° copper autorouter & optimizer, BVH DRC, `vein-pcb.wasm` |
| `packages/city` | Graph-native city utility flow solver (power/water/road wavefronts, BVH overlap & auto-wire, zero-alloc tick) |
| `packages/dsp` | Zero-alloc 48 kHz audio DSP modular synth kernel (oscillators, 4-pole ladder filter, ADSR, delay) & `vein-dsp.wasm` |
| `packages/state` | Hierarchical statechart executor & Markov chain stationary distribution / Monte Carlo solver |
| `packages/mcp` | Pure-Blood JSON-RPC 2.0 MCP server protocol & tool dispatcher over Vein graph/layout/routing/DRC kernels |
| `packages/abi` | Full 10-kernel `@repr(C)` C/WASM ABI (`vein.wasm`, 30 `vein_*` exports, `0` host imports) |
| `packages/abi_core` | Slim browser production C/WASM ABI (`vein-core.wasm`, 9 core `vein_*` exports, zero demo `.rodata`) |
| `packages/demos` | Gate-level 2,433-gate Game of Life circuit, 8-bit ALU Fibonacci demo, WGSL shader graph, 2,000-editor crowd sim |
| `packages/verify` | Property-based invariants, shrinking fuzz tests, and cross-package parity suites |

### Publishable TypeScript / WebAssembly SDKs (`js/` — 5 Packages, 0 Three.js)

| Package | Description |
|---|---|
| [`js/wasm`](js/wasm) | `@vein/wasm` — Zero-copy WebAssembly loader + typed arena shipping `vein-core.wasm`, `vein-3d.wasm`, and `vein.wasm` (`0` host imports) |
| [`js/core`](js/core) | `@vein/core` — Zero-dependency headless TypeScript engine wrapping `@vein/wasm` with zero-copy `DrawListView` contracts |
| [`js/gl3d`](js/gl3d) | `@vein/gl3d` — Zero-dependency WebGL2 3D PBR + 4-Softbox `COL_BONE` IBL + instancing + selective ACES bloom + VRML 2.0 `.wrl` parser + `Vein3dWasm` bridge (~`10 KiB` Vite gz) |
| [`js/react`](js/react) | `@vein/react` — Drop-in `<VeinFlow />` adapter with **declarative infinite `portalZoom`** (`data.subgraph`), 5 decoupled wire drivers, Manim `Blackboard`/`Paper` themes, Transition Engine, WebGL2 10-SDF + SVG fallback, and hard-capped `<= 32` DOM leases |
| [`js/sync`](js/sync) | `@vein/sync` — Viewport-scoped realtime multiplayer SDK (`BroadcastChannel`, `WebSocket`, 32B binary presence, `VGP2` framing, 1,000-replica chaos hub) |

### Runnable Apps & Interactive Examples

- **Showcase Website (`apps/showcase`)**: Landing site with a live hero graph, Chrome benchmarks, and links to all 21 demos — build locally via `sh scripts/build-showcase-site.sh` or `cd apps/showcase && nub install && nub run dev`.
- **Minimal Starter (`examples/minimal-starter`)**: Copy-pasteable **`78`-LOC** `<VeinFlow theme="manim" background="dots" portalZoomThreshold={1.35} />` React starter with wire-driver toggles and recursive 2-level subgraph portal.
- **Vein 2D/3D Studio (`apps/studio`)**: 7 interactive Blood WASM worlds (`1M Deep Dive`, `2,433-Gate Life`, `GLSL Shader`, `2K CRDT`, `3D Fluid & Ropes`, `CMOS Break-It`, `CNN Digit`).
- **Vein MCP Server (`apps/vein-mcp`)**: Standalone pure-Blood **`794 KiB` arm64** stdio JSON-RPC 2.0 MCP CLI (`blood build apps/vein-mcp`), E2E stdio-verified across all 10 tools, `dry_run` patches, and hostile input rejection.
- **Vein Launch Film (`apps/trailer`)**: 45-second 1080p30 launch film (`apps/trailer/vein_launch.blood`) authored and rendered natively in [Anomaly Bloodshot](https://github.com/anomalyco/bloodshot) (MetalRT path-traced 3D vascular arteries, compiler monoliths & ruby prism, GPU `InkWater`, live Vein video-plate compositing, and beat-synced audio).
- **Trailer, Motion & React Demos**: `vascular-intro` (zero-Three.js WebGL2 liquid arteries + procedural WebAudio foley), `blood-compiler-explainer` (live `vein-3d.wasm` smoked-glass monolith reveal), `transitions-studio` (6-chapter van Wijk & arc-length wire choreography), `manim-graph`, `react-flow-dropin` (declarative infinite `portalZoom` + 100K WebGL2 SDF).
- **Visual, Shaders & Hardware**: `color-grade-nodes` (dual RGB + Key/Matte cinema pipeline), `shader-nodes` (live `vein-3d.wasm` smoked-glass studio tiles + glossy PBR spheres), `shaderball` (live WGSL/GLSL Beer-Lambert studio), `esp32-pcb` (Schematic · 2D PCB · 3D KiCad `.wrl` board w/ Capacity-Mesh autorouter & 0 DRC violations), `cpu-fault-lab` (64-lane 6502 gate-level fault lab), `eurorack-synth` (48 kHz Blood WASM `AudioWorklet` + diamond-braided Verlet patch cables).
- **Math, Proofs, Workflows & Simulations**: `riemann-lean-graph` (175,557 real Lean 4 modules & 909,821 wired import edges), `neural-transformer` (live multi-head Q/K/V attention & `ReplacementTransform`), `state-markov` (Blood WASM equilibrium monoliths + 2,200 particles + parallel SCXML), `git-dag-timetravel` (smoked-glass commit DAG + rebase/cherry-pick choreography), `agent-flow` (agentic diamond sockets + live ecological simulation), Reactive Portal Workflow (live subgraphs-within-borders + van Wijk portal dive), `life-city` (live `vein-3d.wasm` smoked-glass living city simulator), `city-builder` (utility wavefront X-ray metropolis), `mcp-workbench` (live JSON-RPC 2.0 `.vn` diff workbench).

---

## Verified In-Browser D10 Receipts (1K → 1M Nodes, Real Chrome)

Measured on Apple M2 Pro (16 GiB RAM, `Chrome/159.0.8154.113`, ANGLE Metal GPU, `1280×800`, **N = 10 interleaved fresh tabs** per runner, zero outliers dropped). Slim production binary `vein-core.wasm` (`packages/abi_core`): **`44.8 KiB` brotli / `55.9 KiB` gzip**, `0` host imports (see [`js/wasm/sizes.json`](js/wasm/sizes.json)). Raw Chrome receipts: [`benchmarks/browser-results.json`](benchmarks/browser-results.json) & [`benchmarks/README.md`](benchmarks/README.md).

| Scale | Runner | Cold Mount → Paint | Pan/Zoom p50 | Pan/Zoom p95 | Frame Work p50 | JS Heap (Post-GC) | WASM Linear Mem | DOM Nodes |
|---:|---|---:|---:|---:|---:|---:|---:|---:|
| **1,000** | **`vein-wasm`** | **33.15 ms** | **0.88 ms** | **1.35 ms** | 0.24 ms | **1.59 MB** | 7.06 MB | **35** |
| 1,000 | `@xyflow/react@13.1` (tuned) | 97.14 ms | 5.29 ms | 10.55 ms | 0.05 ms* | 6.12 MB | — | 802 |
| 1,000 | `canvas2d-baseline` | 14.99 ms | 0.81 ms | 1.22 ms | 0.15 ms | 1.85 MB | — | 35 |
| **10,000** | **`vein-wasm`** | **36.13 ms** | **0.93 ms** | **1.57 ms** | 0.28 ms | **1.59 MB** | 7.06 MB | **35** |
| 10,000 | `@xyflow/react@13.1` (tuned) | 781.35 ms | 9.46 ms | 25.00 ms | 0.05 ms* | 18.67 MB | — | 802 |
| 10,000 | `canvas2d-baseline` | 20.55 ms | 0.78 ms | 1.46 ms | 0.23 ms | 4.32 MB | — | 35 |
| **100,000** | **`vein-wasm`** | **36.66 ms** | **1.01 ms** | **2.55 ms** | **0.34 ms** | **1.61 MB** | 7.06 MB | **35** |
| 100,000 | `@xyflow/react@13.1` (tuned) | **TIMEOUT** (`>20 s`) | — | — | — | — | — | — |
| 100,000 | `canvas2d-baseline` | 58.58 ms | 1.38 ms | 3.66 ms | 0.61 ms | 29.17 MB | — | 35 |
| **1,000,000** | **`vein-wasm`** | **33.56 ms** | **0.93 ms** | **1.62 ms** | **0.29 ms** | **1.59 MB** | **7.06 MB** | **35** |
| 1,000,000 | `@xyflow/react@13.1` (tuned) | **TIMEOUT** (`>20 s`) | — | — | — | — | — | — |
| 1,000,000 | `canvas2d-baseline` | 301.63 ms | 3.96 ms | 12.33 ms | 3.42 ms | 286.49 MB | — | 35 |

> **Fresh Wave 23 Live Chrome CDP Re-Verification (`vein-wasm` @ `1,000,000` nodes, `Chrome/159.0.8154.113`, Metal ANGLE):** **`29.47 ms`** cold mount → paint · **`0.94 ms`** pan p50 · **`1.62 ms`** pan p95 · **`1.64 MB`** O(1) JS heap · **`7.06 MB`** WASM linear memory (`8.70 MB` combined) · **`36`** DOM nodes · `0` console/WebGL errors.
>
> **Honest total-memory note:** At `1,000,000` nodes, `vein-wasm` uses **1.59–1.64 MB JS heap + 7.06 MB WASM linear memory ≈ 8.65–8.70 MB combined** (`33×` less total memory than `canvas2d-baseline`'s `286.49 MB` JS heap). At `1,000` nodes, plain Canvas2D is lighter overall (`1.85 MB` vs `8.65 MB`) because `vein_lod_1m_create` allocates the 1M cluster hierarchy up front.

---

## Verified Headless Blood Kernel Receipts (N = 20 Fresh Processes)

Measured on Apple M2 Pro (16 GiB RAM, `blood 0.0.20 --opt 3`, default overflow checks enabled). Full 19-workload receipts live in [`benchmarks/README.md`](benchmarks/README.md) and [`benchmarks/results.json`](benchmarks/results.json).

| Workload | Median | p95 | Steady-State Heap Allocs | Peak RSS (Med) |
|---|---:|---:|---:|---:|
| `lod_1m` (1,048,576 logical nodes, 2,048-item cut) | **53.74 µs / cut** | 56.49 µs | **0** | 8.7 MiB |
| `spatial_1m` (1M-box BVH query) | **4.55 µs / query** | 5.30 µs | **0** | 106.0 MiB |
| `exec_reactive` (10,001-node DAG, 1-leaf edit) | **0.62 µs / edit** | 0.65 µs | **0** | 3.9 MiB |
| `exec_circuit` (124 gates × 64-lane batch tick) | **183 ns / batch tick** | 184 ns | **0** | 1.6 MiB |
| `render_drawlist` (1k items + 64 buses + 32 DOM leases) | **19.60 µs / frame** | 19.90 µs | **0** | 1.8 MiB |
| `render_transition_1k` (1k-node Manim transition frame) | **9.01 µs / frame** | 9.05 µs | **0** | 1.7 MiB |
| `render3d_kernel` (pure-Blood 3D camera/rays/meshes/PBR) | **18.89 µs / op** | 19.05 µs | **0** | 1.7 MiB |
| `pcb_autoroute_esp32` (ESP32-S3 Capacity-Mesh autoroute) | **1.36 ms / board** | 1.43 ms | **0** | 2.0 MiB |
| `pcb_drc` (ESP32-S3 + Life DevBoard BVH DRC) | **23.57 µs / pair** | 24.27 µs | **0** | 1.7 MiB |
| `city_tick_1k` (1,000 buildings, 2,997 infra edges) | **39.06 µs / tick** | 39.87 µs | **0** | 2.3 MiB |
| `fluid_64` (64×64 SWE step + 32 buoyancy samples) | **56.43 µs / frame** | 57.53 µs | **0** | 1.7 MiB |
| `cnn_forward` (8×8 DigitCnn, 2000/2000 accurate) | **1.57 µs / inf** | 1.58 µs | **0** | 1.7 MiB |

---

## Quick Start

```sh
# 1. Pure-Blood workspace (25 packages, 301/301 tests, 54x64 fuzzers, 0 unsafe)
export PATH="$HOME/.blood/bin:$PATH"
blood load . && blood check && blood lint && blood test && blood test --seeds 0:64

# 2. Verify all 5 publishable @vein/* packages (0 Three.js, 0 leaks)
sh scripts/verify-packages.sh

# 3. Build the unified deployable showcase website
sh scripts/build-showcase-site.sh
```

```sh
# Run any flagship demo locally (e.g. ESP32-S3 3D Board or React Drop-In Portal Zoom)
cd examples/esp32-pcb && nub install && nub run dev
```

## References

Third-party reference repositories inspected (kept gitignored under `references/`):
- [anomalyco/bloodshot](https://github.com/anomalyco/bloodshot) (MIT) — native Blood MetalRT launch film studio.
- [tldraw/tldraw](https://github.com/tldraw/tldraw) — studied clean-room as geometric reference for curve-chord V-arrowhead rotation math.

## License

Licensed under the [Apache License, Version 2.0](LICENSE).
