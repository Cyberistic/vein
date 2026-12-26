// Freestanding Blood WebAssembly bridge powering:
//  - Scene II: `vein_route_strict` (zero-collision orthogonal routing -> round-taxi corners)
//  - Scene III: `vein_markov_step` (exact stationary equilibrium pi*P = pi + 20,000 MC visits)
//  - Scene IV: `vein_layout_layered` (0-crossing Sugiyama compound re-layout)

import { RoutePortSide, VeinWasmEngine, type RoutePortSideCode } from '../../../../js/wasm/src/index.ts'

export interface ManimWasmHandle {
  readonly engine: VeinWasmEngine
  readonly wasmBytes: number
  readonly abiVersionHex: string
}

export async function loadManimWasm(wasmUrl = './vein.wasm'): Promise<ManimWasmHandle> {
  const res = await fetch(wasmUrl)
  if (!res.ok) {
    throw new Error(`vein: failed to fetch ${wasmUrl} (HTTP ${res.status})`)
  }
  const buf = await res.arrayBuffer()
  const engine = await VeinWasmEngine.fromBytes(buf)
  return {
    engine,
    wasmBytes: buf.byteLength,
    abiVersionHex: `0x${engine.abiVersion().toString(16)}`,
  }
}

export interface OrthogonalRouteRequest {
  readonly srcX: number
  readonly srcY: number
  readonly srcSide: RoutePortSideCode
  readonly dstX: number
  readonly dstY: number
  readonly dstSide: RoutePortSideCode
  readonly obstaclesXyxy: readonly number[]
}

export function routeSchematicWireWasm(
  engine: VeinWasmEngine,
  req: OrthogonalRouteRequest,
): { readonly points: readonly (readonly [number, number])[]; readonly strictOk: boolean; readonly ms: number } {
  const t0 = performance.now()
  const out = engine.routeStrict({
    srcX: req.srcX,
    srcY: req.srcY,
    srcSide: req.srcSide,
    dstX: req.dstX,
    dstY: req.dstY,
    dstSide: req.dstSide,
    stubLen: 18,
    obstaclePad: 10,
    obstaclesXyxy: req.obstaclesXyxy,
    maxPoints: 96,
  })
  const ms = performance.now() - t0
  if (out.ok && out.pointCount >= 2) {
    const pts: [number, number][] = []
    for (let i = 0; i < out.pointCount; i++) {
      pts.push([out.xs[i] ?? 0, out.ys[i] ?? 0])
    }
    return { points: pts, strictOk: true, ms }
  }
  const midX = (req.srcX + req.dstX) * 0.5
  return {
    points: [
      [req.srcX, req.srcY],
      [midX, req.srcY],
      [midX, req.dstY],
      [req.dstX, req.dstY],
    ],
    strictOk: false,
    ms,
  }
}

export function solveMarkovEquilibriumWasm(
  engine: VeinWasmEngine,
  states: number,
  matrix: Float64Array,
  seed: bigint,
): {
  readonly stationary: Float64Array
  readonly empirical: Float64Array
  readonly l1Residual: number
  readonly ms: number
} {
  const t0 = performance.now()
  const res = engine.stepMarkov({
    states,
    matrix,
    startState: 0,
    steps: 20_000,
    seed,
  })
  const ms = performance.now() - t0
  const empirical = new Float64Array(states)
  let total = 0
  for (let i = 0; i < states; i++) total += res.visits[i] ?? 0
  const denom = total > 0 ? total : 1
  for (let i = 0; i < states; i++) empirical[i] = (res.visits[i] ?? 0) / denom

  let l1Residual = 0
  for (let j = 0; j < states; j++) {
    let acc = 0
    for (let i = 0; i < states; i++) {
      acc += (res.stationary[i] ?? 0) * (matrix[i * states + j] ?? 0)
    }
    l1Residual += Math.abs(acc - (res.stationary[j] ?? 0))
  }
  return { stationary: res.stationary, empirical, l1Residual, ms }
}

export function layoutCompoundNodesWasm(
  engine: VeinWasmEngine,
  widths: readonly number[],
  heights: readonly number[],
  edges: readonly (readonly [number, number])[],
): { readonly xs: Float32Array; readonly ys: Float32Array; readonly crossings: number; readonly ms: number } {
  const t0 = performance.now()
  const src = Uint32Array.from(edges.map((e) => e[0]))
  const dst = Uint32Array.from(edges.map((e) => e[1]))
  const out = engine.layoutLayered({
    widths: Float32Array.from(widths),
    heights: Float32Array.from(heights),
    src,
    dst,
    nodeGap: 56,
    layerGap: 92,
    sweeps: 8,
  })
  return { xs: out.xs, ys: out.ys, crossings: out.crossings, ms: performance.now() - t0 }
}

export { RoutePortSide }
