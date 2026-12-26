# `vein_pcb` (`packages/pcb/`)

Pure-Blood (`caps: []`, zero `unsafe`) declarative PCB engine, BVH-accelerated DRC, adaptive 2-layer **Capacity-Mesh autorouter** (inspired by `@tscircuit/capacity-autorouter` + McMurchie–Ebeling negotiated congestion), DRC-guarded **trace optimizer** (collinear/micro-jog cleanup, 90° → 45° octilinear miters, single-layer rip-up via minimization), **USB differential-pair serpentine length matching** (`< 0.1 mm` skew), and freestanding zero-import WebAssembly bundle (`packages/pcb/dist/vein-pcb.wasm`).

## Freestanding WASM ABI (`vein_pcb_*`)

Instantiate with `WebAssembly.instantiate(wasmBytes, {})` (`0` host imports; call `exports.__wasm_call_ctors?.()` if present). Allocate scratch `Float32Array` buffers via Blood's exported `blood_alloc(bytes, 4)` and release via `blood_free(ptr, bytes)`.

### Exports

| Export | WASM Wire Signature | Description |
|---|---|---|
| `vein_pcb_abi_version` | `() -> u32` | Returns `0x00010000` |
| `vein_pcb_create_esp32` | `() -> bigint` | Creates boxed ESP32-S3 USB-C DevKit (`76×44 mm`, 10 parts, 9 nets incl. `USB_DP`/`USB_DM`) |
| `vein_pcb_create_life` | `() -> bigint` | Creates boxed Vein Life DevBoard (`100×65 mm`, 10 parts, 12 nets) |
| `vein_pcb_destroy` | `(handle: bigint) -> i32` | Frees boxed board (`0` ok, `-1` invalid/stale) |
| `vein_pcb_autoroute` | `(handle: bigint, depth: i32) -> i32` | Runs 2-layer Capacity-Mesh autorouter (`depth` clamped `1..=5`, default `4`) |
| `vein_pcb_optimize` | `(handle: bigint) -> i32` | Runs collinear/jog cleanup, 90°→45° miters & single-layer via minimization |
| `vein_pcb_match_usb` | `(handle: bigint) -> i32` | Injects DRC-clean 45° serpentine meanders to match `USB_DP`/`USB_DM` (`< 0.1 mm` skew) |
| `vein_pcb_read_summary` | `(handle: bigint, ptr: i32, cap: i32) -> i32` | Writes `20` `f32` metrics (returns `20`) |
| `vein_pcb_read_mesh` | `(handle: bigint, ptr: i32, cap: i32) -> i32` | Writes `8` `f32` per `CapacityCell` (returns cell count) |
| `vein_pcb_read_traces` | `(handle: bigint, ptr: i32, cap: i32) -> i32` | Writes `7` `f32` per copper segment (returns segment count) |
| `vein_pcb_read_vias` | `(handle: bigint, ptr: i32, cap: i32) -> i32` | Writes `5` `f32` per plated via (returns via count) |
| `vein_pcb_read_components` | `(handle: bigint, ptr: i32, cap: i32) -> i32` | Writes `8` `f32` per component (returns component count) |

### Buffer Layouts (`Float32Array`)

- **`vein_pcb_read_summary` (`20` floats):**
  `[0] board_w_mm`, `[1] board_h_mm`, `[2] component_count`, `[3] net_count`, `[4] trace_count`, `[5] via_count`, `[6] mesh_cell_count`, `[7] mesh_edge_count`, `[8] copper_now_mm`, `[9] copper_before_mm`, `[10] vias_before`, `[11] bends_90_now`, `[12] bends_90_before`, `[13] drc_violations`, `[14] usb_skew_before_mm`, `[15] usb_skew_after_mm`, `[16] meanders_added`, `[17] negotiation_iters`, `[18] trace_seg_count`, `[19] abi_version`
- **`vein_pcb_read_mesh` (`8` floats / cell):**
  `[x0, y0, x1, y1, wire_cap_total, demand_total, via_cap, obstacle_mask]` (`obstacle_mask`: bit 0 = `F.Cu`, bit 1 = `B.Cu`)
- **`vein_pcb_read_traces` (`7` floats / segment):**
  `[net_idx, layer_id (0=F.Cu, 1=B.Cu), width_mm, x0, y0, x1, y1]`
- **`vein_pcb_read_vias` (`5` floats / via):**
  `[net_idx, x_mm, y_mm, drill_mm, pad_mm]`
- **`vein_pcb_read_components` (`8` floats / component):**
  `[comp_idx, footprint_tag, x_mm, y_mm, rot_deg, body_w_mm, body_h_mm, body_z_mm]`

## Build & Verify

```sh
BLOOD_DB=/tmp/vein-db-pcb blood load .
BLOOD_DB=/tmp/vein-db-pcb blood check packages/pcb/
BLOOD_DB=/tmp/vein-db-pcb blood lint packages/pcb/
BLOOD_DB=/tmp/vein-db-pcb blood test packages/pcb/
BLOOD_DB=/tmp/vein-db-pcb blood test --seeds 64 packages/pcb/
sh packages/pcb/build-wasm.sh
```
