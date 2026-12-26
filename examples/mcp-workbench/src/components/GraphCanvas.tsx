// Obsidian Smoked-Glass Blood WASM Graph Canvas for VEIN // .vn MCP Workbench.
// Dual-scale zoom-synced micro-dot floor (#080B11), beveled smoked-glass node cards with
// razor-sharp dry_run diff halos (+added emerald, ~modified amber, -removed crimson),
// multi-pass luminous round-taxi wires from real Blood WASM routeStrict + ShowPassingFlash pulses,
// and live -32602 injection-guard refusal callout.

import { useEffect, useMemo, useRef, useState } from 'react'
import { wireSignature, type VnGraph, type VnNode } from '../model/vnModel.ts'
import type { RpcLogEntry, StagedPreview } from '../model/mcpSim.ts'
import { NODE_H, NODE_W, type RoutedWireGeom } from '../wasm/workbenchWasm.ts'

export type WorkbenchTheme = 'blackboard' | 'paper'

interface GraphCanvasProps {
  readonly committedGraph: VnGraph
  readonly staged: StagedPreview | null
  readonly routedWires: readonly RoutedWireGeom[]
  readonly strictCount: number
  readonly routeMs: number
  readonly lastLayoutMs: number | null
  readonly lastCrossings: number | null
  readonly selectedNodeId: string | null
  readonly blockedGuardLog: RpcLogEntry | null
  readonly theme: WorkbenchTheme
  readonly cinematic: boolean
  readonly onSelectNode: (id: string | null) => void
  readonly onApplyStaged: () => void
  readonly onDiscardStaged: () => void
}

type DiffBadge = 'added' | 'modified' | 'removed' | null

function buildRoundTaxiPath(pts: readonly (readonly [number, number])[], radius = 10): string {
  if (pts.length === 0) return ''
  if (pts.length === 1) return `M ${pts[0]![0]} ${pts[0]![1]}`
  let d = `M ${pts[0]![0].toFixed(1)} ${pts[0]![1].toFixed(1)}`
  for (let i = 1; i < pts.length - 1; i += 1) {
    const prev = pts[i - 1]!
    const curr = pts[i]!
    const next = pts[i + 1]!
    const dx1 = curr[0] - prev[0]
    const dy1 = curr[1] - prev[1]
    const dx2 = next[0] - curr[0]
    const dy2 = next[1] - curr[1]
    const l1 = Math.hypot(dx1, dy1)
    const l2 = Math.hypot(dx2, dy2)
    if (l1 < 1 || l2 < 1) {
      d += ` L ${curr[0].toFixed(1)} ${curr[1].toFixed(1)}`
      continue
    }
    const r = Math.min(radius, l1 * 0.42, l2 * 0.42)
    const ax = curr[0] - (dx1 / l1) * r
    const ay = curr[1] - (dy1 / l1) * r
    const bx = curr[0] + (dx2 / l2) * r
    const by = curr[1] + (dy2 / l2) * r
    d += ` L ${ax.toFixed(1)} ${ay.toFixed(1)} Q ${curr[0].toFixed(1)} ${curr[1].toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}`
  }
  const last = pts[pts.length - 1]!
  d += ` L ${last[0].toFixed(1)} ${last[1].toFixed(1)}`
  return d
}

function samplePolyline(pts: readonly (readonly [number, number])[], t: number): [number, number] {
  if (pts.length === 0) return [0, 0]
  if (pts.length === 1) return [pts[0]![0], pts[0]![1]]
  let total = 0
  const lens: number[] = []
  for (let i = 0; i < pts.length - 1; i += 1) {
    const l = Math.hypot(pts[i + 1]![0] - pts[i]![0], pts[i + 1]![1] - pts[i]![1])
    lens.push(l)
    total += l
  }
  if (total < 1e-4) return [pts[0]![0], pts[0]![1]]
  let target = Math.max(0, Math.min(1, t)) * total
  for (let i = 0; i < lens.length; i += 1) {
    const l = lens[i]!
    if (target <= l || i === lens.length - 1) {
      const f = l > 1e-4 ? target / l : 0
      return [
        pts[i]![0] + (pts[i + 1]![0] - pts[i]![0]) * f,
        pts[i]![1] + (pts[i + 1]![1] - pts[i]![1]) * f,
      ]
    }
    target -= l
  }
  const last = pts[pts.length - 1]!
  return [last[0], last[1]]
}

function wireMidpoint(pts: readonly (readonly [number, number])[]): [number, number] {
  if (pts.length === 0) return [0, 0]
  if (pts.length === 1) return [pts[0]![0], pts[0]![1]]
  let bestLen = -1
  let mx = pts[0]![0]
  let my = pts[0]![1]
  for (let i = 0; i < pts.length - 1; i += 1) {
    const a = pts[i]!
    const b = pts[i + 1]!
    const segLen = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (segLen > bestLen) {
      bestLen = segLen
      mx = (a[0] + b[0]) * 0.5
      my = (a[1] + b[1]) * 0.5
    }
  }
  return [mx, my]
}

export function GraphCanvas(props: GraphCanvasProps) {
  const {
    committedGraph,
    staged,
    routedWires,
    strictCount,
    routeMs,
    lastLayoutMs,
    lastCrossings,
    selectedNodeId,
    blockedGuardLog,
    theme,
    cinematic,
    onSelectNode,
    onApplyStaged,
    onDiscardStaged,
  } = props

  const containerRef = useRef<HTMLDivElement | null>(null)
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 36, y: 56 })
  const [zoom, setZoom] = useState<number>(0.88)
  const [pulsePhase, setPulsePhase] = useState<number>(0.25)
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null)

  // Smooth 60fps ShowPassingFlash light-packet pulses along routed Blood WASM wires
  useEffect(() => {
    let rafId = 0
    const t0 = performance.now()
    const tick = (now: number) => {
      setPulsePhase(((now - t0) * 0.00042) % 1)
      rafId = requestAnimationFrame(tick)
    }
    rafId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafId)
  }, [])

  const displayNodes = useMemo(() => {
    if (staged === null) {
      return committedGraph.nodes.map((node) => ({ node, diff: null as DiffBadge }))
    }
    const addedSet = new Set(staged.diff.addedNodes)
    const modSet = new Set(staged.diff.modifiedNodes)
    const remSet = new Set(staged.diff.removedNodes)
    const list: { readonly node: VnNode; readonly diff: DiffBadge }[] = staged.previewGraph.nodes.map((node) => ({
      node,
      diff: addedSet.has(node.id) ? 'added' : modSet.has(node.id) ? 'modified' : null,
    }))
    for (const oldNode of committedGraph.nodes) {
      if (remSet.has(oldNode.id)) {
        list.push({ node: oldNode, diff: 'removed' })
      }
    }
    return list
  }, [committedGraph.nodes, staged])

  const addedWireSigs = useMemo(() => new Set(staged?.diff.addedWires ?? []), [staged])
  const removedWireSigs = useMemo(() => new Set(staged?.diff.removedWires ?? []), [staged])

  const fitViewport = () => {
    const el = containerRef.current
    if (el === null || displayNodes.length === 0) return
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const item of displayNodes) {
      minX = Math.min(minX, item.node.x)
      minY = Math.min(minY, item.node.y)
      maxX = Math.max(maxX, item.node.x + NODE_W)
      maxY = Math.max(maxY, item.node.y + NODE_H)
    }
    const gw = Math.max(220, maxX - minX)
    const gh = Math.max(140, maxY - minY)
    const padX = cinematic ? 110 : 88
    const padY = staged !== null ? (cinematic ? 210 : 185) : 130
    const nextZoom = Math.max(0.45, Math.min(1.22, Math.min((rect.width - padX) / gw, (rect.height - padY) / gh)))
    const cx = (minX + maxX) * 0.5
    const cy = (minY + maxY) * 0.5
    setZoom(nextZoom)
    setPan({
      x: rect.width * 0.5 - cx * nextZoom,
      y: rect.height * 0.50 - cy * nextZoom + (staged !== null ? 16 : 0),
    })
  }

  const graphSig = displayNodes.map((d) => `${d.node.id}:${Math.round(d.node.x)},${Math.round(d.node.y)}`).join('|')
  useEffect(() => {
    fitViewport()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graphSig, cinematic])

  useEffect(() => {
    const onResize = () => fitViewport()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graphSig, cinematic])

  useEffect(() => {
    const el = containerRef.current
    if (el === null) return
    const onWheel = (e: WheelEvent) => {
      if (cinematic) return
      e.preventDefault()
      const factor = e.deltaY < 0 ? 1.1 : 0.91
      setZoom((z) => Math.max(0.32, Math.min(2.2, z * factor)))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [cinematic])

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (cinematic) return
    if ((e.target as HTMLElement).closest('[data-node-card="true"], button')) return
    onSelectNode(null)
    dragRef.current = { startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current === null) return
    setPan({
      x: dragRef.current.origX + (e.clientX - dragRef.current.startX),
      y: dragRef.current.origY + (e.clientY - dragRef.current.startY),
    })
  }

  const handlePointerUp = () => {
    dragRef.current = null
  }

  const activeGraphForWires = staged !== null ? staged.previewGraph : committedGraph
  const isDark = theme === 'blackboard'

  // Dual-scale zoom-synchronized precision micro-dots (24px slate + 120px warm gold calibration dots)
  const dotStep = Math.max(14, 24 * zoom)
  const majorStep = dotStep * 5
  const dotOffX = ((pan.x % dotStep) + dotStep) % dotStep
  const dotOffY = ((pan.y % dotStep) + dotStep) % dotStep
  const majorOffX = ((pan.x % majorStep) + majorStep) % majorStep
  const majorOffY = ((pan.y % majorStep) + majorStep) % majorStep
  const dotRadius = Math.max(0.75, Math.min(1.25, 0.95 * Math.sqrt(zoom)))
  const dotColor = isDark ? 'rgba(208, 224, 248, 0.16)' : 'rgba(24, 28, 36, 0.16)'
  const majorDotColor = isDark ? 'rgba(244, 190, 98, 0.28)' : 'rgba(181, 108, 24, 0.25)'

  const labelOpacity = Math.max(0, Math.min(1, (zoom - 0.36) / 0.24))

  const wireStrokeDefault = isDark ? '#58D4EE' : '#1D728C'
  const wireGlowDefault = isDark ? 'rgba(88, 212, 238, 0.26)' : 'rgba(29, 114, 140, 0.14)'
  const wireStrokeAdd = isDark ? '#4ADE80' : '#2E7D32'
  const wireGlowAdd = isDark ? 'rgba(74, 222, 128, 0.34)' : 'rgba(46, 125, 50, 0.16)'
  const wireStrokeRem = isDark ? '#FB7185' : '#C93D33'
  const wireGlowRem = isDark ? 'rgba(251, 113, 133, 0.34)' : 'rgba(201, 61, 51, 0.16)'

  return (
    <div
      ref={containerRef}
      className={`graph-canvas-wrap theme-${theme}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      {/* Frameless ?cinematic=1 whisper-quiet editorial title badge */}
      {cinematic && (
        <div className="cinematic-badge">
          <span className="cinematic-wordmark">
            Vein <span>//</span> .vn MCP Workbench
          </span>
          <span className="cinematic-sub">
            Blood WASM Sugiyama 0-Crossing · Strict Manhattan · Atomic Dry-Run Diff
          </span>
        </div>
      )}

      {/* Floating Atomic Dry-Run Staging Banner */}
      {staged !== null && (
        <div className={`staging-banner ${cinematic ? 'cinematic-staging' : ''}`} role="region" aria-label="Staged Dry-Run Diff Preview">
          <div className="staging-info">
            <span className="staging-pill">DRY-RUN DIFF</span>
            <span className="staging-title">{staged.label}</span>
            <div className="diff-chips">
              {staged.diff.addedNodes.length > 0 && (
                <span className="diff-chip chip-add">+{staged.diff.addedNodes.length} added</span>
              )}
              {staged.diff.modifiedNodes.length > 0 && (
                <span className="diff-chip chip-mod">~{staged.diff.modifiedNodes.length} modified</span>
              )}
              {staged.diff.removedNodes.length > 0 && (
                <span className="diff-chip chip-rem">−{staged.diff.removedNodes.length} removed</span>
              )}
              {staged.diff.addedWires.length > 0 && (
                <span className="diff-chip chip-add">+{staged.diff.addedWires.length} wires</span>
              )}
              {staged.diff.removedWires.length > 0 && (
                <span className="diff-chip chip-rem">−{staged.diff.removedWires.length} wires</span>
              )}
            </div>
          </div>
          {!cinematic && (
            <div className="staging-actions">
              <button type="button" className="btn-apply" onClick={onApplyStaged}>
                Apply Patch
              </button>
              <button type="button" className="btn-discard" onClick={onDiscardStaged}>
                Discard
              </button>
            </div>
          )}
        </div>
      )}

      {/* Vector SVG Viewport with Obsidian Smoked-Glass Craft */}
      <svg className="graph-svg" width="100%" height="100%">
        <defs>
          <radialGradient id="mcp-studio-key" cx="28%" cy="22%" r="78%">
            <stop offset="0%" stopColor={isDark ? 'rgba(244, 190, 98, 0.06)' : 'rgba(29, 114, 140, 0.04)'} />
            <stop offset="48%" stopColor={isDark ? 'rgba(88, 212, 238, 0.035)' : 'rgba(255, 255, 255, 0)'} />
            <stop offset="100%" stopColor="rgba(0, 0, 0, 0)" />
          </radialGradient>

          <pattern id="vein-mcp-dots" width={dotStep} height={dotStep} patternUnits="userSpaceOnUse" x={dotOffX} y={dotOffY}>
            <circle cx={dotStep * 0.5} cy={dotStep * 0.5} r={dotRadius} fill={dotColor} />
          </pattern>
          <pattern id="vein-mcp-major-dots" width={majorStep} height={majorStep} patternUnits="userSpaceOnUse" x={majorOffX} y={majorOffY}>
            <circle cx={dotStep * 0.5} cy={dotStep * 0.5} r={dotRadius * 1.4} fill={majorDotColor} />
          </pattern>

          {/* Smoked-glass card vertical gradients */}
          <linearGradient id="mcp-card-grad-dark" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#192132" stopOpacity="0.96" />
            <stop offset="48%" stopColor="#111724" stopOpacity="0.96" />
            <stop offset="100%" stopColor="#0C101A" stopOpacity="0.98" />
          </linearGradient>
          <linearGradient id="mcp-card-grad-light" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#F5F1E8" />
          </linearGradient>
          <linearGradient id="mcp-glass-sheen" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="rgba(255,255,255,0.09)" />
            <stop offset="45%" stopColor="rgba(255,255,255,0.015)" />
            <stop offset="100%" stopColor="rgba(255,255,255,0)" />
          </linearGradient>

          {/* Diagonal crimson hatch for -removed ghost diff cards */}
          <pattern id="mcp-rem-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="8" stroke="rgba(251, 113, 133, 0.22)" strokeWidth="2" />
          </pattern>

          <filter id="mcp-card-shadow" x="-18%" y="-18%" width="136%" height="148%">
            <feDropShadow dx="0" dy="10" stdDeviation="9" floodColor="#000000" floodOpacity={isDark ? '0.62' : '0.14'} />
          </filter>
          <filter id="mcp-halo-add" x="-22%" y="-25%" width="144%" height="156%">
            <feDropShadow dx="0" dy="0" stdDeviation="7" floodColor="#4ADE80" floodOpacity="0.45" />
          </filter>
          <filter id="mcp-halo-mod" x="-22%" y="-25%" width="144%" height="156%">
            <feDropShadow dx="0" dy="0" stdDeviation="7" floodColor="#F4BE62" floodOpacity="0.45" />
          </filter>
          <filter id="mcp-halo-rem" x="-22%" y="-25%" width="144%" height="156%">
            <feDropShadow dx="0" dy="0" stdDeviation="6" floodColor="#FB7185" floodOpacity="0.42" />
          </filter>

          <marker id="mc-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto">
            <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill={wireStrokeDefault} />
          </marker>
          <marker id="mc-arrow-add" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill={wireStrokeAdd} />
          </marker>
          <marker id="mc-arrow-rem" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto">
            <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill={wireStrokeRem} />
          </marker>
        </defs>

        <rect width="100%" height="100%" fill="url(#mcp-studio-key)" />
        <rect width="100%" height="100%" fill="url(#vein-mcp-dots)" />
        <rect width="100%" height="100%" fill="url(#vein-mcp-major-dots)" />

        <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
          {/* Layer 1: Multi-Pass Luminous round-taxi Wires from REAL Blood WASM routeStrict */}
          <g>
            {routedWires.map((rw, idx) => {
              const rawWire = activeGraphForWires.wires[idx]
              const sig = rawWire !== undefined ? wireSignature(rawWire) : ''
              const isAdded = addedWireSigs.has(sig)
              const pathD = buildRoundTaxiPath(rw.points, 10)
              const strokeCol = isAdded ? wireStrokeAdd : wireStrokeDefault
              const glowCol = isAdded ? wireGlowAdd : wireGlowDefault
              const t = (pulsePhase + idx * 0.17) % 1
              const [px, py] = samplePolyline(rw.points, t)

              return (
                <g key={rw.key}>
                  {/* Ambient glow pass */}
                  <path
                    d={pathD}
                    fill="none"
                    stroke={glowCol}
                    strokeWidth={isAdded ? 8.5 : 6.5}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                  {/* Core vector stroke */}
                  <path
                    d={pathD}
                    fill="none"
                    stroke={strokeCol}
                    strokeWidth={isAdded ? 2.35 : 1.85}
                    strokeDasharray={isAdded ? '7 4' : undefined}
                    className={isAdded ? 'wire-flow-anim' : undefined}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    markerEnd={isAdded ? 'url(#mc-arrow-add)' : 'url(#mc-arrow)'}
                  />
                  {/* Travelling luminous ShowPassingFlash light packet */}
                  <circle cx={px} cy={py} r={isAdded ? 6.5 : 5.2} fill={glowCol} />
                  <circle cx={px} cy={py} r={isAdded ? 2.8 : 2.3} fill="#FFFFFF" opacity={0.95} />
                </g>
              )
            })}

            {/* Ghost Removed Wires during dry_run preview */}
            {staged !== null &&
              committedGraph.wires.map((w, idx) => {
                const sig = wireSignature(w)
                if (!removedWireSigs.has(sig)) return null
                const src = committedGraph.nodes.find((n) => n.id === w.srcNode)
                const dst = committedGraph.nodes.find((n) => n.id === w.dstNode)
                if (src === undefined || dst === undefined) return null
                const x0 = src.x + NODE_W * 0.5
                const y0 = src.y + NODE_H
                const x1 = dst.x + NODE_W * 0.5
                const y1 = dst.y
                const midY = (y0 + y1) * 0.5
                const remPts: readonly (readonly [number, number])[] = [
                  [x0, y0],
                  [x0, midY],
                  [x1, midY],
                  [x1, y1],
                ]
                const remPath = buildRoundTaxiPath(remPts, 10)
                return (
                  <g key={`rem-${idx}`}>
                    <path d={remPath} fill="none" stroke={wireGlowRem} strokeWidth={7} strokeLinejoin="round" />
                    <path
                      d={remPath}
                      fill="none"
                      stroke={wireStrokeRem}
                      strokeWidth={2.0}
                      strokeDasharray="6 4"
                      className="wire-flow-anim"
                      opacity={0.86}
                      markerEnd="url(#mc-arrow-rem)"
                    />
                  </g>
                )
              })}
          </g>

          {/* Layer 2: Matte Knockout Wire Labels above paths */}
          {labelOpacity > 0.02 && (
            <g style={{ opacity: labelOpacity }}>
              {routedWires.map((rw, idx) => {
                const rawWire = activeGraphForWires.wires[idx]
                const sig = rawWire !== undefined ? wireSignature(rawWire) : ''
                const isAdded = addedWireSigs.has(sig)
                const [mx, my] = wireMidpoint(rw.points)
                const pillW = Math.max(46, rw.label.length * 6.5 + 16)
                return (
                  <g key={`lbl-${rw.key}`}>
                    <rect
                      x={mx - pillW * 0.5}
                      y={my - 9.5}
                      width={pillW}
                      height={19}
                      rx={5.5}
                      className={`wire-pill-bg ${isAdded ? 'wire-added' : ''}`}
                    />
                    <text x={mx} y={my + 3.3} textAnchor="middle" className={`wire-pill-txt ${isAdded ? 'wire-added' : ''}`}>
                      {rw.label}
                    </text>
                  </g>
                )
              })}
            </g>
          )}

          {/* Layer 3: Beveled Smoked-Glass Node Cards with Diff Halos */}
          <g>
            {displayNodes.map(({ node, diff }) => {
              const isSel = selectedNodeId === node.id
              const rx = node.shape === 'pill' ? 18 : node.shape === 'circle' ? 22 : node.shape === 'rect' ? 7 : 11
              const rawProps = node.props
                .slice(0, 2)
                .map((p) => `${p.key}=${p.value}`)
                .join(' · ')
              const propPreview = rawProps.length > 24 ? `${rawProps.slice(0, 23)}…` : rawProps

              const cardFilter =
                diff === 'added'
                  ? 'url(#mcp-halo-add)'
                  : diff === 'modified'
                    ? 'url(#mcp-halo-mod)'
                    : diff === 'removed'
                      ? 'url(#mcp-halo-rem)'
                      : 'url(#mcp-card-shadow)'

              const rimColor =
                diff === 'added'
                  ? '#4ADE80'
                  : diff === 'modified'
                    ? '#F4BE62'
                    : diff === 'removed'
                      ? '#FB7185'
                      : isSel
                        ? '#58D4EE'
                        : isDark
                          ? 'rgba(226, 232, 240, 0.22)'
                          : 'rgba(24, 28, 36, 0.22)'

              return (
                <g
                  key={node.id}
                  data-node-card="true"
                  className={`graph-node-group ${isSel ? 'selected' : ''} ${diff !== null ? `diff-${diff}` : ''}`}
                  transform={`translate(${node.x}, ${node.y})`}
                  filter={cardFilter}
                  opacity={diff === 'removed' ? 0.78 : 1}
                  onClick={(e) => {
                    e.stopPropagation()
                    onSelectNode(node.id)
                  }}
                >
                  {/* Frosted smoked-glass body */}
                  <rect
                    x={0}
                    y={0}
                    width={NODE_W}
                    height={NODE_H}
                    rx={rx}
                    fill={isDark ? 'url(#mcp-card-grad-dark)' : 'url(#mcp-card-grad-light)'}
                    stroke={rimColor}
                    strokeWidth={diff !== null || isSel ? 2.0 : 1.2}
                    strokeDasharray={diff === 'removed' ? '6 4' : undefined}
                  />

                  {/* Diagonal optical-glass specular sheen */}
                  {isDark && <rect x={1} y={1} width={NODE_W - 2} height={NODE_H - 2} rx={Math.max(2, rx - 1)} fill="url(#mcp-glass-sheen)" />}

                  {/* Crimson diagonal hatch on removed ghost nodes */}
                  {diff === 'removed' && (
                    <rect x={1} y={1} width={NODE_W - 2} height={NODE_H - 2} rx={Math.max(2, rx - 1)} fill="url(#mcp-rem-hatch)" />
                  )}

                  {/* Crisp top-edge glass bevel catchlight */}
                  <line
                    x1={rx + 2}
                    y1={1.2}
                    x2={NODE_W - rx - 2}
                    y2={1.2}
                    stroke={isDark ? 'rgba(255,255,255,0.34)' : 'rgba(255,255,255,0.9)'}
                    strokeWidth={1.1}
                  />

                  {/* Machined micro corner pins */}
                  <circle cx={9} cy={9} r={1.6} fill={isDark ? 'rgba(255,255,255,0.22)' : 'rgba(24,28,36,0.18)'} />
                  <circle cx={NODE_W - 9} cy={9} r={1.6} fill={isDark ? 'rgba(255,255,255,0.22)' : 'rgba(24,28,36,0.18)'} />

                  {/* Left/Right Metallic Port Sockets */}
                  <circle cx={0} cy={NODE_H * 0.5} r={4.2} fill={isDark ? '#0B0F18' : '#FFFFFF'} stroke={rimColor} strokeWidth={1.6} />
                  <circle cx={NODE_W} cy={NODE_H * 0.5} r={4.2} fill={isDark ? '#0B0F18' : '#FFFFFF'} stroke={rimColor} strokeWidth={1.6} />

                  <text
                    x={16}
                    y={24}
                    className="node-id-txt"
                    textDecoration={diff === 'removed' ? 'line-through' : undefined}
                  >
                    {node.id}
                  </text>
                  <text x={16} y={42} className="node-kind-txt">
                    {node.kind}
                  </text>
                  <text x={16} y={59} className="node-prop-txt">
                    {propPreview || `(${Math.round(node.x)}, ${Math.round(node.y)})`}
                  </text>

                  {diff !== null && (
                    <g transform={`translate(${NODE_W - 70}, -11)`}>
                      <rect x={0} y={0} width={66} height={19} rx={9.5} className={`node-diff-pill pill-${diff}`} />
                      <text x={33} y={12.8} textAnchor="middle" className="node-diff-txt">
                        {diff === 'added' ? '+ ADDED' : diff === 'modified' ? '~ MOD' : '− DEL'}
                      </text>
                    </g>
                  )}
                </g>
              )
            })}
          </g>
        </g>
      </svg>

      {/* Live -32602 Injection-Guard Security Refusal Callout */}
      {blockedGuardLog !== null && (
        <div className="guard-callout" role="status" aria-label="Injection Guard Blocked Attack">
          <span className="guard-shield">SHIELD · -32602</span>
          <span className="guard-text">
            Hostile <code>.vn</code> newline injection refused — workspace atomic rollback verified
          </span>
        </div>
      )}

      {/* Whisper-Quiet Canvas Zoom Controls (hidden in ?cinematic=1) */}
      {!cinematic && (
        <div className="canvas-controls">
          <button type="button" onClick={() => setZoom((z) => Math.min(2.2, z * 1.15))} title="Zoom in">
            +
          </button>
          <button type="button" onClick={() => setZoom((z) => Math.max(0.32, z * 0.86))} title="Zoom out">
            −
          </button>
          <button type="button" onClick={fitViewport} title="Fit graph">
            Fit
          </button>
        </div>
      )}

      {/* Bottom Whisper-Quiet Blood WASM Telemetry */}
      <div className="canvas-telemetry">
        <span>
          Blood WASM Layout{' '}
          <strong>
            {lastLayoutMs !== null ? `${lastLayoutMs.toFixed(2)} ms` : 'ready'}
            {lastCrossings !== null ? ` · ${lastCrossings} crossings` : ''}
          </strong>
        </span>
        <span>·</span>
        <span>
          Strict Route{' '}
          <strong>
            {strictCount}/{routedWires.length} ({routeMs.toFixed(2)} ms)
          </strong>
        </span>
        <span>·</span>
        <span>{Math.round(zoom * 100)}%</span>
      </div>
    </div>
  )
}
