import { useMemo } from 'react'
import {
  IndicateRing,
  KnockoutPill,
  OverbarLabel,
  PassingFlash,
} from '../components/ManimPrimitives.tsx'
import {
  labelZoomOpacity,
  manimSmooth,
  staggeredSmooth,
  toRoundTaxiPath,
  type ManimTokens,
} from '../math/manim.ts'
import type { VeinWasmEngine } from '../../../../js/wasm/src/index.ts'
import { RoutePortSide, routeSchematicWireWasm } from '../wasm/manimWasm.ts'

export interface SchematicPinDef {
  readonly id: string
  readonly label: string
  readonly activeLow?: boolean
  readonly side: 'left' | 'right'
  readonly dy: number
}

export interface SchematicBlockState {
  readonly id: string
  readonly refDes: string
  readonly title: string
  readonly subtitle: string
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
  readonly pins: readonly SchematicPinDef[]
}

export const INITIAL_SCHEMATIC_BLOCKS: readonly SchematicBlockState[] = [
  {
    id: 'clk_gen',
    refDes: 'U1',
    title: 'Clock Gen',
    subtitle: '16 MHz PLL',
    x: 220,
    y: 150,
    w: 186,
    h: 112,
    pins: [
      { id: 'in_clk', label: 'CLK', side: 'left', dy: 38 },
      { id: 'in_rst', label: 'RST', activeLow: true, side: 'left', dy: 78 },
      { id: 'out_phi', label: 'Φ₀', side: 'right', dy: 38 },
      { id: 'out_cs', label: 'CS', activeLow: true, side: 'right', dy: 78 },
    ],
  },
  {
    id: 'decoder',
    refDes: 'U2',
    title: '2:4 Decoder',
    subtitle: 'Ctrl Matrix',
    x: 220,
    y: 388,
    w: 186,
    h: 116,
    pins: [
      { id: 'in_en', label: 'EN', side: 'left', dy: 40 },
      { id: 'in_rst', label: 'RST', activeLow: true, side: 'left', dy: 80 },
      { id: 'out_we', label: 'WE', activeLow: true, side: 'right', dy: 40 },
      { id: 'out_sel', label: 'SEL', side: 'right', dy: 80 },
    ],
  },
  {
    id: 'alu',
    refDes: 'U3',
    title: '4-Bit ALU',
    subtitle: 'A ⊕ B + C',
    x: 540,
    y: 230,
    w: 236,
    h: 170,
    pins: [
      { id: 'in_phi', label: 'CLK', side: 'left', dy: 40 },
      { id: 'in_cs', label: 'CS', activeLow: true, side: 'left', dy: 85 },
      { id: 'in_sel', label: 'OP', side: 'left', dy: 130 },
      { id: 'out_sum', label: 'SUM', side: 'right', dy: 60 },
      { id: 'out_cout', label: 'COUT', side: 'right', dy: 116 },
    ],
  },
  {
    id: 'latch',
    refDes: 'U4',
    title: 'Output Latch',
    subtitle: 'D-FlipFlop',
    x: 928,
    y: 230,
    w: 224,
    h: 170,
    pins: [
      { id: 'in_d', label: 'D', side: 'left', dy: 60 },
      { id: 'in_we', label: 'WE', activeLow: true, side: 'left', dy: 116 },
      { id: 'out_q', label: 'Q', side: 'right', dy: 85 },
    ],
  },
]

interface WireNetDef {
  readonly id: string
  readonly net: string
  readonly activeLow?: boolean
  readonly src: { readonly block: string; readonly pin: string }
  readonly dst: { readonly block: string; readonly pin: string }
  readonly isHigh: (s: SchematicInputs) => boolean
}

export interface SchematicInputs {
  readonly clk: boolean
  readonly en: boolean
  /** Active-low reset: true = inactive high (running), false = asserted low (resetting). */
  readonly nRst: boolean
}

const SCHEMATIC_NETS: readonly WireNetDef[] = [
  {
    id: 'w_phi',
    net: 'Φ₀',
    src: { block: 'clk_gen', pin: 'out_phi' },
    dst: { block: 'alu', pin: 'in_phi' },
    isHigh: (s) => s.clk && s.nRst,
  },
  {
    id: 'w_cs',
    net: 'CS',
    activeLow: true,
    src: { block: 'clk_gen', pin: 'out_cs' },
    dst: { block: 'alu', pin: 'in_cs' },
    isHigh: (s) => s.nRst && s.en,
  },
  {
    id: 'w_sel',
    net: 'OP_SEL',
    src: { block: 'decoder', pin: 'out_sel' },
    dst: { block: 'alu', pin: 'in_sel' },
    isHigh: (s) => s.en && s.nRst,
  },
  {
    id: 'w_sum',
    net: 'BUS[3:0]',
    src: { block: 'alu', pin: 'out_sum' },
    dst: { block: 'latch', pin: 'in_d' },
    isHigh: (s) => s.clk && s.en && s.nRst,
  },
  {
    id: 'w_we',
    net: 'WE',
    activeLow: true,
    src: { block: 'decoder', pin: 'out_we' },
    dst: { block: 'latch', pin: 'in_we' },
    isHigh: (s) => s.en && s.nRst,
  },
]

interface SchematicSceneProps {
  readonly blocks: readonly SchematicBlockState[]
  readonly inputs: SchematicInputs
  readonly engine: VeinWasmEngine | null
  readonly tokens: ManimTokens
  readonly zoom: number
  readonly revealT: number
  readonly nowS: number
  readonly pulseStartS: number | null
  readonly indicate: { readonly id: string; readonly startS: number } | null
  readonly onToggleInput: (key: keyof SchematicInputs) => void
  readonly onBlockPointerDown: (e: React.PointerEvent<SVGGElement>, id: string) => void
  readonly onReportWasmMs: (ms: number) => void
}

export function SchematicScene(props: SchematicSceneProps) {
  const {
    blocks,
    inputs,
    engine,
    tokens,
    zoom,
    revealT,
    nowS,
    pulseStartS,
    indicate,
    onToggleInput,
    onBlockPointerDown,
    onReportWasmMs,
  } = props

  const blockMap = useMemo(() => new Map(blocks.map((b) => [b.id, b])), [blocks])
  const pillOp = labelZoomOpacity(zoom)
  const stubOut = 14

  const pinWorld = (blockId: string, pinId: string): { x: number; y: number; side: 'left' | 'right' } | null => {
    const b = blockMap.get(blockId)
    if (b === undefined) return null
    const p = b.pins.find((item) => item.id === pinId)
    if (p === undefined) return null
    return {
      x: p.side === 'left' ? b.x - stubOut : b.x + b.w + stubOut,
      y: b.y + p.dy,
      side: p.side,
    }
  }

  // Route every inter-IC net through REAL Blood WASM `vein_route_strict` -> Cytoscape `round-taxi`!
  const routedNets = useMemo(() => {
    let totalMs = 0
    const list = SCHEMATIC_NETS.map((net) => {
      const p0 = pinWorld(net.src.block, net.src.pin)
      const p1 = pinWorld(net.dst.block, net.dst.pin)
      if (p0 === null || p1 === null) {
        return { net, d: '', labelX: 0, labelY: 0, strictOk: false }
      }

      const obs: number[] = []
      for (const b of blocks) {
        if (b.id === net.src.block || b.id === net.dst.block) continue
        obs.push(b.x - 10, b.y - 10, b.x + b.w + 10, b.y + b.h + 10)
      }

      let pts: readonly (readonly [number, number])[]
      let strictOk = false
      if (engine !== null) {
        const res = routeSchematicWireWasm(engine, {
          srcX: p0.x,
          srcY: p0.y,
          srcSide: p0.side === 'right' ? RoutePortSide.EAST : RoutePortSide.WEST,
          dstX: p1.x,
          dstY: p1.y,
          dstSide: p1.side === 'left' ? RoutePortSide.WEST : RoutePortSide.EAST,
          obstaclesXyxy: obs,
        })
        pts = res.points
        strictOk = res.strictOk
        totalMs += res.ms
      } else {
        const mx = (p0.x + p1.x) * 0.5
        pts = [
          [p0.x, p0.y],
          [mx, p0.y],
          [mx, p1.y],
          [p1.x, p1.y],
        ]
      }

      // Find clean non-overlapping label anchor along the wire (custom clear segment for Φ₀ above CS bend!).
      let lx = (p0.x + p1.x) * 0.5
      let ly = (p0.y + p1.y) * 0.5
      if (net.id === 'w_phi' && pts.length >= 2) {
        lx = (pts[0]![0] + pts[1]![0]) * 0.5
        ly = pts[0]![1]
      } else {
        let bestLen = -1
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i]!
          const b = pts[i + 1]!
          const segL = Math.hypot(b[0] - a[0], b[1] - a[1])
          const bonus = Math.abs(b[1] - a[1]) < 1 ? 1.35 : 1.0
          if (segL * bonus > bestLen) {
            bestLen = segL * bonus
            lx = (a[0] + b[0]) * 0.5
            ly = (a[1] + b[1]) * 0.5
          }
        }
      }

      return { net, d: toRoundTaxiPath(pts, 12), labelX: lx, labelY: ly, strictOk }
    })

    if (engine !== null && totalMs > 0) {
      queueMicrotask(() => onReportWasmMs(totalMs))
    }
    return list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocks, engine])

  // Input toggle switch positions on the left rail.
  const inputSwitches: {
    readonly key: keyof SchematicInputs
    readonly label: string
    readonly activeLow?: boolean
    readonly x: number
    readonly y: number
    readonly val: boolean
    readonly targetBlock: string
    readonly targetPin: string
  }[] = [
    { key: 'clk', label: 'CLK', x: 96, y: (blockMap.get('clk_gen')?.y ?? 150) + 38, val: inputs.clk, targetBlock: 'clk_gen', targetPin: 'in_clk' },
    { key: 'nRst', label: 'RST', activeLow: true, x: 96, y: (blockMap.get('clk_gen')?.y ?? 150) + 78, val: inputs.nRst, targetBlock: 'clk_gen', targetPin: 'in_rst' },
    { key: 'en', label: 'EN', x: 96, y: (blockMap.get('decoder')?.y ?? 388) + 40, val: inputs.en, targetBlock: 'decoder', targetPin: 'in_en' },
  ]

  const pulseElapsed = pulseStartS !== null ? nowS - pulseStartS : -1
  const latchHigh = inputs.clk && inputs.en && inputs.nRst

  return (
    <g>
      {/* Subtle schematic equation annotation (flat SVG overline on RST) */}
      <g opacity={staggeredSmooth(revealT, 0, 0.35)} style={{ userSelect: 'none' }}>
        <text
          x={640}
          y={64}
          textAnchor="middle"
          fill={tokens.inkMuted}
          fontFamily='"STIX Two Text", Georgia, serif'
          fontStyle="italic"
          fontSize={17.5}
        >
          Round-taxi orthogonal routing via Blood WASM · click CLK, EN, or active-low reset to toggle live logic
        </text>
      </g>

      {/* Input Toggle Feeds */}
      {inputSwitches.map((sw, idx) => {
        const dst = pinWorld(sw.targetBlock, sw.targetPin)
        const drawP = staggeredSmooth(revealT, 0.08 + idx * 0.06, 0.42)
        const activeColor = sw.val ? tokens.gold : tokens.inkMuted
        const wireD = dst !== null ? `M ${sw.x + 28} ${sw.y} L ${dst.x} ${dst.y}` : ''
        const rstBranchDst = sw.key === 'nRst' ? pinWorld('decoder', 'in_rst') : null
        const branchD =
          rstBranchDst !== null
            ? toRoundTaxiPath(
                [
                  [sw.x + 62, sw.y],
                  [sw.x + 62, rstBranchDst.y],
                  [rstBranchDst.x, rstBranchDst.y],
                ],
                10,
              )
            : ''

        return (
          <g key={sw.key}>
            {wireD !== '' && (
              <path
                d={wireD}
                fill="none"
                stroke={activeColor}
                strokeWidth={sw.val ? 2.1 : 1.4}
                strokeOpacity={sw.val ? 0.85 : 0.4}
                pathLength={1}
                strokeDasharray="1"
                strokeDashoffset={1 - drawP}
              />
            )}
            {branchD !== '' && (
              <>
                <path
                  d={branchD}
                  fill="none"
                  stroke={activeColor}
                  strokeWidth={sw.val ? 2.0 : 1.3}
                  strokeOpacity={sw.val ? 0.78 : 0.38}
                  pathLength={1}
                  strokeDasharray="1"
                  strokeDashoffset={1 - drawP}
                />
                <circle cx={sw.x + 62} cy={sw.y} r={3.2} fill={activeColor} opacity={drawP} />
              </>
            )}

            <g
              style={{ cursor: 'pointer' }}
              opacity={drawP}
              onClick={(e) => {
                e.stopPropagation()
                onToggleInput(sw.key)
              }}
            >
              <rect
                x={sw.x - 28}
                y={sw.y - 16}
                width={56}
                height={32}
                rx={16}
                fill={tokens.nodeFill}
                stroke={sw.val ? tokens.gold : tokens.edgeMuted}
                strokeWidth={sw.val ? 2 : 1.3}
              />
              {sw.activeLow ? (
                <OverbarLabel x={sw.x - 5} y={sw.y + 0.5} text={sw.label} fill={activeColor} size={11} />
              ) : (
                <text
                  x={sw.x - 5}
                  y={sw.y + 0.5}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill={activeColor}
                  fontFamily='"IBM Plex Mono", monospace'
                  fontWeight={500}
                  fontSize={11}
                  style={{ userSelect: 'none' }}
                >
                  {sw.label}
                </text>
              )}
              <text
                x={sw.x + 17}
                y={sw.y + 0.5}
                textAnchor="middle"
                dominantBaseline="central"
                fill={sw.val ? tokens.yellow : tokens.inkMuted}
                fontFamily='"IBM Plex Mono", monospace'
                fontWeight={600}
                fontSize={10.5}
                style={{ userSelect: 'none' }}
              >
                {sw.val ? '1' : '0'}
              </text>
            </g>
          </g>
        )
      })}

      {/* Blood WASM Routed Round-Taxi Wires + ShowPassingFlash */}
      {routedNets.map(({ net, d }, idx) => {
        const high = net.isHigh(inputs)
        const drawP = staggeredSmooth(revealT, 0.22 + idx * 0.08, 0.45)
        const wireColor = high ? tokens.gold : tokens.teal
        const pulseLocal = pulseElapsed >= 0 ? (pulseElapsed - idx * 0.09) / 0.85 : -1
        const ambientPhase = high ? ((nowS * 0.55 + idx * 0.28) % 2.2) / 0.8 : -1
        const flashP =
          pulseLocal >= 0 && pulseLocal <= 1
            ? manimSmooth(pulseLocal)
            : ambientPhase >= 0 && ambientPhase <= 1
              ? manimSmooth(ambientPhase)
              : 0

        return (
          <g key={net.id}>
            <path
              d={d}
              fill="none"
              stroke={wireColor}
              strokeWidth={high ? 2.3 : 1.5}
              strokeOpacity={high ? 0.88 : 0.4}
              strokeLinejoin="round"
              pathLength={1}
              strokeDasharray="1"
              strokeDashoffset={1 - drawP}
            />
            {drawP >= 0.98 && flashP > 0 && (
              <PassingFlash d={d} progress={flashP} color={tokens.yellow} width={3.6} lengthFraction={0.24} />
            )}
          </g>
        )
      })}

      {/* Dedicated Top Layer for Knockout Net Pills (always above PassingFlash slivers!) */}
      <g>
        {routedNets.map(({ net, labelX, labelY }, idx) => {
          const high = net.isHigh(inputs)
          const drawP = staggeredSmooth(revealT, 0.22 + idx * 0.08, 0.45)
          if (drawP <= 0.85) return null
          const wireColor = high ? tokens.gold : tokens.teal
          return (
            <KnockoutPill
              key={`pill-${net.id}`}
              x={labelX}
              y={labelY}
              text={net.net}
              activeLow={net.activeLow}
              color={wireColor}
              tokens={tokens}
              opacity={pillOp}
              minWidth={36}
            />
          )
        })}
      </g>

      {/* Final output Q[3:0] readout lead */}
      {(() => {
        const qPin = pinWorld('latch', 'out_q')
        if (qPin === null) return null
        const drawP = staggeredSmooth(revealT, 0.55, 0.35)
        return (
          <g opacity={drawP}>
            <line
              x1={qPin.x}
              y1={qPin.y}
              x2={qPin.x + 56}
              y2={qPin.y}
              stroke={latchHigh ? tokens.green : tokens.edgeMuted}
              strokeWidth={latchHigh ? 2.4 : 1.5}
            />
            <circle
              cx={qPin.x + 64}
              cy={qPin.y}
              r={8}
              fill={latchHigh ? tokens.green : tokens.nodeFill}
              stroke={latchHigh ? tokens.green : tokens.edgeMuted}
              strokeWidth={2}
              filter={latchHigh ? 'url(#manim-soft-glow)' : undefined}
            />
            <text
              x={qPin.x + 64}
              y={qPin.y + 24}
              textAnchor="middle"
              fill={latchHigh ? tokens.green : tokens.inkMuted}
              fontFamily='"IBM Plex Mono", monospace'
              fontSize={10.5}
            >
              {latchHigh ? '0xA' : '0x0'}
            </text>
          </g>
        )
      })()}

      {/* tscircuit-Inspired Clean Vector IC Blocks with True Active-Low Overbars */}
      {blocks.map((block, idx) => {
        const drawP = staggeredSmooth(revealT, 0.1 + idx * 0.08, 0.45)
        const indP =
          indicate !== null && indicate.id === block.id
            ? Math.min(1, Math.max(0, (nowS - indicate.startS) / 0.6))
            : 0
        return (
          <g
            key={block.id}
            style={{ cursor: 'grab' }}
            onPointerDown={(e) => onBlockPointerDown(e, block.id)}
          >
            {indP > 0 && indP < 1 && (
              <IndicateRing
                cx={block.x + block.w * 0.5}
                cy={block.y + block.h * 0.5}
                baseR={Math.max(block.w, block.h) * 0.45}
                progress={manimSmooth(indP)}
                color={tokens.gold}
              />
            )}

            {/* IC Body */}
            <rect
              x={block.x}
              y={block.y}
              width={block.w}
              height={block.h}
              rx={10}
              fill={tokens.nodeFill}
              fillOpacity={0.96 * drawP}
              stroke={tokens.blue}
              strokeWidth={1.8}
              pathLength={1}
              strokeDasharray="1"
              strokeDashoffset={1 - drawP}
            />

            {/* Reference designator (U1, U2...) neatly above top-left corner */}
            <text
              x={block.x + 4}
              y={block.y - 10}
              fill={tokens.teal}
              opacity={drawP * pillOp}
              fontFamily='"IBM Plex Mono", monospace'
              fontWeight={500}
              fontSize={11}
              style={{ userSelect: 'none', pointerEvents: 'none' }}
            >
              {block.refDes}
            </text>

            {/* Centered editorial serif component title & math subtitle */}
            <text
              x={block.x + block.w * 0.5}
              y={block.y + block.h * 0.42}
              textAnchor="middle"
              dominantBaseline="central"
              fill={tokens.ink}
              opacity={drawP}
              fontFamily='"STIX Two Text", Georgia, serif'
              fontWeight={600}
              fontSize={17}
              style={{ userSelect: 'none', pointerEvents: 'none' }}
            >
              {block.title}
            </text>
            <text
              x={block.x + block.w * 0.5}
              y={block.y + block.h * 0.64}
              textAnchor="middle"
              dominantBaseline="central"
              fill={tokens.inkMuted}
              opacity={drawP * 0.85}
              fontFamily='"STIX Two Text", Georgia, serif'
              fontStyle="italic"
              fontSize={13}
              style={{ userSelect: 'none', pointerEvents: 'none' }}
            >
              {block.subtitle}
            </text>

            {/* Outside hairline pin leads, active-low bubble circles, and crisp pin labels */}
            {block.pins.map((pin) => {
              const isLeft = pin.side === 'left'
              const bx = isLeft ? block.x : block.x + block.w
              const ex = isLeft ? bx - stubOut : bx + stubOut
              const py = block.y + pin.dy
              const labelX = isLeft ? bx + 11 : bx - 11
              const anchor = isLeft ? 'start' : 'end'

              return (
                <g key={pin.id} opacity={drawP}>
                  <line x1={bx} y1={py} x2={ex} y2={py} stroke={tokens.inkMuted} strokeWidth={1.5} />
                  {pin.activeLow && (
                    <circle
                      cx={isLeft ? bx - 4.5 : bx + 4.5}
                      cy={py}
                      r={3.5}
                      fill={tokens.nodeFill}
                      stroke={tokens.red}
                      strokeWidth={1.3}
                    />
                  )}
                  <circle cx={ex} cy={py} r={2.4} fill={tokens.blue} />
                  {pin.activeLow ? (
                    <OverbarLabel
                      x={labelX}
                      y={py}
                      text={pin.label}
                      fill={tokens.red}
                      size={10.5}
                      anchor={anchor}
                      opacity={pillOp}
                    />
                  ) : (
                    <text
                      x={labelX}
                      y={py}
                      textAnchor={anchor}
                      dominantBaseline="central"
                      fill={tokens.inkMuted}
                      opacity={pillOp}
                      fontFamily='"IBM Plex Mono", monospace'
                      fontSize={10.5}
                      style={{ userSelect: 'none', pointerEvents: 'none' }}
                    >
                      {pin.label}
                    </text>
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
