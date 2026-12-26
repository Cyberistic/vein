# Vein Launch Video — Reference Teardown, Storyboard & Production Playbook

> **Format:** 58-second (strictly `≤ 60 s` per Plan 013 §3) cinematic product launch film for X / dev Twitter  
> **Audio:** Human voiceover recorded by the author (`.wav` / `.m4a`) + minimal sub-bass pulse & crisp tactile SFX  
> **Pipeline:** Clean 60 fps captures from `apps/studio` and `examples/*` + kinetic typography & receipt cards composited in **HyperFrames**  
> **Honesty Contract (Plan 013 Gate G1):** Every frame must be directly reproducible from the public repository. Every benchmark figure comes verbatim from [`benchmarks/results.json`](../benchmarks/results.json) (N = 20 fresh processes, Apple M2 Pro, `blood 0.0.20 --opt 3`, `0 unsafe`), with explicit headless-kernel scope. Do not cite cross-library React Flow ratios until the paired in-browser Kill Screen (Plan 013 D10) receipts are committed.

---

## 1. Reference Breakdown: Kit Langton's `BLOOD` Launch Video

**Source:** `https://x.com/kitlangton/status/2135472599459320165` (`3:43`, posted Dec 22, 2026 — **852.7K views, 9.4K likes, 1.5K RTs, 3K bookmarks** in <24 hours; post copy is a single word: `BLOOD`).

### 1.1 Aesthetic & Pacing Lessons Applied to Vein

1. **Muted-Autoplay Legibility:** X autoplays muted. The opening 5 seconds must read cleanly with zero audio — open in a **calm, surgical `2D Normal` canvas** before pulling back to 1,000,000 nodes.
2. **Contrast & Surprise:** Calm surgical 2D obsidian precision first, then physical hardware depth (2,433 real logic gates, KiCad 3D ESP32 PCB, playable 3D City Builder), culminating in the dramatic camera tilt into **`3D BLOOD`** sloshing shallow-water shader physics.
3. **Receipts Over Adjectives:** Monochromatic **Phosphor Crimson on `#000` Void** condensed serif + monospace receipt cards, reporting exact N = 20 observed headless Blood kernel numbers with honest scope labels (`0 ALLOCS · 0 UNSAFE`).
4. **Restraint:** Calm, dry, human voiceover (~135 WPM) with generous `[PAUSE]` beats; zero hype adjectives.

---

## 2. Vein Launch Film: 58-Second Shot-by-Shot Storyboard (Voiceover-Ready)

### Creative Concept: *"Calm Surface → Real Hardware Depth → Written in Blood"*

- **Total Runtime:** `0:58` (58 seconds — strictly under 60 s per Plan 013 §3, with optional modular domain beats in §2.3 for extended cuts).
- **Voiceover Pacing Target:** ~130 spoken words over 58 seconds (**~134 WPM**).

### Shot-by-Shot Table

| Shot | Timecode | Duration | App / Mode & Exact Camera Choreography | On-Screen Visuals & Overlays | Voiceover Script (Author Recording) |
|---|---:|---:|---|---|---|
| **01** | `0:00–0:04` | 4 s | `apps/studio` — **`2D Normal` Clean Canvas** (`pitch: 0°`, calm drag of 1 node + smooth wire bend) | Ultra-clean, minimal 2D node graph on dark obsidian dot grid. Zero HUD clutter. | *"Most node editors feel great..."* `[BEAT 0.3s]` *"until you build something big."* `[PAUSE 0.5s]` |
| **02** | `0:04–0:11` | 7 s | `apps/studio` — **`1M NODES` Fractal Pullback + Shape Morph** (`pitch: 0°`; smooth zoom-out `LEAF 1:1 → 1,000,000` overview, then quick punch-in morphing a node `RECT → CIRCLE → HEX → XOR`) | Seamless zoom across `1,000,000` addressable nodes + live 10-shape SDF morph bar. Subtle mono receipt: `1,048,576 NODES · 61.8 µs LOD CUT · 0 ALLOCS`. | *"So we built **Vein** — a headless graph engine in Blood."* `[BEAT 0.3s]` *"One million nodes, sixty-two microsecond LOD cuts, any node shape."* `[PAUSE 0.4s]` |
| **03** | `0:11–0:18` | 7 s | `apps/studio` — **`GATES` (Sebastian Lague + Rope Wire Tidying)** (`pitch: 0°`, crisp close-up) | Click protruding I/O pins (`5+3=8 → 7+3=10`), drag a gate so hanging Verlet rope wires sway, hit **`TIDY WIRES (W)`** snapping all 21 wires into crisp 45°/90° parallel buses. | *"Snap logic gates together..."* `[BEAT 0.3s]` *"let wires hang like ropes..."* `[BEAT 0.3s]` *"then tidy them into clean buses automatically."* `[PAUSE 0.4s]` |
| **04** | `0:18–0:27` | 9 s | `apps/studio` — **`CPU` (Real 2,433-Gate Conway's Game of Life + 431-Gate Bad Apple ROM + Semantic Zoom)** (`L0 BOARD → L1 CELLS → L2 GATES → L3 CMOS` — backed by `packages/demos/life_circuit.blood` + `packages/exec/switch_mosfet.blood` switch-level CMOS simulator!) | Starts on `L0 BOARD` showing live square-wave Clock Oscillator, clickable DIP switches, `LIFE-64` silicon IC, and glowing `8×8 LED MATRIX` running a real Glider — flips to the 431-gate `BAD APPLE` ROM animation — then dives `L1 CELLS → L2 GATES → L3 CMOS` switch-level MOSFETs. | *"Here's Conway's Game of Life built out of two thousand four hundred real logic gates — and a Bad Apple ROM."* `[BEAT 0.3s]` *"Zoom straight through the chip, into the gates, down to live MOSFETs."* `[PAUSE 0.5s]` |
| **05** | `0:27–0:34` | 7 s | `examples/esp32-pcb` — **ESP32-S3 DevBoard (`1 SCHEMATIC → 2 PCB → 3 3D BOARD`)** | Clean 2D ESP32-S3 schematic cross-probing `3V3` → switches to 54×28 mm FR-4 PCB (`0 DRC VIOLATIONS`, 45° traces) → switches to **`3D BOARD`** orbiting 9 unmodified official KiCad `8.0.8` 3D models (`ESP32-S3-WROOM-1`, USB-C, CP2102N, AMS1117, switches, 2×14 gold headers) over `BLOOD SURFACE`. | *"Or map a schematic straight to a PCB..."* `[BEAT 0.3s]` *"and inspect it in 3D using real KiCad hardware models."* `[PAUSE 0.4s]` |
| **06** | `0:34–0:44` | 10 s | `apps/studio` — **THE REVEAL: `2D NORMAL → 3D BLOOD` (`CNN` / `SHADER` / `2K SIM`)** (Quick 2.5 s beat sketching a digit on `CNN` + `2K SIM` 2,000 cursors, then hit `B` tilting smoothly `0° → 38°` into **`3D BLOOD`** on `SHADER` while dragging a node to carve real crimson shallow-water waves!) | **Showstopper beat.** Clean 2D obsidian canvas tilts into dramatic 3D perspective: beveled nodes float with 4-corner buoyancy in Beer-Lambert crimson blood with warm-bone speculars; dragging a node pushes physical bow-waves while tweaking shader sliders mutates the blood surface live. | *"Sketch a live neural net, run two thousand editors — and because the engine is headless..."* `[BEAT 0.3s]` *"tilt the whole canvas into 3D blood fluid."* `[PAUSE 0.8s — LET SPLASH BREATHE]` |
| **07** | `0:44–0:52` | 8 s | **HyperFrames Kit-Style N=20 Kernel Receipt Card** (Hard cut to `#000000` void + phosphor crimson serif & mono — ZERO misleading DOM comparisons!) | Clean physicalized latency bars from [`benchmarks/results.json`](../benchmarks/results.json) (N = 20 fresh processes, Apple M2 Pro, `blood 0.0.20 --opt 3`): `10K REACTIVE EDIT: 5.21 µs` · `1M LOD CUT: 61.8 µs` · `PCB BVH DRC: 23.4 µs` · `1K CITY TICK: 40.4 µs` → in-place Kit punchline stamp: **`0 HEAP ALLOCS · 0 UNSAFE`** + honest mono footer (`Headless Blood kernel · N=20 fresh processes · Apache-2.0`). | *"Five microseconds per ten-thousand-node edit."* `[BEAT 0.3s]` *"Sixty-two microseconds for a million-node cut."* `[BEAT 0.4s]` *"Zero heap allocations. Zero unsafe."* `[PAUSE 0.5s]` |
| **08** | `0:52–0:58` | 6 s | **HyperFrames End Card (`VEIN` — Written in Blood)** (`#000000` void → single crimson drop hits center → dark-crimson ripple expands → condensed serif **`VEIN`** rises out of reflection) | Centered **`VEIN`** wordmark with phosphor bloom over rippling dark crimson blood surface. Mono subtitle: `OPEN-SOURCE GRAPH ENGINE · APACHE-2.0 · WRITTEN IN BLOOD` + repo URL. Held 2.5 s cleanly. | *"Vein."* `[BEAT 0.4s]` *"Open source. Written in Blood."* `[HOLD DECAY 2.5s]` |

---

### 2.1 Optional Domain Beats (Swap-In / Extended Cut Modules)

Each beat below is backed by a real runnable example in this repo and can be dropped in as a 4–6 s cut for domain-specific social posts or an extended 75 s reel:

- **Beat A — `examples/city-builder` (Vein Metropolis 3D City Builder):** Start in `3D CITY` (glowing skyscrapers, power plant, animated traffic cars) → click **`CUT`** on a bridge power line watching downstream houses go dark immediately (`BLACKOUTS` alarm) → flip to **`UTILITY X-RAY`** revealing the live Vein power/water/road node graph underneath!
- **Beat B — `examples/shaderball` (3D VFX Shaderball + Live GLSL/WGSL Node Compiler):** Orbit the PBR crimson/chrome VFX shaderball while rewiring noise/Fresnel/clearcoat nodes live in the graph editor and watching the compiled shader re-render in real time.
- **Beat C — Plan 013 D10 Kill Screen (Post-Gate G0/G2 Only):** Once real Blood WASM runs in the browser and the in-repo tuned React Flow 13 / Svelte Flow 2 / Canvas2D Playwright benchmark receipts are committed, replace or follow Shot 07 with the paired in-browser E2E Kill Screen card.

---

### 2.2 Full Clean Voiceover Script (58 s Cut)

```text
[0:00] Most node editors feel great... [BEAT 0.3s]
       until you build something big. [PAUSE 0.5s]

[0:04] So we built Vein — a headless graph engine in Blood. [BEAT 0.3s]
       One million nodes, sixty-two microsecond LOD cuts, any node shape. [PAUSE 0.4s]

[0:11] Snap logic gates together... [BEAT 0.3s]
       let wires hang like ropes... [BEAT 0.3s]
       then tidy them into clean buses automatically. [PAUSE 0.4s]

[0:18] Here's Conway's Game of Life built out of two thousand four hundred real logic gates —
       and a Bad Apple ROM. [BEAT 0.3s]
       Zoom straight through the chip, into the gates, down to live MOSFETs. [PAUSE 0.5s]

[0:27] Or map a schematic straight to a PCB... [BEAT 0.3s]
       and inspect it in 3D using real KiCad hardware models. [PAUSE 0.4s]

[0:34] Sketch a live neural net, run two thousand editors —
       and because the engine is headless... [BEAT 0.3s]
       tilt the whole canvas into 3D blood fluid. [PAUSE 0.8s]

[0:44] Five microseconds per ten-thousand-node edit. [BEAT 0.3s]
       Sixty-two microseconds for a million-node cut. [BEAT 0.4s]
       Zero heap allocations. Zero unsafe. [PAUSE 0.5s]

[0:52] Vein. [BEAT 0.4s]
       Open source. Written in Blood.
```

---

## 3. Production & Verification Checklist

- [ ] **Audio-First Lock:** Record 2–3 clean voiceover takes (`48 kHz / 24-bit WAV`), align exact cut timestamps to natural speech pauses.
- [ ] **Deterministic 60 fps Captures:** Capture `1920×1080` (or `2560×1440`) 60 fps clips from `apps/studio`, `examples/esp32-pcb`, `examples/city-builder`, and `examples/shaderball` with `devicePixelRatio = 2` and explicit PID cleanup traps.
- [ ] **HyperFrames Compositing:** Assemble scenes under `compositions/` following the strict HyperFrames contract (`window.__timelines`, muted `<video>`, separate `<audio>` tracks, bundled local fonts, 80% title-safe margins).
- [ ] **Honesty Audit Before Render:** Confirm every number on Shot 07 matches `benchmarks/results.json` verbatim, every demo frame matches actual code in the public repo, and export master `1920×1080`, 60 fps, H.264 High (`yuv420p`, `-movflags +faststart`, `-14 LUFS`).
