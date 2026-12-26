import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  EXPECTED_LAYOUT_HASH,
  NODE_FLAG_HOVERED,
  NODE_FLAG_SELECTED,
  VEIN_ABI_VERSION,
  VeinError,
  createVeinEngine,
  packNodesToDrawList,
  readNodeInstance,
} from "./src/index.ts";

const here = dirname(fileURLToPath(import.meta.url));
const wasmBytes = readFileSync(join(here, "..", "wasm", "dist", "vein.wasm"));

const engine = await createVeinEngine(wasmBytes);

try {
  // 1. Handshake & metadata.
  assert.equal(engine.abiVersion, VEIN_ABI_VERSION);
  assert.equal(engine.layoutHash, EXPECTED_LAYOUT_HASH);
  assert.equal(engine.disposed, false);

  // 2. stepFrame -> zero-copy DrawListView straight from Blood WASM linear memory.
  const frame = engine.stepFrame(
    { x: -3040, y: -3460, zoom: 0.008, width: 1920, height: 1080, dpr: 2 },
    { expandPx: 48, fadeBandPx: 24, maxPrimitives: 512 },
  );
  assert.equal(frame.drawList.isZeroCopyWasm, true);
  assert.equal(frame.drawList.nodesF32.buffer, engine.memory.buffer);
  assert.equal(frame.drawList.nodesU32.buffer, engine.memory.buffer);
  assert.ok(frame.drawList.nodeCount > 0 && frame.drawList.nodeCount <= 512);
  assert.equal(frame.stats.totalLogicalNodes, 1_048_576);
  assert.equal(frame.stats.clusterCount, 69_905);
  assert.ok(frame.stats.wasmMemoryBytes > 0);

  const inst0 = readNodeInstance(frame.drawList, 0);
  assert.ok(Number.isFinite(inst0.x) && Number.isFinite(inst0.y));
  assert.ok(inst0.w > 0 && inst0.h > 0);

  // 3. runLodCut direct entrypoint.
  const lod = engine.runLodCut({ cx: 500_000, cy: 500_000, zoom: 0.008, maxPrimitives: 256 });
  assert.equal(lod.drawList.isZeroCopyWasm, true);
  assert.ok(lod.nodeCount > 0 && lod.nodeCount <= 256);

  // 4. stepLifeCircuit (2,433-gate Glider moves (+1, +1) in 4 ticks).
  const bit = (r, c) => 1n << BigInt(r * 8 + c);
  const glider4 = bit(1, 2) | bit(2, 3) | bit(3, 1) | bit(3, 2) | bit(3, 3);
  const life = engine.stepLifeCircuit(4, { resetPattern: 0 });
  assert.equal(life.gateCount, 2433);
  assert.equal(life.generation, 4n);
  assert.equal(life.grid, glider4);

  // 5. predictCnn across all 10 canonical digits 0..9.
  for (let d = 0; d < 10; d++) {
    const pred = engine.predictCnn(engine.canonicalDigit(d));
    assert.equal(pred.digit, d);
    assert.equal(pred.probs.buffer, engine.memory.buffer);
  }

  // 6. compileWgsl + evalShaderPixel.
  const wgsl = engine.compileWgsl({ density: 2.1, rippleFreq: 16.0 });
  assert.ok(wgsl.includes("fn vein_eval_surface"));
  const [r, g, b] = engine.evalShaderPixel(0.5, 0.5, 0.5, { density: 2.1, rippleFreq: 16.0 });
  assert.ok(Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b) && r > b);

  // 7. stepFluid (finite heightfield + monotone energy decay).
  const f0 = engine.stepFluid({
    size: 32,
    dtS: 1 / 60,
    impulse: { x: 16, y: 16, radius: 4, strength: 2.0 },
  });
  assert.equal(f0.count, 1024);
  assert.equal(f0.heights.buffer, engine.memory.buffer);
  assert.ok(Number.isFinite(f0.energy) && f0.energy > 0);
  const f1 = engine.stepFluid({ dtS: 1 / 60 });
  assert.ok(f1.energy <= f0.energy + 1e-4);

  // 8. packNodesToDrawList shares the identical 13-word NodeInstance contract.
  const packed = packNodesToDrawList(
    [
      { id: "a", position: { x: 100, y: 200 }, width: 200, height: 80, data: { label: "Source" } },
      { id: "b", position: { x: 420, y: 200 }, data: { label: "Sink" } },
    ],
    { x: 10, y: 20, zoom: 1.5, width: 1280, height: 720 },
    { selectedIds: new Set(["a"]), hoveredId: "b", mode: "3d" },
  );
  assert.equal(packed.nodeCount, 2);
  const p0 = readNodeInstance(packed, 0);
  const p1 = readNodeInstance(packed, 1);
  assert.equal(p0.x, 160);
  assert.equal(p0.y, 320);
  assert.equal(p0.flags & NODE_FLAG_SELECTED, NODE_FLAG_SELECTED);
  assert.ok(p0.zElevation > 0);
  assert.equal(p1.flags & NODE_FLAG_HOVERED, NODE_FLAG_HOVERED);

  // 9. Fail-closed `vein:` errors on invalid arguments.
  assert.throws(() => engine.stepFrame({ x: 0, y: 0, zoom: 0, width: 800, height: 600 }), VeinError);
  assert.throws(() => engine.canonicalDigit(12), /vein:/);
  assert.throws(() => engine.predictCnn(new Float32Array(12)), /vein:/);
  assert.throws(() => readNodeInstance(packed, 99), /vein:/);

  const stats = engine.getStats();
  assert.equal(stats.totalLogicalNodes, 1_048_576);
} finally {
  engine.dispose();
}

// 10. Post-dispose calls throw VeinError with `vein:` prefix; double dispose is safe.
assert.equal(engine.disposed, true);
engine.dispose();
assert.throws(() => engine.getStats(), (err) => err instanceof VeinError && err.code === "ENGINE_DISPOSED");

// 11. Compiled ESM dist/index.js resolves @vein/wasm and executes real Blood WASM cleanly in Node.
const distCore = await import("./dist/index.js");
const distEng = await distCore.createVeinEngine(wasmBytes);
try {
  assert.equal(distEng.abiVersion, VEIN_ABI_VERSION);
  assert.equal(distEng.layoutHash, EXPECTED_LAYOUT_HASH);
  const f = distEng.stepFrame({ x: -3040, y: -3460, zoom: 0.008, width: 1280, height: 720 });
  assert.equal(f.drawList.isZeroCopyWasm, true);
  assert.ok(f.drawList.nodeCount > 0);
} finally {
  distEng.dispose();
}

console.log(
  JSON.stringify(
    {
      package: "@vein/core",
      status: "PASS",
      abiVersion: `0x${VEIN_ABI_VERSION.toString(16)}`,
      layoutHash: `0x${EXPECTED_LAYOUT_HASH.toString(16)}`,
      zeroCopyWasmDrawList: true,
      kernelsVerified: ["stepFrame/lod1m", "lifeCircuit/2433", "cnn/10-of-10", "wgsl", "fluid"],
    },
    null,
    2,
  ),
);
