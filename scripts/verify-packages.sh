#!/bin/sh
# Build and verify all 5 publishable @vein/* TypeScript packages in topological order:
#   @vein/wasm -> @vein/core -> @vein/gl3d, @vein/react, @vein/sync
# Verifies dist/*.js + dist/*.d.ts, runs src test suites + compiled dist/index.js smoke imports,
# checks npm pack --dry-run, and enforces 0 Three.js references across js/.
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)"
cd "$REPO_ROOT"

if [ -x "$REPO_ROOT/apps/studio/node_modules/.bin/tsc" ]; then
  TSC="$REPO_ROOT/apps/studio/node_modules/.bin/tsc"
elif [ -x "$REPO_ROOT/js/gl3d/node_modules/.bin/tsc" ]; then
  TSC="$REPO_ROOT/js/gl3d/node_modules/.bin/tsc"
elif command -v tsc >/dev/null 2>&1; then
  TSC="$(command -v tsc)"
else
  echo "vein: tsc not found" >&2
  exit 1
fi

command -v node >/dev/null 2>&1 || { echo "vein: node not found" >&2; exit 1; }

PACKAGES="wasm core gl3d react sync"

echo "=== 1. Build @vein/{wasm,core,gl3d,react,sync} in topological order ==="
for pkg in $PACKAGES; do
  if [ ! -f "js/$pkg/tsconfig.build.json" ]; then
    echo "vein: missing js/$pkg/tsconfig.build.json" >&2
    exit 1
  fi
  echo "  building @vein/$pkg ..."
  "$TSC" -p "js/$pkg/tsconfig.build.json"
  "$TSC" -p "js/$pkg/tsconfig.json"
done

echo "=== 2. Verify dist/index.js, dist/index.d.ts, and intact WASM binaries ==="
for pkg in $PACKAGES; do
  [ -s "js/$pkg/dist/index.js" ] || { echo "vein: missing js/$pkg/dist/index.js" >&2; exit 1; }
  [ -s "js/$pkg/dist/index.d.ts" ] || { echo "vein: missing js/$pkg/dist/index.d.ts" >&2; exit 1; }
done
[ -s "js/wasm/dist/vein.wasm" ] || { echo "vein: missing js/wasm/dist/vein.wasm" >&2; exit 1; }
[ -s "js/wasm/dist/vein-core.wasm" ] || { echo "vein: missing js/wasm/dist/vein-core.wasm" >&2; exit 1; }
[ -s "js/wasm/dist/vein-3d.wasm" ] || { echo "vein: missing js/wasm/dist/vein-3d.wasm" >&2; exit 1; }

echo "=== 3. Run package test suites ==="
for pkg in $PACKAGES; do
  node "js/$pkg/test.mjs"
done

echo "=== 4. Verify compiled dist/index.js ESM imports directly in Node ==="
node --input-type=module -e '
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { VeinWasmEngine, EXPECTED_LAYOUT_HASH } from "./js/wasm/dist/index.js";
import { createVeinEngine } from "./js/core/dist/index.js";
import {
  Gl3dEngine,
  OrbitCamera,
  Vein3dWasm,
  VEIN3D_ABI_VERSION,
  VEIN3D_PRESETS,
  createBeveledBox,
  parseWrlGeometry,
} from "./js/gl3d/dist/index.js";
import { encodePresenceFrame, decodePresenceFrame } from "./js/sync/dist/index.js";
import { computeDomLeases, MAX_DOM_LEASES_HARD_CAP } from "./js/react/dist/renderer.js";

// @vein/wasm compiled dist smoke on slim vein-core.wasm
const coreBytes = readFileSync("./js/wasm/dist/vein-core.wasm");
const wasmEng = await VeinWasmEngine.fromBytes(coreBytes);
assert.equal(wasmEng.layoutHash(), EXPECTED_LAYOUT_HASH);
assert.equal(wasmEng.profile, "core");
const cut = wasmEng.runLodCut({ cx: 500_000, cy: 500_000, zoom: 0.008, maxPrimitives: 128 });
assert.equal(cut.clusterCount, 69_905);
assert.ok(cut.nodeCount > 0 && cut.nodeCount <= 128);
wasmEng.dispose();

// @vein/core compiled dist smoke resolving @vein/wasm cleanly
const coreEng = await createVeinEngine(coreBytes);
const frame = coreEng.stepFrame({ x: -3040, y: -3460, zoom: 0.008, width: 1280, height: 720 });
assert.equal(frame.drawList.isZeroCopyWasm, true);
assert.ok(frame.drawList.nodeCount > 0);
coreEng.dispose();

// @vein/gl3d compiled dist smoke (Gl3dEngine + Vein3dWasm over real vein-3d.wasm)
assert.equal(typeof Gl3dEngine, "function");
assert.equal(typeof parseWrlGeometry, "function");
const slab = createBeveledBox(2, 1, 0.25, 0.06, 2);
assert.ok(slab.indices.length > 0);
const cam = new OrbitCamera({ dist: 8 });
assert.ok(cam.projectToScreen([0, 0, 0], 1440, 900).visible);
const wasm3dBytes = readFileSync("./js/wasm/dist/vein-3d.wasm");
const wasm3d = await Vein3dWasm.fromBytes(wasm3dBytes);
assert.equal(wasm3d.abiVersion(), VEIN3D_ABI_VERSION);
const ruby = wasm3d.materialPreset(VEIN3D_PRESETS.ARTERIAL_RUBY);
assert.ok(Math.abs(ruby.colBone[0] - 0.97) < 1e-4);
const wBox = wasm3d.meshBox(1, 2, 3);
assert.equal(wBox.indices.length, 36);
wasm3d.dispose();

// @vein/sync compiled dist smoke
const frameBytes = encodePresenceFrame({
  replicaId: 7,
  seq: 42,
  x: 12.5,
  y: -8.25,
  vx: 1.0,
  vy: 0.5,
  selectedNode: 99,
  cellKey: 123,
  flags: 1,
});
assert.equal(frameBytes.byteLength, 32);
const decoded = decodePresenceFrame(frameBytes);
assert.equal(decoded.replicaId, 7);
assert.equal(decoded.seq, 42);

// @vein/react compiled dist smoke
assert.equal(MAX_DOM_LEASES_HARD_CAP, 32);
const leases = computeDomLeases(
  [{ id: "n1", position: { x: 100, y: 100 }, width: 120, height: 48, data: {} }],
  { x: 0, y: 0, zoom: 1, width: 1280, height: 720, dpr: 1 },
  new Set(),
  null,
  32,
);
assert.equal(leases.length, 1);

console.log("dist/ ESM smoke imports: ALL 5 PACKAGES PASS");
'

echo "=== 5. Verify npm pack --dry-run (or package.json files list) ==="
if command -v npm >/dev/null 2>&1; then
  for pkg in $PACKAGES; do
    echo "  npm pack --dry-run @vein/$pkg ..."
    (cd "js/$pkg" && npm pack --dry-run --loglevel=error >/dev/null)
  done
else
  echo "  npm not found; verifying declared files entries on disk"
  for pkg in $PACKAGES; do
    node -e '
      const fs = require("node:fs");
      const p = JSON.parse(fs.readFileSync(process.argv[1] + "/package.json", "utf8"));
      for (const f of p.files || []) {
        if (!fs.existsSync(process.argv[1] + "/" + f)) {
          throw new Error("missing declared file: " + process.argv[1] + "/" + f);
        }
      }
    ' "js/$pkg"
  done
fi

echo "=== 6. Zero-Three.js check across js/ ==="
if grep -rniE 'from\s+["'\'']three|import\s+["'\'']three|"three"\s*:|three\.js|threejs' js/ --exclude-dir=node_modules; then
  echo "vein: Three.js reference found in js/" >&2
  exit 1
fi
echo "ALL 5 @vein/* PACKAGES VERIFIED GREEN"
