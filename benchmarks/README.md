# Vein Benchmarks — Headless Blood Kernels, D10 In-Browser Kill Screen (1K → 1M) & Baseline Diffing

Reproducible, receipt-backed benchmarks for Vein across two strictly separated domains, with archived Wave 8 baselines (`benchmarks/baselines/`) and automated regression diffing (`benchmarks/compare.py`):

1. **D10 Kill Screen — In-Browser Paired Suite (`benchmarks/browser/`):** Fair, same-scene comparison in real headless Chrome (ANGLE Metal GPU) across **`1,000`**, **`10,000`**, **`100,000`**, and **`1,000,000` (`1M`)** nodes between **Vein Blood WASM** (`vein-core.wasm` zero-copy display list, zero per-node JS objects), **Tuned React Flow 13** (`@xyflow/react@13.1.0`, `onlyRenderVisibleElements={true}`, `React.memo`, minimal flat DOM), and a neutral **Plain Canvas2D Baseline**. Raw samples committed in [`benchmarks/browser-results.json`](browser-results.json).
2. **Headless Blood Kernel Suite (`benchmarks/main.blood`):** N = 20 fresh-process native Blood engine microbenchmarks (`caps: []`, zero `unsafe`, `--opt 3` with default overflow checks). Raw samples committed in [`benchmarks/results.json`](results.json).
3. **Archived Baselines & Diff Tool (`benchmarks/baselines/`, `benchmarks/compare.py`):** Wave 8 baselines are preserved verbatim in `benchmarks/baselines/wave8-{native,browser,sizes}.json`; run `python3 benchmarks/compare.py` anytime to diff current receipts against baseline.

---

## 1. D10 Kill Screen — Same-Scene In-Browser Results (1K → 1M Nodes, Wave 9)

### Browser Protocol & Environment

- **Machine:** Apple M2 Pro, 16.0 GiB RAM (`darwin 25.3.0 arm64`)
- **Browser & GPU:** `Chrome/159.0.8154.113` (`--headless=new --enable-webgl --ignore-gpu-blocklist --disable-frame-rate-limit --disable-gpu-vsync`), renderer `ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Pro)`
- **Viewport:** `1280×800 @ 1x DPR`, fresh isolated CDP tab per sample (`Runtime.getHeapUsage` measured after `HeapProfiler.collectGarbage()`)
- **Runners:**
  - **`vein-wasm`:** Real freestanding Blood `vein-core.wasm` (`162,764 B` raw / `80.8 KB` gzip / `65.5 KB` brotli, `0` host imports, `wasm_zero_copy: true`). The 1,048,576-node hierarchical LOD graph lives strictly inside Blood WASM linear memory (`7.06 MB` in browser incl. 1 MiB stack + host scratch arena), with **zero per-node JS objects** on the V8 heap (`SceneDims` = 40 B + sparse `Map` overrides). Cold mount includes real WASM fetch + compile + instantiate + `vein_lod_1m_create`.
  - **`react-flow-tuned`:** Real `@xyflow/react@13.1.0` with `onlyRenderVisibleElements={true}`, `React.memo` minimal flat custom node, stable `NODE_TYPES`, `elementsSelectable={false}`, `fitView={false}`, and targeted single-node immutable state updates.
  - **`canvas2d-baseline`:** Plain JS Canvas2D linear frustum-cull loop over the identical JS scene (neutral sanity anchor).
- **Pairing:** **N = 10 interleaved round-robin fresh tabs** per runner at `1k`, `10k`, `100k`, and `1M` nodes (`1,936`, `19,800`, `199,368`, and `1,997,942` directed edges). Zero outliers dropped.

### Observed In-Browser Kill Screen Table (Medians over N = 10 Paired Fresh Tabs)

| Scale | Runner | Cold Mount → Paint | Pan/Zoom p50 | Pan/Zoom p95 | Frame Work p50 | Edit → Paint (2× rAF) | JS Heap (Post-GC) | WASM Linear Mem | DOM Nodes |
|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **1,000** | **`vein-wasm`** | **33.15 ms** | **0.88 ms** | **1.35 ms** | 0.24 ms | 21.67 ms | **1.59 MB** | 7.06 MB | **35** |
| 1,000 | `react-flow-tuned` (v13.1) | 97.14 ms (`2.9×`) | 5.29 ms | 10.55 ms (`7.8×`) | 0.05 ms* | 19.19 ms | 6.12 MB (`3.8×`) | — | 802 |
| 1,000 | `canvas2d-baseline` | 14.99 ms | 0.81 ms | 1.22 ms | 0.15 ms | 21.27 ms | 1.85 MB | — | 35 |
| **10,000** | **`vein-wasm`** | **36.13 ms** | **0.93 ms** | **1.57 ms** | 0.28 ms | 23.20 ms | **1.59 MB** | 7.06 MB | **35** |
| 10,000 | `react-flow-tuned` (v13.1) | 781.35 ms (**`21.6×`**) | 9.46 ms | 25.00 ms (**`15.9×`**) | 0.05 ms* | 24.23 ms | 18.67 MB (**`11.7×`**) | — | 802 |
| 10,000 | `canvas2d-baseline` | 20.55 ms | 0.78 ms | 1.46 ms | 0.23 ms | 22.62 ms | 4.32 MB | — | 35 |
| **100,000** | **`vein-wasm`** | **36.66 ms** | **1.01 ms** | **2.55 ms** | **0.34 ms** | 22.90 ms | **1.61 MB** | 7.06 MB | **35** |
| 100,000 | `react-flow-tuned` (v13.1) | **TIMEOUT** (`>20 s`) | — | — | — | — | — | — | — |
| 100,000 | `canvas2d-baseline` | 58.58 ms (`1.6×`) | 1.38 ms | 3.66 ms (`1.4×`) | 0.61 ms (`1.8×`) | 21.88 ms | 29.17 MB (**`18.1×`**) | — | 35 |
| **1,000,000** | **`vein-wasm`** | **33.56 ms** | **0.93 ms** | **1.62 ms** | **0.29 ms** | **18.73 ms** | **1.59 MB** | **7.06 MB** | **35** |
| 1,000,000 | `react-flow-tuned` (v13.1) | **TIMEOUT** (`>20 s`) | — | — | — | — | — | — | — |
| 1,000,000 | `canvas2d-baseline` | 301.63 ms (**`9.0×`**) | 3.96 ms | 12.33 ms (**`7.6×`**) | 3.42 ms (**`11.8×`**) | 24.22 ms | 286.49 MB (**`180×`**) | — | 35 |

### Wave 8 → Wave 9 Optimization Deltas (`python3 benchmarks/compare.py`)

| Optimization | Wave 8 Baseline | Wave 9 Current | Improvement |
|---|---:|---:|---:|
| `vein-wasm` 100k JS Heap | 29.26 MB | **1.61 MB** | **`-94.5%` (`18.2×` smaller)** |
| `vein-wasm` 10k JS Heap | 4.36 MB | **1.59 MB** | **`-63.5%` (`2.7×` smaller)** |
| `vein-wasm` 1M JS Heap + WASM Combined | *(new scale)* | **1.59 MB JS + 7.06 MB WASM = 8.65 MB** | **`33.1×` less total memory vs Canvas2D (`286.49 MB`)** |
| 1M-Node WASM Linear Memory (`vein_lod_1m_create`) | 15.69 MB | **6.94 MiB** (7.06 MB w/ browser arena) | **`-55.8%` (`2.26×` smaller)** |
| `vein-wasm` 100k Cold Mount → Paint | 55.38 ms | **36.66 ms** | **`-33.8%` (`1.51×` faster)** |
| `vein-wasm` Frame Work p50 (`1k / 10k / 100k / 1M`) | 0.42–0.46 ms | **0.24–0.34 ms** | **`-26%` to `-43%` faster** |
| Production Core `.wasm` (`vein-core.wasm`, gzip / brotli) | 151.6 KB gz (full) | **80.8 KB gz / 65.5 KB br** | **`-46.7%` gzip vs full v2** |

> **Honest scope notes:**
> - **Total memory accounting:** At `1,000,000` nodes, `vein-wasm` uses **1.59 MB JS heap + 7.06 MB WASM linear memory = 8.65 MB combined** (`33.1×` less than `canvas2d-baseline`'s `286.49 MB` JS heap). At `1k`, plain Canvas2D is lighter overall (`1.85 MB` vs `8.65 MB`) because `vein_lod_1m_create` pre-allocates the 1M cluster hierarchy up front.
> - **Why `react-flow-tuned` shows `0.05 ms*` synchronous `Frame Work` despite `25.00 ms` pan p95:** `setViewport()` schedules async React reconciliation + DOM/SVG layout/paint work *after* returning, captured in the true rAF `Pan/Zoom p50/p95` deltas.
> - **Why `Edit → Paint` is ~18–24 ms across all 3 runners:** Double-`requestAnimationFrame` paint-commit barrier reflects headless compositor cadence (~19–22 ms floor).
> - **Host jitter disclosure:** `100k` interleaved window saw brief concurrent host load (`vein-wasm` pan p95 `2.55 ms`, `canvas2d-baseline` `3.66 ms`), while `vein-wasm` `Frame Work p50` dropped to `0.34 ms` and `1M` pan p95 measured `1.62 ms`. All raw runs are kept verbatim in `benchmarks/browser-results.json`.

---

## 2. Headless Blood Kernel Microbenchmarks (`vein_bench`, N = 20 Fresh Processes, Wave 19 Refresh)

Raw observed samples live in [`benchmarks/results.json`](results.json) (archived baseline: `benchmarks/baselines/wave8-native.json`).

- **Machine:** Apple M2 Pro, 16.0 GiB RAM (`macOS-26.3-arm64`), `blood 0.0.20 --opt 3` (default overflow checks enabled, host load `4.72 → 4.61`)
- **A/A Noise Calibration (`exec_reactive`, 10 interleaved pairs):** Median ratio `B / A = 1.0009`, 95% CI `[0.9888, 1.0116]` (`ci_includes_one: true`), Side A CV `1.83%`.

| Workload | Scale & Scope | Median Primary | p95 Primary | 95% Bootstrap CI | CV | Secondary / Output | Steady-State Heap Allocs | Peak RSS (Med) |
|---|---|---:|---:|---:|---:|---|---:|---:|
| `spatial_100k` | 100k boxes BVH query & 1k drags | **0.83 µs / q** | 0.94 µs | `[0.82, 0.84] µs` | 5.1% | build **11.56 ms** · 15,443 hits / 1k q | **0** | 12.1 MiB |
| `spatial_1m` | 1M boxes BVH query & 1k drags | **4.55 µs / q** | 5.30 µs | `[4.21, 4.83] µs` | 10.1% | build **173.38 ms** · 158,553 hits / 1k q | **0** | 106.0 MiB |
| `lod_1m` | 1,048,576 logical nodes (69,905 clusters) | **53.74 µs / cut** | 56.49 µs | `[53.46, 54.71] µs` | 2.0% | build **2.07 ms** · 2,048 items / frame | **0** | 8.7 MiB |
| `exec_circuit` | 124 logic gates × 64-lane SIMD batch (8-bit ALU + DFF) | **183 ns / batch tick** | 184 ns | `[183, 184] ns` | 0.5% | **5.46M ticks/s** (64-lane batch upper bound: **43.37B bit-gate-evals/s**) | **0** | 1.6 MiB |
| `exec_reactive` | 10,001-node DAG (200 chains × 50), 1-leaf edit | **0.62 µs / edit** | 0.65 µs | `[0.61, 0.63] µs` | 2.7% | compile **0.17 ms** · 50 evals / edit | **0** | 3.9 MiB |
| `layout_layered_1k` | 1,000 connected nodes / 1,900 edges (SOTA OSCM+BK+ImPrEd) | **20.19 ms** | 20.41 ms | `[20.14, 20.25] ms` | 1.3% | **1,322 crossings** (`-64.5%` vs Wave 8 `3,724`) | — (batch) | 2.7 MiB |
| `layout_tree_10k` | 10,000 nodes / 9,999 edges (Buchheim tidy tree) | **0.51 ms** | 0.56 ms | `[0.50, 0.51] ms` | 7.9% | non-overlapping tidy tree (`w=952,332`) | — (batch) | 3.2 MiB |
| `layout_shake_64` | 64-node / 84-edge scrambled DAG (48-step shake-and-lock) | **13.78 ms** | 14.29 ms | `[13.76, 13.89] ms` | 1.4% | crossing-monotone polish **`186 → 128`** crossings | — (batch) | 1.7 MiB |
| `crdt_move_10k` | 10,000 Move-Tree ops (8 replicas, periodic out-of-order) | **5.82 ms** | 6.11 ms | `[5.79, 5.89] ms` | 2.4% | **1.72M ops/s** · `accepted=10000`, `skipped=0`, `has_cycle=false` | — (log) | 2.8 MiB |
| `sync_vgp_10k` | 10,000 nodes VGP binary snapshot | **2.10 ms** enc | 2.36 ms | `[2.08, 2.21] ms` | 5.4% | decode **2.27 ms** · 1,090,080 B · `digest_match=true` | — (buf) | 10.7 MiB |
| `render_drawlist` | 1,000 items + 64 buses + DOM lease pool | **19.60 µs / frame** | 19.90 µs | `[19.55, 19.79] µs` | 0.8% | 2,064 instances · 32 leases | **0** | 1.8 MiB |
| `render_transition_1k` | `CameraFlight.eval` + `lerp_draw_list_into` (1,024 items) | **9.01 µs / frame** | 9.05 µs | `[8.98, 9.03] µs` | 0.5% | **111k frames/s** · Manim smooth + van Wijk flight | **0** | 1.7 MiB |
| `render3d_kernel` | `write_beveled_slab_into` + 64-pt `write_tube_into` + `OrbitCamera3D` + `ray_aabb` | **18.89 µs / batch** | 19.05 µs | `[18.85, 18.94] µs` | 0.6% | **1,220 verts/batch** (parallel-transport tube + slab) · `200/200` hits | **0** | 1.7 MiB |
| `routing_1k` | 1,000 BVH obstacle-avoiding Manhattan routes (200 obstacles) | **45.15 µs / route** | 46.91 µs | `[44.93, 45.49] µs` | 1.4% | 6,000 total polyline pts | — (A*) | 1.9 MiB |
| `pcb_drc` | BVH DRC over `esp32_s3_devkit` + `vein_life_devboard` | **23.57 µs / pair** | 24.27 µs | `[23.51, 23.76] µs` | 1.2% | 20 parts · `violations=0` | — (BVH) | 1.7 MiB |
| `pcb_autoroute_esp32` | Full ESP32-S3 Capacity-Mesh autoroute + optimize + USB match | **1.36 ms** | 1.43 ms | `[1.36, 1.38] ms` | 4.8% | **166 cells** · `13/13` routed · **`0` DRC** · **`0.000 mm` USB skew** (`283.8 mm` Cu) | — (batch) | 2.0 MiB |
| `city_tick_1k` | 1,000-building city utility BFS tick (2,997 infra edges) | **39.06 µs / tick** | 39.87 µs | `[38.86, 39.31] µs` | 1.2% | power + water + road flow (`pop=2,060`) | **0** | 2.3 MiB |
| `fluid_64` | 64×64 toroidal viscous SWE step + 32 buoyancy samples | **56.43 µs / frame** | 57.53 µs | `[56.39, 56.61] µs` | 0.8% | 9-pt Mehrstellen + 4-corner tilt | **0** | 1.7 MiB |
| `cnn_forward` | 8×8 DigitCnn (`Conv2d→MaxPool→Dense→Dense→Softmax`) | **1.57 µs / inf** | 1.58 µs | `[1.56, 1.57] µs` | 0.6% | **638k inf/s** · `2000/2000` canonical accuracy | **0** | 1.7 MiB |

---

## Reproduction & Comparing Against Baselines

```sh
# 1. Diff current native, browser, and WASM size receipts against Wave 8 baselines:
python3 benchmarks/compare.py

# 2. Re-run the D10 Kill Screen paired in-browser suite (1k, 10k, 100k, 1M):
cd benchmarks/browser
nub install && nub run typecheck && nub run build
node run_browser_bench.mjs

# 3. Re-run the native N=20 Blood kernel suite:
python3 benchmarks/run_paired.py --binary /tmp/vein-bench --n 20 --aa-pairs 10 --out benchmarks/results.json
```
