# `vein_abi_core` (`packages/abi_core`)

Slim production WebAssembly / C-ABI package exporting only Vein's 9 core graph-engine symbols (`vein_abi_version`, `vein_layout_hash`, `vein_status_text`, `vein_lod_1m_{create,destroy,cluster_count}`, `vein_lod_cut_1m`, `vein_layout_layered`, `vein_route_strict`) with zero demo/CNN/shader/fluid/DSL `.rodata` overhead.

Compiles directly to `js/wasm/dist/vein-core.wasm` via `sh js/wasm/build-wasm.sh`.
