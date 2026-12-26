// Chapter V: Smooth 2D (0°) <-> 3D Isometric Perspective Slab Extrusion (52°)
// Flat Manim schematic smoothly tilts into a 3-layer isometric glass slab stack
// (Control Plane, Compute Plane, Data Plane) joined by glowing vertical through-vias!

import { MathSymbol, PassingFlash } from '../components/StudioPrimitives.tsx'
import { accentColor, clamp01, lerp, manimSmooth, projectTilt3D, type AccentKey, type StudioTokens } from '../math/motion.ts'

interface LayerSlab {
  readonly id: string
  readonly name: string
  readonly z: number
  readonly flatOffsetY: number
  readonly colorKey: AccentKey
  readonly nodes: readonly {
    readonly id: string
    readonly sym: string
    readonly label: string
    readonly x: number
    readonly y: number
  }[]
  readonly wires: readonly (readonly [string, string])[]
}

const SLABS: readonly LayerSlab[] = [
  // Drawn back-to-front (bottom z = -118 first, top z = +118 last) for true painter's algorithm depth!
  {
    id: 'data',
    name: 'Data Plane · Storage',
    z: -116,
    flatOffsetY: 168,
    colorKey: 'purple',
    nodes: [
      { id: 'd0', sym: 'M₀', label: 'KV Store', x: 360, y: 368 },
      { id: 'd1', sym: 'M₁', label: 'WAL Log', x: 640, y: 368 },
      { id: 'd2', sym: 'M₂', label: 'Snapshot', x: 920, y: 368 },
    ],
    wires: [
      ['d0', 'd1'],
      ['d1', 'd2'],
    ],
  },
  {
    id: 'compute',
    name: 'Compute Plane · Kernels',
    z: 0,
    flatOffsetY: 0,
    colorKey: 'blue',
    nodes: [
      { id: 'c0', sym: 'K₀', label: 'BVH Spatial', x: 360, y: 368 },
      { id: 'c1', sym: 'K₁', label: 'Layout SIMD', x: 640, y: 368 },
      { id: 'c2', sym: 'K₂', label: 'Router A*', x: 920, y: 368 },
    ],
    wires: [
      ['c0', 'c1'],
      ['c1', 'c2'],
    ],
  },
  {
    id: 'control',
    name: 'Control Plane · Scheduler',
    z: 116,
    flatOffsetY: -168,
    colorKey: 'gold',
    nodes: [
      { id: 'u0', sym: 'S₀', label: 'Ingress', x: 360, y: 368 },
      { id: 'u1', sym: 'S₁', label: 'Orchestrator', x: 640, y: 368 },
      { id: 'u2', sym: 'S₂', label: 'Display Out', x: 920, y: 368 },
    ],
    wires: [
      ['u0', 'u1'],
      ['u1', 'u2'],
    ],
  },
]

// Vertical glowing through-vias piercing between stacked planes!
const THROUGH_VIAS: readonly { readonly x: number; readonly y: number; readonly zFrom: number; readonly zTo: number; readonly colorKey: AccentKey }[] = [
  { x: 360, y: 368, zFrom: -116, zTo: 0, colorKey: 'teal' },
  { x: 640, y: 368, zFrom: -116, zTo: 0, colorKey: 'blue' },
  { x: 920, y: 368, zFrom: -116, zTo: 0, colorKey: 'purple' },
  { x: 360, y: 368, zFrom: 0, zTo: 116, colorKey: 'gold' },
  { x: 640, y: 368, zFrom: 0, zTo: 116, colorKey: 'green' },
  { x: 920, y: 368, zFrom: 0, zTo: 116, colorKey: 'gold' },
]

function projectPolygon(corners: readonly (readonly [number, number])[], z: number, tilt: number): string {
  return corners
    .map(([x, y], i) => {
      const p = projectTilt3D(x, y, z, tilt)
      return `${i === 0 ? 'M' : 'L'} ${p.sx.toFixed(1)} ${p.sy.toFixed(1)}`
    })
    .join(' ') + ' Z'
}

interface Tilt3DChapterProps {
  readonly t: number
  readonly nowS: number
  readonly tokens: StudioTokens
  readonly isPaper: boolean
}

export function Tilt3DChapter({ t, nowS, tokens, isPaper }: Tilt3DChapterProps) {
  const tilt = manimSmooth(clamp01(t))
  const angleDeg = (tilt * 52.0).toFixed(1)

  const nodePos = (x: number, baseY: number, flatOffsetY: number, z: number) => {
    const wy = lerp(baseY + flatOffsetY, baseY, tilt)
    const wz = z * tilt
    return projectTilt3D(x, wy, wz, tilt)
  }

  const slabRect = (flatOffsetY: number): readonly (readonly [number, number])[] => {
    const cy = lerp(368 + flatOffsetY, 368, tilt)
    const halfW = 395
    const halfH = lerp(64, 128, tilt)
    return [
      [640 - halfW, cy - halfH],
      [640 + halfW, cy - halfH],
      [640 + halfW, cy + halfH],
      [640 - halfW, cy + halfH],
    ]
  }

  return (
    <g>
      {/* Mathematical Header & Live Pitch Telemetry */}
      <text
        x={640}
        y={56}
        textAnchor="middle"
        fill={tokens.inkMuted}
        fontFamily='"STIX Two Text", Georgia, serif'
        fontStyle="italic"
        fontSize={18}
        style={{ userSelect: 'none' }}
      >
        P(x, y, z) = R
        <tspan baselineShift="sub" fontSize="0.65em" fontStyle="normal">
          x
        </tspan>
        (θ) R
        <tspan baselineShift="sub" fontSize="0.65em" fontStyle="normal">
          z
        </tspan>
        (φ) · [x, y, z]ᵀ
        <tspan
          dx="18"
          fontFamily='"IBM Plex Mono", ui-monospace, monospace'
          fontStyle="normal"
          fontSize={12.5}
          fill={tokens.gold}
        >
          {`pitch θ = ${angleDeg}° · 3 isometric slabs · 6 through-vias`}
        </tspan>
      </text>

      {/* Render Slabs Back-to-Front with Interleaved Vertical Through-Vias */}
      {SLABS.map((slab, slabIdx) => {
        const col = accentColor(tokens, slab.colorKey)
        const corners = slabRect(slab.flatOffsetY)
        const slabPath = projectPolygon(corners, slab.z * tilt, tilt)
        const labelAnchor = projectTilt3D(258, lerp(368 + slab.flatOffsetY - 46, 368 - 108, tilt), slab.z * tilt, tilt)

        // Vias rising cleanly from the TOP edge of this slab's nodes to the BOTTOM edge of the slab above!
        const risingVias = THROUGH_VIAS.filter((v) => v.zFrom === slab.z)

        return (
          <g key={slab.id}>
            {/* Translucent Architectural Glass Slab */}
            <path
              d={slabPath}
              fill={col}
              fillOpacity={isPaper ? 0.055 : 0.065}
              stroke={col}
              strokeOpacity={0.34 + tilt * 0.22}
              strokeWidth={1.35}
              strokeDasharray={tilt > 0.15 ? '8 5' : undefined}
            />

            {/* Slab Plane Label */}
            <text
              x={labelAnchor.sx}
              y={labelAnchor.sy}
              fill={col}
              fontFamily='"STIX Two Text", Georgia, serif'
              fontStyle="italic"
              fontWeight={600}
              fontSize={14.5 * labelAnchor.scale}
              opacity={0.86}
              style={{ userSelect: 'none' }}
            >
              {slab.name}
            </text>

            {/* Intra-Layer Wires Projected onto Slab Plane */}
            {slab.wires.map(([aId, bId], wIdx) => {
              const na = slab.nodes.find((n) => n.id === aId)!
              const nb = slab.nodes.find((n) => n.id === bId)!
              const pa = nodePos(na.x, na.y, slab.flatOffsetY, slab.z)
              const pb = nodePos(nb.x, nb.y, slab.flatOffsetY, slab.z)
              const wireD = `M ${pa.sx.toFixed(1)} ${pa.sy.toFixed(1)} L ${pb.sx.toFixed(1)} ${pb.sy.toFixed(1)}`
              const phase = ((nowS * 0.45 + slabIdx * 0.3 + wIdx * 0.25) % 2.4) / 0.85
              const flashP = phase >= 0 && phase <= 1 ? manimSmooth(phase) : 0
              return (
                <g key={`${aId}-${bId}`}>
                  <path d={wireD} fill="none" stroke={col} strokeWidth={2.2 * pa.scale} strokeOpacity={0.78} />
                  {flashP > 0 && (
                    <PassingFlash d={wireD} progress={flashP} color={isPaper ? tokens.gold : tokens.yellow} width={3.2} />
                  )}
                </g>
              )
            })}

            {/* Slab Nodes with Subtle Parallax Depth Shadow */}
            {slab.nodes.map((nd) => {
              const p = nodePos(nd.x, nd.y, slab.flatOffsetY, slab.z)
              const w = 128 * p.scale
              const h = lerp(66, 52, tilt) * p.scale
              return (
                <g key={nd.id} transform={`translate(${p.sx.toFixed(1)}, ${p.sy.toFixed(1)})`}>
                  {tilt > 0.08 && (
                    <ellipse
                      cx={0}
                      cy={h * 0.56}
                      rx={w * 0.44}
                      ry={h * 0.22}
                      fill={isPaper ? 'rgba(24,28,36,0.08)' : 'rgba(0,0,0,0.42)'}
                      opacity={tilt}
                    />
                  )}
                  <rect
                    x={-w * 0.5}
                    y={-h * 0.5}
                    width={w}
                    height={h}
                    rx={12 * p.scale}
                    fill={tokens.nodeFill}
                    stroke={col}
                    strokeWidth={1.9}
                    filter={!isPaper ? 'url(#studio-soft-glow)' : undefined}
                  />
                  <MathSymbol x={0} y={-8 * p.scale} base={nd.sym} size={18 * p.scale} fill={tokens.ink} />
                  <text
                    x={0}
                    y={12 * p.scale}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill={tokens.inkMuted}
                    fontFamily='"STIX Two Text", Georgia, serif'
                    fontStyle="italic"
                    fontSize={12 * p.scale}
                    style={{ userSelect: 'none' }}
                  >
                    {nd.label}
                  </text>
                </g>
              )
            })}

            {/* Glowing Vertical Through-Vias Rising Cleanly Between Node Edges (Zero Text Overlap!) */}
            {tilt > 0.04 &&
              risingVias.map((via, vIdx) => {
                const upperSlab = SLABS.find((s) => s.z === via.zTo)!
                const pBot = nodePos(via.x, via.y, slab.flatOffsetY, via.zFrom)
                const pTop = nodePos(via.x, via.y, upperSlab.flatOffsetY, via.zTo)
                const botHalfH = lerp(66, 52, tilt) * pBot.scale * 0.5
                const topHalfH = lerp(66, 52, tilt) * pTop.scale * 0.5
                const yStart = pBot.sy - botHalfH
                const yEnd = pTop.sy + topHalfH
                const viaD = `M ${pBot.sx.toFixed(1)} ${yStart.toFixed(1)} L ${pTop.sx.toFixed(1)} ${yEnd.toFixed(1)}`
                const vCol = accentColor(tokens, via.colorKey)
                const phase = ((nowS * 0.62 + vIdx * 0.31 + slabIdx * 0.2) % 2.2) / 0.8
                const flashP = phase >= 0 && phase <= 1 ? manimSmooth(phase) : 0
                return (
                  <g key={`${via.x}-${via.zFrom}`} opacity={clamp01(tilt * 1.4)}>
                    <path
                      d={viaD}
                      fill="none"
                      stroke={vCol}
                      strokeWidth={2.0}
                      strokeOpacity={0.76}
                      strokeDasharray="4 4"
                    />
                    {/* Plated solder-pad rings seated cleanly on node border edges */}
                    <circle cx={pBot.sx} cy={yStart} r={3.8} fill={tokens.bg} stroke={vCol} strokeWidth={1.8} />
                    <circle cx={pTop.sx} cy={yEnd} r={3.8} fill={tokens.bg} stroke={vCol} strokeWidth={1.8} />
                    {flashP > 0 && (
                      <PassingFlash d={viaD} progress={flashP} color={tokens.yellow} width={3.6} lengthFraction={0.34} />
                    )}
                  </g>
                )
              })}
          </g>
        )
      })}
    </g>
  )
}
