# Vein — Architecture Specification

> Version 0.1 (Living Specification)
> Synthesized from all 20 SOTA research dossiers in [`research/`](../research/).
> Motto: **Compile graphs. Render views. Sync cells.**

---

## 1. Mission & The 10,000× Thesis

Mainstream web node editors (React Flow, Rete, LiteGraph, Baklava, Sprotty) bind document state to JS object graphs and DOM/SVG subtrees. At 10,000 nodes, React Flow hits ~270,000 DOM elements, ~17 s first render, ~6.3 s per value edit, and >1 GiB JS heap.

Vein's 10,000× win comes from making frame cost **O(visible)** rather than **O(document)**, eliminating per-node JS objects and heap allocations from the frame loop, and compiling every graph subsystem in pure **Blood**:

- **Engine in Blood, UI anywhere:** all graph storage, hierarchy/LOD, spatial indexing, layout, edge routing, reactive/circuit execution, CRDTs, and sync live in Blood (`packages/*`), compiling to native (`cdylib`/`staticlib`/`exe`) and freestanding WebAssembly (`wasm32-unknown-unknown --emit cdylib`, SIMD128).
- **One universal IR, capability-based lowering:** Build · Inspect · Realize · Stream are never combined. One small attributed hierarchical port-hypergraph IR powers digital CPUs, n8n workflows, shader/VFX editors, statecharts, Markov chains, trees, and freeform diagrams.
- **Viewport-scoped realtime sync (`@vein/sync`):** pluggable realtime transport using property-level LWW + Kleppmann cycle-free move-tree CRDT + OR-Set links + viewport-scoped spatial cells with pan hysteresis.

---

## 2. Acyclic Package Layering (Blood Core + Thin UI Adapters)

Every dependency flows strictly downward; reverse edges are rejected in CI.

```
                   +----------------------------------------------------+
                   |  Thin UI & Framework Adapters (optional shells)    |
                   |  @vein/react · @vein/effect · @vein/webgpu ·       |
                   |  @vein/canvas · @vein/sync · native Blood pkg/ui   |
                   +-------------------------+--------------------------+
                                             | zero-copy linear memory / C-ABI
                                             v
                   +----------------------------------------------------+
                   |  packages/abi      (WASM/C-ABI command ring +      |
                   |                     versioned SoA DrawList)        |
                   +-------------------------+--------------------------+
                                             |
                       +---------------------+---------------------+
                       v                                           v
         +---------------------------+               +---------------------------+
         |  packages/render          |               |  packages/session         |
         |  (3-plane DrawList,       |               |  (f64 floating-origin     |
         |   SDF/MSDF, DOM leases)   |               |   camera, gestures, undo) |
         +-------------+-------------+               +-------------+-------------+
                       |                                           |
                       +---------------------+---------------------+
                                             |
                       +---------------------+---------------------+
                       v                                           v
         +---------------------------+               +---------------------------+
         |  packages/lod             |               |  packages/sync            |
         |  (fractal proxy DAG,      |               |  (viewport cells, delta   |
         |   flyweight instancing)   |               |   streams, VGP snapshots) |
         +-------------+-------------+               +-------------+-------------+
                       |                                           |
        +--------------+--------------+--------------+-------------+-------------+
        v              v              v              v             v             v
  +-----------+  +-----------+  +-----------+  +-----------+  +-----------+  +-----------+
  |  spatial  |  |  layout   |  |  routing  |  |   exec    |  |   crdt    |  |  verify*  |
  | LBVH/STR/ |  | Sugiyama  |  | Manhattan |  | Reactive  |  | LWW +     |  | pkg/verify|
  | Hilbert   |  | + Multilvl|  | + Spline  |  | + Circuit |  | Kleppmann |  | models &  |
  +-----+-----+  +-----+-----+  +-----+-----+  +-----+-----+  +-----+-----+  +-----+-----+
        |              |              |              |              |              |
        +--------------+--------------+------+-------+--------------+--------------+
                                             v
                   +----------------------------------------------------+
                   |  packages/graph    (SoA Port→Net→Pin hypergraph,   |
                   |                     Cell definition DAG + overrides)|
                   +-------------------------+--------------------------+
                                             v
                   +----------------------------------------------------+
                   |  packages/schema   (node/port types, coercions,    |
                   |                     closed constraint algebra)     |
                   +-------------------------+--------------------------+
                                             v
                   +----------------------------------------------------+
                   |  packages/core     (generational handles, f64/f32  |
                   |                     math, arenas, service traits)  |
                   +----------------------------------------------------+
                                                         (*verify is dev-only)
```

---

## 3. Core Architectural Decisions (Synthesized from Dossiers 01–20)

### 3.1 Storage & Universal IR (`01`, `09`, `13`, `15`)
- **Handles, not pointers:** public 64-bit generational handles `NodeId = (gen << 32) | slot`; dense 32-bit `NodeKey` inside hot adjacency arrays. Zero RC, zero GC.
- **Columnar SoA via `@derive(std.SoA)`:** hot geometry/flags packed to ~40 B/node and ~16 B/edge in 64-byte aligned slabs; cold metadata and strings live in separate interned pools.
- **Unified Port → Net → Pin hypergraph:** a binary edge is simply a 2-pin Net; a CPU bus or n8n fan-out is a k-pin Net with zero edge duplication. Every domain (EDA circuits, n8n flows, shaders, statecharts, Markov chains, trees, diagrams) reduces to 5 primitives (`Node`, `Port`, `Net`, `Pin`, `CellDef`) + a small data-driven coercion & constraint algebra.
- **Immutable CSR snapshots + delta logs:** interactive mutations hit O(1) inline/delta storage; analytics, layout, and simulation consume immutable epoch-pinned CSR views (zero lock contention between readers and writers).
- **Blood discipline:** core packages declare `caps: []` (pure, deterministic); clock, storage, sync transport, and GPU sinks enter exclusively through Blood `needs`/`provide` service layers; hot frame ticks are guarded by `@budget(max_heap_allocs: 0)` and scoped `std.mem.Arena` scratchpads.

### 3.2 Hierarchical Compound Graphs, Flyweight Instancing & Fractal LOD (`02`, `12`)
- **VLSI Cell DAG + Copy-on-Write Instance Overrides:** inspired by OpenDB/GDSII/KLayout, reusable subgraphs (e.g., NAND gates, ALU slices, n8n sub-workflows) are stored once as `CellDef` prototypes, referenced by lightweight `Instance` records with local transforms, plus a sparse CoW override map when editing a single instance. 100M transistors built from 50 cell definitions fit in megabytes.
- **View-dependent LOD cut (Nanite-for-2D):** every compound cell maintains precomputed bounding boxes, aggregated bus proxies, and screen-space error thresholds. Zooming smoothly from a CPU chip floorplan → ALU → gates → transistors traverses a bounded LOD cut so visible primitive count stays capped (e.g., ≤ 50k primitives on screen) regardless of total graph size.
- **Floating-origin `f64` → `f32` camera:** document coordinates live in `f64` (and local cell frames); per frame, the engine rebases visible coordinates relative to the camera origin into `f32` before writing the GPU display list. Zero jitter across 12+ orders of magnitude of zoom ($10^{12}\times$).

### 3.3 Spatial Indexing & Sub-ms Culling (`03`, `18`)
- **Hybrid spatial index:** Morton/Hilbert-ordered SoA blocks for cache-coherent spatial scans + refittable dynamic AABB BVH (LBVH/PLOC construction + Box2D-style incremental refit on drag) + hierarchical level buckets for mixed-size compound boxes (giant CPU shell containing tiny transistors).
- **SIMD culling & exact hit-testing:** `std.simd` 4-wide AABB frustum tests and exact monotonic Bezier/polyline fat-line hit tests; parallelized across CPU cores via `std.tasks.par_for_chunks_mut` (a 10M-node 160 MB geometry scan is ~0.8 ms memory bandwidth on M2 Pro).

### 3.4 Rendering & Hybrid Interactive UI (`04`, `11`, `17`)
- **Three-plane architecture over one frame clock:**
  1. **Render plane (Blood → WebGPU / WebGL2 / Canvas2D / native `pkg/ui`):** instanced SDF shapes (rounded rects, circles, pins, badges), analytical anti-aliased Bezier & orthogonal wire shaders, MSDF/MTSDF text atlases, indirect drawing. Zero DOM awareness.
  2. **Lease plane (≤ 32 live interactive DOM subtrees, hard cap 64):** when the user hovers, focuses, or zooms into an n8n node to edit inputs/dropdowns/code, the adapter mounts a real React / Effect UI / HTML widget strictly for those leased nodes, synchronized in lockstep with the canvas camera transform (zero 1-frame lag).
  3. **Accessibility plane:** virtualized ARIA tree & graph-topology keyboard navigation driven directly from the Blood engine's semantic index.
- **Zero-copy ABI (`packages/abi`):** Blood exposes a double-buffered command ring + SoA `DrawList` directly in WASM linear memory (or native C-ABI pointers). JS UI adapters read `Float32Array`/`Uint32Array` views in place — zero JSON serialization, zero per-frame allocations.

### 3.5 Layout & Edge Routing (`05`, `06`, `07`)
- **Compound Layered DAG Layout (`packages/layout`):** zero-allocation Blood implementation of the Sugiyama / ELK Layered pipeline (greedy FAS, network simplex layering, port-constrained barycenter/sifting crossing minimization, Brandes-Köpf linear-time coordinate assignment) run hierarchically per compound cell with mental-map stability constraints on incremental edits.
- **Million-Node General Graph Layout:** multilevel coarsening + stochastic gradient descent (SGD) stress majorization (Zheng et al., TVCG 2019) + negative-sampling repulsion & O(n) Reingold-Tilford/Buchheim tidy trees for tree domains.
- **SOTA Wire Routing (`packages/routing`):** tiered strategy:
  - Interactive drag (120 FPS): dirty-region-only pattern routing (L/Z/U Manhattan) + Bezier/spline fallback.
  - High-clarity schematics/workflows: incremental orthogonal visibility graph + channel bus spacing + jump-over bridge detection (Libavoid/EDA inspired).
  - Macro overview (1M+ wires): hierarchical edge bundling / KDEEB-style aggregated bus trunks.

### 3.6 Incremental Reactive & Circuit Execution (`08`)
- **One `ExecIR`, three lowering disciplines:**
  1. **Synchronous push-pull reactive** (n8n inline expressions, shader uniforms, statecharts, Markov transition flows): glitch-free topological push-dirty / pull-evaluate with value-equality cutoffs and zero allocations per tick.
  2. **Compiled levelized bit-parallel digital circuit simulation** (CPU → gates → transistors): Verilator/CXXRTL-inspired levelized 4-state (`0/1/X/Z`) bit-vector evaluation (64 parallel bits per `u64` / 256 bits per SIMD lane) + dirty-wavefront delta cycles + switch-level transistor evaluation only for expanded/probed regions.
  3. **Async workflow streaming** (n8n I/O nodes, retries, data pinning, edge probes): Blood structured concurrency / host-effect callbacks driving deterministic replayable runs.

### 3.7 Multiplayer CRDTs, Viewport Sync & Persistence (`10`, `16`)
- **Graph + Hierarchy CRDT (`packages/crdt`):**
  - Property-level LWW registers (HLC/server total order + tombstones preventing resurrection).
  - **Kleppmann Move-Tree CRDT** (IEEE TPDS 2022) for cycle-free concurrent reparenting of subgraphs (with `TRASH` delete-as-move sentinel).
  - Fractional indexing for ordered ports/siblings; add-wins OR-Set semantics for pin/net attachments; bounded `VersionVector` deduplication.
- **Pluggable Viewport Sync (`packages/sync` + `@vein/sync`):** speaks Vein's clean ordered-branch `{ kind, payload, id? }` envelope over any pluggable realtime transport (`BroadcastChannel`, `WebSocket`, or custom backends). Clients subscribe to spatial quadkey/grid cell filters (`planViewport`/`settleViewport` with hysteresis rings) + coarse cluster summaries, so 1,000 concurrent editors on a 10M-node graph never cause global broadcast storms. Ephemeral cursors/selections travel on a dedicated 32-byte binary `vein.presence` lane.
- **Persistence (`VGP2` format):** segmented checkpoints keyed by `(doc_id, shard_id, epoch, at_seq, cell)` + delta WAL batches + zero-copy snapshot loading compatible with SQLite/Postgres/object-store backends and HTTP Range tile streaming.

### 3.8 Assurance Ladder & Benchmark Discipline (`19`)
1. **Blood `pkg/verify` model checking (`specs/`):** finite-state exhaustive verification of generational handle algebra, CSR epoch linearizability, Kleppmann move-tree acyclicity, CRDT associativity/commutativity/idempotence, and viewport completeness.
2. **Property fuzzing with shrinking (`blood test --fuzz --seeds`):** differential parity of BVH vs brute force, SIMD cull vs scalar cull, incremental exec vs scratch exec, VGP roundtrip on malformed inputs.
3. **Deterministic chaos simulator:** 100–1,000 virtual editors with packet reordering, partitions, concurrent reparenting & dragging under `std.tasks.Tasks.Deterministic`.
4. **Fresh-process ABBA benchmarks (`benchmarks/`):** RSS- and load-gated, paired runs (`blood-dev strobe` + headless browser CDP p50/p95/p99/1%-low FPS) against React Flow, LiteGraph, Sigma, Cosmograph, and Cytoscape.

---

## 4. Quantitative Acceptance Targets

| Metric | React Flow Baseline (10k nodes) | Vein Target |
|---|---|---|
| Initial load / first paint (10k nodes) | ~17.0 s / 1.07 GiB JS heap | **< 15 ms / < 4 MiB** |
| Initial load / first paint (1M nodes, LOD) | Crashes / OOM | **< 100 ms / < 120 MiB** |
| Initial load / first paint (10M nodes, LOD/mmap) | Impossible | **< 300 ms / < 850 MiB** |
| Pan / zoom / drag frame time (10M graph) | — | **< 4 ms CPU (< 8.3 ms total = 120 FPS)** |
| Frame loop heap allocations (steady state) | Thousands / frame | **0 (`@budget(max_heap_allocs: 0)`)** |
| Single value edit → visual update | ~6.3 s (10k nodes) | **< 1 ms (any graph size)** |
| Live 6502 / RISC-V gate-level sim step | — | **≥ 100 kHz interactive / 60–120 FPS visual** |
| Concurrent multiplayer editors (`@vein/sync`) | — | **1,000 editors, < 50 ms p95 sync latency** |
