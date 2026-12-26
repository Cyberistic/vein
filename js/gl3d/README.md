# `@vein/gl3d`

Zero-dependency, pure WebGL2 3D PBR, Studio Softbox IBL, instancing, VRML 2.0 `.wrl`, selective half-res ACES bloom, and Blood `vein-3d.wasm` micro-engine for Vein (~`10 KiB` Vite minified+gzipped, **0 runtime npm dependencies**, **0 external 3D engines**).

## Highlights

- **Studio OpenPBR Uber-Shader**: GGX microfacet specular, clearcoat, Beer-Lambert depth transmission/absorption, Fresnel glass rim edges, albedo & emissive `CanvasTexture` maps, exponential studio fog, and 4 analytical studio softboxes calibrated with `COL_BONE = (0.97, 0.951, 0.912)` at `0 KB` environment-map cost.
- **Built-In Selective Half-Res Bloom + ACES Filmic Tone-Mapping**: Half-resolution ping-pong RGBA16F/RGBA8 FBOs with separable 9-tap Gaussian blur and ACES composite out of the box.
- **Single-Draw-Call Instancing & Custom GLSL Escape Hatch**: `mesh.setInstances(matrices, colors, count)` plus `createCustomProgram`, `drawMeshWithProgram`, and `drawFullscreenQuad`.
- **Procedural Geometry + Native VRML 2.0 `.wrl` Parser**: `createBox`, `createBeveledBox`, `createSphere`, `createCylinder`, `createTorus`, `createPlane`, twist-free parallel-transport `createTube`, `createLines`, `mergeGeometries`, `transformGeometry`, and `parseWrlGeometry(wrlText, scale?)` grouping shapes by material for minimal draw calls.
- **Zero-Copy `Vein3dWasm` Bridge**: Direct TypeScript wrapper over Blood's freestanding `vein-3d.wasm` (`0` host imports) for pure-Blood `OrbitCamera3D` matrices, TRS, ray-plane/ray-AABB picking, 6 strict outward-CCW procedural mesh builders (`box`, `beveledSlab`, `sphere`, `cylinder`, `torus`, `tube`), and 9 calibrated OpenPBR material presets (`VEIN3D_PRESETS`).

## Quick Example

```ts
import {
  Gl3dEngine,
  OrbitCamera,
  VEIN3D_PRESETS,
  Vein3dWasm,
  createLines,
  createPlane,
  mat4ComposeTRS,
  mat4Identity,
} from "@vein/gl3d";

const canvas = document.querySelector("canvas")!;
const wasm3d = await Vein3dWasm.fromUrl("/vein-3d.wasm");
const eng = new Gl3dEngine(canvas, {
  bloom: { enabled: true, threshold: 0.9, strength: 0.45, radius: 1.2 },
});
const cam = new OrbitCamera({ yaw: 0.55, pitch: 0.4, dist: 7.5 });
const detach = cam.attach(canvas);

const floor = eng.createMesh(createPlane(18, 18));
const orb = eng.createMesh(wasm3d.meshSphere(0.7, 24, 32));
const frame = eng.createMesh(createLines([[[-1, 0, -1], [1, 0, -1]]]));
const ruby = wasm3d.materialPreset(VEIN3D_PRESETS.ARTERIAL_RUBY).material;

function render() {
  cam.update(1 / 60);
  eng.beginFrame(cam);
  eng.drawMesh(floor, mat4Identity(), { color: [0.05, 0.06, 0.08], roughness: 0.42 });
  eng.drawMesh(orb, mat4ComposeTRS([0, 0.7, 0]), ruby);
  eng.drawMesh(frame, mat4Identity(), { emissive: [0.35, 0.77, 0.87], emissiveIntensity: 1.8 });
  eng.endFrame();
}
render();

// Zero-leak cleanup
detach();
floor.dispose();
orb.dispose();
frame.dispose();
wasm3d.dispose();
eng.dispose();
```

## Build & Test

```sh
cd js/gl3d
nub run typecheck && nub run build && node test.mjs
```
