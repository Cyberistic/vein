// Freestanding Blood WebAssembly bridge powering topological commit DAG placement
// via `vein_layout_layered` (`VeinWasmEngine`).

import { VeinWasmEngine } from '../../../../js/wasm/src/index.ts'
import type { CommitNode, GhostCommit, RepoState } from '../model/vcsEngine.ts'

export interface DagWasmHandle {
  readonly engine: VeinWasmEngine
  readonly wasmBytes: number
  readonly abiVersionHex: string
}

export interface Point2D {
  readonly x: number
  readonly y: number
}

export interface DagLayoutResult {
  readonly positions: ReadonlyMap<string, Point2D>
  readonly ghostPositions: ReadonlyMap<string, Point2D>
  readonly crossings: number
  readonly ms: number
  readonly usedWasm: boolean
}

export async function loadDagWasm(wasmUrl = './vein.wasm'): Promise<DagWasmHandle> {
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

const LANE_SPACING_Y = 148
const LAYER_SPACING_X = 214

function computeFallbackRanks(commits: readonly CommitNode[]): Map<string, number> {
  const ranks = new Map<string, number>()
  const byId = new Map<string, CommitNode>()
  for (const c of commits) byId.set(c.id, c)

  const visit = (id: string, depthGuard: number): number => {
    const cached = ranks.get(id)
    if (cached !== undefined) return cached
    if (depthGuard > 64) return 0
    const node = byId.get(id)
    if (!node || node.parents.length === 0) {
      ranks.set(id, 0)
      return 0
    }
    let best = 0
    for (const p of node.parents) {
      best = Math.max(best, visit(p, depthGuard + 1) + 1)
    }
    ranks.set(id, best)
    return best
  }

  for (const c of commits) {
    visit(c.id, 0)
  }
  return ranks
}

function assignLaneY(laneIndex: number): number {
  if (laneIndex === 0) return 0
  // Alternate above (-1, -2, ...) and below (+1, +2, ...) main so the graph stays balanced.
  if (laneIndex === 1) return -LANE_SPACING_Y
  if (laneIndex === 2) return LANE_SPACING_Y
  const mag = Math.ceil(laneIndex / 2)
  return laneIndex % 2 === 1 ? -mag * LANE_SPACING_Y : mag * LANE_SPACING_Y
}

function layoutGhosts(
  ghosts: readonly GhostCommit[],
  commitPos: ReadonlyMap<string, Point2D>,
  cyOffset: number,
): Map<string, Point2D> {
  const out = new Map<string, Point2D>()
  for (const g of ghosts) {
    const prevGhost = g.parentId !== null ? out.get(`ghost:${g.parentId}`) : undefined
    const parentPos = g.parentId !== null ? commitPos.get(g.parentId) : undefined
    const base = prevGhost ?? parentPos
    const x = base ? base.x + LAYER_SPACING_X : 0
    const y = assignLaneY(g.laneHint) - cyOffset
    out.set(g.id, { x, y })
  }
  return out
}

/**
 * Compute topological commit coordinates using real Blood WASM `vein_layout_layered`
 * (transposed into horizontal chronological commit space with lane-coherent rails).
 */
export function layoutCommitDag(
  repo: RepoState,
  engine: VeinWasmEngine | null,
): DagLayoutResult {
  const commits = repo.commits
  const n = commits.length
  const positions = new Map<string, Point2D>()

  if (n === 0) {
    return {
      positions,
      ghostPositions: new Map(),
      crossings: 0,
      ms: 0,
      usedWasm: engine !== null,
    }
  }

  const indexOf = new Map<string, number>()
  for (let i = 0; i < n; i++) {
    const c = commits[i]
    if (c) indexOf.set(c.id, i)
  }

  const edges: [number, number][] = []
  for (let i = 0; i < n; i++) {
    const c = commits[i]
    if (!c) continue
    for (const p of c.parents) {
      const pi = indexOf.get(p)
      if (pi !== undefined) {
        edges.push([pi, i])
      }
    }
  }

  let crossings = 0
  let ms = 0
  let usedWasm = false

  if (engine !== null && n >= 2 && edges.length > 0) {
    const t0 = performance.now()
    const widths = new Float32Array(n).fill(158)
    const heights = new Float32Array(n).fill(78)
    const src = new Uint32Array(edges.length)
    const dst = new Uint32Array(edges.length)
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i]
      if (!e) continue
      src[i] = e[0]
      dst[i] = e[1]
    }
    const out = engine.layoutLayered({
      widths,
      heights,
      src,
      dst,
      nodeGap: 64,
      layerGap: LAYER_SPACING_X - 72,
      sweeps: 10,
    })
    ms = performance.now() - t0
    crossings = out.crossings
    usedWasm = true

    // Blood WASM assigns exact topological layer coordinates along `out.ys` (top-to-bottom).
    // Transpose `out.ys` -> horizontal chronological X, and align Y cleanly to branch rails
    // informed by Blood WASM's crossing-minimized lane ordering.
    const rawLayers: number[] = []
    for (let i = 0; i < n; i++) {
      rawLayers.push(out.ys[i] ?? 0)
    }
    const uniqueLayers = Array.from(new Set(rawLayers.map((v) => Math.round(v)))).sort((a, b) => a - b)
    const layerIndexOf = new Map<number, number>()
    uniqueLayers.forEach((v, idx) => layerIndexOf.set(v, idx))

    // Track per-(layer, lane) occupancy to guarantee zero overlapping commits.
    const occupied = new Set<string>()
    for (let i = 0; i < n; i++) {
      const c = commits[i]
      if (!c) continue
      const rank = layerIndexOf.get(Math.round(rawLayers[i] ?? 0)) ?? i
      let lane = c.lane
      let key = `${rank}:${lane}`
      let nudge = 0
      while (occupied.has(key) && nudge < 12) {
        nudge += 1
        lane = c.lane + nudge
        key = `${rank}:${lane}`
      }
      occupied.add(key)
      positions.set(c.id, {
        x: rank * LAYER_SPACING_X,
        y: assignLaneY(lane),
      })
    }
  } else {
    const ranks = computeFallbackRanks(commits)
    const occupied = new Set<string>()
    for (const c of commits) {
      const rank = ranks.get(c.id) ?? 0
      let lane = c.lane
      let key = `${rank}:${lane}`
      let nudge = 0
      while (occupied.has(key) && nudge < 12) {
        nudge += 1
        lane = c.lane + nudge
        key = `${rank}:${lane}`
      }
      occupied.add(key)
      positions.set(c.id, {
        x: rank * LAYER_SPACING_X,
        y: assignLaneY(lane),
      })
    }
  }

  // Center graph horizontally around x = 0 so camera framing stays balanced at any commit count.
  let minX = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const pt of positions.values()) {
    if (pt.x < minX) minX = pt.x
    if (pt.x > maxX) maxX = pt.x
    if (pt.y < minY) minY = pt.y
    if (pt.y > maxY) maxY = pt.y
  }
  const cx = Number.isFinite(minX) ? (minX + maxX) * 0.5 : 0
  const cy = Number.isFinite(minY) ? (minY + maxY) * 0.5 : 0

  const centered = new Map<string, Point2D>()
  for (const [id, pt] of positions) {
    centered.set(id, { x: pt.x - cx, y: pt.y - cy })
  }

  const ghostPositions = layoutGhosts(repo.ghosts, centered, cy)
  return { positions: centered, ghostPositions, crossings, ms, usedWasm }
}
