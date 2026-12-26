// Freestanding Blood WebAssembly bridge powering real layout (`vein_layout_layered`)
// and strict obstacle-free orthogonal routing (`vein_route_strict`) in Transitions Studio.

import { RoutePortSide, VeinWasmEngine, type RoutePortSideCode } from '../../../../js/wasm/src/index.ts'

export interface StudioWasmHandle {
  readonly engine: VeinWasmEngine
  readonly wasmBytes: number
  readonly abiVersionHex: string
}

export async function loadStudioWasm(wasmUrl = './vein.wasm'): Promise<StudioWasmHandle> {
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

export function runWasmLayeredLayout(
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
    nodeGap: 48,
    layerGap: 88,
    sweeps: 8,
  })
  return { xs: out.xs, ys: out.ys, crossings: out.crossings, ms: performance.now() - t0 }
}

export function runWasmRouteStrict(
  engine: VeinWasmEngine,
  req: {
    readonly srcX: number
    readonly srcY: number
    readonly srcSide: RoutePortSideCode
    readonly dstX: number
    readonly dstY: number
    readonly dstSide: RoutePortSideCode
    readonly obstaclesXyxy: readonly number[]
  },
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
  const mx = (req.srcX + req.dstX) * 0.5
  return {
    points: [
      [req.srcX, req.srcY],
      [mx, req.srcY],
      [mx, req.dstY],
      [req.dstX, req.dstY],
    ],
    strictOk: false,
    ms,
  }
}

export { RoutePortSide }
