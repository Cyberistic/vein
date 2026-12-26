import { useEffect, useState } from 'react'
import type { ScxmlChartDef, ScxmlStateDef, ScxmlStepTrace, ScxmlTransitionDef } from '../model/scxmlEngine.ts'
import type { VisualStyle } from './MarkovCanvas.tsx'

interface ScxmlCanvasProps {
  readonly chart: ScxmlChartDef
  readonly activeStates: ReadonlySet<string>
  readonly lastTrace: ScxmlStepTrace | null
  readonly visualStyle: VisualStyle
  readonly batteryPct: number
  readonly cinematic: boolean
  readonly onSendEvent: (eventId: string) => void
}

function centerOf(s: ScxmlStateDef): { x: number; y: number } {
  return { x: s.x + s.w * 0.5, y: s.y + s.h * 0.5 }
}

function buildTransitionPath(
  src: ScxmlStateDef,
  dst: ScxmlStateDef,
  tr: ScxmlTransitionDef,
): { d: string; lx: number; ly: number; sx: number; sy: number; ex: number; ey: number } {
  if (tr.id === 't_fault') {
    const x0 = src.x + src.w
    const y0 = src.y + 115
    const x1 = dst.x
    const y1 = dst.y + 115
    return { d: `M ${x0} ${y0} L ${x1} ${y1}`, lx: (x0 + x1) * 0.5, ly: y0 - 12, sx: x0, sy: y0, ex: x1, ey: y1 }
  }
  if (tr.id === 't_reset_diag') {
    const x0 = src.x
    const y0 = src.y + 84
    const x1 = dst.x + dst.w
    const y1 = src.y + 84
    return { d: `M ${x0} ${y0} L ${x1} ${y1}`, lx: (x0 + x1) * 0.5, ly: y0 - 12, sx: x0, sy: y0, ex: x1, ey: y1 }
  }
  if (tr.id === 't_reset_halt') {
    const x0 = src.x
    const y0 = src.y + 62
    const x1 = dst.x + dst.w
    const y1 = src.y + 62
    return { d: `M ${x0} ${y0} L ${x1} ${y1}`, lx: (x0 + x1) * 0.5, ly: y0 - 12, sx: x0, sy: y0, ex: x1, ey: y1 }
  }
  if (tr.id === 't_stop') {
    const x0 = src.x + src.w * 0.5
    const y0 = src.y + src.h
    const x1 = dst.x + dst.w * 0.5
    const y1 = dst.y + dst.h
    const bendY = 358
    return {
      d: `M ${x0} ${y0} Q ${(x0 + x1) * 0.5} ${bendY} ${x1} ${y1}`,
      lx: (x0 + x1) * 0.5,
      ly: 334,
      sx: x0,
      sy: y0,
      ex: x1,
      ey: y1,
    }
  }
  if (tr.id === 't_sync') {
    const x0 = src.x + src.w * 0.5
    const y0 = src.y + src.h
    const x1 = dst.x + dst.w * 0.5
    const y1 = dst.y + dst.h
    const bendY = 562
    return {
      d: `M ${x0} ${y0} Q ${(x0 + x1) * 0.5} ${bendY} ${x1} ${y1}`,
      lx: (x0 + x1) * 0.5,
      ly: 547,
      sx: x0,
      sy: y0,
      ex: x1,
      ey: y1,
    }
  }
  if (tr.id === 't_cruise') {
    const x0 = src.x
    const y0 = src.y + src.h * 0.72
    const x1 = dst.x + dst.w
    const y1 = dst.y + dst.h * 0.72
    return { d: `M ${x0} ${y0} L ${x1} ${y1}`, lx: (x0 + x1) * 0.5, ly: y0 + 13, sx: x0, sy: y0, ex: x1, ey: y1 }
  }
  if (tr.id === 't_boost') {
    const x0 = src.x + src.w
    const y0 = src.y + src.h * 0.34
    const x1 = dst.x
    const y1 = dst.y + dst.h * 0.34
    return { d: `M ${x0} ${y0} L ${x1} ${y1}`, lx: (x0 + x1) * 0.5, ly: y0 - 12, sx: x0, sy: y0, ex: x1, ey: y1 }
  }
  if (tr.id === 't_resume') {
    const x0 = src.x
    const y0 = src.y + src.h * 0.72
    const x1 = dst.x + dst.w
    const y1 = src.y + src.h * 0.72
    return { d: `M ${x0} ${y0} L ${x1} ${y1}`, lx: (x0 + x1) * 0.5, ly: y0 + 13, sx: x0, sy: y0, ex: x1, ey: y1 }
  }
  if (tr.id === 't_brake') {
    const x0 = src.x + src.w
    const y0 = dst.y + dst.h * 0.3
    const x1 = dst.x
    const y1 = dst.y + dst.h * 0.3
    return { d: `M ${x0} ${y0} L ${x1} ${y1}`, lx: (x0 + x1) * 0.5, ly: y0 - 12, sx: x0, sy: y0, ex: x1, ey: y1 }
  }
  if (tr.id === 't_drop2') {
    const x0 = src.x
    const y0 = src.y + src.h * 0.72
    const x1 = dst.x + dst.w
    const y1 = dst.y + dst.h * 0.72
    return { d: `M ${x0} ${y0} L ${x1} ${y1}`, lx: (x0 + x1) * 0.5, ly: y0 + 13, sx: x0, sy: y0, ex: x1, ey: y1 }
  }
  if (tr.id === 't_heal') {
    const x0 = src.x + src.w
    const y0 = src.y + src.h * 0.34
    const x1 = dst.x
    const y1 = dst.y + dst.h * 0.34
    return { d: `M ${x0} ${y0} L ${x1} ${y1}`, lx: (x0 + x1) * 0.5, ly: y0 - 11, sx: x0, sy: y0, ex: x1, ey: y1 }
  }

  const c0 = centerOf(src)
  const c1 = centerOf(dst)
  if (Math.abs(c1.x - c0.x) >= Math.abs(c1.y - c0.y)) {
    const right = c1.x >= c0.x
    const x0 = right ? src.x + src.w : src.x
    const x1 = right ? dst.x : dst.x + dst.w
    const y = (c0.y + c1.y) * 0.5
    return { d: `M ${x0} ${y} L ${x1} ${y}`, lx: (x0 + x1) * 0.5, ly: y - 12, sx: x0, sy: y, ex: x1, ey: y }
  }
  const down = c1.y >= c0.y
  const y0 = down ? src.y + src.h : src.y
  const y1 = down ? dst.y : dst.y + dst.h
  const x = (c0.x + c1.x) * 0.5
  return { d: `M ${x} ${y0} L ${x} ${y1}`, lx: x + 30, ly: (y0 + y1) * 0.5, sx: x, sy: y0, ex: x, ey: y1 }
}

export function ScxmlCanvas(props: ScxmlCanvasProps) {
  const { chart, activeStates, lastTrace, visualStyle, batteryPct, cinematic, onSendEvent } = props
  const [pulsePhase, setPulsePhase] = useState<number>(0)

  useEffect(() => {
    let rafId = 0
    const start = performance.now()
    const tick = (now: number): void => {
      setPulsePhase(((now - start) * 0.00055) % 1)
      rafId = requestAnimationFrame(tick)
    }
    rafId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafId)
  }, [])

  const byId = new Map(chart.states.map((s) => [s.id, s]))
  const firedSet = new Set(lastTrace?.firedTransitionIds ?? [])
  const isPaper = visualStyle === 'paper'

  const colCyan = isPaper ? '#147A96' : '#58C4DD'
  const colGold = isPaper ? '#B66A12' : '#F0AC5F'
  const colYellow = isPaper ? '#9F6D08' : '#F8D064'
  const colEmerald = isPaper ? '#1E8255' : '#34D399'
  const colCoral = isPaper ? '#C43B32' : '#FC6255'
  const colMuted = isPaper ? 'rgba(23, 28, 36, 0.22)' : 'rgba(148, 178, 214, 0.24)'
  const knockoutBg = isPaper ? '#FAF8F3' : '#0A0E17'
  const flashOffset = -(pulsePhase * 180)

  return (
    <div className={`scxml-stage ${isPaper ? 'mode-paper' : 'mode-blackboard'} ${cinematic ? 'is-cinematic' : ''}`}>
      {cinematic && (
        <div className="scxml-cinematic-banner">
          <div className="scxml-cinematic-title">
            Orthogonal Parallel Statechart · <span>SCXML LCA Execution</span>
          </div>
          <div className="scxml-cinematic-sub">
            {lastTrace !== null
              ? `EVENT: ${lastTrace.event} · LCA(${lastTrace.lcaId}) · ACTIVE: ${lastTrace.activeLeaves.join(' ∥ ').toUpperCase()}`
              : 'OPERATIONAL PARALLEL REGIONS ACTIVE'}
          </div>
        </div>
      )}

      <svg viewBox="0 0 1000 620" className="scxml-svg" role="img" aria-label="SCXML Parallel Statechart">
        <defs>
          <linearGradient id="scxml-glass-leaf" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={isPaper ? 'rgba(255,255,255,0.96)' : 'rgba(22, 31, 47, 0.94)'} />
            <stop offset="100%" stopColor={isPaper ? 'rgba(246,243,236,0.96)' : 'rgba(10, 14, 23, 0.96)'} />
          </linearGradient>

          <linearGradient id="scxml-glass-region" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={isPaper ? 'rgba(255,255,255,0.72)' : 'rgba(16, 23, 36, 0.72)'} />
            <stop offset="100%" stopColor={isPaper ? 'rgba(244,240,232,0.68)' : 'rgba(9, 13, 21, 0.78)'} />
          </linearGradient>

          <linearGradient id="scxml-bevel-rim" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={isPaper ? 'rgba(255,255,255,0.92)' : 'rgba(218, 240, 255, 0.24)'} />
            <stop offset="40%" stopColor="rgba(218, 240, 255, 0.04)" />
            <stop offset="100%" stopColor="rgba(0,0,0,0.2)" />
          </linearGradient>

          <linearGradient id="scxml-sheen" x1="0%" y1="0%" x2="80%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity={isPaper ? 0.28 : 0.08} />
            <stop offset="42%" stopColor="#B8E4FF" stopOpacity="0.015" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0" />
          </linearGradient>

          <filter id="scxml-shadow" x="-10%" y="-10%" width="120%" height="128%">
            <feDropShadow
              dx="0"
              dy="8"
              stdDeviation="10"
              floodColor={isPaper ? '#101828' : '#000000'}
              floodOpacity={isPaper ? 0.08 : 0.54}
            />
          </filter>

          <filter id="scxml-glow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="3.4" />
          </filter>

          <marker id="arrow-muted" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill={colMuted} />
          </marker>
          <marker id="arrow-fired" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill={colGold} />
          </marker>
          <marker id="arrow-enabled" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill={colEmerald} />
          </marker>
        </defs>

        {chart.states.map((st) => {
          const active = activeStates.has(st.id)
          const isLca = lastTrace !== null && lastTrace.step > 0 && lastTrace.lcaId === st.id
          const isParallel = st.kind === 'parallel'
          const isCompound = st.kind === 'compound'
          const isFinal = st.kind === 'final'
          const isLeaf = st.kind === 'atomic' || isFinal
          const isSafeBranch = st.id === 'safe_mode' || st.id === 'diagnostics' || st.id === 'halted'

          const strokeColor = isLca
            ? colGold
            : active
              ? isSafeBranch
                ? colCoral
                : isParallel
                  ? colEmerald
                  : colCyan
              : colMuted

          return (
            <g key={st.id}>
              {/* Soft outer bloom glow behind active leaf monoliths & parallel container */}
              {!isPaper && active && (isLeaf || isLca) && (
                <rect
                  x={st.x - 2}
                  y={st.y - 2}
                  width={st.w + 4}
                  height={st.h + 4}
                  rx={isLeaf ? 14 : 16}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={isLeaf ? 4.5 : 3.2}
                  opacity={0.28}
                  filter="url(#scxml-glow)"
                />
              )}

              {/* Translucent smoked-glass region or beveled leaf monolith */}
              <rect
                x={st.x}
                y={st.y}
                width={st.w}
                height={st.h}
                rx={isLeaf ? 12 : 14}
                fill={isLeaf ? 'url(#scxml-glass-leaf)' : 'url(#scxml-glass-region)'}
                stroke={strokeColor}
                strokeWidth={active ? (isLeaf ? 1.9 : 1.55) : 1.0}
                strokeDasharray={isParallel ? '7 5' : undefined}
                filter={isLeaf ? 'url(#scxml-shadow)' : undefined}
              />

              {/* Smoked-glass diagonal sheen + inner top specular bevel */}
              <rect
                x={st.x + 1}
                y={st.y + 1}
                width={st.w - 2}
                height={st.h - 2}
                rx={isLeaf ? 11 : 13}
                fill="url(#scxml-sheen)"
                pointerEvents="none"
              />
              <rect
                x={st.x + 1.2}
                y={st.y + 1.2}
                width={st.w - 2.4}
                height={st.h - 2.4}
                rx={isLeaf ? 10.8 : 12.8}
                fill="none"
                stroke="url(#scxml-bevel-rim)"
                strokeWidth={1}
                pointerEvents="none"
              />

              {/* Luminous top accent catchlight on active nodes */}
              {active && (
                <line
                  x1={st.x + 16}
                  y1={st.y + 0.8}
                  x2={st.x + st.w - 16}
                  y2={st.y + 0.8}
                  stroke={strokeColor}
                  strokeWidth={2}
                  strokeLinecap="round"
                  opacity={isPaper ? 0.55 : 0.9}
                />
              )}

              {isFinal && (
                <rect
                  x={st.x + 6}
                  y={st.y + 6}
                  width={st.w - 12}
                  height={st.h - 12}
                  rx={8}
                  fill="none"
                  stroke={active ? colCoral : colMuted}
                  strokeWidth={1.1}
                />
              )}

              {isLeaf ? (
                <>
                  {/* Status LED dot */}
                  <circle
                    cx={st.x + 16}
                    cy={st.y + 16}
                    r={3.2}
                    fill={active ? strokeColor : colMuted}
                    opacity={active ? 1 : 0.45}
                  />
                  <text
                    x={st.x + st.w * 0.5}
                    y={st.y + st.h * 0.46}
                    textAnchor="middle"
                    className={`scxml-leaf-title ${active ? 'active' : ''}`}
                  >
                    {st.label}
                  </text>
                  <rect
                    x={st.x + st.w * 0.5 - 30}
                    y={st.y + st.h * 0.6}
                    width={60}
                    height={18}
                    rx={9}
                    fill={active ? strokeColor : 'transparent'}
                    fillOpacity={active ? 0.16 : 0}
                    stroke={active ? strokeColor : colMuted}
                    strokeWidth={0.8}
                  />
                  <text
                    x={st.x + st.w * 0.5}
                    y={st.y + st.h * 0.6 + 12}
                    textAnchor="middle"
                    className={`scxml-leaf-sub ${active ? 'active' : ''}`}
                  >
                    {active ? 'ACTIVE' : isFinal ? 'FINAL' : 'IDLE'}
                  </text>
                </>
              ) : (
                <>
                  <text x={st.x + 16} y={st.y + 23} className={`scxml-container-title ${active ? 'active' : ''}`}>
                    {st.label}
                  </text>
                  <rect
                    x={st.x + st.w - 86}
                    y={st.y + 9}
                    width={74}
                    height={18}
                    rx={9}
                    fill={isLca ? colGold : isParallel && active ? colEmerald : 'transparent'}
                    fillOpacity={isLca ? 0.22 : isParallel && active ? 0.15 : 0}
                    stroke={isLca ? colGold : isParallel && active ? colEmerald : colMuted}
                    strokeWidth={0.85}
                  />
                  <text
                    x={st.x + st.w - 49}
                    y={st.y + 21}
                    textAnchor="middle"
                    className={`scxml-kind-tag ${isLca ? 'lca' : ''}`}
                  >
                    {isLca ? '★ LCA' : isParallel ? '∥ PARALLEL' : isCompound ? 'COMPOUND' : ''}
                  </text>
                </>
              )}
            </g>
          )
        })}

        {chart.transitions.map((tr) => {
          const src = byId.get(tr.source)
          const dst = byId.get(tr.target)
          if (src === undefined || dst === undefined) return null
          const { d, lx, ly, sx, sy } = buildTransitionPath(src, dst, tr)
          const fired = firedSet.has(tr.id)
          const guardOk =
            tr.guard.op === 'always' ||
            (tr.guard.op === 'gte' ? batteryPct >= tr.guard.threshold : batteryPct < tr.guard.threshold)
          const enabled = activeStates.has(tr.source) && guardOk
          const label = tr.guard.label !== undefined ? `${tr.event} [${tr.guard.label}]` : tr.event
          const pillW = Math.max(60, label.length * 6.3 + 18)
          const wireColor = fired ? colGold : enabled ? colEmerald : colMuted

          return (
            <g
              key={tr.id}
              className={enabled ? 'scxml-tr-clickable' : undefined}
              onClick={() => {
                if (enabled) onSendEvent(tr.event)
              }}
            >
              {/* Luminous bloom under fired & enabled transitions */}
              {!isPaper && (fired || enabled) && (
                <path
                  d={d}
                  fill="none"
                  stroke={wireColor}
                  strokeWidth={fired ? 6.5 : 4.2}
                  opacity={fired ? 0.32 : 0.16}
                  filter="url(#scxml-glow)"
                />
              )}

              <path
                d={d}
                fill="none"
                stroke={wireColor}
                strokeWidth={fired ? 2.4 : enabled ? 1.75 : 1.05}
                strokeDasharray={!guardOk && activeStates.has(tr.source) ? '4 4' : undefined}
                markerEnd={fired ? 'url(#arrow-fired)' : enabled ? 'url(#arrow-enabled)' : 'url(#arrow-muted)'}
              />

              {/* Animated ShowPassingFlash light pulse on fired / enabled edges */}
              {(fired || enabled) && (
                <path
                  d={d}
                  fill="none"
                  stroke={fired ? colYellow : colCyan}
                  strokeWidth={fired ? 2.8 : 2}
                  strokeLinecap="round"
                  strokeDasharray="16 140"
                  strokeDashoffset={flashOffset}
                  opacity={0.95}
                />
              )}

              {/* Source port ferrule */}
              <circle cx={sx} cy={sy} r={3.2} fill={knockoutBg} stroke={wireColor} strokeWidth={1.2} />

              {/* Smoked-glass clickable transition pill */}
              <rect
                x={lx - pillW * 0.5}
                y={ly - 10}
                width={pillW}
                height={20}
                rx={10}
                fill={fired ? colGold : knockoutBg}
                stroke={wireColor}
                strokeWidth={fired ? 1.4 : 1}
              />
              <text
                x={lx}
                y={ly + 3.5}
                textAnchor="middle"
                className={`scxml-tr-label ${fired ? 'fired' : enabled ? 'enabled' : ''}`}
              >
                {label}
              </text>
            </g>
          )
        })}
      </svg>

      {!cinematic && (
        <div className="scxml-footer-note">
          Click any glowing emerald transition pill to fire an event · Orthogonal regions execute simultaneously · FAULT exits both regions via LCA(rover)
        </div>
      )}
    </div>
  )
}
