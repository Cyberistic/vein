# `vein_abi` (`packages/abi`)

Exports-only C-ABI and freestanding WebAssembly (`wasm32-unknown-unknown`) boundary over Vein's pure Blood packages (`vein_core`, `vein_schema`, `vein_spatial`, `vein_lod`, `vein_layout`, `vein_routing`, `vein_render`, `vein_exec`, `vein_state`, `vein_demos`, `vein_cnn`, `vein_fluid`).

## Architecture

- **Zero `unsafe`, zero host imports, `caps: []`**: all domain logic stays in pure packages; `packages/abi` only translates handles/slices and status codes.
- **Host-owned output arena**: callers allocate scratch buffers (`blood_alloc(bytes, 16)` / `blood_free(ptr, bytes)` in WASM, or native buffers in C) and pass mutable slices into `@export("vein_*")` functions. No engine-internal pointers ever escape.
- **Generational, type-tagged handles**: live engine objects are stored via `std.hot.try_box_new` / `try_with_box_mut` / `try_box_drop` so null, stale, double-freed, or cross-type handles fail closed with `VEIN_E_HANDLE (-1)`.
- **ABI handshake**: `vein_abi_version()` (`0x0001_0000`) and compile-time FNV-1a `vein_layout_hash()` over all `@repr(C)` wire structs.

## Build & Verify

```sh
export PATH="$HOME/.blood/bin:/opt/homebrew/opt/lld/bin:$PATH"
blood check packages/abi/ && blood lint packages/abi/ && blood test packages/abi/

# Freestanding WebAssembly (0 host imports, SIMD128 enabled):
blood build vein_abi --target wasm32-unknown-unknown --emit cdylib --opt z -o js/wasm/dist/vein.wasm

# Native shared library + canonical C11/C++11 header:
blood build vein_abi --emit cdylib --emit-header packages/abi/include/vein_abi.h -o /tmp/libvein_abi.dylib
```
