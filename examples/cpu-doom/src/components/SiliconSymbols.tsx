import React from 'react'

export type GateKind = 'XOR' | 'AND' | 'OR' | 'NAND' | 'NOT'

interface RealLogicGateProps {
  readonly x: number
  readonly y: number
  readonly kind: GateKind
  readonly label: string
  readonly outHigh: boolean
  readonly faulted?: boolean
  readonly onClick?: (e: React.MouseEvent) => void
}

/** Authentic curved IEEE logic gate schematic symbol (XOR / AND / OR / NAND / NOT). */
export function RealLogicGate({
  x,
  y,
  kind,
  label,
  outHigh,
  faulted = false,
  onClick,
}: RealLogicGateProps): React.JSX.Element {
  const stroke = faulted ? '#fbbf24' : outHigh ? '#38bdf8' : '#64748b'
  const fill = faulted ? 'rgba(251,191,36,0.16)' : outHigh ? 'rgba(56,189,248,0.14)' : '#0f172a'

  let bodyPath = ''
  let hasBubble = false
  let hasXorArc = false
  if (kind === 'AND' || kind === 'NAND') {
    bodyPath = 'M 0 0 L 22 0 A 16 16 0 0 1 22 32 L 0 32 Z'
    hasBubble = kind === 'NAND'
  } else if (kind === 'OR' || kind === 'XOR') {
    bodyPath = 'M 0 0 C 12 0, 26 4, 38 16 C 26 28, 12 32, 0 32 C 8 22, 8 10, 0 0 Z'
    hasXorArc = kind === 'XOR'
  } else {
    bodyPath = 'M 0 2 L 30 16 L 0 30 Z'
    hasBubble = true
  }

  const outX = hasBubble ? 42 : 38

  return (
    <g
      transform={`translate(${x}, ${y})`}
      style={onClick ? { cursor: 'pointer' } : undefined}
      onClick={onClick}
    >
      {/* Input pins */}
      {kind === 'NOT' ? (
        <line x1={-10} y1={16} x2={0} y2={16} stroke={stroke} strokeWidth={1.3} />
      ) : (
        <>
          <line x1={-10} y1={9} x2={4} y2={9} stroke={stroke} strokeWidth={1.3} />
          <line x1={-10} y1={23} x2={4} y2={23} stroke={stroke} strokeWidth={1.3} />
        </>
      )}
      {hasXorArc && (
        <path d="M -4 0 C 4 10, 4 22, -4 32" fill="none" stroke={stroke} strokeWidth={1.5} strokeLinecap="round" />
      )}
      <path d={bodyPath} fill={fill} stroke={stroke} strokeWidth={1.5} strokeLinejoin="round" />
      {hasBubble && (
        <circle cx={kind === 'NOT' ? 33.5 : 41.5} cy={16} r={3.2} fill="#070c18" stroke={stroke} strokeWidth={1.4} />
      )}
      {/* Output pin + glowing state dot */}
      <line x1={outX + (hasBubble ? 3 : 0)} y1={16} x2={outX + 11} y2={16} stroke={stroke} strokeWidth={1.3} />
      <circle cx={outX + 11} cy={16} r={2.2} fill={faulted ? '#fbbf24' : outHigh ? '#38bdf8' : '#334155'} />
      <text x={17} y={18.5} textAnchor="middle" fill="#f8fafc" fontFamily="var(--font-mono)" fontSize={6.5} fontWeight={700}>
        {kind}
      </text>
      <text x={19} y={42} textAnchor="middle" fill={faulted ? '#fbbf24' : '#94a3b8'} fontFamily="var(--font-mono)" fontSize={5.8}>
        {label}
      </text>
    </g>
  )
}

interface RealMosfetProps {
  readonly x: number
  readonly y: number
  readonly kind: 'pMOS' | 'nMOS'
  readonly name: string
  readonly gateLabel: string
  readonly gateVal: number
  readonly conducts: boolean
  readonly cut?: boolean
  readonly pulsePhase: number
  readonly onClick?: (e: React.MouseEvent) => void
}

/**
 * Authentic physical IEEE Enhancement-Mode MOSFET Schematic Symbol:
 * Polysilicon Gate bar + SiO2 oxide insulating gap + 3-segment channel (D / Bulk / S)
 * + pMOS inversion bubble + substrate polarity arrow + live carrier flow / physical cut gap!
 */
export function RealMosfet({
  x,
  y,
  kind,
  name,
  gateLabel,
  gateVal,
  conducts,
  cut = false,
  pulsePhase,
  onClick,
}: RealMosfetProps): React.JSX.Element {
  const isP = kind === 'pMOS'
  const chColor = cut
    ? '#fbbf24'
    : conducts
      ? isP
        ? '#fb7185'
        : '#38bdf8'
      : '#475569'
  const gateColor = gateVal === 1 ? '#38bdf8' : '#94a3b8'
  const carrierY = isP ? 2 + pulsePhase * 16 : 18 - pulsePhase * 16

  return (
    <g
      transform={`translate(${x}, ${y})`}
      style={onClick ? { cursor: 'pointer' } : undefined}
      onClick={onClick}
    >
      {/* Interactive invisible hit pad + subtle die well box */}
      <rect
        x={-4}
        y={-1}
        width={42}
        height={22}
        rx={3}
        fill={cut ? 'rgba(251,191,36,0.14)' : conducts ? (isP ? 'rgba(244,63,94,0.11)' : 'rgba(56,189,248,0.10)') : 'rgba(15,23,42,0.55)'}
        stroke={cut ? '#fbbf24' : conducts ? chColor : '#334155'}
        strokeOpacity={cut ? 0.9 : 0.45}
        strokeWidth={cut ? 0.85 : 0.55}
        strokeDasharray={cut ? '2 1.2' : undefined}
      />

      {/* Gate lead + pMOS inversion bubble + polysilicon Gate vertical plate */}
      <line x1={-2} y1={10} x2={isP ? 5.5 : 8.5} y2={10} stroke={gateColor} strokeWidth={1.0} />
      {isP && <circle cx={7.0} cy={10} r={1.6} fill="#070c18" stroke={gateColor} strokeWidth={0.85} />}
      <line x1={9.2} y1={3.5} x2={9.2} y2={16.5} stroke={gateColor} strokeWidth={1.25} />

      {/* SiO2 Gate Oxide Insulating Gap (x=9.2 .. 12.2) */}
      {/* 3-segment Enhancement-Mode Silicon Channel (Drain / Bulk / Source) */}
      <line x1={12.4} y1={3.0} x2={12.4} y2={6.8} stroke={chColor} strokeWidth={1.2} />
      <line x1={12.4} y1={8.4} x2={12.4} y2={11.6} stroke={chColor} strokeWidth={1.2} />
      <line x1={12.4} y1={13.2} x2={12.4} y2={17.0} stroke={chColor} strokeWidth={1.2} />

      {/* Drain (top) & Source (bottom) metallic terminals */}
      <path d="M 12.4 4.8 L 19.5 4.8 L 19.5 0" fill="none" stroke={chColor} strokeWidth={1.05} />
      <path d="M 12.4 15.2 L 19.5 15.2 L 19.5 20" fill="none" stroke={chColor} strokeWidth={1.05} />
      {/* Bulk arrow indicating pMOS (outward) vs nMOS (inward) */}
      <line x1={12.4} y1={10} x2={19.5} y2={10} stroke={chColor} strokeWidth={0.8} />
      <polygon
        points={isP ? '16.8,10 14.5,8.6 14.5,11.4' : '13.2,10 15.5,8.6 15.5,11.4'}
        fill={chColor}
      />

      {/* Animated carrier flow glow inside conducting channel OR physical red laser cut X! */}
      {conducts && !cut && (
        <circle cx={19.5} cy={carrierY} r={1.6} fill="#ffffff" stroke={chColor} strokeWidth={0.6} />
      )}
      {cut && (
        <g stroke="#fbbf24" strokeWidth={1.15}>
          <line x1={16.5} y1={2.5} x2={22.5} y2={7.5} />
          <line x1={22.5} y1={2.5} x2={16.5} y2={7.5} />
        </g>
      )}

      {/* Compact crisp telemetry label */}
      <text x={22.5} y={7.2} fill={cut ? '#fde68a' : '#f8fafc'} fontFamily="var(--font-mono)" fontSize={3.6} fontWeight={700}>
        {name}
      </text>
      <text x={22.5} y={12.2} fill={chColor} fontFamily="var(--font-mono)" fontSize={3.1} fontWeight={600}>
        {cut ? 'CUT·HiZ' : conducts ? 'ON' : 'OFF'}
      </text>
      <text x={22.5} y={17.0} fill="#94a3b8" fontFamily="var(--font-mono)" fontSize={2.9}>
        {gateLabel}={gateVal}
      </text>
    </g>
  )
}
