# `@vein/wasm` (`js/wasm`)

Strict TypeScript (`0 any`, zero runtime dependencies) zero-copy WebAssembly loader and typed-array linear memory bridge for `vein.wasm` compiled from Blood (`packages/abi`).

## API

```ts
import { readFileSync } from "node:fs";
import { VeinWasmEngine } from "@vein/wasm";

const engine = await VeinWasmEngine.fromBytes(readFileSync("./dist/vein.wasm"));
try {
  const lod = engine.runLodCut({ cx: 500_000, cy: 500_000, zoom: 0.008, maxPrimitives: 512 });
  const life = engine.stepLifeCircuit(4); // 2,433-gate Game of Life hardware circuit
  const pred = engine.predictDigit(engine.canonicalDigit(7)); // 5-layer DigitCnn
  const wgsl = engine.compileShaderWgsl({ density: 2.2, rippleFreq: 18.0 });
  const fluid = engine.stepFluid({ size: 32, dtS: 1 / 60, impulse: { x: 16, y: 16, radius: 4, strength: 2.5 } });
} finally {
  engine.dispose();
}
```

## Profiles

- `dist/vein.wasm` — Full 10-kernel bundle (30 `vein_*` exports: 1M LOD, 2,433-gate Life circuit, 5-layer CNN, WGSL shader compiler, viscous fluid, switch-level CMOS MOSFETs, Sugiyama layered layout, strict zero-collision router, Markov stationary + Monte Carlo, `.vn` DSL canonicalizer).
- `dist/vein-core.wasm` — Slim production browser bundle (9 `vein_*` exports: ABI handshake, 1M-node hierarchical LOD cut, layered layout, strict zero-collision router — zero demo/ML/DSL overhead).
- `sizes.json` — Machine-readable raw/gzip/brotli byte sizes and 1M WASM linear memory footprint emitted by `sh js/wasm/build-wasm.sh`.

## Verify

```sh
sh js/wasm/build-wasm.sh
node js/wasm/test.mjs
```
