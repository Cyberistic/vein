import {
  VEIN_SDF_SHAPES,
  type VeinEdge,
  type VeinFlowTheme,
  type VeinNode,
  type VeinSdfShape,
  type VeinSubgraphSpec,
  type VeinViewport,
} from '../../../js/react/src/index.ts'

export type ScalePreset = 25 | 1000 | 25000 | 100000
export type ShapeMode = 'mixed' | VeinSdfShape

export interface DropinNodeData {
  readonly label: string
  readonly shape?: VeinSdfShape
  readonly cluster: number
  readonly subgraph?: VeinSubgraphSpec<DropinNodeData>
}

export interface PortalSignalState {
  readonly gain: number
  readonly threshold: number
}

export interface GeneratedScene {
  readonly scale: ScalePreset
  readonly nodes: readonly VeinNode<DropinNodeData>[]
  readonly edges: readonly VeinEdge[]
  readonly fitViewport: Partial<VeinViewport>
  readonly closeupViewport: Partial<VeinViewport>
  readonly portalZoomViewport: Partial<VeinViewport>
  readonly energy: number
  readonly passed: boolean
}

// Official 3Blue1Brown / Manim jewel cluster palettes (RGBA packed u32)
const MANIM_DARK_PALETTE: ReadonlyArray<{ readonly fill: number; readonly border: number }> = [
  { fill: 0x1018_24ff, border: 0x58c4_ddff }, // Manim Blue
  { fill: 0x1a15_10ff, border: 0xf0ac_5fff }, // Manim Gold
  { fill: 0x111a_14ff, border: 0x83c1_67ff }, // Manim Green
  { fill: 0x1c12_14ff, border: 0xfc62_55ff }, // Manim Coral
  { fill: 0x1612_1eff, border: 0x9a72_acff }, // Manim Purple
]

const MANIM_PAPER_PALETTE: ReadonlyArray<{ readonly fill: number; readonly border: number }> = [
  { fill: 0xffff_ffff, border: 0x1b76_92ff },
  { fill: 0xffff_ffff, border: 0xb86a_14ff },
  { fill: 0xffff_ffff, border: 0x2e7d_32ff },
  { fill: 0xffff_ffff, border: 0xc63a_32ff },
  { fill: 0xffff_ffff, border: 0x6e47_85ff },
]

function buildPortalShowcase(
  shapeMode: ShapeMode,
  isPaper: boolean,
  signal: PortalSignalState,
): GeneratedScene {
  const pal = isPaper ? MANIM_PAPER_PALETTE : MANIM_DARK_PALETTE
  const blue = pal[0]!
  const gold = pal[1]!
  const green = pal[2]!
  const coral = pal[3]!
  const purple = pal[4]!
  const dim = isPaper
    ? { fill: 0xf6f3_ecff, border: 0xb0b6_c2ff }
    : { fill: 0x0e13_1cff, border: 0x3340_54ff }

  const rawEnergy = Math.tanh(0.58 * signal.gain)
  const energy = Math.max(0.05, Math.min(0.99, rawEnergy))
  const passed = energy >= signal.threshold
  const energyStr = energy.toFixed(2)
  const gainStr = `${signal.gain.toFixed(2)}×`
  const threshStr = signal.threshold.toFixed(2)
  const statusStr = passed ? 'PASS' : 'HOLD'
  const pickShape = (s: VeinSdfShape): { readonly shape?: VeinSdfShape } =>
    shapeMode === 'mixed' ? { shape: s } : {}

  // Level-2 nested micro-kernel subgraph (demonstrating infinite declarative portal depth!)
  const microSubgraph: VeinSubgraphSpec<DropinNodeData> = {
    title: 'Filter Micro-Kernel',
    liveValue: `fc ${(420 + signal.gain * 680).toFixed(0)} Hz`,
    nodes: [
      {
        id: 'mk-lp',
        position: { x: 0, y: 0 },
        width: 156,
        height: 54,
        fillRgba: blue.fill,
        borderRgba: blue.border,
        data: { label: `Lowpass · ${(420 + signal.gain * 680).toFixed(0)}Hz`, cluster: 0 },
      },
      {
        id: 'mk-clip',
        position: { x: 224, y: 0 },
        width: 156,
        height: 54,
        fillRgba: gold.fill,
        borderRgba: gold.border,
        data: { label: `tanh(${gainStr})`, cluster: 1 },
      },
      {
        id: 'mk-quant',
        position: { x: 448, y: 0 },
        width: 156,
        height: 54,
        fillRgba: green.fill,
        borderRgba: green.border,
        data: { label: `Norm · ${energyStr}`, cluster: 2 },
      },
    ],
    edges: [
      { id: 'mk-e1', source: 'mk-lp', target: 'mk-clip', label: gainStr, animated: true },
      { id: 'mk-e2', source: 'mk-clip', target: 'mk-quant', label: energyStr },
    ],
  }

  // Level-1 live Signal Kernel subgraph rendered directly inside the portal node's glowing border
  const kernelSubgraph: VeinSubgraphSpec<DropinNodeData> = {
    title: 'Signal Kernel',
    liveValue: `y = ${energyStr} · ${statusStr}`,
    nodes: [
      {
        id: 'sk-gain',
        position: { x: 0, y: 28 },
        width: 156,
        height: 56,
        fillRgba: blue.fill,
        borderRgba: blue.border,
        data: { label: `Gain α = ${gainStr}`, cluster: 0 },
      },
      {
        id: 'sk-filter',
        position: { x: 212, y: 0 },
        width: 248,
        height: 112,
        fillRgba: purple.fill,
        borderRgba: gold.border,
        data: { label: 'Filter Core', cluster: 4, subgraph: microSubgraph },
      },
      {
        id: 'sk-gate',
        position: { x: 516, y: 28 },
        width: 162,
        height: 56,
        fillRgba: passed ? green.fill : coral.fill,
        borderRgba: passed ? green.border : coral.border,
        data: { label: `Gate τ = ${threshStr}`, cluster: passed ? 2 : 3 },
      },
      {
        id: 'sk-out',
        position: { x: 734, y: 28 },
        width: 156,
        height: 56,
        fillRgba: gold.fill,
        borderRgba: gold.border,
        data: { label: `Out y = ${energyStr}`, cluster: 1 },
      },
    ],
    edges: [
      { id: 'sk-e1', source: 'sk-gain', target: 'sk-filter', label: gainStr, animated: true },
      { id: 'sk-e2', source: 'sk-filter', target: 'sk-gate', label: energyStr, animated: true },
      { id: 'sk-e3', source: 'sk-gate', target: 'sk-out', label: statusStr, animated: passed },
    ],
  }

  const portalX = 330
  const portalY = 176
  const portalW = 416
  const portalH = 248

  const nodes: readonly VeinNode<DropinNodeData>[] = [
    {
      id: 'n-src',
      position: { x: 48, y: 148 },
      width: 196,
      height: 70,
      fillRgba: blue.fill,
      borderRgba: blue.border,
      inputs: [{ id: 'in', label: 'RAW', direction: 'in', color: '#58C4DD' }],
      outputs: [
        { id: 'ir', label: 'IR', direction: 'out', color: '#58C4DD' },
        { id: 'bus', label: 'BUS', direction: 'out', color: '#83C167', tag: 'IR_BUS' },
      ],
      data: { label: 'Ingest .vn IR', ...pickShape('pill'), cluster: 0 },
    },
    {
      id: 'n-bus',
      position: { x: 48, y: 274 },
      width: 196,
      height: 66,
      fillRgba: purple.fill,
      borderRgba: purple.border,
      inputs: [{ id: 'ctrl', label: 'CTRL', direction: 'in', color: '#C084FC' }],
      outputs: [{ id: 'gain', label: 'α', direction: 'out', color: '#F0AC5F' }],
      data: { label: `Gain Bus · ${gainStr}`, ...pickShape('rounded'), cluster: 4 },
    },
    {
      id: 'n-clock',
      position: { x: 48, y: 404 },
      width: 196,
      height: 68,
      fillRgba: gold.fill,
      borderRgba: gold.border,
      inputs: [{ id: 'en', label: 'EN', direction: 'in', color: '#F0AC5F' }],
      outputs: [
        { id: 'clk', label: 'CLK', direction: 'out', color: '#58C4DD', tag: 'CLK_60HZ' },
        { id: 'tick', label: 'TICK', direction: 'out', color: '#F0AC5F' },
      ],
      data: { label: 'Clock · 60 Hz', ...pickShape('hexagon'), cluster: 1 },
    },
    {
      id: 'portal-kernel',
      position: { x: portalX, y: portalY },
      width: portalW,
      height: portalH,
      fillRgba: isPaper ? 0xffff_ffff : 0x0e14_20ff,
      borderRgba: gold.border,
      inputs: [
        { id: 'ir', label: 'IR', direction: 'in', color: '#58C4DD' },
        { id: 'gain', label: 'GAIN', direction: 'in', color: '#F0AC5F' },
        { id: 'clk', label: 'CLK', direction: 'in', color: '#58C4DD', tag: 'CLK_60HZ' },
      ],
      outputs: [
        { id: 'energy', label: 'Y', direction: 'out', color: '#83C167' },
        { id: 'gate', label: 'GATE', direction: 'out', color: '#FC6255' },
      ],
      data: {
        label: 'Signal Kernel',
        ...pickShape('rounded'),
        cluster: 1,
        subgraph: kernelSubgraph,
      },
    },
    {
      id: 'n-bvh',
      position: { x: 446, y: 472 },
      width: 196,
      height: 68,
      fillRgba: blue.fill,
      borderRgba: blue.border,
      inputs: [
        { id: 'tick', label: 'TICK', direction: 'in', color: '#F0AC5F' },
        { id: 'sync', label: 'BUS', direction: 'inout', color: '#C084FC', tag: 'SYNC_BUS', tagRole: 'bidirectional' },
      ],
      outputs: [{ id: 'bvh', label: 'BVH', direction: 'out', color: '#58C4DD' }],
      data: { label: 'Spatial BVH · 4.8µs', ...pickShape('ic'), cluster: 0 },
    },
    {
      id: 'n-lod',
      position: { x: 862, y: 148 },
      width: 196,
      height: 68,
      fillRgba: blue.fill,
      borderRgba: blue.border,
      inputs: [
        { id: 'in', label: 'Y', direction: 'in', color: '#83C167' },
        { id: 'bus', label: 'BUS', direction: 'in', color: '#83C167', tag: 'IR_BUS' },
      ],
      outputs: [{ id: 'cut', label: 'CUT', direction: 'out', color: '#58C4DD' }],
      data: { label: 'LOD Cut · 1M', ...pickShape('rounded'), cluster: 0 },
    },
    {
      id: 'n-route',
      position: { x: 862, y: 274 },
      width: 196,
      height: 66,
      fillRgba: gold.fill,
      borderRgba: gold.border,
      inputs: [{ id: 'in', label: 'GATE', direction: 'in', color: '#FC6255' }],
      outputs: [
        { id: 'pass', label: 'HI', direction: 'out', color: '#83C167' },
        { id: 'hold', label: 'LO', direction: 'out', color: '#FC6255' },
      ],
      data: { label: 'Wire Driver', ...pickShape('diamond'), cluster: 1 },
    },
    {
      id: 'n-crdt',
      position: { x: 862, y: 404 },
      width: 196,
      height: 70,
      fillRgba: purple.fill,
      borderRgba: purple.border,
      inputs: [
        { id: 'bvh', label: 'BVH', direction: 'in', color: '#58C4DD' },
        { id: 'clk', label: 'CLK', direction: 'in', color: '#58C4DD', tag: 'CLK_60HZ' },
      ],
      outputs: [
        { id: 'sync', label: 'SYNC', direction: 'out', color: '#C084FC' },
        { id: 'bus', label: 'BUS', direction: 'inout', color: '#C084FC', tag: 'SYNC_BUS', tagRole: 'bidirectional' },
      ],
      data: { label: 'CRDT Sync', ...pickShape('cylinder'), cluster: 4 },
    },
    {
      id: 'n-pass',
      position: { x: 1152, y: 196 },
      width: 204,
      height: 68,
      fillRgba: passed ? green.fill : dim.fill,
      borderRgba: passed ? green.border : dim.border,
      inputs: [
        { id: 'cut', label: 'CUT', direction: 'in', color: '#58C4DD' },
        { id: 'hi', label: 'HI', direction: 'in', color: '#83C167' },
      ],
      outputs: [{ id: 'out', label: 'TX', direction: 'out', color: '#83C167' }],
      data: { label: `Auto-Dispatch · ${energyStr}`, ...pickShape('pill'), cluster: 2 },
    },
    {
      id: 'n-hold',
      position: { x: 1152, y: 344 },
      width: 204,
      height: 68,
      fillRgba: !passed ? coral.fill : dim.fill,
      borderRgba: !passed ? coral.border : dim.border,
      inputs: [
        { id: 'lo', label: 'LO', direction: 'in', color: '#FC6255' },
        { id: 'sync', label: 'SYNC', direction: 'in', color: '#C084FC' },
      ],
      outputs: [{ id: 'out', label: 'LOG', direction: 'out', color: '#FC6255' }],
      data: { label: `Review Hold · τ=${threshStr}`, ...pickShape('pill'), cluster: 3 },
    },
  ]

  const edges: readonly VeinEdge[] = [
    { id: 'e-1', source: 'n-src', target: 'portal-kernel', sourceHandle: 'ir', targetHandle: 'ir', label: 'IR', animated: true, direction: 'directed', arrowheadEnd: 'arrow' },
    { id: 'e-2', source: 'n-bus', target: 'portal-kernel', sourceHandle: 'gain', targetHandle: 'gain', label: gainStr, animated: true, direction: 'bidirectional', arrowheadStart: 'arrow', arrowheadEnd: 'arrow' },
    { id: 'e-3', source: 'n-clock', target: 'n-bvh', sourceHandle: 'tick', targetHandle: 'tick', label: 'tick', direction: 'directed', arrowheadEnd: 'arrow' },
    { id: 'e-4', source: 'portal-kernel', target: 'n-lod', sourceHandle: 'energy', targetHandle: 'in', label: energyStr, direction: 'directed', arrowheadEnd: 'arrow' },
    { id: 'e-5', source: 'portal-kernel', target: 'n-route', sourceHandle: 'gate', targetHandle: 'in', label: statusStr, animated: true, direction: 'directed', arrowheadEnd: 'arrow' },
    { id: 'e-6', source: 'n-bvh', target: 'n-crdt', sourceHandle: 'bvh', targetHandle: 'bvh', label: 'BVH (undir)', direction: 'undirected', arrowheadStart: 'none', arrowheadEnd: 'none' },
    { id: 'e-7', source: 'n-lod', target: 'n-pass', sourceHandle: 'cut', targetHandle: 'cut', label: passed ? 'active' : undefined, animated: passed, direction: 'directed', arrowheadEnd: 'arrow' },
    { id: 'e-8', source: 'n-route', target: 'n-pass', sourceHandle: 'pass', targetHandle: 'hi', label: passed ? `y ≥ ${threshStr}` : undefined, animated: passed, direction: 'directed', arrowheadEnd: 'arrow' },
    { id: 'e-9', source: 'n-route', target: 'n-hold', sourceHandle: 'hold', targetHandle: 'lo', label: !passed ? `y < ${threshStr}` : undefined, animated: !passed, direction: 'directed', arrowheadEnd: 'arrow' },
    { id: 'e-10', source: 'n-crdt', target: 'n-hold', sourceHandle: 'sync', targetHandle: 'sync', direction: 'directed', arrowheadEnd: 'arrow' },
  ]

  const targetW = typeof window !== 'undefined' ? window.innerWidth : 1440
  const targetH = typeof window !== 'undefined' ? window.innerHeight : 900
  const fitZoom = Math.min(1.02, (targetW - 100) / 1380, (targetH - 170) / 560)
  const fitX = (targetW - 1370 * fitZoom) * 0.5
  const fitY = (targetH - 560 * fitZoom) * 0.5 - 24

  // Zoom directly over the portal node past portalZoomThreshold (1.35) so nested graph crystallizes inline
  const pZoom = 1.72
  const portalCenterX = portalX + portalW * 0.5
  const portalCenterY = portalY + portalH * 0.5

  return {
    scale: 25,
    nodes,
    edges,
    fitViewport: { x: fitX, y: fitY, zoom: fitZoom },
    closeupViewport: {
      x: targetW * 0.5 - portalCenterX * 1.45,
      y: targetH * 0.5 - portalCenterY * 1.45,
      zoom: 1.45,
    },
    portalZoomViewport: {
      x: targetW * 0.5 - portalCenterX * pZoom,
      y: targetH * 0.5 - portalCenterY * pZoom,
      zoom: pZoom,
    },
    energy,
    passed,
  }
}

/**
 * Generate interactive Portal showcase (25) or ultra-scale hierarchical cluster graphs (1K / 25K / 100K).
 */
export function generateScene(
  scale: ScalePreset,
  shapeMode: ShapeMode,
  theme: VeinFlowTheme = 'manim',
  signal: PortalSignalState = { gain: 1.4, threshold: 0.65 },
): GeneratedScene {
  const isPaper = theme === 'manim-paper' || theme === 'light'
  if (scale === 25) {
    return buildPortalShowcase(shapeMode, isPaper, signal)
  }

  const palette = isPaper ? MANIM_PAPER_PALETTE : MANIM_DARK_PALETTE
  const nodes = new Array<VeinNode<DropinNodeData>>(scale)
  const edges: VeinEdge[] = []

  const blockCols = scale === 1000 ? 10 : scale === 25000 ? 25 : 20
  const blockRows = scale === 1000 ? 10 : scale === 25000 ? 10 : 20
  const perCluster = blockCols * blockRows
  const clusterCount = Math.ceil(scale / perCluster)
  const clusterGridCols = scale === 100000 ? 18 : scale === 25000 ? 12 : 4

  const nodeW = 148
  const nodeH = 54
  const stepX = 186
  const stepY = 82
  const clusterGapX = 420
  const clusterGapY = 260
  const clusterSpanX = blockCols * stepX + clusterGapX
  const clusterSpanY = blockRows * stepY + clusterGapY

  let maxX = 0
  let maxY = 0

  for (let i = 0; i < scale; i++) {
    const cIdx = Math.floor(i / perCluster)
    const local = i - cIdx * perCluster
    const lx = local % blockCols
    const ly = Math.floor(local / blockCols)
    const cx = cIdx % clusterGridCols
    const cy = Math.floor(cIdx / clusterGridCols)

    const wx = cx * clusterSpanX + lx * stepX
    const wy = cy * clusterSpanY + ly * stepY
    if (wx + nodeW > maxX) maxX = wx + nodeW
    if (wy + nodeH > maxY) maxY = wy + nodeH

    const pal = palette[(cx + cy * 2) % palette.length]!
    const shape = VEIN_SDF_SHAPES[(cIdx + (lx % 2)) % VEIN_SDF_SHAPES.length]!

    nodes[i] = {
      id: `n-${i}`,
      position: { x: wx, y: wy },
      width: nodeW,
      height: nodeH,
      fillRgba: pal.fill,
      borderRgba: pal.border,
      data:
        shapeMode === 'mixed'
          ? { label: `c${cIdx} · ${local}`, shape, cluster: cIdx }
          : { label: `c${cIdx} · ${local}`, cluster: cIdx },
    }
  }

  const localStride = scale === 1000 ? 1 : scale === 25000 ? 3 : 7
  for (let i = 0; i < scale; i += localStride) {
    const cIdx = Math.floor(i / perCluster)
    const local = i - cIdx * perCluster
    const lx = local % blockCols
    if (lx < blockCols - 1 && i + 1 < scale) {
      edges.push({
        id: `e-l-${i}`,
        source: `n-${i}`,
        target: `n-${i + 1}`,
      })
    }
  }

  for (let c = 0; c < clusterCount; c++) {
    const cx = c % clusterGridCols
    const base = c * perCluster
    if (cx < clusterGridCols - 1 && (c + 1) * perCluster < scale) {
      for (let lane = 0; lane < 3; lane++) {
        const srcIdx = base + lane * blockCols + (blockCols - 1)
        const dstIdx = (c + 1) * perCluster + lane * blockCols
        if (srcIdx < scale && dstIdx < scale) {
          edges.push({
            id: `e-bus-${c}-${lane}`,
            source: `n-${srcIdx}`,
            target: `n-${dstIdx}`,
            animated: lane === 0,
          })
        }
      }
    }
  }

  const targetW = typeof window !== 'undefined' ? window.innerWidth : 1440
  const targetH = typeof window !== 'undefined' ? window.innerHeight : 900
  const fitZoom = Math.min((targetW - 110) / Math.max(1, maxX), (targetH - 180) / Math.max(1, maxY))
  const fitX = (targetW - maxX * fitZoom) * 0.5
  const fitY = (targetH - maxY * fitZoom) * 0.5 + 4

  return {
    scale,
    nodes,
    edges,
    fitViewport: { x: fitX, y: fitY, zoom: fitZoom },
    closeupViewport: { x: 80, y: 110, zoom: 0.78 },
    portalZoomViewport: { x: 80, y: 110, zoom: 1.5 },
    energy: 0.84,
    passed: true,
  }
}
