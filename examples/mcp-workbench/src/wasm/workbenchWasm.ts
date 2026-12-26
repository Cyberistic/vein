// Real Blood WebAssembly bridge for `.vn` DSL canonicalization (`vein_dsl_canonicalize`),
// Sugiyama layered layout (`vein_layout_layered`), and strict zero-collision Manhattan routing (`vein_route_strict`).

import { RoutePortSide, VeinWasmEngine } from '../../../../js/wasm/src/index.ts'
import { parseVnAst, type VnGraph } from '../model/vnModel.ts'

export const NODE_W = 168
export const NODE_H = 74

export interface WorkbenchWasmHandle {
  readonly engine: VeinWasmEngine
  readonly wasmBytes: number
  readonly abiVersionHex: string
  readonly profile: 'full' | 'core' | 'v1'
}

export interface WasmParseResult {
  readonly ok: true
  readonly canonicalVn: string
  readonly graph: VnGraph
  readonly parseMs: number
}

export interface WasmParseError {
  readonly ok: false
  readonly message: string
  readonly line: number | null
  readonly col: number | null
  readonly parseMs: number
}

export interface WasmLayoutOutcome {
  readonly graph: VnGraph
  readonly crossings: number
  readonly layoutMs: number
}

export interface RoutedWireGeom {
  readonly key: string
  readonly srcNode: string
  readonly dstNode: string
  readonly label: string
  readonly points: readonly (readonly [number, number])[]
  readonly strictOk: boolean
}

export interface WasmRouteOutcome {
  readonly wires: readonly RoutedWireGeom[]
  readonly strictCount: number
  readonly routeMs: number
}

export async function loadWorkbenchWasm(wasmUrl = './vein.wasm'): Promise<WorkbenchWasmHandle> {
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
    profile: engine.profile,
  }
}

/** Parse & canonicalize `.vn` DSL directly inside real Blood WASM (`vein_dsl_canonicalize`). */
export function parseVnWithWasm(
  engine: VeinWasmEngine,
  vnSource: string,
): WasmParseResult | WasmParseError {
  const t0 = performance.now()
  try {
    const canonicalVn = engine.canonicalizeDsl(vnSource)
    const parseMs = performance.now() - t0
    const ast = parseVnAst(canonicalVn)
    if (!ast.ok) {
      return { ok: false, message: ast.message, line: ast.line, col: ast.col, parseMs }
    }
    return { ok: true, canonicalVn, graph: ast.graph, parseMs }
  } catch (err: unknown) {
    const parseMs = performance.now() - t0
    // Cross-check exact line/col via TS mirror for developer-friendly gutter highlight.
    const diag = parseVnAst(vnSource)
    const wasmMsg = err instanceof Error ? err.message : String(err)
    return {
      ok: false,
      message: !diag.ok ? `${diag.message} (Blood WASM: ${wasmMsg})` : wasmMsg,
      line: !diag.ok ? diag.line : null,
      col: !diag.ok ? diag.col : null,
      parseMs,
    }
  }
}

/** Run real Blood WASM Sugiyama layered layout (`vein_layout_layered`) on a `VnGraph`. */
export function layoutGraphWithWasm(
  engine: VeinWasmEngine,
  graph: VnGraph,
  nodeGap = 46,
  layerGap = 86,
): WasmLayoutOutcome {
  const n = graph.nodes.length
  if (n === 0) return { graph, crossings: 0, layoutMs: 0 }

  const widths = new Float32Array(n)
  const heights = new Float32Array(n)
  const idToIdx = new Map<string, number>()
  for (let i = 0; i < n; i++) {
    widths[i] = NODE_W
    heights[i] = NODE_H
    idToIdx.set(graph.nodes[i]!.id, i)
  }

  const srcList: number[] = []
  const dstList: number[] = []
  for (const w of graph.wires) {
    const u = idToIdx.get(w.srcNode)
    const v = idToIdx.get(w.dstNode)
    if (u !== undefined && v !== undefined) {
      srcList.push(u)
      dstList.push(v)
    }
  }

  const t0 = performance.now()
  const res = engine.layoutLayered({
    widths,
    heights,
    src: Uint32Array.from(srcList),
    dst: Uint32Array.from(dstList),
    nodeGap,
    layerGap,
    sweeps: 8,
  })
  const layoutMs = performance.now() - t0

  const laidNodes = graph.nodes.map((node, i) => ({
    ...node,
    x: Math.round((res.xs[i] ?? node.x) * 10) / 10,
    y: Math.round((res.ys[i] ?? node.y) * 10) / 10,
  }))
  return {
    graph: { nodes: laidNodes, wires: graph.wires },
    crossings: res.crossings,
    layoutMs,
  }
}

/** Run real Blood WASM strict zero-collision Manhattan routing (`vein_route_strict`) for every wire. */
export function routeGraphWithWasm(
  engine: VeinWasmEngine,
  graph: VnGraph,
  extraObstacles: readonly { readonly x: number; readonly y: number }[] = [],
): WasmRouteOutcome {
  const t0 = performance.now()
  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]))
  const outCount = new Map<string, number>()
  const inCount = new Map<string, number>()
  const outSeen = new Map<string, number>()
  const inSeen = new Map<string, number>()

  for (const w of graph.wires) {
    outCount.set(w.srcNode, (outCount.get(w.srcNode) ?? 0) + 1)
    inCount.set(w.dstNode, (inCount.get(w.dstNode) ?? 0) + 1)
  }

  const routed: RoutedWireGeom[] = []
  let strictCount = 0

  for (let wi = 0; wi < graph.wires.length; wi++) {
    const w = graph.wires[wi]!
    const src = nodeMap.get(w.srcNode)
    const dst = nodeMap.get(w.dstNode)
    if (src === undefined || dst === undefined) continue

    const oIdx = outSeen.get(w.srcNode) ?? 0
    outSeen.set(w.srcNode, oIdx + 1)
    const iIdx = inSeen.get(w.dstNode) ?? 0
    inSeen.set(w.dstNode, iIdx + 1)
    const oTot = Math.max(1, outCount.get(w.srcNode) ?? 1)
    const iTot = Math.max(1, inCount.get(w.dstNode) ?? 1)

    const verticalFlow = Math.abs(dst.y - src.y) >= Math.abs(dst.x - src.x) * 0.55
    const goingDown = dst.y >= src.y
    const goingRight = dst.x >= src.x

    let srcX = 0
    let srcY = 0
    let dstX = 0
    let dstY = 0
    let srcSide: 0 | 1 | 2 | 3 = RoutePortSide.SOUTH
    let dstSide: 0 | 1 | 2 | 3 = RoutePortSide.NORTH

    if (verticalFlow) {
      srcX = src.x + ((oIdx + 1) / (oTot + 1)) * NODE_W
      dstX = dst.x + ((iIdx + 1) / (iTot + 1)) * NODE_W
      if (goingDown) {
        srcY = src.y + NODE_H
        dstY = dst.y
        srcSide = RoutePortSide.SOUTH
        dstSide = RoutePortSide.NORTH
      } else {
        srcY = src.y
        dstY = dst.y + NODE_H
        srcSide = RoutePortSide.NORTH
        dstSide = RoutePortSide.SOUTH
      }
    } else {
      srcY = src.y + ((oIdx + 1) / (oTot + 1)) * NODE_H
      dstY = dst.y + ((iIdx + 1) / (iTot + 1)) * NODE_H
      if (goingRight) {
        srcX = src.x + NODE_W
        dstX = dst.x
        srcSide = RoutePortSide.EAST
        dstSide = RoutePortSide.WEST
      } else {
        srcX = src.x
        dstX = dst.x + NODE_W
        srcSide = RoutePortSide.WEST
        dstSide = RoutePortSide.EAST
      }
    }

    // Collect all non-endpoint node boxes (plus any removed ghost boxes) as strict BVH obstacles.
    const obs: number[] = []
    for (const n of graph.nodes) {
      if (n.id === src.id || n.id === dst.id) continue
      obs.push(n.x, n.y, n.x + NODE_W, n.y + NODE_H)
    }
    for (const g of extraObstacles) {
      obs.push(g.x, g.y, g.x + NODE_W, g.y + NODE_H)
    }

    const res = engine.routeStrict({
      srcX,
      srcY,
      srcSide,
      dstX,
      dstY,
      dstSide,
      stubLen: 14,
      obstaclePad: 6,
      obstaclesXyxy: obs,
      maxPoints: 128,
    })

    const pts: [number, number][] = []
    if (res.ok && res.pointCount >= 2) {
      strictCount++
      for (let k = 0; k < res.pointCount; k++) {
        pts.push([res.xs[k] ?? 0, res.ys[k] ?? 0])
      }
    } else {
      // Clean orthogonal fallback if endpoints are tightly enclosed.
      const midY = (srcY + dstY) * 0.5
      pts.push([srcX, srcY], [srcX, midY], [dstX, midY], [dstX, dstY])
    }

    routed.push({
      key: `${wi}:${w.srcNode}.${w.srcPort}->${w.dstNode}.${w.dstPort}`,
      srcNode: w.srcNode,
      dstNode: w.dstNode,
      label: w.net ?? `${w.srcPort}→${w.dstPort}`,
      points: pts,
      strictOk: res.ok,
    })
  }

  return {
    wires: routed,
    strictCount,
    routeMs: performance.now() - t0,
  }
}
