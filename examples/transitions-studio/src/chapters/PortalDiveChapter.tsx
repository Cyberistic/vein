// Chapter III: 4-Level Recursive van Wijk & Nuij (2003) Portal Dive
//   L0 8-Bit CPU -> L1 4-Bit ALU -> L2 Full Adder -> L3 CMOS Transistors
// Every deeper level lives physically inside its parent portal node's border at scale = 0.25x,
// so zooming in smoothly expands the portal border into a translucent frame with zero visual jump!

import { MathSymbol, PassingFlash } from '../components/StudioPrimitives.tsx'
import {
  clamp01,
  evalCameraFlight,
  manimSmooth,
  planCameraFlight,
  type StudioTokens,
} from '../math/motion.ts'

const LEVEL_NAMES = ['L0 · 8-Bit CPU', 'L1 · 4-Bit ALU', 'L2 · Full Adder', 'L3 · CMOS Transistors'] as const
const PORTAL_SCALE = 0.25 // Each nested level fits cleanly at 1/4 scale inside its parent portal box!

// Pre-planned van Wijk & Nuij (2003) smooth camera flights across the 4 recursive zoom depths (w = 1280 -> 320 -> 80 -> 20).
const FLIGHTS = [
  planCameraFlight({ cx: 640, cy: 368, w: 1280 }, { cx: 640, cy: 368, w: 1280 * PORTAL_SCALE }, 1.42),
  planCameraFlight({ cx: 640, cy: 368, w: 1280 * PORTAL_SCALE }, { cx: 640, cy: 368, w: 1280 * PORTAL_SCALE * PORTAL_SCALE }, 1.42),
  planCameraFlight(
    { cx: 640, cy: 368, w: 1280 * PORTAL_SCALE * PORTAL_SCALE },
    { cx: 640, cy: 368, w: 1280 * PORTAL_SCALE * PORTAL_SCALE * PORTAL_SCALE },
    1.42,
  ),
] as const

interface PortalDiveChapterProps {
  readonly t: number
  readonly nowS: number
  readonly tokens: StudioTokens
  readonly isPaper: boolean
  readonly onJumpT: (nextT: number) => void
}

export function PortalDiveChapter({ t, nowS, tokens, isPaper, onJumpT }: PortalDiveChapterProps) {
  const depthFloat = clamp01(t) * 3 // 0..3 continuous depth
  const seg = Math.min(2, Math.floor(depthFloat))
  const localT = manimSmooth(depthFloat - seg)
  const cam = evalCameraFlight(FLIGHTS[seg]!, localT)
  const zoom = 1280 / cam.w // 1x -> 4x -> 16x -> 64x!

  // Smooth opacity envelopes for each semantic depth so nested borders reveal cleanly ahead of arrival.
  const opL0 = clamp01(1 - Math.max(0, depthFloat - 0.55) / 0.55)
  const opL1 = clamp01(0.45 + Math.min(0.55, depthFloat * 0.75)) * clamp01(1 - Math.max(0, depthFloat - 1.55) / 0.55)
  const opL2 = clamp01((depthFloat - 0.25) / 0.75) * clamp01(1 - Math.max(0, depthFloat - 2.55) / 0.55)
  const opL3 = clamp01((depthFloat - 1.35) / 0.75)

  const activeDepthIdx = Math.round(depthFloat)
  const pulseP = ((nowS * 0.5) % 2.0) / 0.9
  const flashP = pulseP >= 0 && pulseP <= 1 ? manimSmooth(pulseP) : 0

  return (
    <g>
      {/* Semantic Breadcrumb & van Wijk Zoom Telemetry (Fixed in screen-stage coords!) */}
      <g style={{ userSelect: 'none' }}>
        <text
          x={640}
          y={44}
          textAnchor="middle"
          fill={tokens.inkMuted}
          fontFamily='"STIX Two Text", Georgia, serif'
          fontStyle="italic"
          fontSize={17.5}
        >
          {LEVEL_NAMES.map((label, idx) => (
            <tspan
              key={label}
              fill={idx === activeDepthIdx ? tokens.blue : idx < activeDepthIdx ? tokens.ink : tokens.inkMuted}
              fontWeight={idx === activeDepthIdx ? 600 : 400}
              style={{ cursor: 'pointer' }}
              onClick={() => onJumpT(idx / 3)}
            >
              {idx > 0 ? '   ›   ' : ''}
              {label}
            </tspan>
          ))}
        </text>
        <text
          x={640}
          y={66}
          textAnchor="middle"
          fill={tokens.gold}
          fontFamily='"IBM Plex Mono", ui-monospace, monospace'
          fontSize={11.5}
        >
          {`van Wijk–Nuij hyperbolic flight · zoom ${zoom.toFixed(2)}× · click any breadcrumb to dive/ascend`}
        </text>
      </g>

      {/* Recursive Nested Portal Hierarchy transformed continuously by van Wijk camera zoom! */}
      <g transform={`translate(640, 368) scale(${zoom.toFixed(4)}) translate(-640, -368)`}>
        {/* =============================================================== */}
        {/* LEVEL 0: 8-Bit CPU (outermost level, scale = 1.0)               */}
        {/* =============================================================== */}
        {opL0 > 0.01 && (
          <g opacity={opL0}>
            {/* CPU Inter-block Buses */}
            {[
              'M 276 266 L 460 266 L 460 320 L 496 320',
              'M 276 470 L 460 470 L 460 416 L 496 416',
              'M 784 320 L 948 320 L 948 266 L 1004 266',
              'M 784 416 L 948 416 L 948 470 L 1004 470',
            ].map((d, i) => (
              <g key={i}>
                <path d={d} fill="none" stroke={tokens.blue} strokeWidth={2.2} strokeOpacity={0.72} />
                {flashP > 0 && <PassingFlash d={d} progress={flashP} color={tokens.yellow} width={3.2} />}
              </g>
            ))}

            {/* Surrounding CPU Blocks */}
            {[
              { x: 112, y: 222, w: 164, h: 88, sym: 'Φ₀', name: 'Clock & Control', col: tokens.blue },
              { x: 112, y: 426, w: 164, h: 88, sym: 'IR', name: 'Instruction Decode', col: tokens.purple },
              { x: 1004, y: 222, w: 164, h: 88, sym: 'RF', name: 'Register File', col: tokens.green },
              { x: 1004, y: 426, w: 164, h: 88, sym: 'BUS', name: 'Memory Bus', col: tokens.teal },
            ].map((b) => (
              <g key={b.name}>
                <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={14} fill={tokens.nodeFill} stroke={b.col} strokeWidth={1.8} />
                <MathSymbol x={b.x + b.w * 0.5} y={b.y + 32} base={b.sym} size={21} fill={tokens.ink} />
                <text
                  x={b.x + b.w * 0.5}
                  y={b.y + 62}
                  textAnchor="middle"
                  fill={tokens.inkMuted}
                  fontFamily='"STIX Two Text", Georgia, serif'
                  fontStyle="italic"
                  fontSize={13}
                >
                  {b.name}
                </text>
              </g>
            ))}

            {/* L0 Portal Frame: 4-Bit ALU (centered at 640, 368 — size 288 x 192!) */}
            <rect
              x={496}
              y={272}
              width={288}
              height={192}
              rx={18}
              fill={tokens.slabFill}
              stroke={tokens.gold}
              strokeWidth={2.2 / Math.max(1, zoom * 0.45)}
              strokeDasharray={depthFloat > 0.35 ? '6 4' : undefined}
            />
            <text
              x={512}
              y={292}
              fill={tokens.gold}
              fontFamily='"STIX Two Text", Georgia, serif'
              fontStyle="italic"
              fontWeight={600}
              fontSize={14}
            >
              4-Bit ALU
            </text>
          </g>
        )}

        {/* =============================================================== */}
        {/* LEVEL 1: 4-Bit ALU (nested cleanly at 0.25x inside L0 portal!)  */}
        {/* =============================================================== */}
        <g transform={`translate(640, 368) scale(${PORTAL_SCALE}) translate(-640, -368)`}>
          {opL1 > 0.01 && (
            <g opacity={opL1}>
              {/* Translucent Outer Compound Frame of 4-Bit ALU */}
              <rect
                x={124}
                y={156}
                width={1032}
                height={424}
                rx={24}
                fill={tokens.slabFill}
                stroke={tokens.gold}
                strokeOpacity={0.55}
                strokeWidth={2.2}
                strokeDasharray="10 7"
              />
              <text
                x={152}
                y={188}
                fill={tokens.gold}
                fontFamily='"STIX Two Text", Georgia, serif'
                fontStyle="italic"
                fontWeight={600}
                fontSize={19}
              >
                L1 · 4-Bit Arithmetic Logic Unit
              </text>

              {/* L1 Internal Wires */}
              {[
                'M 340 278 L 496 278 L 496 322',
                'M 340 458 L 496 458 L 496 414',
                'M 784 322 L 940 322 L 940 278',
                'M 784 414 L 940 414 L 940 458',
              ].map((d, i) => (
                <g key={i}>
                  <path d={d} fill="none" stroke={tokens.gold} strokeWidth={2.3} strokeOpacity={0.8} />
                  {flashP > 0 && <PassingFlash d={d} progress={flashP} color={tokens.blue} width={3.6} />}
                </g>
              ))}

              {/* L1 Surrounding Sub-Blocks */}
              {[
                { x: 174, y: 234, w: 166, h: 88, sym: 'MUX', name: 'Operand Select', col: tokens.blue },
                { x: 174, y: 414, w: 166, h: 88, sym: 'CLA', name: 'Carry Lookahead', col: tokens.purple },
                { x: 940, y: 234, w: 166, h: 88, sym: 'Z=0', name: 'Zero Flag', col: tokens.green },
                { x: 940, y: 414, w: 166, h: 88, sym: 'C₄', name: 'Carry Out', col: tokens.teal },
              ].map((b) => (
                <g key={b.name}>
                  <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={14} fill={tokens.nodeFill} stroke={b.col} strokeWidth={2} />
                  <MathSymbol x={b.x + b.w * 0.5} y={b.y + 31} base={b.sym} size={20} fill={tokens.ink} />
                  <text
                    x={b.x + b.w * 0.5}
                    y={b.y + 61}
                    textAnchor="middle"
                    fill={tokens.inkMuted}
                    fontFamily='"STIX Two Text", Georgia, serif'
                    fontStyle="italic"
                    fontSize={13.5}
                  >
                    {b.name}
                  </text>
                </g>
              ))}

              {/* L1 Portal Frame: Full Adder (centered at 640, 368 — size 288 x 192!) */}
              <rect
                x={496}
                y={272}
                width={288}
                height={192}
                rx={18}
                fill={tokens.slabFill}
                stroke={tokens.blue}
                strokeWidth={2.4}
                strokeDasharray="7 5"
              />
              <text
                x={514}
                y={296}
                fill={tokens.blue}
                fontFamily='"STIX Two Text", Georgia, serif'
                fontStyle="italic"
                fontWeight={600}
                fontSize={15}
              >
                Full Adder · Bit 0
              </text>
            </g>
          )}

          {/* =============================================================== */}
          {/* LEVEL 2: Full Adder (nested cleanly at 0.25x inside L1 portal!) */}
          {/* =============================================================== */}
          <g transform={`translate(640, 368) scale(${PORTAL_SCALE}) translate(-640, -368)`}>
            {opL2 > 0.01 && (
              <g opacity={opL2}>
                <rect
                  x={124}
                  y={128}
                  width={1032}
                  height={480}
                  rx={24}
                  fill={tokens.slabFill}
                  stroke={tokens.blue}
                  strokeOpacity={0.55}
                  strokeWidth={2.4}
                  strokeDasharray="10 7"
                />
                <text
                  x={152}
                  y={162}
                  fill={tokens.blue}
                  fontFamily='"STIX Two Text", Georgia, serif'
                  fontStyle="italic"
                  fontWeight={600}
                  fontSize={19}
                >
                  L2 · 1-Bit Full Adder Gate Network
                </text>

                {[
                  'M 332 270 L 496 270 L 496 322',
                  'M 332 466 L 496 466 L 496 414',
                  'M 784 322 L 948 322 L 948 270',
                  'M 784 414 L 948 414 L 948 466',
                ].map((d, i) => (
                  <g key={i}>
                    <path d={d} fill="none" stroke={tokens.teal} strokeWidth={2.4} strokeOpacity={0.82} />
                    {flashP > 0 && <PassingFlash d={d} progress={flashP} color={tokens.yellow} width={3.6} />}
                  </g>
                ))}

                {[
                  { x: 172, y: 226, w: 160, h: 88, sym: 'A ⊕ B', name: 'XOR₁ Gate', col: tokens.blue },
                  { x: 172, y: 422, w: 160, h: 88, sym: 'A · B', name: 'AND₁ Carry', col: tokens.purple },
                  { x: 948, y: 226, w: 160, h: 88, sym: 'SUM', name: 'XOR₂ Output', col: tokens.green },
                  { x: 948, y: 422, w: 160, h: 88, sym: 'C_out', name: 'OR Carry Merge', col: tokens.gold },
                ].map((b) => (
                  <g key={b.name}>
                    <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={14} fill={tokens.nodeFill} stroke={b.col} strokeWidth={2.1} />
                    <MathSymbol x={b.x + b.w * 0.5} y={b.y + 31} base={b.sym} size={19} fill={tokens.ink} />
                    <text
                      x={b.x + b.w * 0.5}
                      y={b.y + 61}
                      textAnchor="middle"
                      fill={tokens.inkMuted}
                      fontFamily='"STIX Two Text", Georgia, serif'
                      fontStyle="italic"
                      fontSize={13.5}
                    >
                      {b.name}
                    </text>
                  </g>
                ))}

                {/* L2 Portal Frame: CMOS NAND Cell */}
                <rect
                  x={496}
                  y={272}
                  width={288}
                  height={192}
                  rx={18}
                  fill={tokens.slabFill}
                  stroke={tokens.green}
                  strokeWidth={2.5}
                  strokeDasharray="7 5"
                />
                <text
                  x={514}
                  y={296}
                  fill={tokens.green}
                  fontFamily='"STIX Two Text", Georgia, serif'
                  fontStyle="italic"
                  fontWeight={600}
                  fontSize={15}
                >
                  CMOS NAND₂ Cell
                </text>
              </g>
            )}

            {/* =============================================================== */}
            {/* LEVEL 3: CMOS Transistors (nested cleanly at 0.25x inside L2!)  */}
            {/* =============================================================== */}
            <g transform={`translate(640, 368) scale(${PORTAL_SCALE}) translate(-640, -368)`}>
              {opL3 > 0.01 && (
                <g opacity={opL3}>
                  <rect
                    x={160}
                    y={136}
                    width={960}
                    height={464}
                    rx={24}
                    fill={tokens.slabFill}
                    stroke={tokens.green}
                    strokeOpacity={0.55}
                    strokeWidth={2.4}
                    strokeDasharray="10 7"
                  />
                  <text
                    x={190}
                    y={170}
                    fill={tokens.green}
                    fontFamily='"STIX Two Text", Georgia, serif'
                    fontStyle="italic"
                    fontWeight={600}
                    fontSize={19}
                  >
                    L3 · CMOS 4-Transistor NAND₂ Silicon Schematic
                  </text>

                  {/* Vdd Power Rail & GND Rail */}
                  <line x1={320} y1={212} x2={960} y2={212} stroke={tokens.red} strokeWidth={3} />
                  <MathSymbol x={286} y={212} base="V" sub="DD" size={18} fill={tokens.red} />
                  <line x1={320} y1={542} x2={960} y2={542} stroke={tokens.inkMuted} strokeWidth={3} />
                  <MathSymbol x={286} y={542} base="GND" size={14} fill={tokens.inkMuted} italic={false} />

                  {/* Pull-up parallel PMOS network & Pull-down series NMOS network */}
                  {[
                    'M 480 212 L 480 264 M 480 330 L 480 374',
                    'M 720 212 L 720 264 M 720 330 L 720 374',
                    'M 480 374 L 930 374',
                    'M 600 374 L 600 410 M 600 462 L 600 488 M 600 526 L 600 542',
                  ].map((d, i) => (
                    <path key={i} d={d} fill="none" stroke={tokens.blue} strokeWidth={2.4} />
                  ))}

                  {/* PMOS P1 & P2 Transistor Cards (with gate inversion bubbles) */}
                  {[
                    { cx: 480, cy: 296, sym: 'P₁', label: 'PMOS · Gate A' },
                    { cx: 720, cy: 296, sym: 'P₂', label: 'PMOS · Gate B' },
                  ].map((tr) => (
                    <g key={tr.sym}>
                      <rect x={tr.cx - 66} y={tr.cy - 32} width={132} height={64} rx={12} fill={tokens.nodeFill} stroke={tokens.gold} strokeWidth={2.1} />
                      <circle cx={tr.cx - 72} cy={tr.cy} r={5.5} fill={tokens.bg} stroke={tokens.gold} strokeWidth={2} />
                      <MathSymbol x={tr.cx} y={tr.cy - 6} base={tr.sym} size={19} fill={tokens.ink} />
                      <text x={tr.cx} y={tr.cy + 16} textAnchor="middle" fill={tokens.inkMuted} fontFamily='"IBM Plex Mono", monospace' fontSize={10.5}>
                        {tr.label}
                      </text>
                    </g>
                  ))}

                  {/* NMOS N1 & N2 Series Pull-down Transistors */}
                  {[
                    { cx: 600, cy: 432, sym: 'N₁', label: 'NMOS · Gate A' },
                    { cx: 600, cy: 506, sym: 'N₂', label: 'NMOS · Gate B' },
                  ].map((tr) => (
                    <g key={tr.sym}>
                      <rect x={tr.cx - 78} y={tr.cy - 24} width={156} height={48} rx={11} fill={tokens.nodeFill} stroke={tokens.blue} strokeWidth={2.1} />
                      <MathSymbol x={tr.cx - 42} y={tr.cy} base={tr.sym} size={18} fill={tokens.ink} />
                      <text x={tr.cx + 20} y={tr.cy + 1} textAnchor="middle" dominantBaseline="central" fill={tokens.inkMuted} fontFamily='"IBM Plex Mono", monospace' fontSize={10.5}>
                        {tr.label}
                      </text>
                    </g>
                  ))}

                  {/* Output Node Y = ¬(A·B) */}
                  <circle cx={940} cy={374} r={10} fill={tokens.green} filter={!isPaper ? 'url(#studio-glow)' : undefined} />
                  <MathSymbol x={1012} y={374} base="Y = ¬(A·B)" size={19} fill={tokens.green} />
                </g>
              )}
            </g>
          </g>
        </g>
      </g>
    </g>
  )
}
