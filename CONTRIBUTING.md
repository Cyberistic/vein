# Contributing to Vein

Thank you for contributing to **Vein** — an open-source, ultra-scale headless node graph engine written in [Blood](https://github.com/anomalyco/blood) under the Apache-2.0 license.

## Architecture & Separation of Concerns

Vein keeps every heavy algorithm in pure, capability-safe Blood and exposes thin, zero-copy adapters to any UI surface:

```text
packages/*   (25 pure-Blood packages, caps: [], 0 unsafe)
  └─▶ Freestanding WASM / C-ABI (0 host imports)
        └─▶ js/*        (5 publishable TypeScript SDKs: wasm, core, gl3d, react, sync)
              └─▶ apps/* & examples/*   (interactive demos, showcase site, native MCP CLI)
```

- **`packages/*`**: All graph storage, hierarchical LOD, BVH spatial indexing, layout, obstacle-avoiding routing, reactive/circuit/DSP/statechart execution, CRDT sync, fluid physics, 3D geometry/OpenPBR math, and PCB/city simulation.
- **`js/*`**: Thin TypeScript shells over linear-memory display lists, decoupled wire/transition drivers, `@vein/gl3d` WebGL2 PBR micro-engine, and `<VeinFlow />` React adapter.
- **`apps/*` & `examples/*`**: Self-contained showcases and starters (`examples/minimal-starter/` is the shortest `< 80 LOC` entry point).

Keep packages strictly acyclic and decoupled from specific apps. Share reusable logic by hoisting it into `packages/*` or `js/*`.

## Prerequisites & Setup

1. **Blood `v0.0.20`** on your `PATH`:
   ```sh
   export PATH="$HOME/.blood/bin:$PATH"
   blood --version
   blood load .
   ```
2. **`nub`** for TypeScript SDKs, apps, and examples (`nub install`, `nub run <script>`).
3. **Jujutsu (`jj`)** for version control (optional, recommended for workspace isolation).

## Verification Workflow

Run the relevant checks locally before opening a pull request:

```sh
# 1. Pure-Blood workspace (25 packages: typecheck, lint, unit/property tests, 64-seed fuzz)
blood check && blood lint && blood test
blood test --seeds 0:64

# 2. All 5 publishable @vein/* TypeScript/WASM packages (build, test, ESM smoke, pack dry-run)
sh scripts/verify-packages.sh

# 3. Full 6-gate fail-closed CI verification across the entire repository
sh scripts/ci-verify-all.sh

# 4. Unified deployable showcase website (all interactive demos)
sh scripts/build-showcase-site.sh
```

To iterate on a single example locally:

```sh
cd examples/minimal-starter && nub install && nub run dev
```

## Hard Engineering Invariants

Every pull request must uphold the following invariants (enforced automatically by `scripts/ci-verify-all.sh`):

- **Zero `unsafe` in `packages/`**: Core packages compile with `caps: []` and zero `unsafe` blocks.
- **Explicit error taxonomy**:
  - In Blood: model expected failures with explicit `fails { ... }` unions (`fail .Variant`, `try`/`catch`, `??`). Reserve traps for violated internal invariants; never trap on I/O, wire, parse, or user input errors.
  - In TypeScript: strict compiler flags with **`0` explicit `any`**, **`0` `@ts-ignore`**, and **`0` `@ts-expect-error`**.
- **Zero external 3D runtimes**: All 3D rendering runs on our pure-Blood `packages/render3d` (`vein-3d.wasm`) and zero-dependency `@vein/gl3d` WebGL2 micro-engine.
- **Zero-allocation hot paths**: Keep steady-state frame/query/tick paths free of heap allocations (`@budget(max_heap_allocs: 0)` in Blood; preallocated buffers and `gl.bufferSubData` reuse in WebGL2).
- **Deterministic testing**: Prefer property-based fuzzing with shrinking (`blood test --seeds`), formal invariants, and real E2E verification. Inject time, RNG, and I/O via Blood `needs`/`provide` effects — never add fixed sleeps to tests.
- **Clean public copy**: Never include third-party brand trademarks in UI copy or demo titles, and keep benchmarks honest with reproducible receipts (`benchmarks/`).
- **Less complexity, lower LOC**: Remove complexity before adding new abstractions. Keep diffs concise and well-documented.

## License

By contributing to Vein, you agree that your contributions will be licensed under the [Apache License, Version 2.0](LICENSE).
