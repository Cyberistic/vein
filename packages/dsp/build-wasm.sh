#!/bin/sh
# Build freestanding zero-import `packages/dsp/dist/vein-dsp.wasm` and verify in Node.
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$(CDPATH= cd -- "$SCRIPT_DIR/../.." && pwd)"
DIST_DIR="$SCRIPT_DIR/dist"
mkdir -p "$DIST_DIR"

export PATH="$HOME/.blood/bin:/opt/homebrew/opt/lld/bin:/opt/homebrew/bin:$PATH"
BLOOD_DB="${BLOOD_DB:-/tmp/vein-db-dsp-wasm}"
export BLOOD_DB

command -v blood >/dev/null 2>&1 || { echo "vein-dsp: blood compiler not found" >&2; exit 1; }
command -v wasm-ld >/dev/null 2>&1 || { echo "vein-dsp: wasm-ld not found" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "vein-dsp: node not found" >&2; exit 1; }

WASM_FEATURES="--enable-simd --enable-bulk-memory --enable-nontrapping-float-to-int --enable-sign-ext --enable-mutable-globals --enable-multivalue --enable-reference-types"
WASM_OPT_FLAGS="-Oz --converge --low-memory-unused --strip-debug --strip-producers --dce --zero-filled-memory --merge-similar-functions"

trap 'rm -f "$DIST_DIR/vein-dsp.raw.wasm"' EXIT

cd "$REPO_ROOT"
blood load . >/dev/null
blood build vein_dsp --target wasm32-unknown-unknown --emit cdylib --opt z -o "$DIST_DIR/vein-dsp.raw.wasm"

if command -v wasm-opt >/dev/null 2>&1; then
  # shellcheck disable=SC2086
  wasm-opt $WASM_OPT_FLAGS $WASM_FEATURES "$DIST_DIR/vein-dsp.raw.wasm" -o "$DIST_DIR/vein-dsp.wasm"
else
  cp "$DIST_DIR/vein-dsp.raw.wasm" "$DIST_DIR/vein-dsp.wasm"
fi

node --input-type=module -e '
import { readFileSync } from "node:fs";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

const path = "packages/dsp/dist/vein-dsp.wasm";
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
if (ex.vein_dsp_abi_version() !== 0x00010000) {
  throw new Error(`Unexpected ABI version: ${ex.vein_dsp_abi_version()}`);
}

const frames = 128;
const bytes = frames * 4;
const lPtr = ex.blood_alloc(bytes, 4);
const rPtr = ex.blood_alloc(bytes, 4);
if (!lPtr || !rPtr) throw new Error("blood_alloc failed");

const presetRms = [];
for (const presetId of [0, 1, 2]) {
  const h = ex.vein_dsp_create(presetId);
  if (h === 0n) throw new Error(`vein_dsp_create(${presetId}) returned 0`);
  if (ex.vein_dsp_set_param(h, 8, 1200.0) !== 0) throw new Error("set_param failed");
  if (ex.vein_dsp_clear_cables(h) !== 0) throw new Error("clear_cables failed");
  if (ex.vein_dsp_add_cable(h, 3, 2, 0.35) !== 0) throw new Error("add_cable failed");
  if (ex.vein_dsp_note_on(h, 48, 0.9) !== 0) throw new Error("note_on failed");

  for (let blk = 0; blk < 8; blk++) {
    const n = ex.vein_dsp_render_block(h, lPtr, frames, rPtr, frames);
    if (n !== frames) throw new Error(`render_block returned ${n}`);
    const outL = new Float32Array(ex.memory.buffer, lPtr, frames);
    const outR = new Float32Array(ex.memory.buffer, rPtr, frames);
    for (let i = 0; i < frames; i++) {
      if (!Number.isFinite(outL[i]) || Math.abs(outL[i]) > 1.0001) {
        throw new Error(`outL[${i}] invalid: ${outL[i]}`);
      }
      if (!Number.isFinite(outR[i]) || Math.abs(outR[i]) > 1.0001) {
        throw new Error(`outR[${i}] invalid: ${outR[i]}`);
      }
    }
  }
  const rms = ex.vein_dsp_get_rms(h);
  if (!(rms > 0.005)) throw new Error(`Preset ${presetId} silent: rms=${rms}`);
  presetRms.push(Number(rms.toFixed(4)));
  if (ex.vein_dsp_note_off(h) !== 0) throw new Error("note_off failed");
  if (ex.vein_dsp_destroy(h) !== 0) throw new Error("destroy failed");
  if (ex.vein_dsp_destroy(h) !== -1) throw new Error("double destroy should return -1");
}

ex.blood_free(lPtr, bytes);
ex.blood_free(rPtr, bytes);

console.log(JSON.stringify({
  file: path,
  raw_bytes: buf.length,
  gzip_bytes: gz.length,
  brotli_bytes: br.length,
  host_imports: imports.length,
  custom_name_sections: nameSections,
  dsp_exports: exports.filter((n) => n.startsWith("vein_dsp_")),
  preset_rms: presetRms,
}, null, 2));
'
