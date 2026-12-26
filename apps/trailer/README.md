# Vein Launch Film (Anomaly Bloodshot)

The official 45.0-second (`1,350` frames @ `1920×1080`, `30 fps`) Vein launch film, authored and rendered 100% natively in **[Anomaly Bloodshot](https://github.com/anomalyco/bloodshot)** (MIT-licensed code-first 3D MetalRT path-tracing, 2D GPU motion, video compositing, and beat-synced audio studio written in Blood).

## Film Architecture (`vein_launch.blood`)

| Act | Time | Frames | Native Bloodshot Pipeline |
|---|---:|---:|---|
| **Act I — Vascular Graph** | `0.0 – 6.0 s` | `0 – 180` | **MetalRT Path-Traced 3D** (`Mesh3D.sweep` S-curve arteries & dendritic branches, `sdf_mesh` `SmoothUnion` oxblood somas, `SphereCloud3D` refractive ruby corpuscles, overhead fluorescent strip `area_light`, physical DOF `Camera3D.photograph`) + frosted glass lower-third `"Everything is a graph."` |
| **Act II-A — Prompt** | `6.0 – 8.2 s` | `180 – 246` | Native GPU **`Stage.ink_water`** crimson ripple field + glass prompt card `"Explain how the Blood compiler works."` |
| **Act II-B — Compiler Monoliths** | `8.2 – 13.0 s` | `246 – 390` | **MetalRT Path-Traced 3D** 5 smoked-glass monoliths (`Mesh3D.slab`), brushed-gold 90° bus pipes (`Mesh3D.sweep`), glowing cyan/gold/ruby drop-vias, wet obsidian mirror reflections (`wetness: 0.60`), and `"Wait… how did you make that?"` |
| **Act III — Live Vein Showcase** | `13.0 – 40.0 s` | `390 – 1200` | 7 frameless live-captured Vein app video plates composited natively on Metal (`VideoSource.open` → `Stage.video`) with dark-scrimmed `Stage.surface(.glass)` editorial lower-thirds & `CinemaGrade` bloom: Riemann Lean 4 (`175,557` modules), 3D Blood Fluid (`vein.wasm`), Infinite Recursive `portalZoom`, Gate-Level 6502 CPU (`2,998` gates), ESP32-S3 PCB Capacity-Mesh (`0` DRC), Live `vein-3d.wasm` Shaders, and Living City (`vein-3d.wasm` + `packages/city`) |
| **Act IV — End Card** | `40.0 – 45.0 s` | `1200 – 1350` | **MetalRT Path-Traced 3D** rotating ruby optical glass prism (`ior: 1.54`, `transmission: 0.94`) over wet obsidian floor + crimson-glow `VEIN` wordmark & verified 1M metrics |
| **Audio** | `0.0 – 45.0 s` | — | Native Bloodshot beat-grid cinema risers & harmonic ticks mastered at `-23.0 LUFS` / `-3.0 dBTP` (`track.master_clean(-23.0, -3.0)`) for clean voiceover headroom (or pass `--no-audio` for a silent voiceover master) |

## Reproducing the Render

1. Clone [anomalyco/bloodshot](https://github.com/anomalyco/bloodshot) into gitignored `references/bloodshot/` and run its toolchain setup (installs Bloodshot's isolated toolchain without touching Vein's workspace compiler):
   ```sh
   git clone --depth 1 https://github.com/anomalyco/bloodshot references/bloodshot
   cd references/bloodshot && ./scripts/bloodshot setup
   ```
2. Capture the 7 frameless live Vein demo plates into `/private/tmp/vein-bloodshot-plates/` (`p01_riemann.mp4` .. `p07_city.mp4`) from the built showcase (`sh scripts/build-showcase-site.sh`).
3. Copy `apps/trailer/vein_launch.blood` into `references/bloodshot/src/examples/flagship/vein_launch.blood`, verify zero CPU layout/motion/contrast/LUFS defects, and render:
   ```sh
   cd references/bloodshot
   ./scripts/bloodshot verify vein_launch
   BLOODSHOT_SPP=8 ./target/vein_launch -o /private/tmp/vein-bloodshot-out/vein-bloodshot-master.mp4
   # Optional silent voiceover master:
   BLOODSHOT_SPP=8 ./target/vein_launch --no-audio -o /private/tmp/vein-bloodshot-out/vein-bloodshot-silent-vo.mp4
   ```

## Sketch-to-PCB Hero Scene (`sketch_to_pcb.blood`)

A standalone 12.0-second (`360` frames @ `1920×1080`, `30 fps`) unbroken single-take MetalRT sequence authored 100% natively in Bloodshot with zero external textures or screen recordings:

- **01 · Sketch (`0.0 – 3.0 s`)**: Procedural warm millimeter engineering drafting paper (`1024×512` `Map3D`) with progressive hand-drawn graphite strokes (`VEIN-S3`, `USB-C`, `3V3 LDO`, `ESP32-S3`, `2.4G ANT`, `BOOT/RST`).
- **02 · Route (`3.0 – 5.4 s`)**: Luminous cyan-white compile scanline peels 44 undistorted paper strips to reveal matte-obsidian ENIG FR-4 silkscreen, razor-sharp 45°-mitered gold copper traces, USB `D+/D−` trombone length-matching (`0.000 mm` skew), 28 gold ENIG pads, and stitched vias.
- **03 · 3D PCB (`5.4 – 8.6 s`)**: Continuous MetalRT crane swoop from overhead into a 34° studio macro angle while the FR-4 substrate, 28 domino-cascading brushed-gold header pins, machined stainless USB-C shell, SOT-223 LDO, BOOT/RST brass tactile switches, 0603 ceramic SMDs, and brushed-aluminum `VEIN-S3` RF shield can physically extrude with mechanical springs.
- **04 · Live (`8.6 – 12.0 s`)**: Low macro hero orbit with glowing ruby/cyan status LEDs and live signal packets racing along the USB `D+/D−` and 3V3 traces over wet obsidian mirror floor reflections.

```sh
cd references/bloodshot
./scripts/bloodshot verify sketch_to_pcb
BLOODSHOT_SPP=8 ./target/sketch_to_pcb -o /private/tmp/vein-bloodshot-out/sketch-to-pcb-master.mp4
```

## Riemann Full-Graph Performance Showcase (`riemann_perf.blood`)

An 8.0-second (`240` true unique frames @ `1920×1080`, `30 fps`) native Bloodshot showcase opening fully zoomed out on ALL **175,557 real Lean 4 modules & 909,821 real import edges** live on WebGL2, executing a 40× monotonic hyperbolic dive straight into `Main.riemannHypothesis (d203)` with spine-invariant unfolding, and traversing theorem cards node-by-node with every incoming `import` wire glowing.

```sh
cd references/bloodshot
./scripts/bloodshot verify riemann_perf
./target/riemann_perf -o /private/tmp/vein-bloodshot-out/vein-riemann-bloodshot.mp4
```

## Standalone Demo Showcase Clips (`city_builder.blood`, `n8n_dragdrop.blood`, `nested_portals.blood`, `cpu_doom.blood`)

- **`city_builder.blood` (`9.2 s`, `276` frames)**: 3D smoked-obsidian living city (`vein-3d.wasm`) → live building node placement & auto-wiring → 2D Node Graph Blueprint morph → Street Explorer live solar blackout & recovery.
- **`n8n_dragdrop.blood` (`9.2 s`, `276` frames)**: Draggable n8n-style left Node Palette → live drag-and-drop onto dotted canvas → port-to-port Bezier wiring → live node drag with flexing braided & diamond satellite cables → Error/Success branch flip.
- **`nested_portals.blood` (`9.2 s`, `276` frames)**: 3-level nested glass-window subgraphs (Level 0 Pipeline → Level 1 `RAG Retrieval` → Level 2 `INT8 → HNSW → SIMD → Heap` inside `Vector Search`) with live `top_k` mutation rippling back to Level 0.
- **`cpu_doom.blood` (`10.8 s`, `324` frames)**: Pure-Blood `vein-cpu6502.wasm` (`29.6 KB` brotli, `0` host imports, `0` JS raycast) running **`320×200` textured E1M1 DOOM** (`STARTAN3` / `COMPTALL` / `SLADWALL` / blue carpet / nukage barrel / Imp + plasma fireball / pump shotgun / granite status bar + Doomguy portrait) **+** **`160×120` 1-bit Bad Apple!! shadow-art GPU CRT** with 4-level semantic zoom (Dual CRTs → VEIN-32 CPU/GPU Die → Real IEEE Logic Gates `XOR`/`AND`/`OR`/`NAND`/`NOT` → Real 4-Transistor Physical Enhancement-Mode CMOS MOSFETs `M0–M3`) where laser-cutting `M0 pMOS` (`Hi-Z`) glitches BOTH DOOM & Bad Apple!! live.
- **`shader_tools.blood` (`9.6 s`, `288` frames)**: Split-screen 9-node blood-themed procedural shader graph (`Capillary fBM`, `Oxblood Ramp`, `Hemoglobin Mix`, `Vein Bump`, `Blood SSS BSDF`, `Arterial Output`) + raymarched 3D living blood Shaderball (pulsing 68 BPM arterial shell, viscous `smin` blood droplets, translucent hemoglobin SSS heart core, glistening crimson ripple pool) with animated studio cursor dragging `Depth`, `Blood`, `Iron`, `Rough`, and `Scale`.
- **`color_grader.blood` (`9.6 s`, `288` frames)**: Real 35mm anamorphic Tokyo twilight cinema plate graded through a 15-node dual RGB + Key Matte DAG with live RGB Parade, Vectorscope, per-node thumbnails, and animated studio cursor dragging `Temp`, `Contrast`, `Saturation`, `Outside Exposure` (+ violet `Key Peek`), and the `Split Wipe`.
