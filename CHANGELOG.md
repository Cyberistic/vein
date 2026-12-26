# Changelog

All notable changes to **Vein** are documented in this file.

## [0.1.0] — 2026-12-25

Initial open-source release of **Vein** under the Apache-2.0 license.

### Pure-Blood Engine (`packages/` — 25 Packages, `caps: []`, `0 unsafe`)

- **Core, Schema, Storage & Spatial**:
  - `packages/core`: Generational handles, `HandleTable`, `f64` world / `f32` local math, Morton codes, deterministic `VeinClock` / `VeinRng` effects.
  - `packages/schema`: Typed port/value/constraint/coercion schema, versioned catalogs, and `.vn` graph DSL.
  - `packages/graph`: Structure-of-Arrays `GraphStore`, copy-on-write overrides, atomic validation, immutable CSR snapshots.
  - `packages/spatial`: Flat BVH spatial index with zero-alloc frustum, point, nearest, and Bezier hit queries.
  - `packages/lod`: Hierarchical compound cluster tree, screen-error LOD cuts, and aggregated `BusProxy` edges.
- **Layout, Routing, Session & Rendering**:
  - `packages/layout`: Layered Sugiyama/Brandes-Köpf DAG layout, Buchheim tidy trees, SGD stress, and force shake.
  - `packages/routing`: BVH obstacle-avoiding Manhattan and Round-Taxi routing, parallel bus nudging, jump-overs, and Verlet rope physics.
  - `packages/session`: Floating-origin `f64` 2D/3D camera, gesture FSM, magnetic snap guides, and involution undo/redo.
  - `packages/render`: `@repr(C)` zero-copy `DrawList`, 10-shape SDF packing, hard-capped DOM leases, and zero-alloc Transition Engine (`RateFunc`, `Spring1D`, van Wijk `CameraFlight`, arc-length polyline morph).
  - `packages/render3d`: Pure-Blood 3D orbit camera, ray-AABB casting, 6 strict outward-CCW procedural meshes (`box`, `beveled_slab`, `sphere`, `cylinder`, `torus`, `tube`), and OpenPBR material presets.
- **Execution & Domain Simulation Kernels**:
  - `packages/exec`: 64-lane 4-state `CircuitSim`, glitch-free incremental `ReactiveGraph`, switch-level CMOS, and time-travel snapshots.
  - `packages/cpu6502`: Gate-level 6502 silicon simulator with 64-lane stuck-at fault injection.
  - `packages/dsp`: Zero-alloc 48 kHz modular audio synthesizer kernel (oscillators, 4-pole ladder filter, ADSR, delay).
  - `packages/state`: Hierarchical statechart executor and Markov chain stationary-distribution / Monte Carlo solver.
  - `packages/cnn`: Pure-Blood 8×8 digit-classifier CNN (`Conv2d → MaxPool → Dense → Softmax`, zero-alloc `forward_into`).
  - `packages/fluid`: Toroidal camera-following viscous shallow-water heightfield and 4-corner 3D node buoyancy.
  - `packages/pcb`: Declarative footprints, 45° Capacity-Mesh copper autorouter and optimizer, and BVH DRC.
  - `packages/city`: Graph-native city utility wavefront solver (power/water/road), BVH overlap detection, and auto-wiring.
- **Multiplayer, Tooling, ABI & Verification**:
  - `packages/crdt`, `packages/sync`: HLCs, LWW registers, Kleppmann cycle-free `MoveTree`, `FracKey`, spatial viewport subscriptions, 32-byte binary presence, and `VGP2` codecs.
  - `packages/mcp`: Pure-Blood JSON-RPC 2.0 MCP server protocol and 10-tool dispatcher.
  - `packages/abi`, `packages/abi_core`: Full and slim `@repr(C)` C/WASM ABI boundaries.
  - `packages/demos`, `packages/verify`: Gate-level 2,433-gate Life circuit, 8-bit ALU, WGSL graph, crowd sim, and shrinking property fuzzers (`301/301` Blood tests, `54 × 64 = 3,456` seeded fuzz runs, `0` lint findings).

### 6 Freestanding Zero-Import WASM Modules (`0` Host Imports)

- `vein-core.wasm` (`packages/abi_core`): Slim production browser core (`9` exports, `157.9 KB` raw / `70.8 KB` gz / `57.7 KB` br; `44.8 KiB` br in stripped benchmark profile).
- `vein.wasm` (`packages/abi`): Full 10-kernel engine (`30` `vein_*` exports, `360.0 KB` raw / `162.4 KB` gz / `130.1 KB` br).
- `vein-3d.wasm` (`packages/render3d`): Pure-Blood 3D geometry (all 6 strict outward-CCW primitives: `box`, `beveled_slab`, `sphere`, `cylinder`, `torus`, `tube`), camera, ray picking, and OpenPBR presets — running live in Chrome across `blood-compiler-explainer`, `shader-nodes`, and `life-city`.
- `vein-pcb.wasm` (`packages/pcb`): 45° Capacity-Mesh PCB autorouter and BVH DRC kernel.
- `vein-dsp.wasm` (`packages/dsp`): 48 kHz `AudioWorklet` modular synth DSP kernel.
- `vein-cpu6502.wasm` (`packages/cpu6502`): 64-lane 6502 gate-level fault simulation kernel.

### 5 Publishable `@vein/*` TypeScript SDKs (`js/`)

- **`@vein/wasm`**: Zero-copy WebAssembly loader and typed arena shipping `vein-core.wasm`, `vein-3d.wasm`, and `vein.wasm`.
- **`@vein/core`**: Zero-dependency headless TypeScript engine with typed `DrawListView` contracts.
- **`@vein/gl3d`**: Zero-dependency WebGL2 3D PBR micro-engine (~`10 KiB` Vite gz) with 4-softbox studio IBL, exact 3-cross cofactor instanced normals, zero-alloc `bufferSubData` GPU buffer reuse, selective ACES bloom, VRML 2.0 `.wrl` parser, `Vein3dWasm` bridge, and WebGL2 context loss/restore lifecycle safety.
- **`@vein/react`**: Drop-in `<VeinFlow />` adapter featuring declarative infinite **`portalZoom`** (`data.subgraph` + keyboard navigation), 5 decoupled wire drivers (`bezier`, `round-taxi`, `physics-rope`, `organic-vine`, `art-draw`), Manim `Blackboard`/`Paper` themes, Transition Engine, WebGL2 10-SDF + SVG fallback, and hard-capped `<= 32` DOM leases.
- **`@vein/sync`**: Viewport-scoped multiplayer sync SDK (`BroadcastChannel`, `WebSocket`, 32B binary presence, `VGP2` framing, 1,000-replica convergence verified).

### Observed Performance Receipts

- **Real Chrome CDP 1K → 1M Nodes (`Chrome/159.0.8154.113`, Apple M2 Pro, Metal ANGLE)**:
  - `1,000,000` nodes: **29.47 ms** cold mount → paint, **0.94 ms** pan p50 (**1.62 ms** p95), **1.64 MB** O(1) JS heap + **7.06 MB** WASM linear memory (**8.70 MB** combined), **36** DOM nodes, `0` console/WebGL errors.
- **Native Blood Kernels (`N = 20` fresh processes, `blood 0.0.20 --opt 3`, `0` steady-state heap allocs)**:
  - `lod_1m`: **53.74 µs** / cut · `spatial_1m`: **4.55 µs** / query · `exec_reactive`: **0.62 µs** / edit · `exec_circuit`: **183 ns** / 64-lane tick · `render_drawlist`: **19.60 µs** / frame · `render_transition_1k`: **9.01 µs** / frame · `render3d_kernel`: **18.89 µs** / op · `pcb_autoroute_esp32`: **1.36 ms** / board · `city_tick_1k`: **39.06 µs** / tick · `fluid_64`: **56.43 µs** / frame · `cnn_forward`: **1.57 µs** / inference.

### Apps & Interactive Demos

- **Apps**: Unified responsive Showcase (`apps/showcase`), 7-world 2D/3D Studio (`apps/studio`), and native **`794 KiB` arm64** stdio JSON-RPC 2.0 MCP CLI (`apps/vein-mcp`, E2E stdio-verified across all 10 tools, `dry_run` patches, and hostile input rejection).
- **Examples**: `minimal-starter` (**`78`-LOC** React drop-in starter), `vascular-intro`, `blood-compiler-explainer` (live `vein-3d.wasm`), `transitions-studio`, `manim-graph`, `react-flow-dropin`, `color-grade-nodes`, `shader-nodes` (live `vein-3d.wasm`), `shaderball`, `esp32-pcb`, `cpu-fault-lab`, `eurorack-synth`, `riemann-lean-graph`, `neural-transformer`, `state-markov`, `git-dag-timetravel`, `agent-flow`, `n8n-workflow` (Reactive Portal Workflow), `life-city` (live `vein-3d.wasm`), `city-builder`, and `mcp-workbench`.
