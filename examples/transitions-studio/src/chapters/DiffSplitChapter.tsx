// Chapter VI: Manim `Create` / `ReplacementTransform` / `ShowPassingFlash`
// One macro node (`Monolith Processor`) smoothly cleaves & transforms into 3 pipelined sub-nodes
// (`Tokenizer`, `SIMD Kernel`, `Cache Writer`) with staggered stroke-draw wires & golden data waves!

import { IndicateRing, KnockoutPill, MathSymbol, PassingFlash } from '../components/StudioPrimitives.tsx'
import { clamp01, lerp, manimSmooth, staggeredSmooth, type StudioTokens } from '../math/motion.ts'

interface DiffSplitChapterProps {
  readonly t: number
  readonly nowS: number
  readonly tokens: StudioTokens
  readonly isPaper: boolean
}

export function DiffSplitChapter({ t, nowS, tokens, isPaper }: DiffSplitChapterProps) {
  const c = clamp01(t)

  // Phase A (0.00..0.24): Compact 3-node macro graph
  // Phase B (0.24..0.64): ReplacementTransform — Monolith splits smoothly into 3 pipelined sub-nodes + Create wires!
  // Phase C (0.64..1.00): Celebratory ShowPassingFlash golden wave sweeps across the expanded pipeline!
  const splitP = staggeredSmooth(c, 0.24, 0.38)
  const wireCreateP = staggeredSmooth(c, 0.44, 0.24)
  const waveP = clamp01((c - 0.64) / 0.36)

  const macroOpacity = clamp01(1 - (splitP - 0.05) / 0.35)
  const subOpacity = clamp01((splitP - 0.12) / 0.42)

  // Left Ingest & Right Sink slide gently outward to welcome the 3 pipelined sub-nodes!
  const ingestX = lerp(240, 128, splitP)
  const sinkX = lerp(916, 1024, splitP)
  const cy = 368

  // The 3 pipelined sub-nodes emerge from the Monolith center (640, 368) to crisp parallel/serial stages!
  const subNodes = [
    {
      id: 'tok',
      sym: 'T',
      name: 'Tokenizer',
      col: tokens.blue,
      tx: 410,
      ty: 244,
    },
    {
      id: 'simd',
      sym: 'SIMD',
      name: 'Vector Kernel',
      col: tokens.gold,
      tx: 640,
      ty: 368,
    },
    {
      id: 'cache',
      sym: 'C',
      name: 'Cache Writer',
      col: tokens.green,
      tx: 870,
      ty: 492,
    },
  ] as const

  const subPos = subNodes.map((sn, i) => {
    const p = staggeredSmooth(c, 0.24 + i * 0.05, 0.34)
    return {
      ...sn,
      x: lerp(640, sn.tx, p),
      y: lerp(cy, sn.ty, p),
      w: lerp(206, 148, p),
      h: lerp(96, 78, p),
    }
  })

  // Expanded pipeline cubic wires (drawn cleanly via Manim `Create` stroke-dashoffset!).
  const expandedEdges = [
    { d: `M ${ingestX + 132} ${cy} C ${ingestX + 190} ${cy}, ${subPos[0]!.x - 134} ${subPos[0]!.y}, ${subPos[0]!.x - subPos[0]!.w * 0.5} ${subPos[0]!.y}`, col: tokens.blue, stage: 0 },
    { d: `M ${ingestX + 132} ${cy} L ${subPos[1]!.x - subPos[1]!.w * 0.5} ${subPos[1]!.y}`, col: tokens.teal, stage: 0 },
    { d: `M ${subPos[0]!.x + subPos[0]!.w * 0.5} ${subPos[0]!.y} C ${subPos[0]!.x + 130} ${subPos[0]!.y}, ${subPos[1]!.x - 125} ${subPos[1]!.y}, ${subPos[1]!.x - subPos[1]!.w * 0.5} ${subPos[1]!.y}`, col: tokens.gold, stage: 1 },
    { d: `M ${subPos[1]!.x + subPos[1]!.w * 0.5} ${subPos[1]!.y} C ${subPos[1]!.x + 125} ${subPos[1]!.y}, ${subPos[2]!.x - 130} ${subPos[2]!.y}, ${subPos[2]!.x - subPos[2]!.w * 0.5} ${subPos[2]!.y}`, col: tokens.green, stage: 2 },
    { d: `M ${subPos[1]!.x + subPos[1]!.w * 0.5} ${subPos[1]!.y} L ${sinkX} ${cy}`, col: tokens.gold, stage: 2 },
    { d: `M ${subPos[2]!.x + subPos[2]!.w * 0.5} ${subPos[2]!.y} C ${subPos[2]!.x + 125} ${subPos[2]!.y}, ${sinkX - 64} ${cy}, ${sinkX} ${cy}`, col: tokens.green, stage: 3 },
  ] as const

  const phaseLabel =
    c < 0.24
      ? 'Monolith · 3 nodes'
      : c < 0.64
        ? 'ReplacementTransform · splitting macro node'
        : 'ShowPassingFlash · +2 nodes · +4 edges · 3.1× throughput'

  const ambientPulse = ((nowS * 0.45) % 2.4) / 0.85
  const ambFlash = ambientPulse >= 0 && ambientPulse <= 1 ? manimSmooth(ambientPulse) : 0

  return (
    <g>
      {/* Header Equation & Telemetry */}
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
        M ↦ T ∘ SIMD ∘ C
        <tspan
          dx="18"
          fontFamily='"IBM Plex Mono", ui-monospace, monospace'
          fontStyle="normal"
          fontSize={12.5}
          fill={c >= 0.64 ? tokens.green : tokens.gold}
        >
          {phaseLabel}
        </tspan>
      </text>

      {/* Original Macro Wires (fade cleanly during split) */}
      {macroOpacity > 0.01 && (
        <g opacity={macroOpacity}>
          {[
            `M ${ingestX + 132} ${cy} L ${640 - 103} ${cy}`,
            `M ${640 + 103} ${cy} L ${sinkX} ${cy}`,
          ].map((d, i) => (
            <g key={i}>
              <path d={d} fill="none" stroke={tokens.blue} strokeWidth={2.3} strokeOpacity={0.8} />
              {ambFlash > 0 && <PassingFlash d={d} progress={ambFlash} color={tokens.yellow} width={3.2} />}
            </g>
          ))}
        </g>
      )}

      {/* Expanded Sub-Pipeline Wires Drawn via Manim `Create` + Celebratory `ShowPassingFlash` Wave */}
      {wireCreateP > 0.01 && (
        <g>
          {expandedEdges.map((edge, idx) => {
            const drawP = staggeredSmooth(wireCreateP, idx * 0.07, 0.65)
            const waveLocal = waveP > 0 ? clamp01((waveP - edge.stage * 0.18) / 0.44) : 0
            return (
              <g key={idx}>
                <path
                  d={edge.d}
                  fill="none"
                  stroke={edge.col}
                  strokeWidth={2.2}
                  strokeOpacity={0.82}
                  pathLength={1}
                  strokeDasharray="1"
                  strokeDashoffset={1 - drawP}
                />
                {waveLocal > 0 && waveLocal < 1 && (
                  <PassingFlash d={edge.d} progress={manimSmooth(waveLocal)} color={tokens.yellow} width={3.8} lengthFraction={0.28} />
                )}
              </g>
            )
          })}
        </g>
      )}

      {/* Cleave Indicate Halo right as the Monolith splits! */}
      {splitP > 0.05 && splitP < 0.72 && (
        <IndicateRing cx={640} cy={cy} baseR={72} progress={clamp01((splitP - 0.05) / 0.67)} color={tokens.gold} />
      )}

      {/* Original Monolith Macro Card (fades out cleanly as sub-nodes emerge) */}
      {macroOpacity > 0.01 && (
        <g opacity={macroOpacity}>
          <rect
            x={640 - 103}
            y={cy - 48}
            width={206}
            height={96}
            rx={16}
            fill={tokens.nodeFill}
            stroke={tokens.gold}
            strokeWidth={2.1}
            filter={!isPaper ? 'url(#studio-soft-glow)' : undefined}
          />
          <MathSymbol x={640} y={cy - 12} base="M" size={24} fill={tokens.ink} />
          <text
            x={640}
            y={cy + 18}
            textAnchor="middle"
            fill={tokens.inkMuted}
            fontFamily='"STIX Two Text", Georgia, serif'
            fontStyle="italic"
            fontSize={13.5}
          >
            Monolith Processor
          </text>
        </g>
      )}

      {/* Emergent 3 Pipelined Sub-Nodes (`ReplacementTransform`) */}
      {subOpacity > 0.01 && (
        <g opacity={subOpacity}>
          {subPos.map((sn) => (
            <g key={sn.id}>
              <rect
                x={sn.x - sn.w * 0.5}
                y={sn.y - sn.h * 0.5}
                width={sn.w}
                height={sn.h}
                rx={14}
                fill={tokens.nodeFill}
                stroke={sn.col}
                strokeWidth={2.0}
                filter={!isPaper ? 'url(#studio-soft-glow)' : undefined}
              />
              <MathSymbol x={sn.x} y={sn.y - 10} base={sn.sym} size={20} fill={tokens.ink} />
              <text
                x={sn.x}
                y={sn.y + 15}
                textAnchor="middle"
                fill={tokens.inkMuted}
                fontFamily='"STIX Two Text", Georgia, serif'
                fontStyle="italic"
                fontSize={13}
              >
                {sn.name}
              </text>
            </g>
          ))}
        </g>
      )}

      {/* Persistent Ingest & Sink Endpoint Nodes */}
      {[
        { x: ingestX, sym: 'In', name: 'Stream Ingest', col: tokens.blue },
        { x: sinkX, sym: 'Out', name: 'Event Sink', col: tokens.purple },
      ].map((nd) => (
        <g key={nd.name}>
          <rect
            x={nd.x}
            y={cy - 42}
            width={132}
            height={84}
            rx={14}
            fill={tokens.nodeFill}
            stroke={nd.col}
            strokeWidth={1.9}
            filter={!isPaper ? 'url(#studio-soft-glow)' : undefined}
          />
          <MathSymbol x={nd.x + 66} y={cy - 10} base={nd.sym} size={21} fill={tokens.ink} />
          <text
            x={nd.x + 66}
            y={cy + 16}
            textAnchor="middle"
            fill={tokens.inkMuted}
            fontFamily='"STIX Two Text", Georgia, serif'
            fontStyle="italic"
            fontSize={13}
          >
            {nd.name}
          </text>
        </g>
      ))}

      {/* Diff Telemetry Pill once split completes */}
      {c >= 0.62 && (
        <KnockoutPill
          x={640}
          y={585}
          text="+2 nodes · +4 edges · 3.1× pipelined throughput"
          color={tokens.green}
          tokens={tokens}
          opacity={clamp01((c - 0.62) / 0.18)}
          minWidth={290}
        />
      )}
    </g>
  )
}
