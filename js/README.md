# Vein JavaScript / TypeScript SDK (`js/`)

Zero-Effect, zero-external-3D-runtime, strict-TypeScript (`0 any`), publishable ESM packages wrapping Vein's freestanding Blood WebAssembly kernels (`0` host imports).

## Packages (5 Publishable ESM Packages)

| Package | Path | Runtime Deps | Purpose |
|---|---|---|---|
| **`@vein/wasm`** | `js/wasm/` | none | Zero-copy linear-memory loader + typed arena shipping `dist/vein-core.wasm` (**44.8 KiB br / 55.9 KiB gz**, 9 core exports), `dist/vein-3d.wasm` (**19.93 KiB gz**, pure-Blood 3D camera/rays/meshes/OpenPBR), and `dist/vein.wasm` (`30` exports, `10` real Blood kernels). |
| **`@vein/core`** | `js/core/` | `@vein/wasm` | Tree-shakeable headless API (`createVeinEngine`, `stepFrame`, `runLodCut`, `predictCnn`, `stepLifeCircuit`, `compileWgsl`, `stepFluid`) + unified zero-copy `DrawListView` contract. |
| **`@vein/gl3d`** | `js/gl3d/` | none | Zero-dependency raw WebGL2 3D PBR + 4-Softbox `COL_BONE` IBL + instancing + selective half-res ACES bloom + VRML 2.0 `.wrl` parser + `Vein3dWasm` bridge (~`10 KiB` Vite gz). See [`js/gl3d/README.md`](gl3d/README.md). |
| **`@vein/react`** | `js/react/` | `@vein/core` (peer: `react >= 18`) | 10-line `<VeinFlow />` adapter with **declarative infinite `portalZoom`** (`data.subgraph`), 5 decoupled wire drivers (`bezier`, `round-taxi`, `physics-rope`, `organic-vine`, `art-draw`), Manim `Blackboard`/`Paper` themes, Transition Engine, WebGL2 10-SDF + SVG fallback, and hard-capped `<= 32` DOM leases. |
| **`@vein/sync`** | `js/sync/` | none | Viewport-scoped realtime multiplayer SDK (32-byte binary presence frames, `VGP2` framing, `BroadcastChannelTransport`, `WebSocketTransport`, 1,000-replica `DeterministicChaosHub`). |

## Quick Copy-Paste Examples

### 1. `<VeinFlow />` with Declarative Infinite Subgraph Portal Zoom (`@vein/react`)

```tsx
import { VeinFlow, VeinProvider, type VeinNode, type VeinEdge } from "@vein/react";

const nodes: VeinNode[] = [
  { id: "src", position: { x: 40, y: 140 }, data: { label: "Source IR" } },
  {
    id: "kernel",
    position: { x: 300, y: 80 },
    width: 380,
    height: 220,
    data: {
      label: "Signal Kernel",
      subgraph: {
        title: "Signal Kernel",
        liveValue: "y = 0.84 · PASS",
        nodes: [
          { id: "g1", position: { x: 0, y: 20 }, data: { label: "Gain 1.4×" } },
          { id: "g2", position: { x: 220, y: 20 }, data: { label: "Gate τ=0.65" } },
        ],
        edges: [{ id: "ge1", source: "g1", target: "g2", animated: true }],
      },
    },
  },
];
const edges: VeinEdge[] = [{ id: "e1", source: "src", target: "kernel", animated: true }];

export const App = () => (
  <VeinProvider>
    <VeinFlow
      nodes={nodes}
      edges={edges}
      theme="manim"
      background="dots"
      defaultConnectionDriver="round-taxi"
      portalZoomThreshold={1.35}
    />
  </VeinProvider>
);
```

### 2. Zero-Dependency Raw WebGL2 3D Scene + Blood `vein-3d.wasm` (`@vein/gl3d`)

```ts
import {
  Gl3dEngine,
  OrbitCamera,
  VEIN3D_PRESETS,
  Vein3dWasm,
  mat4ComposeTRS,
} from "@vein/gl3d";

const wasm3d = await Vein3dWasm.fromUrl("/vein-3d.wasm");
const eng = new Gl3dEngine(canvas, { bloom: { enabled: true, threshold: 0.9, strength: 0.48 } });
const cam = new OrbitCamera({ yaw: 0.6, pitch: 0.42, dist: 8 });
const slabMesh = eng.createMesh(wasm3d.meshBeveledSlab(2.2, 2.8, 0.24, 0.08));
const glass = wasm3d.materialPreset(VEIN3D_PRESETS.SMOKED_GLASS).material;

eng.beginFrame(cam);
eng.drawMesh(slabMesh, mat4ComposeTRS([0, 1.4, 0]), glass);
eng.endFrame();
```

## Guarantees

- **Zero Effect & Zero External 3D Runtime**: All 5 packages ship with zero Effect imports and zero third-party 3D engine dependencies.
- **Zero Blood toolchain required for JS consumers**: Prebuilt freestanding `.wasm` artifacts (`0` host imports) ship inside `@vein/wasm/dist/`.
- **Strict TypeScript ESM**: Every package emits `dist/*.js`, `dist/*.d.ts`, and sourcemaps with `"sideEffects": false`.

## Build & Verify All 5 Packages

```sh
sh scripts/verify-packages.sh
```
