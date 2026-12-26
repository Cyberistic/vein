// Crisp Mint-Cyan Crystallization Reticle (`#7FE8C9`) foreshadowing on the Right Focal Hub
// (visible at crystallize=0.12 matching concept_01) expanding smoothly into the full Manim
// `#0A0D12` dotted blackboard & `STIX Two Text` vector node graph as crystallize -> 1.00.

import type { VascularSimState } from '../sim/vascularSim.ts'

export interface ScreenPt {
  readonly x: number
  readonly y: number
}

export interface ManimOverlayProps {
  readonly sim: VascularSimState
  readonly nodePts: readonly ScreenPt[]
  readonly width: number
  readonly height: number
  readonly crystallize: number
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-4, edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

export function ManimGraphOverlay({
  sim,
  nodePts,
  width,
  height,
  crystallize,
}: ManimOverlayProps) {
  // Mint-cyan reticle foreshadowing appears cleanly around Right Focal Hub even at crystallize = 0.08..0.15!
  const reticleAlpha = smoothstep(0.02, 0.12, crystallize) * (1 - smoothstep(0.86, 0.99, crystallize) * 0.45)
  const dotsOpacity = smoothstep(0.32, 0.92, crystallize)
  const wireReveal = smoothstep(0.26, 0.88, crystallize)
  const nodeReveal = smoothstep(0.32, 0.92, crystallize)
  const labelReveal = smoothstep(0.42, 0.92, crystallize)

  if (reticleAlpha < 0.005 && dotsOpacity < 0.005) {
    return null
  }

  const focalIdx = 3 // Right Focal Coronary Hub
  const focalPt = nodePts[focalIdx]
  const focalNode = sim.nodes[focalIdx]
  const rotSlow = (sim.timeSec * 6.0) % 360

  return (
    <svg
      className="vascular-svg-overlay"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      data-testid="manim-overlay"
    >
      <defs>
        <pattern id="vascular-dots-minor" width="28" height="28" patternUnits="userSpaceOnUse">
          <circle cx="14" cy="14" r="1.0" fill="rgba(236, 239, 244, 0.20)" />
        </pattern>
        <pattern id="vascular-dots-major" width="112" height="112" patternUnits="userSpaceOnUse">
          <circle cx="14" cy="14" r="1.65" fill="rgba(88, 196, 221, 0.40)" />
        </pattern>
        <filter id="mint-glow" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="2.2" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* Precision Manim dotted blackboard fades in smoothly during Crystallize */}
      {dotsOpacity > 0.01 && (
        <g opacity={dotsOpacity}>
          <rect width={width} height={height} fill="url(#vascular-dots-minor)" />
          <rect width={width} height={height} fill="url(#vascular-dots-major)" />
        </g>
      )}

      {/* Iconic Mint-Cyan Geometric Crystallization Reticle around the Right Focal Arterial Hub */}
      {reticleAlpha > 0.01 && focalPt !== undefined && focalNode !== undefined && (
        <g
          transform={`translate(${focalPt.x.toFixed(1)}, ${focalPt.y.toFixed(1)})`}
          opacity={reticleAlpha}
          data-testid="focal-reticle"
        >
          {/* Crisp crosshair hairlines extending outward */}
          <line x1={-255} y1={0} x2={-98} y2={0} stroke="#7FE8C9" strokeOpacity={0.42} strokeWidth={0.95} />
          <line x1={98} y1={0} x2={255} y2={0} stroke="#7FE8C9" strokeOpacity={0.42} strokeWidth={0.95} />
          <line x1={0} y1={-245} x2={0} y2={-98} stroke="#7FE8C9" strokeOpacity={0.46} strokeWidth={0.95} />
          <line x1={0} y1={98} x2={0} y2={245} stroke="#7FE8C9" strokeOpacity={0.46} strokeWidth={0.95} />

          {/* Outer precision calibration ring */}
          <circle
            r={164 + focalNode.pulse * 4}
            fill="none"
            stroke="#7FE8C9"
            strokeOpacity={0.48}
            strokeWidth={1.0}
          />
          {/* Mid segmented glowing mint arc ring (slowly rotates like precision optics!) */}
          <g transform={`rotate(${rotSlow.toFixed(2)})`} filter="url(#mint-glow)">
            <circle
              r={126}
              fill="none"
              stroke="#9CF5DA"
              strokeOpacity={0.78}
              strokeWidth={1.25}
              strokeDasharray="135 44 82 56 165 48"
            />
            <circle
              r={104}
              fill="none"
              stroke="#7FE8C9"
              strokeOpacity={0.55}
              strokeWidth={0.9}
              strokeDasharray="48 22 96 34"
            />
          </g>

          {/* Radial calibration rays & tiny mint node endpoints matching concept_01 */}
          {[
            { ang: -42, len: 184 },
            { ang: 38, len: 176 },
            { ang: 68, len: 192 },
            { ang: 132, len: 168 },
            { ang: -138, len: 162 },
          ].map((ray, idx) => {
            const rad = (ray.ang * Math.PI) / 180
            const x0 = Math.cos(rad) * 104
            const y0 = Math.sin(rad) * 104
            const x1 = Math.cos(rad) * ray.len
            const y1 = Math.sin(rad) * ray.len
            return (
              <g key={idx}>
                <line
                  x1={x0.toFixed(1)}
                  y1={y0.toFixed(1)}
                  x2={x1.toFixed(1)}
                  y2={y1.toFixed(1)}
                  stroke="#7FE8C9"
                  strokeOpacity={0.46}
                  strokeWidth={0.95}
                />
                <circle cx={x1.toFixed(1)} cy={y1.toFixed(1)} r={2.4} fill="#A7F8DF" />
              </g>
            )
          })}

          {/* Inner hairline target ticks */}
          {[0, 90, 180, 270].map((deg) => {
            const rad = (deg * Math.PI) / 180
            return (
              <line
                key={deg}
                x1={(Math.cos(rad) * 120).toFixed(1)}
                y1={(Math.sin(rad) * 120).toFixed(1)}
                x2={(Math.cos(rad) * 134).toFixed(1)}
                y2={(Math.sin(rad) * 134).toFixed(1)}
                stroke="#A7F8DF"
                strokeOpacity={0.78}
                strokeWidth={1.2}
              />
            )
          })}
        </g>
      )}

      {/* Vector Manim arterial edges with `Create` stroke-draw + `ShowPassingFlash` pulses */}
      {wireReveal > 0.01 && (
        <g opacity={wireReveal}>
          {sim.tendrils.map((t) => {
            const p0 = nodePts[t.def.from]
            const p1 = nodePts[t.def.to]
            if (p0 === undefined || p1 === undefined) return null
            const mx = (p0.x + p1.x) * 0.5 + t.def.bowX * 90
            const my = (p0.y + p1.y) * 0.5 - t.def.bowY * 90
            const d = `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`
            const srcNode = sim.nodes[t.def.from]!
            const flashOffset = 100 - Math.max(0, Math.min(1, t.pulsePos)) * 100
            const lx = 0.25 * p0.x + 0.5 * mx + 0.25 * p1.x + (t.def.id === 'aorta-coronary' ? 42 : 0)
            const ly = 0.25 * p0.y + 0.5 * my + 0.25 * p1.y + (t.def.id === 'aorta-coronary' ? 16 : 0)

            return (
              <g key={t.def.id}>
                <path
                  d={d}
                  fill="none"
                  stroke={srcNode.def.accentHex}
                  strokeOpacity={0.34 + 0.52 * crystallize}
                  strokeWidth={1.75}
                  strokeLinecap="round"
                  pathLength={100}
                  strokeDasharray="100"
                  strokeDashoffset={(1 - wireReveal) * 100}
                />
                <path
                  d={d}
                  fill="none"
                  stroke="#F0AC5F"
                  strokeOpacity={0.86 * wireReveal}
                  strokeWidth={2.5}
                  strokeLinecap="round"
                  pathLength={100}
                  strokeDasharray="14 100"
                  strokeDashoffset={flashOffset}
                />
                {labelReveal > 0.35 && (
                  <g
                    transform={`translate(${lx.toFixed(1)}, ${ly.toFixed(1)})`}
                    opacity={(labelReveal - 0.35) / 0.65}
                  >
                    <rect
                      x={-(t.def.label.length * 3.1 + 8)}
                      y={-8.5}
                      width={t.def.label.length * 6.2 + 16}
                      height={17}
                      rx={8.5}
                      fill="#0A0D12"
                      fillOpacity={0.92}
                      stroke="rgba(236, 239, 244, 0.14)"
                      strokeWidth={0.8}
                    />
                    <text
                      textAnchor="middle"
                      dominantBaseline="central"
                      fill="#9AA6B8"
                      fontSize={9.5}
                      fontFamily='"IBM Plex Mono", monospace'
                    >
                      {t.def.label}
                    </text>
                  </g>
                )}
              </g>
            )
          })}
        </g>
      )}

      {/* Vector Manim node rings & STIX Two Text labels */}
      {nodeReveal > 0.01 && (
        <g opacity={nodeReveal}>
          {sim.nodes.map((n, i) => {
            const sp = nodePts[i]
            if (sp === undefined) return null
            const r = 56
            const pulseHalo = r + 5 + n.pulse * 11
            return (
              <g key={n.def.id} transform={`translate(${sp.x.toFixed(1)}, ${sp.y.toFixed(1)})`}>
                <circle
                  r={pulseHalo}
                  fill="none"
                  stroke={n.def.accentHex}
                  strokeOpacity={0.14 + n.pulse * 0.44}
                  strokeWidth={1.2}
                />
                <circle
                  r={r}
                  fill="#0B0F16"
                  fillOpacity={0.36 + 0.60 * crystallize}
                  stroke={n.def.accentHex}
                  strokeWidth={2.0}
                  pathLength={100}
                  strokeDasharray="100"
                  strokeDashoffset={(1 - nodeReveal) * 100}
                />
                {labelReveal > 0.02 && (
                  <g opacity={labelReveal}>
                    <text
                      y={-15}
                      textAnchor="middle"
                      fill={n.def.accentHex}
                      fontSize={16.5}
                      fontStyle="italic"
                      fontFamily='"STIX Two Text", Georgia, serif'
                    >
                      {n.def.symbol}
                    </text>
                    <text
                      y={4}
                      textAnchor="middle"
                      fill="#ECEFF4"
                      fontSize={12.5}
                      fontWeight={500}
                      fontFamily='"STIX Two Text", Georgia, serif'
                    >
                      {n.def.name}
                    </text>
                    <text
                      y={21}
                      textAnchor="middle"
                      fill="#8C98A9"
                      fontSize={9.5}
                      fontFamily='"IBM Plex Mono", monospace'
                    >
                      {n.def.pressureLabel}
                    </text>
                  </g>
                )}
              </g>
            )
          })}
        </g>
      )}
    </svg>
  )
}
