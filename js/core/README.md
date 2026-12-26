# `@vein/core`

Zero-Effect, tree-shakeable headless TypeScript API over `@vein/wasm` (`vein.wasm`), exposing a single zero-copy `DrawListView` contract shared across Canvas2D, WebGL2, WebGPU, and React adapters.

## Quick Start

```ts
import { readFileSync } from "node:fs";
import { createVeinEngine, readNodeInstance } from "@vein/core";

const engine = await createVeinEngine(readFileSync("./vein.wasm"));
try {
  const frame = engine.stepFrame({ x: 0, y: 0, zoom: 0.008, width: 1920, height: 1080 });
  const first = readNodeInstance(frame.drawList, 0);
  const life = engine.stepLifeCircuit(4, { resetPattern: 0 });
  const pred = engine.predictCnn(engine.canonicalDigit(7));
  const wgsl = engine.compileWgsl({ density: 2.0, rippleFreq: 16.0 });
  const fluid = engine.stepFluid({ size: 32, dtS: 1 / 60, impulse: { x: 16, y: 16, radius: 4, strength: 2.0 } });
  console.log({ first, gates: life.gateCount, digit: pred.digit, wgslBytes: wgsl.length, energy: fluid.energy });
} finally {
  engine.dispose();
}
```

## Verify

```sh
node js/core/test.mjs
```
