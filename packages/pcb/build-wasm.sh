#!/bin/sh
# Build freestanding zero-import `packages/pcb/dist/vein-pcb.wasm` and verify in Node.
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$(CDPATH= cd -- "$SCRIPT_DIR/../.." && pwd)"
DIST_DIR="$SCRIPT_DIR/dist"
mkdir -p "$DIST_DIR"

export PATH="$HOME/.blood/bin:/opt/homebrew/opt/lld/bin:/opt/homebrew/bin:$PATH"
BLOOD_DB="${BLOOD_DB:-/tmp/vein-db-pcb}"
export BLOOD_DB

command -v blood >/dev/null 2>&1 || { echo "vein-pcb: blood compiler not found" >&2; exit 1; }
command -v wasm-ld >/dev/null 2>&1 || { echo "vein-pcb: wasm-ld not found" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "vein-pcb: node not found" >&2; exit 1; }

WASM_FEATURES="--enable-simd --enable-bulk-memory --enable-nontrapping-float-to-int --enable-sign-ext --enable-mutable-globals --enable-multivalue --enable-reference-types"
WASM_OPT_FLAGS="-Oz --converge --low-memory-unused --strip-debug --strip-producers --dce --zero-filled-memory --merge-similar-functions"

trap 'rm -f "$DIST_DIR/vein-pcb.raw.wasm"' EXIT

cd "$REPO_ROOT"
if [ ! -e "$BLOOD_DB" ]; then
  blood load . >/dev/null 2>&1 || true
fi
blood check packages/pcb/ >/dev/null
blood build vein_pcb --target wasm32-unknown-unknown --emit cdylib --opt z -o "$DIST_DIR/vein-pcb.raw.wasm"

if command -v wasm-opt >/dev/null 2>&1; then
  # shellcheck disable=SC2086
  wasm-opt $WASM_OPT_FLAGS $WASM_FEATURES "$DIST_DIR/vein-pcb.raw.wasm" -o "$DIST_DIR/vein-pcb.wasm"
else
  cp "$DIST_DIR/vein-pcb.raw.wasm" "$DIST_DIR/vein-pcb.wasm"
fi

node --input-type=module -e '
import { readFileSync } from "node:fs";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

const path = "packages/pcb/dist/vein-pcb.wasm";
const buf = readFileSync(path);
const gz = gzipSync(buf, { level: 9 });
const br = brotliCompressSync(buf, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } });
const mod = await WebAssembly.compile(buf);
const imports = WebAssembly.Module.imports(mod);
const exports = WebAssembly.Module.exports(mod).map((e) => e.name);
const nameSections = WebAssembly.Module.customSections(mod, "name").length;

if (imports.length !== 0) {
  throw new Error(`Expected 0 host imports, got ${imports.length}: ${JSON.stringify(imports)}`);
}

const inst = await WebAssembly.instantiate(mod, {});
const ex = inst.exports;
if (typeof ex.__wasm_call_ctors === "function") ex.__wasm_call_ctors();
if (ex.vein_pcb_abi_version() !== 0x00010000) {
  throw new Error(`Unexpected ABI version: ${ex.vein_pcb_abi_version()}`);
}

const allocF32 = (count) => ex.blood_alloc(count * 4, 4);
const sumPtr = allocF32(20);
const meshPtr = allocF32(1024 * 8);
const tracePtr = allocF32(2048 * 7);
const viaPtr = allocF32(256 * 5);

const readSum = (h) => {
  const n = ex.vein_pcb_read_summary(h, sumPtr, 20);
  if (n !== 20) throw new Error(`read_summary returned ${n}`);
  const s = new Float32Array(ex.memory.buffer, sumPtr, 20);
  return {
    boardW: s[0], boardH: s[1], comps: s[2], nets: s[3],
    traces: s[4], vias: s[5], meshCells: s[6], meshEdges: s[7],
    copperMm: Number(s[8].toFixed(3)), copperBeforeMm: Number(s[9].toFixed(3)),
    viasBefore: s[10], bends90: s[11], bends90Before: s[12],
    drc: s[13], usbSkewBeforeMm: Number(s[14].toFixed(4)),
    usbSkewAfterMm: Number(s[15].toFixed(4)), meanders: s[16],
    iters: s[17], segs: s[18],
  };
};

// 1. Live ESP32-S3 USB-C DevKit pipeline: autoroute -> optimize -> USB match
const hEsp = ex.vein_pcb_create_esp32();
if (hEsp === 0n) throw new Error("vein_pcb_create_esp32 failed");
if (ex.vein_pcb_autoroute(hEsp, 4) !== 0) throw new Error("autoroute failed");
const afterRoute = readSum(hEsp);
if (afterRoute.drc !== 0) throw new Error(`ESP32 autoroute DRC != 0: ${afterRoute.drc}`);
if (afterRoute.meshCells < 16) throw new Error(`Expected adaptive mesh cells, got ${afterRoute.meshCells}`);

if (ex.vein_pcb_optimize(hEsp) !== 0) throw new Error("optimize failed");
const afterOpt = readSum(hEsp);
if (afterOpt.drc !== 0) throw new Error(`ESP32 optimize DRC != 0: ${afterOpt.drc}`);
if (afterOpt.copperMm > afterRoute.copperMm + 1e-3) {
  throw new Error(`Optimize increased copper: ${afterRoute.copperMm} -> ${afterOpt.copperMm}`);
}
if (afterOpt.bends90 > afterRoute.bends90) {
  throw new Error(`Optimize increased 90-deg bends: ${afterRoute.bends90} -> ${afterOpt.bends90}`);
}

if (ex.vein_pcb_match_usb(hEsp) !== 0) throw new Error("match_usb failed");
const afterUsb = readSum(hEsp);
if (afterUsb.drc !== 0) throw new Error(`ESP32 match_usb DRC != 0: ${afterUsb.drc}`);
if (afterUsb.usbSkewAfterMm >= 0.1) {
  throw new Error(`ESP32 USB skew >= 0.1mm: ${afterUsb.usbSkewAfterMm}`);
}

const meshN = ex.vein_pcb_read_mesh(hEsp, meshPtr, 1024 * 8);
const segN = ex.vein_pcb_read_traces(hEsp, tracePtr, 2048 * 7);
const viaN = ex.vein_pcb_read_vias(hEsp, viaPtr, 256 * 5);
if (meshN !== afterUsb.meshCells || segN !== afterUsb.segs || viaN !== afterUsb.vias) {
  throw new Error(`Buffer readout mismatch: mesh=${meshN}, segs=${segN}, vias=${viaN}`);
}
if (ex.vein_pcb_destroy(hEsp) !== 0) throw new Error("destroy esp32 failed");

// 2. Live Vein Life DevBoard pipeline
const hLife = ex.vein_pcb_create_life();
if (hLife === 0n) throw new Error("vein_pcb_create_life failed");
if (ex.vein_pcb_autoroute(hLife, 4) !== 0) throw new Error("life autoroute failed");
if (ex.vein_pcb_optimize(hLife) !== 0) throw new Error("life optimize failed");
const lifeSum = readSum(hLife);
if (lifeSum.drc !== 0) throw new Error(`Life DevBoard DRC != 0: ${lifeSum.drc}`);
if (ex.vein_pcb_destroy(hLife) !== 0) throw new Error("destroy life failed");

// 3. Dynamic custom schematic -> PCB pipeline (create_custom -> add_component -> add_net -> connect_pin -> autoroute -> move)
const hCustom = ex.vein_pcb_create_custom(54.0, 28.0);
if (hCustom === 0n) throw new Error("vein_pcb_create_custom failed");
const cUsb = ex.vein_pcb_add_component(hCustom, 7, 8.0, 14.0, 0.0);
const cLdo = ex.vein_pcb_add_component(hCustom, 11, 22.0, 10.0, 0.0);
const cRes = ex.vein_pcb_add_component(hCustom, 3, 34.0, 10.0, 0.0);
const cLed = ex.vein_pcb_add_component(hCustom, 5, 44.0, 14.0, 0.0);
const n0 = ex.vein_pcb_add_net(hCustom, 0);
const n1 = ex.vein_pcb_add_net(hCustom, 0);
const n2 = ex.vein_pcb_add_net(hCustom, 0);
const n3 = ex.vein_pcb_add_net(hCustom, 0);
ex.vein_pcb_connect_pin(hCustom, n0, cUsb, 1);
ex.vein_pcb_connect_pin(hCustom, n0, cLdo, 3);
ex.vein_pcb_connect_pin(hCustom, n1, cLdo, 2);
ex.vein_pcb_connect_pin(hCustom, n1, cRes, 1);
ex.vein_pcb_connect_pin(hCustom, n2, cRes, 2);
ex.vein_pcb_connect_pin(hCustom, n2, cLed, 1);
ex.vein_pcb_connect_pin(hCustom, n3, cUsb, 2);
ex.vein_pcb_connect_pin(hCustom, n3, cLdo, 1);
ex.vein_pcb_connect_pin(hCustom, n3, cLed, 2);
if (ex.vein_pcb_autoroute(hCustom, 4) !== 0) throw new Error("custom autoroute failed");
if (ex.vein_pcb_optimize(hCustom) !== 0) throw new Error("custom optimize failed");
const customSum = readSum(hCustom);
if (customSum.drc !== 0 || customSum.traces < 4) {
  throw new Error(`Custom board failed DRC/traces: ${JSON.stringify(customSum)}`);
}
if (ex.vein_pcb_move_component(hCustom, cLed, 42.0, 20.0, 90.0) !== 0) throw new Error("move failed");
if (ex.vein_pcb_autoroute(hCustom, 4) !== 0) throw new Error("custom re-autoroute failed");
if (ex.vein_pcb_destroy(hCustom) !== 0) throw new Error("destroy custom failed");

ex.blood_free(sumPtr, 20 * 4);
ex.blood_free(meshPtr, 1024 * 8 * 4);
ex.blood_free(tracePtr, 2048 * 7 * 4);
ex.blood_free(viaPtr, 256 * 5 * 4);

console.log(JSON.stringify({
  file: path,
  raw_bytes: buf.length,
  gzip_bytes: gz.length,
  brotli_bytes: br.length,
  host_imports: imports.length,
  custom_name_sections: nameSections,
  pcb_exports: exports.filter((n) => n.startsWith("vein_pcb_")),
  esp32_after_autoroute: afterRoute,
  esp32_after_optimize: afterOpt,
  esp32_after_usb_match: afterUsb,
  life_after_optimize: lifeSum,
}, null, 2));
'
