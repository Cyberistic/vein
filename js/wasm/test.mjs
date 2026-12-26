import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import {
  CmosFaultKind,
  CmosGateKind,
  CmosLogicBit,
  EXPECTED_LAYOUT_HASH,
  NODE_INSTANCE_WORDS,
  RoutePortSide,
  VEIN_ABI_VERSION,
  VeinStatus,
  VeinWasmEngine,
} from "./src/index.ts";

const here = dirname(fileURLToPath(import.meta.url));
const wasmPath = join(here, "dist", "vein.wasm");
const coreWasmPath = join(here, "dist", "vein-core.wasm");
const wasmBytes = readFileSync(wasmPath);
const gzipBytes = gzipSync(wasmBytes, { level: 9 });
const coreWasmBytes = readFileSync(coreWasmPath);
const coreGzipBytes = gzipSync(coreWasmBytes, { level: 9 });

// 1. Module-level freestanding invariants: 0 host imports, all vein_* exports present.
const mod = await WebAssembly.compile(wasmBytes);
assert.equal(WebAssembly.Module.imports(mod).length, 0, "vein.wasm must have zero host imports");
const exportNames = WebAssembly.Module.exports(mod).map((e) => e.name);
assert.ok(exportNames.includes("memory"), "must export linear memory");
assert.ok(exportNames.includes("blood_alloc"), "must export blood_alloc");
assert.ok(exportNames.includes("blood_free"), "must export blood_free");

const engine = VeinWasmEngine.fromModule(mod);

try {
  // 2. ABI version & structural layout hash handshake.
  assert.equal(engine.abiVersion(), VEIN_ABI_VERSION);
  assert.equal(engine.layoutHash(), EXPECTED_LAYOUT_HASH);
  assert.equal(engine.statusText(VeinStatus.OK), "ok");
  assert.equal(engine.statusText(VeinStatus.E_CAPACITY), "capacity");

  // 3. Kernel 1: 1M-node hierarchical LOD cut into zero-copy linear memory views.
  const lod = engine.runLodCut({
    cx: 500_000,
    cy: 500_000,
    zoom: 0.008,
    vw: 1920,
    vh: 1080,
    expandPx: 48,
    fadeBandPx: 24,
    maxPrimitives: 512,
  });
  assert.equal(lod.status, VeinStatus.OK);
  assert.equal(lod.clusterCount, 69_905);
  assert.equal(lod.totalLogicalNodes, 1_048_576);
  assert.ok(lod.nodeCount > 0 && lod.nodeCount <= 512, `expected bounded nodeCount, got ${lod.nodeCount}`);
  assert.equal(lod.nodesF32.buffer, engine.memory.buffer, "nodesF32 must be zero-copy view of WASM memory");
  assert.equal(lod.nodesU32.buffer, engine.memory.buffer, "nodesU32 must be zero-copy view of WASM memory");
  assert.equal(lod.nodesF32.length, lod.nodeCount * NODE_INSTANCE_WORDS);

  for (let i = 0; i < lod.nodeCount; i++) {
    const base = i * NODE_INSTANCE_WORDS;
    const x = lod.nodesF32[base];
    const y = lod.nodesF32[base + 1];
    const w = lod.nodesF32[base + 2];
    const h = lod.nodesF32[base + 3];
    const alpha = lod.nodesF32[base + 11];
    assert.ok(Number.isFinite(x) && Number.isFinite(y), `non-finite position at node ${i}`);
    assert.ok(w > 0 && h > 0, `non-positive size at node ${i}`);
    assert.ok(alpha > 0 && alpha <= 1.0, `invalid lod_alpha=${alpha} at node ${i}`);
  }

  // 4. Kernel 2: 2,433-gate Conway's Game of Life hardware circuit.
  const bit = (r, c) => 1n << BigInt(r * 8 + c);
  const glider0 = bit(0, 1) | bit(1, 2) | bit(2, 0) | bit(2, 1) | bit(2, 2);
  const glider4 = bit(1, 2) | bit(2, 3) | bit(3, 1) | bit(3, 2) | bit(3, 3);

  const life0 = engine.resetLifeCircuit(0);
  assert.equal(life0.gateCount, 2433);
  assert.equal(life0.generation, 0n);
  assert.equal(life0.grid, glider0);

  const life4 = engine.stepLifeCircuit(4);
  assert.equal(life4.generation, 4n);
  assert.equal(life4.grid, glider4, "Glider must advance (+1,+1) in 4 hardware clock ticks");

  const blinker = bit(3, 2) | bit(3, 3) | bit(3, 4);
  engine.loadLifeBits(blinker);
  const blink2 = engine.stepLifeCircuit(2);
  assert.equal(blink2.grid, blinker, "Blinker must return to initial state after 2 ticks");

  // 5. Kernel 3: 5-layer Digit CNN predicts all 10 digits 0..9 with normalized softmax.
  for (let d = 0; d < 10; d++) {
    const pixels = engine.canonicalDigit(d);
    assert.equal(pixels.buffer, engine.memory.buffer, "canonicalDigit must view WASM memory");
    const pred = engine.predictDigit(pixels);
    assert.equal(pred.probs.buffer, engine.memory.buffer, "probs must be zero-copy view of WASM memory");
    assert.equal(pred.digit, d, `CNN misclassified digit ${d} as ${pred.digit}`);
    let sum = 0;
    for (let k = 0; k < 10; k++) {
      const p = pred.probs[k];
      assert.ok(Number.isFinite(p) && p >= 0 && p <= 1, `invalid probability ${p}`);
      sum += p;
    }
    assert.ok(Math.abs(sum - 1.0) < 1e-3, `softmax sum=${sum} not normalized`);
    assert.ok(pred.probs[d] > 0.5, `low confidence ${pred.probs[d]} for digit ${d}`);
  }

  // 6. Kernel 4: ShaderGraph WGSL compiler & CPU pixel evaluator.
  const wgsl = engine.compileShaderWgsl({ preset: 0, density: 2.2, rippleFreq: 18.0 });
  assert.ok(wgsl.includes("fn vein_eval_surface(uv: vec2<f32>, time: f32) -> vec3<f32>"));
  assert.ok(wgsl.includes("2.2000") && wgsl.includes("18.0000"));
  let braces = 0;
  let parens = 0;
  for (const ch of wgsl) {
    if (ch === "{") braces++;
    else if (ch === "}") braces--;
    else if (ch === "(") parens++;
    else if (ch === ")") parens--;
    assert.ok(braces >= 0 && parens >= 0, "unbalanced WGSL delimiters");
  }
  assert.equal(braces, 0);
  assert.equal(parens, 0);

  const [r, g, b] = engine.evalShaderPixel(0.5, 0.5, 1.0, { density: 2.2, rippleFreq: 18.0 });
  assert.ok(Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b));
  assert.ok(r > b, `blood shader red (${r}) should exceed blue (${b})`);

  // 7. Kernel 5: Viscous shallow-water BloodField with monotone Lyapunov energy decay.
  const f0 = engine.stepFluid({
    size: 32,
    dtS: 1 / 60,
    impulse: { x: 16, y: 16, radius: 4, strength: 2.5 },
  });
  assert.equal(f0.count, 1024);
  assert.equal(f0.heights.buffer, engine.memory.buffer, "fluid heights must be zero-copy view of WASM memory");
  assert.ok(Number.isFinite(f0.energy) && f0.energy > 0);

  let maxAbs = 0;
  for (let i = 0; i < f0.heights.length; i++) {
    const h = f0.heights[i];
    assert.ok(Number.isFinite(h), `non-finite fluid height at ${i}`);
    maxAbs = Math.max(maxAbs, Math.abs(h));
  }
  assert.ok(maxAbs > 0.01, `expected non-trivial wave amplitude, got ${maxAbs}`);

  let prevEnergy = f0.energy;
  for (let s = 0; s < 10; s++) {
    const fn = engine.stepFluid({ dtS: 1 / 60 });
    assert.ok(Number.isFinite(fn.energy));
    assert.ok(fn.energy <= prevEnergy + 1e-4, `energy increased: ${prevEnergy} -> ${fn.energy}`);
    prevEnergy = fn.energy;
  }
  assert.ok(prevEnergy < f0.energy, "viscous damping must strictly dissipate energy");

  // 8. Kernel 6 (v2): Real Switch-Level CMOS MOSFET gates + physical fault injection.
  assert.equal(engine.evalCmosGate(CmosGateKind.NOT, CmosLogicBit.ZERO, CmosLogicBit.ZERO), CmosLogicBit.ONE);
  assert.equal(engine.evalCmosGate(CmosGateKind.NOT, CmosLogicBit.ONE, CmosLogicBit.ZERO), CmosLogicBit.ZERO);
  assert.equal(engine.evalCmosGate(CmosGateKind.NAND2, CmosLogicBit.ZERO, CmosLogicBit.X), CmosLogicBit.ONE);
  assert.equal(engine.evalCmosGate(CmosGateKind.NOR2, CmosLogicBit.ONE, CmosLogicBit.X), CmosLogicBit.ZERO);
  assert.equal(engine.evalCmosGate(CmosGateKind.XOR2, CmosLogicBit.ONE, CmosLogicBit.ZERO), CmosLogicBit.ONE);
  assert.equal(engine.evalCmosGate(CmosGateKind.XOR2, CmosLogicBit.ONE, CmosLogicBit.ONE), CmosLogicBit.ZERO);
  assert.equal(
    engine.evalCmosGate(CmosGateKind.NOT, CmosLogicBit.ZERO, CmosLogicBit.ZERO, CmosFaultKind.SHORT_OUT_GND),
    CmosLogicBit.X,
    "SHORT_OUT_GND against active pull-up must produce physical contention X",
  );
  assert.equal(
    engine.evalCmosGate(CmosGateKind.NOT, CmosLogicBit.ONE, CmosLogicBit.ZERO, CmosFaultKind.SHORT_OUT_VDD),
    CmosLogicBit.X,
    "SHORT_OUT_VDD against active pull-down must produce physical contention X",
  );
  assert.equal(
    engine.evalCmosGate(CmosGateKind.NOT, CmosLogicBit.ZERO, CmosLogicBit.ZERO, CmosFaultKind.CUT_PMOS),
    CmosLogicBit.Z,
    "CUT_PMOS on NOT(0) must float to High-Z",
  );

  // 9. Kernel 7 (v2): Real Layered Layout with crossing reduction.
  const layout = engine.layoutLayered({
    widths: [100, 100, 100, 100],
    heights: [40, 40, 40, 40],
    src: [0, 1],
    dst: [3, 2],
    nodeGap: 24,
    layerGap: 48,
    sweeps: 8,
  });
  assert.equal(layout.crossings, 0, "layered layout must resolve crossings to 0");
  assert.equal(layout.xs.length, 4);
  assert.ok(layout.ys[3] > layout.ys[0] && layout.ys[2] > layout.ys[1]);

  // 10. Kernel 8 (v2): Real Strict Zero-Collision Manhattan Router.
  const obstacle = [80, 0, 120, 100];
  const blocked = engine.routeStrict({
    srcX: 100,
    srcY: 50,
    srcSide: RoutePortSide.EAST,
    dstX: 200,
    dstY: 50,
    dstSide: RoutePortSide.WEST,
    obstaclesXyxy: obstacle,
  });
  assert.equal(blocked.ok, false);
  if (!blocked.ok) {
    assert.equal(blocked.status, VeinStatus.E_ROUTE_BLOCKED_START);
  }
  const routed = engine.routeStrict({
    srcX: 0,
    srcY: 50,
    srcSide: RoutePortSide.EAST,
    dstX: 200,
    dstY: 50,
    dstSide: RoutePortSide.WEST,
    obstaclesXyxy: obstacle,
  });
  assert.equal(routed.ok, true);
  if (routed.ok) {
    assert.ok(routed.pointCount >= 4);
    assert.equal(routed.xs[0], 0);
    assert.equal(routed.ys[0], 50);
    assert.equal(routed.xs[routed.pointCount - 1], 200);
    assert.equal(routed.ys[routed.pointCount - 1], 50);
  }

  // 11. Kernel 9 (v2): Real Markov stationary distribution + Monte Carlo sampler.
  const markov = engine.stepMarkov({
    states: 2,
    matrix: [0.7, 0.3, 0.4, 0.6],
    startState: 0,
    steps: 20_000,
    seed: 42n,
  });
  assert.equal(markov.states, 2);
  assert.ok(Math.abs(markov.stationary[0] - 4 / 7) < 1e-6);
  assert.ok(Math.abs(markov.stationary[1] - 3 / 7) < 1e-6);
  assert.equal(markov.visits[0] + markov.visits[1], 20_000);
  assert.ok(Math.abs(markov.visits[0] / 20_000 - markov.stationary[0]) < 0.03);

  // 12. Kernel 10 (v2): Real `.vn` Graph DSL validator & canonicalizer.
  const canonVn = engine.canonicalizeDsl(
    "node b: sink @(200, 100)\nnode a: src @(10, 20) [shape=circle] { z=2, a=1 }\nwire a.out -> b.in [net=clk]\n",
  );
  assert.ok(canonVn.indexOf("node a:") >= 0 && canonVn.indexOf("node a:") < canonVn.indexOf("node b:"));
  assert.ok(canonVn.includes("wire a.out -> b.in [net=clk]"));
  assert.throws(() => engine.canonicalizeDsl("bogus_keyword foo"), /vein:/);

  // 13. Fail-closed validation checks.
  assert.throws(() => engine.canonicalDigit(10), /vein:/);
  assert.throws(() => engine.predictDigit(new Float32Array(63)), /vein:/);
  assert.throws(() => engine.stepFluid({ size: 100 }), /vein:/);
  assert.throws(() => engine.stepMarkov({ states: 2, matrix: [0.9, 0.9, 0.4, 0.6] }), /vein:/);

  // 14. Isolated fresh-engine regression tests for BUG-01 (realloc UAF) & BUG-02 (canonicalDigit detach).
  {
    const fresh = VeinWasmEngine.fromModule(mod);
    try {
      // BUG-02: call predictDigit(fresh.canonicalDigit(3)) on a brand-new engine BEFORE any runLodCut,
      // forcing vein_cnn_create to grow WebAssembly.Memory while `pixels` views the old ArrayBuffer.
      const memBefore = fresh.memory.buffer;
      const pixelsView = fresh.canonicalDigit(3);
      assert.equal(pixelsView.buffer, memBefore, "canonicalDigit must return WASM linear-memory view");
      const freshPred = fresh.predictDigit(pixelsView);
      assert.equal(freshPred.digit, 3, "fresh-engine predictDigit(canonicalDigit(3)) must succeed even across memory.grow");
      assert.ok(freshPred.probs[3] > 0.5);

      // BUG-01: invalid/huge reallocation attempt throws cleanly and leaves existing slots intact (no UAF).
      assert.throws(() => fresh.runLodCut({ maxPrimitives: -1 }), /vein:/);
      assert.throws(() => fresh.runLodCut({ maxPrimitives: 1.5 }), /vein:/);
      const recovered = fresh.runLodCut({ cx: 500_000, cy: 500_000, zoom: 0.008, maxPrimitives: 256 });
      assert.equal(recovered.status, VeinStatus.OK);
      assert.ok(recovered.nodeCount > 0 && recovered.nodeCount <= 256);
    } finally {
      fresh.dispose();
    }
  }

  // 15. Verify slim production browser profile (`dist/vein-core.wasm`) end-to-end.
  const coreMod = await WebAssembly.compile(coreWasmBytes);
  assert.equal(WebAssembly.Module.imports(coreMod).length, 0, "vein-core.wasm must have zero host imports");
  assert.equal(WebAssembly.Module.customSections(coreMod, "name").length, 0, "vein-core.wasm must strip name section");
  const coreExports = WebAssembly.Module.exports(coreMod).map((e) => e.name);
  const coreVeinExports = coreExports.filter((n) => n.startsWith("vein_"));
  assert.equal(coreVeinExports.length, 9, `expected 9 core vein_* exports, got ${coreVeinExports.length}`);

  const coreEngine = VeinWasmEngine.fromModule(coreMod);
  let coreLodMemBytes = 0;
  try {
    assert.equal(coreEngine.profile, "core");
    assert.equal(coreEngine.abiVersion(), VEIN_ABI_VERSION);
    assert.equal(coreEngine.layoutHash(), EXPECTED_LAYOUT_HASH);
    assert.equal(coreEngine.statusText(VeinStatus.OK), "ok");

    const coreLod = coreEngine.runLodCut({ cx: 500_000, cy: 500_000, zoom: 0.008, maxPrimitives: 512 });
    assert.equal(coreLod.status, VeinStatus.OK);
    assert.equal(coreLod.clusterCount, 69_905);
    assert.equal(coreLod.totalLogicalNodes, 1_048_576);
    assert.ok(coreLod.nodeCount > 0 && coreLod.nodeCount <= 512);
    assert.equal(coreLod.nodesF32.buffer, coreEngine.memory.buffer);
    coreLodMemBytes = coreEngine.memory.buffer.byteLength;

    const coreLayout = coreEngine.layoutLayered({
      widths: [100, 100, 100, 100],
      heights: [40, 40, 40, 40],
      src: [0, 1],
      dst: [3, 2],
    });
    assert.equal(coreLayout.crossings, 0);

    const coreRoute = coreEngine.routeStrict({
      srcX: 0,
      srcY: 50,
      srcSide: RoutePortSide.EAST,
      dstX: 200,
      dstY: 50,
      dstSide: RoutePortSide.WEST,
      obstaclesXyxy: obstacle,
    });
    assert.equal(coreRoute.ok, true);
    assert.throws(() => coreEngine.predictDigit(new Float32Array(64)), /vein:.*not exported/);
  } finally {
    coreEngine.dispose();
  }

  // 16. Verify compiled ESM dist/index.js works identically in Node.
  const distMod = await import("./dist/index.js");
  const distEngine = distMod.VeinWasmEngine.fromModule(coreMod);
  try {
    assert.equal(distEngine.abiVersion(), VEIN_ABI_VERSION);
    assert.equal(distEngine.layoutHash(), EXPECTED_LAYOUT_HASH);
    assert.equal(distEngine.profile, "core");
    const distCut = distEngine.runLodCut({ cx: 500_000, cy: 500_000, zoom: 0.008, maxPrimitives: 128 });
    assert.ok(distCut.nodeCount > 0 && distCut.nodeCount <= 128);
  } finally {
    distEngine.dispose();
  }

  console.log(
    JSON.stringify(
      {
        status: "PASS",
        wasmRawBytes: wasmBytes.length,
        wasmGzipBytes: gzipBytes.length,
        coreWasmRawBytes: coreWasmBytes.length,
        coreWasmGzipBytes: coreGzipBytes.length,
        hostImports: WebAssembly.Module.imports(mod).length,
        exportedSymbols: exportNames.filter((n) => n.startsWith("vein_")).length,
        coreExportedSymbols: coreVeinExports.length,
        abiVersion: `0x${engine.abiVersion().toString(16)}`,
        layoutHash: `0x${engine.layoutHash().toString(16)}`,
        lod1mWasmMemoryBytes: coreLodMemBytes,
        lod1m: {
          clusters: lod.clusterCount,
          logicalNodes: lod.totalLogicalNodes,
          cutNodes: lod.nodeCount,
        },
        life: {
          gates: life4.gateCount,
          glider4TicksHex: `0x${life4.grid.toString(16)}`,
        },
        cnnDigitsCorrect: "10/10",
        shaderWgslBytes: wgsl.length,
        fluidEnergyDecay: {
          initial: Number(f0.energy.toFixed(4)),
          after10Steps: Number(prevEnergy.toFixed(4)),
        },
        cmosFaults: { shortGnd: "X", shortVdd: "X", cutPmos: "Z" },
        layeredLayoutCrossings: layout.crossings,
        strictRouteVertices: routed.ok ? routed.pointCount : 0,
        markovStationary0: Number(markov.stationary[0].toFixed(6)),
        dslCanonicalBytes: canonVn.length,
      },
      null,
      2,
    ),
  );
} finally {
  engine.dispose();
}
