#!/bin/sh
# Deterministic builder & Node smoke verifier for freestanding zero-import `vein-cpu6502.wasm`.
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$(CDPATH= cd -- "$SCRIPT_DIR/../.." && pwd)"
DIST_DIR="$SCRIPT_DIR/dist"
mkdir -p "$DIST_DIR"

export PATH="$HOME/.blood/bin:/opt/homebrew/opt/lld/bin:/opt/homebrew/bin:$PATH"
BLOOD_DB="${BLOOD_DB:-/tmp/vein-db-cpu6502}"
export BLOOD_DB

command -v blood >/dev/null 2>&1 || { echo "vein: blood compiler not found on PATH" >&2; exit 1; }
command -v wasm-ld >/dev/null 2>&1 || { echo "vein: wasm-ld (LLVM 23 lld) not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "vein: node not found on PATH" >&2; exit 1; }

WASM_FEATURES="--enable-simd --enable-bulk-memory --enable-nontrapping-float-to-int --enable-sign-ext --enable-mutable-globals --enable-multivalue --enable-reference-types"
WASM_OPT_FLAGS="-Oz --converge --low-memory-unused --strip-debug --strip-producers --dce --zero-filled-memory --merge-similar-functions"

trap 'rm -f "$DIST_DIR/vein-cpu6502.raw.wasm"' EXIT

cd "$REPO_ROOT"
blood load . >/dev/null
blood build vein_cpu6502 --target wasm32-unknown-unknown --emit cdylib --opt z -o "$DIST_DIR/vein-cpu6502.raw.wasm"

if command -v wasm-opt >/dev/null 2>&1; then
  # shellcheck disable=SC2086
  wasm-opt $WASM_OPT_FLAGS $WASM_FEATURES "$DIST_DIR/vein-cpu6502.raw.wasm" -o "$DIST_DIR/vein-cpu6502.wasm"
else
  cp "$DIST_DIR/vein-cpu6502.raw.wasm" "$DIST_DIR/vein-cpu6502.wasm"
fi

node --input-type=module -e '
import { readFileSync } from "node:fs";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

const buf = readFileSync("packages/cpu6502/dist/vein-cpu6502.wasm");
const gz = gzipSync(buf, { level: 9 });
const br = brotliCompressSync(buf, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } });
const mod = await WebAssembly.compile(buf);
const imports = WebAssembly.Module.imports(mod);
if (imports.length !== 0) {
  throw new Error(`vein-cpu6502.wasm must have 0 host imports, got ${imports.length}`);
}

const inst = await WebAssembly.instantiate(mod, {});
const ex = inst.exports;

// Verify bit-for-bit gate vs oracle parity across all 3 ROMs inside live WASM.
for (let p = 0; p < 3; p++) {
  const rc = ex.vein_cpu6502_verify_oracle(p, 300);
  if (rc !== 0) {
    throw new Error(`vein_cpu6502_verify_oracle(${p}, 300) failed with ${rc}`);
  }
}

const handle = ex.vein_cpu6502_create(0);
if (handle === 0n) throw new Error("vein_cpu6502_create(0) returned 0");
const gateCount = ex.vein_cpu6502_gate_count(handle) >>> 0;
const siteCount = ex.vein_cpu6502_site_count(handle) >>> 0;
if (gateCount < 1000) throw new Error(`expected gate_count >= 1000, got ${gateCount}`);
if (siteCount !== 64) throw new Error(`expected site_count == 64, got ${siteCount}`);

if (ex.vein_cpu6502_inject_63_preset(handle) !== 0) throw new Error("inject_63_preset failed");
if (ex.vein_cpu6502_step(handle, 64) !== 0) throw new Error("step(64) failed");

const summaryPtr = ex.blood_alloc(64, 8) >>> 0;
const lanesPtr = ex.blood_alloc(1024, 8) >>> 0;
const sitesPtr = ex.blood_alloc(1280, 8) >>> 0;
const romPtr = ex.blood_alloc(64, 8) >>> 0;

const nSum = ex.vein_cpu6502_read_summary(handle, summaryPtr, 64);
const nLanes = ex.vein_cpu6502_read_lanes(handle, lanesPtr, 1024);
const nSites = ex.vein_cpu6502_read_sites(handle, sitesPtr, 1280);
const nRom = ex.vein_cpu6502_read_rom(handle, romPtr, 64);
if (nSum !== 64 || nLanes !== 1024 || nSites !== 1280 || nRom !== 64) {
  throw new Error(`unexpected read sizes: sum=${nSum} lanes=${nLanes} sites=${nSites} rom=${nRom}`);
}

const sumDv = new DataView(ex.memory.buffer, summaryPtr, 64);
const cycle = sumDv.getBigUint64(0, true);
const detectedMask = sumDv.getBigUint64(8, true);
const silentMask = sumDv.getBigUint64(16, true);
const xMask = sumDv.getBigUint64(24, true);
const maxLevel = sumDv.getUint32(40, true);
const activeFaults = sumDv.getUint8(60);
const detectedCount = sumDv.getUint8(61);
const xCount = sumDv.getUint8(62);
if (cycle !== 64n || activeFaults !== 63 || detectedCount < 25 || xCount < 10) {
  throw new Error(`unexpected fault telemetry: cycle=${cycle} active=${activeFaults} det=${detectedCount} x=${xCount}`);
}

ex.blood_free(summaryPtr, 64);
ex.blood_free(lanesPtr, 1024);
ex.blood_free(sitesPtr, 1280);
ex.blood_free(romPtr, 64);
if (ex.vein_cpu6502_destroy(handle) !== 0) throw new Error("destroy failed");

const exportNames = WebAssembly.Module.exports(mod).map((e) => e.name);
console.log(JSON.stringify({
  file: "packages/cpu6502/dist/vein-cpu6502.wasm",
  raw_bytes: buf.length,
  gzip_bytes: gz.length,
  brotli_bytes: br.length,
  host_imports: imports.length,
  gate_count: gateCount,
  site_count: siteCount,
  max_level: maxLevel,
  oracle_300_cycles_all_3_roms: "PASS",
  cycle_64_detected: detectedCount,
  cycle_64_x_corrupted: xCount,
  detected_mask_hex: "0x" + detectedMask.toString(16),
  silent_mask_hex: "0x" + silentMask.toString(16),
  x_corrupted_mask_hex: "0x" + xMask.toString(16),
  exports: exportNames,
}, null, 2));
'
