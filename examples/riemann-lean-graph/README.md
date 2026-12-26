# Vein · Riemann Hypothesis Lean 4 Proof Galaxy (`examples/riemann-lean-graph`)

Full, unshortened WebGL2 + Manim-styled explorer of the entire **175,557-node / 909,821-import-edge / 1,050,853-declaration** Riemann Hypothesis Lean 4 dependency & call graph (`maxDepth = 203`).

> **Clean-room metadata only:** `scripts/extract-lean-graph.mjs` extracts strictly structural dependency metadata (module names, `import` edges, declaration symbol names/kinds/line numbers, and call reference counts) from `references/riemann-hypothesis-lean/src/` into compact gzipped columnar binaries (`< 900 KB` per file) — zero Lean source code text is copied.

## Features

- **100% Unshortened WebGL2 Rendering**: draws all `175,557` nodes and all `909,821` import edges live at 60 FPS on a zoom-synced Manim dotted `Blackboard` (`#0A0D12`) or warm `Paper` (`#FAF8F3`) canvas.
- **Rapid Fly-Through (All Nodes)**: van Wijk & Nuij hyperbolic zoom-and-pan camera tour (`1× / 3× / 8×`) sweeping in topological proof order from foundational `Mathlib` & `GroundTheory` imports to `Main.riemannHypothesis` with golden `ShowPassingFlash` proof beams and live theorem ticker.
- **Interactive Proof-Cone Inspection & Search**: click any node to highlight its full upstream proof cone and downstream dependents, search across all `175,557` symbols, or pass `?cinematic=1` for frameless rapid fly-through mode.

## Run

```sh
cd examples/riemann-lean-graph
nub install
nub run dev
```
