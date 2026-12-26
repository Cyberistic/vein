// Authentic Blood Compiler Pipeline Architecture & Measured Vein Engine Receipts

export type AccentKey = 'blue' | 'teal' | 'purple' | 'gold' | 'coral' | 'green'

export interface CompilerStage {
  readonly id: string
  readonly stepNum: string
  readonly title: string
  readonly subtitle: string
  readonly badge?: string
  readonly colorKey: AccentKey
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
  readonly order: number
  readonly codeSnippet: string
  readonly whyFast: string
  readonly wasmKernel: string
}

export interface PipelineEdge {
  readonly id: string
  readonly src: string
  readonly dst: string
  readonly label: string
  readonly colorKey: AccentKey
  readonly order: number
  readonly customPath?: readonly (readonly [number, number])[]
}

export const COMPILER_STAGES: readonly CompilerStage[] = [
  {
    id: 'src',
    stepNum: '01',
    title: 'Source (.blood)',
    subtitle: 'pub/priv · fails { E }',
    colorKey: 'blue',
    x: 96,
    y: 168,
    w: 222,
    h: 88,
    order: 0,
    codeSnippet: 'pub fn route(g: &Graph) -> Path fails { NoRoute }',
    whyFast: 'Typed error unions eliminate exceptions and null traps while explicit pub/priv visibility keeps module boundaries minimal.',
    wasmKernel: 'vein_core::GraphStore',
  },
  {
    id: 'ast',
    stepNum: '02',
    title: 'Content-Addressed AST',
    subtitle: 'hash-keyed incremental DB',
    colorKey: 'teal',
    x: 382,
    y: 168,
    w: 234,
    h: 88,
    order: 1,
    codeSnippet: 'def_hash(fn_body) -> CachedMIR  // 0 redundant work',
    whyFast: 'Every AST definition is stored by content hash in an incremental database—changing one function never recompiles untouched packages.',
    wasmKernel: 'vein_dsl::canonicalize',
  },
  {
    id: 'effects',
    stepNum: '03',
    title: 'Algebraic Effects',
    subtitle: 'needs / provide seams',
    colorKey: 'purple',
    x: 680,
    y: 168,
    w: 224,
    h: 88,
    order: 2,
    codeSnippet: 'pub fn step() needs { Clock, Arena } { ... }',
    whyFast: 'Time, randomness, filesystem, and allocators are statically tracked capabilities—zero ambient globals and 100% deterministic fuzzing.',
    wasmKernel: 'vein_spatial::BvhIndex',
  },
  {
    id: 'soa',
    stepNum: '04',
    title: '@derive(SoA) Lowering',
    subtitle: 'SIMD cache-line arrays',
    colorKey: 'gold',
    x: 968,
    y: 168,
    w: 224,
    h: 88,
    order: 3,
    codeSnippet: '@derive(std.SoA) pub struct Box { min_x: f32, ... }',
    whyFast: 'Packs structs into flat Structure-of-Arrays buffers in linear memory so BVH culling and layout sweeps saturate L1 cache lines.',
    wasmKernel: 'vein_layout::layered',
  },
  {
    id: 'budget',
    stepNum: '05',
    title: '@budget(allocs: 0)',
    subtitle: 'verified zero-alloc hot loops',
    colorKey: 'coral',
    x: 112,
    y: 388,
    w: 256,
    h: 88,
    order: 4,
    codeSnippet: '@budget(max_heap_allocs: 0) fn query_rect(...)',
    whyFast: 'Compile-and-test verified allocation budgets plus reusable Arenas eliminate garbage collection pauses during 120 FPS panning.',
    wasmKernel: 'vein_routing::route_strict',
  },
  {
    id: 'thinlto',
    stepNum: '06',
    title: 'LLVM ThinLTO + Binaryen',
    subtitle: 'freestanding wasm32 · 0 imports',
    colorKey: 'gold',
    x: 448,
    y: 388,
    w: 274,
    h: 88,
    order: 5,
    codeSnippet: 'blood build --target wasm32-unknown-unknown --opt z',
    whyFast: 'Whole-program ThinLTO dead-stripping and Binaryen -Oz emit freestanding binaries with zero host runtime or libc glue.',
    wasmKernel: 'vein_wasm::C-ABI',
  },
  {
    id: 'out-arm64',
    stepNum: '07a',
    title: 'Native Arm64',
    subtitle: 'zero-runtime machine binary',
    badge: '746 KB',
    colorKey: 'green',
    x: 848,
    y: 334,
    w: 336,
    h: 76,
    order: 6,
    codeSnippet: 'vein-mcp / vein-native  ·  746 KB Mach-O Arm64',
    whyFast: 'Compiles the exact same pure-Blood kernel straight to native Arm64 SIMD with zero unsafe blocks across 24 packages.',
    wasmKernel: 'Native Arm64 Binary',
  },
  {
    id: 'out-wasm',
    stepNum: '07b',
    title: 'Zero-Import WASM',
    subtitle: '56 KB br · 6.88 MiB @ 1M nodes',
    badge: '0 imports',
    colorKey: 'blue',
    x: 848,
    y: 438,
    w: 336,
    h: 76,
    order: 6,
    codeSnippet: 'WebAssembly.instantiate(bytes, {})  // empty imports!',
    whyFast: 'Runs Vein in any browser tab with zero host imports, 1.59 MB JS heap at 1M nodes, and 1.62 ms pan p95.',
    wasmKernel: 'vein.wasm · Linear Mem',
  },
]

export const PIPELINE_EDGES: readonly PipelineEdge[] = [
  { id: 'e0', src: 'src', dst: 'ast', label: 'tokens', colorKey: 'blue', order: 0 },
  { id: 'e1', src: 'ast', dst: 'effects', label: 'typed IR', colorKey: 'teal', order: 1 },
  { id: 'e2', src: 'effects', dst: 'soa', label: 'caps []', colorKey: 'purple', order: 2 },
  {
    id: 'e3',
    src: 'soa',
    dst: 'budget',
    label: 'SoA buffers',
    colorKey: 'gold',
    order: 3,
    // Sweeps cleanly through the wide open horizontal gutter at y = 314 between top & bottom rows!
    customPath: [
      [1080, 256],
      [1080, 314],
      [240, 314],
      [240, 388],
    ],
  },
  { id: 'e4', src: 'budget', dst: 'thinlto', label: '0-alloc MIR', colorKey: 'coral', order: 4 },
  { id: 'e5', src: 'thinlto', dst: 'out-arm64', label: 'Mach-O', colorKey: 'green', order: 5 },
  { id: 'e6', src: 'thinlto', dst: 'out-wasm', label: 'wasm32', colorKey: 'blue', order: 5 },
]

export const MEASURED_RECEIPTS: readonly { readonly metric: string; readonly detail: string; readonly colorKey: AccentKey }[] = [
  { metric: '0 unsafe', detail: 'across 24 core packages', colorKey: 'green' },
  { metric: '1.59 MB', detail: 'JS heap @ 1M nodes', colorKey: 'blue' },
  { metric: '1.62 ms', detail: 'pan p95 @ 1M nodes', colorKey: 'gold' },
  { metric: '0 imports', detail: 'freestanding wasm32', colorKey: 'purple' },
]
