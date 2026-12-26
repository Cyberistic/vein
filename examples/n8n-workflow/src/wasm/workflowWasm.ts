// Real freestanding Blood WebAssembly bridge for the Reactive Portal Workflow (`vein.wasm`).
// Powers `vein_layout_layered` (Auto-Layout) and `vein_route_strict` (Round-Taxi cables).

import { RoutePortSide, VeinWasmEngine } from '../../../../js/wasm/src/index.ts'

export interface WorkflowWasmHandle {
  readonly engine: VeinWasmEngine
  readonly wasmBytes: number
  readonly abiVersionHex: string
}

export async function loadWorkflowWasm(url = './vein.wasm'): Promise<WorkflowWasmHandle> {
  const res = await fetch(url)
  if (!res.ok) {
    throw new Error(`vein: HTTP ${res.status} fetching ${url}`)
  }
  const buf = await res.arrayBuffer()
  const engine = await VeinWasmEngine.fromBytes(buf)
  return {
    engine,
    wasmBytes: buf.byteLength,
    abiVersionHex: `0x${engine.abiVersion().toString(16)}`,
  }
}

export function routeWorkflowWireWasm(
  engine: VeinWasmEngine,
  srcX: number,
  srcY: number,
  dstX: number,
  dstY: number,
  obstaclesXyxy: readonly number[],
): { readonly points: readonly (readonly [number, number])[]; readonly strictOk: boolean; readonly ms: number } {
  const t0 = performance.now()
  const out = engine.routeStrict({
    srcX,
    srcY,
    srcSide: RoutePortSide.EAST,
    dstX,
    dstY,
    dstSide: RoutePortSide.WEST,
    stubLen: 22,
    obstaclePad: 12,
    obstaclesXyxy,
    maxPoints: 96,
  })
  const ms = performance.now() - t0
  if (out.ok && out.pointCount >= 2) {
    const pts: [number, number][] = []
    for (let i = 0; i < out.pointCount; i += 1) {
      pts.push([out.xs[i] ?? 0, out.ys[i] ?? 0])
    }
    return { points: pts, strictOk: true, ms }
  }
  const midX = (srcX + dstX) * 0.5
  return {
    points: [
      [srcX, srcY],
      [midX, srcY],
      [midX, dstY],
      [dstX, dstY],
    ],
    strictOk: false,
    ms,
  }
}

export function layoutWorkflowWasm(
  engine: VeinWasmEngine,
  widths: readonly number[],
  heights: readonly number[],
  edges: readonly (readonly [number, number])[],
): { readonly xs: Float32Array; readonly ys: Float32Array; readonly crossings: number; readonly ms: number } {
  const t0 = performance.now()
  const out = engine.layoutLayered({
    widths: Float32Array.from(widths),
    heights: Float32Array.from(heights),
    src: Uint32Array.from(edges.map((e) => e[0])),
    dst: Uint32Array.from(edges.map((e) => e[1])),
    nodeGap: 68,
    layerGap: 78,
    sweeps: 8,
  })
  return { xs: out.xs, ys: out.ys, crossings: out.crossings, ms: performance.now() - t0 }
}
