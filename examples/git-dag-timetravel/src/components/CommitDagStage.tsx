// Smoked-Glass Branch Cinema SVG Stage for Git & Jujutsu DAG Choreography.
// Precision #080B11 obsidian micro-dot blackboard + warm Paper toggle,
// beveled smoked-glass commit cards with monospace SHA pills, +/- diff sparkbars, author badges,
// multi-pass luminous curved branch rails, ShowPassingFlash pulses, and glowing vertical HEAD time-beam.

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import {
  computeAncestors,
  manimSmooth,
  type BranchRef,
  type BranchTone,
  type CommitNode,
  type RepoState,
} from '../model/vcsEngine.ts'
import type { DagLayoutResult, Point2D } from '../wasm/dagWasm.ts'

export type ThemeMode = 'blackboard' | 'paper'
export type GridStyle = 'dots' | 'plane' | 'clean'

interface CommitDagStageProps {
  readonly repo: RepoState
  readonly layout: DagLayoutResult
  readonly transitionSeq: number
  readonly theme: ThemeMode
  readonly gridStyle: GridStyle
  readonly cinematic: boolean
  readonly selectedCommitId: string | null
  readonly onSelectCommit: (id: string | null) => void
  readonly onSelectBranch: (name: string) => void
}

interface PaletteTokens {
  readonly bg: string
  readonly bgCenter: string
  readonly dot: string
  readonly gridMinor: string
  readonly gridMajor: string
  readonly ink: string
  readonly muted: string
  readonly nodeFill: string
  readonly flashGold: string
  readonly addGreen: string
  readonly delRed: string
  readonly tones: Readonly<Record<BranchTone, string>>
  readonly toneFill: Readonly<Record<BranchTone, string>>
}

const BLACKBOARD_TOKENS: PaletteTokens = {
  bg: '#080B11',
  bgCenter: '#121828',
  dot: 'rgba(182, 206, 238, 0.3)',
  gridMinor: 'rgba(88, 196, 221, 0.055)',
  gridMajor: 'rgba(88, 196, 221, 0.13)',
  ink: '#ECEFF4',
  muted: '#8E99AD',
  nodeFill: '#111623',
  flashGold: '#F8C854',
  addGreen: '#52C788',
  delRed: '#FC6255',
  tones: {
    cyan: '#58C4DD',
    gold: '#F0AC5F',
    emerald: '#52C788',
    coral: '#FC6255',
    purple: '#A78BFA',
    teal: '#29ABCA',
  },
  toneFill: {
    cyan: 'rgba(88, 196, 221, 0.15)',
    gold: 'rgba(240, 172, 95, 0.15)',
    emerald: 'rgba(82, 199, 136, 0.15)',
    coral: 'rgba(252, 98, 85, 0.15)',
    purple: 'rgba(167, 139, 250, 0.15)',
    teal: 'rgba(41, 171, 202, 0.15)',
  },
}

const PAPER_TOKENS: PaletteTokens = {
  bg: '#FAF8F3',
  bgCenter: '#FFFFFF',
  dot: 'rgba(24, 28, 36, 0.18)',
  gridMinor: 'rgba(24, 28, 36, 0.055)',
  gridMajor: 'rgba(24, 28, 36, 0.13)',
  ink: '#181C24',
  muted: '#5D6575',
  nodeFill: '#FFFDF9',
  flashGold: '#D98A1B',
  addGreen: '#267D4F',
  delRed: '#C83B32',
  tones: {
    cyan: '#1B7B99',
    gold: '#B86E18',
    emerald: '#267D4F',
    coral: '#C83B32',
    purple: '#734B8F',
    teal: '#177E89',
  },
  toneFill: {
    cyan: 'rgba(27, 123, 153, 0.12)',
    gold: 'rgba(184, 110, 24, 0.12)',
    emerald: 'rgba(38, 125, 79, 0.12)',
    coral: 'rgba(200, 59, 50, 0.12)',
    purple: 'rgba(115, 75, 143, 0.12)',
    teal: 'rgba(23, 126, 137, 0.12)',
  },
}

const CARD_W = 156
const CARD_H = 74
const HALF_W = CARD_W * 0.5
const HALF_H = CARD_H * 0.5

function cardEdgePath(a: Point2D, b: Point2D): string {
  const sx = a.x + HALF_W
  const sy = a.y
  const ex = b.x - HALF_W
  const ey = b.y
  const dx = ex - sx
  const dy = ey - sy

  if (Math.abs(dy) < 2) {
    if (dx > 220) {
      const mx = (sx + ex) * 0.5
      const my = sy - 76
      return `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`
    }
    return `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${ex.toFixed(1)} ${ey.toFixed(1)}`
  }
  const span = Math.max(46, Math.abs(dx) * 0.5)
  const c1x = sx + span
  const c2x = ex - span
  return `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${c1x.toFixed(1)} ${sy.toFixed(1)}, ${c2x.toFixed(1)} ${ey.toFixed(1)}, ${ex.toFixed(1)} ${ey.toFixed(1)}`
}

function rebaseGhostArcPath(fromPt: Point2D, toPt: Point2D): string {
  const mx = (fromPt.x + toPt.x) * 0.5
  const liftY = Math.min(fromPt.y, toPt.y) - 96
  return `M ${fromPt.x.toFixed(1)} ${(fromPt.y - HALF_H).toFixed(1)} Q ${mx.toFixed(1)} ${liftY.toFixed(1)} ${toPt.x.toFixed(1)} ${(toPt.y - HALF_H - 4).toFixed(1)}`
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

export function CommitDagStage({
  repo,
  layout,
  transitionSeq,
  theme,
  gridStyle,
  cinematic,
  selectedCommitId,
  onSelectCommit,
  onSelectBranch,
}: CommitDagStageProps) {
  const dark = theme === 'blackboard'
  const palette = dark ? BLACKBOARD_TOKENS : PAPER_TOKENS
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [camera, setCamera] = useState<{ readonly x: number; readonly y: number; readonly zoom: number }>({
    x: 0,
    y: 0,
    zoom: cinematic ? 1.06 : 0.98,
  })
  const [ambientTime, setAmbientTime] = useState<number>(0)

  const prevPositionsRef = useRef<ReadonlyMap<string, Point2D>>(layout.positions)
  const prevCommitsRef = useRef<readonly CommitNode[]>(repo.commits)
  const [animProgress, setAnimProgress] = useState<number>(1)
  const [animFromPos, setAnimFromPos] = useState<ReadonlyMap<string, Point2D>>(layout.positions)
  const [collapsingCommits, setCollapsingCommits] = useState<readonly CommitNode[]>([])

  // Continuous 60fps ambient pulse clock so branch rails always feel alive with flowing light packets
  useEffect(() => {
    let rafId = 0
    const tick = (now: number) => {
      setAmbientTime(now * 0.001)
      rafId = requestAnimationFrame(tick)
    }
    rafId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafId)
  }, [])

  // Auto-fit zoom gently as graph grows so cards never clip viewport edges
  const autoScale = useMemo(() => {
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (const pt of layout.positions.values()) {
      minX = Math.min(minX, pt.x - HALF_W)
      maxX = Math.max(maxX, pt.x + HALF_W)
      minY = Math.min(minY, pt.y - HALF_H - 44)
      maxY = Math.max(maxY, pt.y + HALF_H + 34)
    }
    const spanW = Math.max(820, maxX - minX + 180)
    const spanH = Math.max(520, maxY - minY + (cinematic ? 140 : 250))
    return Math.min(1.08, Math.min(1440 / spanW, 900 / spanH))
  }, [layout.positions, cinematic])

  // Trigger choreographed transition whenever `transitionSeq` changes.
  useEffect(() => {
    const startMap = prevPositionsRef.current
    const prevCommits = prevCommitsRef.current
    setAnimFromPos(startMap)

    const collapseKeys = Object.keys(repo.cue.collapseIntoMap)
    if (collapseKeys.length > 0) {
      setCollapsingCommits(prevCommits.filter((c) => c.id in repo.cue.collapseIntoMap))
    } else {
      setCollapsingCommits([])
    }

    const dur = Math.max(420, repo.cue.durationMs)
    const tStart = performance.now()
    setAnimProgress(0)
    let rafId = 0

    const tick = (now: number) => {
      const raw = Math.min(1, (now - tStart) / dur)
      setAnimProgress(raw)
      if (raw < 1) {
        rafId = requestAnimationFrame(tick)
      } else {
        prevPositionsRef.current = layout.positions
        prevCommitsRef.current = repo.commits
        setCollapsingCommits([])
      }
    }
    rafId = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(rafId)
      prevPositionsRef.current = layout.positions
      prevCommitsRef.current = repo.commits
    }
  }, [transitionSeq, layout.positions, repo.commits, repo.cue])

  const svgRef = useRef<SVGSVGElement | null>(null)
  const dragRef = useRef<{ readonly sx: number; readonly sy: number; readonly cx: number; readonly cy: number } | null>(
    null,
  )

  useEffect(() => {
    const el = svgRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const factor = e.deltaY < 0 ? 1.1 : 0.91
      setCamera((c) => ({ ...c, zoom: Math.max(0.45, Math.min(2.4, c.zoom * factor)) }))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if ((e.target as HTMLElement).dataset.interactive === 'true') return
    dragRef.current = { sx: e.clientX, sy: e.clientY, cx: camera.x, cy: camera.y }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current
    if (!drag) return
    const effZ = camera.zoom * autoScale
    const dx = (e.clientX - drag.sx) / effZ
    const dy = (e.clientY - drag.sy) / effZ
    setCamera((c) => ({ ...c, x: drag.cx + dx, y: drag.cy + dy }))
  }

  const onPointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (dragRef.current) {
      dragRef.current = null
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
  }

  const eased = manimSmooth(animProgress)

  const animatedPos = useMemo(() => {
    const map = new Map<string, Point2D>()
    for (const c of repo.commits) {
      const target = layout.positions.get(c.id) ?? { x: 0, y: 0 }
      const liftFromId = repo.cue.liftFromMap[c.id]
      const start =
        (liftFromId ? animFromPos.get(liftFromId) : undefined) ??
        animFromPos.get(c.id) ??
        (c.parents[0] ? layout.positions.get(c.parents[0]) : undefined) ??
        target

      if (animProgress >= 0.999) {
        map.set(c.id, target)
      } else {
        const liftArch =
          liftFromId && (repo.cue.kind === 'rebase' || repo.cue.kind === 'cherry-pick')
            ? -Math.sin(eased * Math.PI) * 86
            : 0
        map.set(c.id, {
          x: lerp(start.x, target.x, eased),
          y: lerp(start.y, target.y, eased) + liftArch,
        })
      }
    }
    return map
  }, [repo.commits, repo.cue, layout.positions, animFromPos, animProgress, eased])

  const activeInspectId = hoveredId ?? selectedCommitId
  const activeAncestors = useMemo(() => {
    if (!activeInspectId) return null
    return computeAncestors(repo.commits, activeInspectId)
  }, [repo.commits, activeInspectId])

  const inspectedCommit = useMemo(
    () => (activeInspectId ? repo.commits.find((c) => c.id === activeInspectId) ?? null : null),
    [repo.commits, activeInspectId],
  )

  const branchesByTip = useMemo(() => {
    const map = new Map<string, BranchRef[]>()
    for (const b of repo.branches) {
      const list = map.get(b.tip) ?? []
      list.push(b)
      map.set(b.tip, list)
    }
    return map
  }, [repo.branches])

  const headRef = repo.branches.find((b) => b.name === repo.headBranch) ?? repo.branches[0]
  const headPos = headRef ? animatedPos.get(headRef.tip) ?? null : null

  const createdSet = useMemo(() => new Set(repo.cue.createdIds), [repo.cue.createdIds])
  const flashEdgeSet = useMemo(() => {
    const s = new Set<string>()
    for (const [u, v] of repo.cue.flashEdges) s.add(`${u}->${v}`)
    return s
  }, [repo.cue.flashEdges])

  const effZoom = camera.zoom * autoScale
  const viewW = 1440 / effZoom
  const viewH = 900 / effZoom
  const viewX = -viewW * 0.5 - camera.x
  const viewY = -viewH * 0.5 - camera.y + (cinematic ? 0 : 12)

  return (
    <>
      <svg
        ref={svgRef}
        className="manim-svg"
        viewBox={`${viewX.toFixed(1)} ${viewY.toFixed(1)} ${viewW.toFixed(1)} ${viewH.toFixed(1)}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onDoubleClick={() => setCamera({ x: 0, y: 0, zoom: 1 })}
      >
        <defs>
          {/* Obsidian Studio Vignette + Diagonal Key-Light */}
          <radialGradient id="git-bg-vignette" cx="46%" cy="42%" r="72%">
            <stop offset="0%" stopColor={palette.bgCenter} />
            <stop offset="58%" stopColor={palette.bg} />
            <stop offset="100%" stopColor={dark ? '#04060A' : '#ECE6D8'} />
          </radialGradient>
          <linearGradient id="git-keylight" x1="8%" y1="0%" x2="88%" y2="100%">
            <stop offset="0%" stopColor={dark ? '#B8D4FF' : '#FFFFFF'} stopOpacity={dark ? 0.08 : 0.34} />
            <stop offset="48%" stopColor="#58C4DD" stopOpacity={dark ? 0.02 : 0} />
            <stop offset="100%" stopColor="#000000" stopOpacity={dark ? 0.28 : 0.04} />
          </linearGradient>

          {/* Smoked-Glass Commit Card Gradients */}
          <linearGradient id="git-card-glass" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={dark ? '#232C44' : '#FFFFFF'} stopOpacity={0.96} />
            <stop offset="50%" stopColor={dark ? '#13192A' : '#FAF8F3'} stopOpacity={0.98} />
            <stop offset="100%" stopColor={dark ? '#0B0F1A' : '#EFEAE0'} stopOpacity={0.99} />
          </linearGradient>
          <linearGradient id="git-card-sheen" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity={dark ? 0.15 : 0.45} />
            <stop offset="36%" stopColor="#FFFFFF" stopOpacity={dark ? 0.038 : 0.12} />
            <stop offset="50%" stopColor="#FFFFFF" stopOpacity={0} />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity={0} />
          </linearGradient>
          <linearGradient id="git-bevel-rim" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity={dark ? 0.44 : 0.88} />
            <stop offset="46%" stopColor="#94A3B8" stopOpacity={dark ? 0.16 : 0.26} />
            <stop offset="100%" stopColor="#0F172A" stopOpacity={dark ? 0.5 : 0.18} />
          </linearGradient>
          <linearGradient id="git-metal-ring" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#E2E8F0" />
            <stop offset="50%" stopColor="#64748B" />
            <stop offset="100%" stopColor="#CBD5E1" />
          </linearGradient>

          {/* Glowing Vertical HEAD Time-Beam Gradient */}
          <linearGradient id="git-head-beam" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={palette.flashGold} stopOpacity={0} />
            <stop offset="18%" stopColor={palette.flashGold} stopOpacity={dark ? 0.28 : 0.22} />
            <stop offset="50%" stopColor={palette.flashGold} stopOpacity={dark ? 0.58 : 0.42} />
            <stop offset="82%" stopColor={palette.flashGold} stopOpacity={dark ? 0.28 : 0.22} />
            <stop offset="100%" stopColor={palette.flashGold} stopOpacity={0} />
          </linearGradient>

          <pattern id="vein-dots" width="26" height="26" patternUnits="userSpaceOnUse">
            <circle cx="13" cy="13" r="1.15" fill={palette.dot} />
          </pattern>
          <pattern id="vein-grid-minor" width="40" height="40" patternUnits="userSpaceOnUse">
            <path d="M 40 0 L 0 0 0 40" fill="none" stroke={palette.gridMinor} strokeWidth="1" />
          </pattern>
          <pattern id="vein-grid-major" width="200" height="200" patternUnits="userSpaceOnUse">
            <rect width="200" height="200" fill="url(#vein-grid-minor)" />
            <path d="M 200 0 L 0 0 0 200" fill="none" stroke={palette.gridMajor} strokeWidth="1.2" />
          </pattern>

          <filter id="manim-glow" filterUnits="userSpaceOnUse" x="-2400" y="-1600" width="4800" height="3200">
            <feGaussianBlur stdDeviation="4.0" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id="flash-glow" filterUnits="userSpaceOnUse" x="-2400" y="-1600" width="4800" height="3200">
            <feGaussianBlur stdDeviation="3.4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id="git-soft-bloom" filterUnits="userSpaceOnUse" x="-2400" y="-1600" width="4800" height="3200">
            <feGaussianBlur stdDeviation="6.5" />
          </filter>
          <filter id="git-card-shadow" filterUnits="userSpaceOnUse" x="-2400" y="-1600" width="4800" height="3200">
            <feDropShadow dx="4" dy="12" stdDeviation="10" floodColor="#000000" floodOpacity={dark ? 0.72 : 0.14} />
          </filter>
        </defs>

        {/* Precision Studio Obsidian / Paper Surface */}
        <rect x={viewX - 2000} y={viewY - 2000} width={viewW + 4000} height={viewH + 4000} fill="url(#git-bg-vignette)" />
        <rect x={viewX - 2000} y={viewY - 2000} width={viewW + 4000} height={viewH + 4000} fill="url(#git-keylight)" />
        {gridStyle === 'dots' && (
          <rect x={viewX - 2000} y={viewY - 2000} width={viewW + 4000} height={viewH + 4000} fill="url(#vein-dots)" />
        )}
        {gridStyle === 'plane' && (
          <rect x={viewX - 2000} y={viewY - 2000} width={viewW + 4000} height={viewH + 4000} fill="url(#vein-grid-major)" />
        )}

        {/* Glowing Vertical HEAD Time-Beam highlighting the active repository snapshot */}
        {headPos && (
          <g pointerEvents="none" data-testid="head-time-beam">
            <rect
              x={headPos.x - 16}
              y={viewY - 120}
              width={32}
              height={viewH + 240}
              fill="url(#git-head-beam)"
              opacity={dark ? 0.24 : 0.14}
              filter="url(#git-soft-bloom)"
            />
            <line
              x1={headPos.x}
              y1={viewY - 120}
              x2={headPos.x}
              y2={viewY + viewH + 120}
              stroke="url(#git-head-beam)"
              strokeWidth={1.85}
              strokeDasharray="6 6"
            />
          </g>
        )}

        {/* Ghost origin trails after Rebase */}
        {repo.ghosts.map((g) => {
          const gPos = layout.ghostPositions.get(g.id)
          if (!gPos) return null
          const parentPos =
            (g.parentId ? layout.ghostPositions.get(`ghost:${g.parentId}`) : undefined) ??
            (g.parentId ? animatedPos.get(g.parentId) : undefined)
          const targetPos = animatedPos.get(g.replacedById)
          const toneHex = palette.tones[g.tone]
          const ghostOpacity = activeAncestors ? 0.16 : 0.46
          return (
            <g key={g.id} opacity={ghostOpacity}>
              {parentPos && (
                <path
                  d={cardEdgePath(parentPos, gPos)}
                  fill="none"
                  stroke={toneHex}
                  strokeWidth="1.8"
                  strokeDasharray="5 5"
                />
              )}
              {targetPos && (
                <path
                  d={rebaseGhostArcPath(gPos, targetPos)}
                  fill="none"
                  stroke={palette.flashGold}
                  strokeWidth="1.75"
                  strokeDasharray="5 6"
                  opacity={0.85}
                />
              )}
              <rect
                x={gPos.x - HALF_W}
                y={gPos.y - HALF_H}
                width={CARD_W}
                height={CARD_H}
                rx={13}
                fill="none"
                stroke={toneHex}
                strokeWidth="1.5"
                strokeDasharray="5 4"
              />
              <text
                x={gPos.x}
                y={gPos.y - 4}
                textAnchor="middle"
                fill={toneHex}
                fontSize="16"
                fontStyle="italic"
                fontFamily="'STIX Two Text', Georgia, serif"
              >
                {g.symbol} · {g.hash}
              </text>
              <text
                x={gPos.x}
                y={gPos.y + 18}
                textAnchor="middle"
                fill={palette.muted}
                fontSize="10.5"
                fontFamily="'IBM Plex Mono', monospace"
              >
                rebased origin
              </text>
            </g>
          )
        })}

        {/* Cherry-Pick dashed transfer arc when cherry-pick fires */}
        {repo.cue.cherryPickArc && (() => {
          const [srcId, dstId] = repo.cue.cherryPickArc
          const a = animatedPos.get(srcId)
          const b = animatedPos.get(dstId)
          if (!a || !b) return null
          const d = rebaseGhostArcPath(a, b)
          return (
            <g>
              <path d={d} fill="none" stroke={palette.tones.coral} strokeWidth={2} strokeDasharray="5 5" opacity={0.8} />
              <path
                d={d}
                fill="none"
                stroke={palette.flashGold}
                strokeWidth={4}
                strokeLinecap="round"
                pathLength={100}
                strokeDasharray="20 100"
                strokeDashoffset={100 - ((ambientTime * 45) % 120)}
                filter="url(#flash-glow)"
              />
            </g>
          )
        })()}

        {/* Multi-Pass Luminous Branch Rails & Commit-Propagation ShowPassingFlash Pulses */}
        {repo.commits.map((c, cIdx) => {
          const dst = animatedPos.get(c.id)
          if (!dst) return null
          return c.parents.map((pId, pIdx) => {
            const src = animatedPos.get(pId)
            if (!src) return null
            const d = cardEdgePath(src, dst)
            const edgeKey = `${pId}->${c.id}`
            const isHighlighted =
              activeAncestors !== null && activeAncestors.has(c.id) && activeAncestors.has(pId)
            const isDimmed = activeAncestors !== null && !isHighlighted
            const isCreated = createdSet.has(c.id) && animProgress < 1
            const isFlash = flashEdgeSet.has(edgeKey)
            const baseStroke = isHighlighted
              ? palette.flashGold
              : pIdx === 1
                ? palette.tones.emerald
                : palette.tones[c.tone]

            const opacity = isDimmed ? 0.16 : isHighlighted ? 1 : 0.92
            // Subtle continuous ambient propagation pulse across rails so the DAG breathes like cinema
            const ambPhase = ((ambientTime * 0.44 + cIdx * 0.23 + pIdx * 0.15) % 2.1) / 0.85
            const showAmbFlash = !isDimmed && ambPhase >= 0 && ambPhase <= 1
            const ambFade = showAmbFlash ? Math.sin(ambPhase * Math.PI) : 0

            return (
              <g key={edgeKey} opacity={opacity}>
                {dark && (
                  <>
                    <path
                      d={d}
                      transform="translate(0, 5)"
                      fill="none"
                      stroke="#000000"
                      strokeWidth={5.2}
                      strokeLinecap="round"
                      opacity={0.42}
                    />
                    <path
                      d={d}
                      fill="none"
                      stroke={baseStroke}
                      strokeWidth={isHighlighted ? 9.5 : 8}
                      strokeLinecap="round"
                      opacity={isHighlighted ? 0.28 : 0.18}
                      filter="url(#git-soft-bloom)"
                    />
                  </>
                )}
                <path
                  d={d}
                  fill="none"
                  stroke={baseStroke}
                  strokeWidth={isHighlighted ? 3.5 : 2.8}
                  strokeLinecap="round"
                  pathLength={100}
                  strokeDasharray={isCreated ? '100' : undefined}
                  strokeDashoffset={isCreated ? 100 * (1 - eased) : undefined}
                  filter={isHighlighted ? 'url(#manim-glow)' : undefined}
                />
                <path
                  d={d}
                  fill="none"
                  stroke="#FFFFFF"
                  strokeWidth={1.0}
                  strokeDasharray="2.2 3.4"
                  strokeLinecap="round"
                  opacity={dark ? 0.36 : 0.4}
                />

                {/* Choreographed OR Ambient ShowPassingFlash white-hot energy packet */}
                {(isFlash || showAmbFlash) && (
                  <>
                    <path
                      d={d}
                      fill="none"
                      stroke={palette.flashGold}
                      strokeWidth={5.2}
                      strokeLinecap="round"
                      pathLength={100}
                      strokeDasharray="20 100"
                      strokeDashoffset={
                        isFlash && animProgress < 1
                          ? 100 - eased * 120
                          : 100 - ambPhase * 120
                      }
                      opacity={isFlash && animProgress < 1 ? Math.sin(eased * Math.PI) : ambFade * 0.82}
                      filter="url(#flash-glow)"
                    />
                    <path
                      d={d}
                      fill="none"
                      stroke="#FFFFFF"
                      strokeWidth={1.8}
                      strokeLinecap="round"
                      pathLength={100}
                      strokeDasharray="11 100"
                      strokeDashoffset={
                        isFlash && animProgress < 1
                          ? 100 - eased * 120
                          : 100 - ambPhase * 120
                      }
                      opacity={isFlash && animProgress < 1 ? Math.sin(eased * Math.PI) : ambFade * 0.9}
                    />
                  </>
                )}
              </g>
            )
          })
        })}

        {/* Collapsing commits gliding into squashed card */}
        {animProgress < 0.99 &&
          collapsingCommits.map((old) => {
            const targetId = repo.cue.collapseIntoMap[old.id]
            if (!targetId) return null
            const fromPt = animFromPos.get(old.id)
            const toPt = animatedPos.get(targetId)
            if (!fromPt || !toPt) return null
            const x = lerp(fromPt.x, toPt.x, eased)
            const y = lerp(fromPt.y, toPt.y, eased)
            const toneHex = palette.tones[old.tone]
            return (
              <g key={`collapse:${old.id}`} opacity={1 - eased} transform={`translate(${x}, ${y}) scale(${1 - eased * 0.35})`}>
                <rect x={-HALF_W} y={-HALF_H} width={CARD_W} height={CARD_H} rx={14} fill={palette.nodeFill} stroke={toneHex} strokeWidth={1.8} />
                <text y={5} textAnchor="middle" fill={palette.ink} fontSize={15} fontStyle="italic">
                  {old.symbol}
                </text>
              </g>
            )
          })}

        {/* Beveled Smoked-Glass Commit Cards with SHA pills, +/- diff sparkbars, author badges & HEAD halo */}
        {repo.commits.map((c) => {
          const pt = animatedPos.get(c.id)
          if (!pt) return null
          const toneHex = palette.tones[c.tone]
          const isInspected = activeInspectId === c.id
          const isAnc = activeAncestors !== null && activeAncestors.has(c.id)
          const isDimmed = activeAncestors !== null && !isAnc
          const isCreated = createdSet.has(c.id) && animProgress < 1
          const attachedBranches = branchesByTip.get(c.id) ?? []
          const isHead = attachedBranches.some((b) => b.name === repo.headBranch)
          const scale = isCreated ? 0.72 + 0.28 * eased : 1

          const totalDiff = Math.max(1, c.additions + c.deletions)
          const barTotalW = 68
          const addW = Math.max(8, (c.additions / totalDiff) * barTotalW)
          const delW = Math.max(4, barTotalW - addW)

          return (
            <g
              key={c.id}
              transform={`translate(${pt.x.toFixed(1)}, ${pt.y.toFixed(1)}) scale(${scale.toFixed(3)})`}
              opacity={isDimmed ? 0.24 : 1}
              style={{ cursor: 'pointer' }}
              data-interactive="true"
              data-commit-id={c.id}
              filter="url(#git-card-shadow)"
              onMouseEnter={() => setHoveredId(c.id)}
              onMouseLeave={() => setHoveredId((prev) => (prev === c.id ? null : prev))}
              onClick={(e) => {
                e.stopPropagation()
                onSelectCommit(selectedCommitId === c.id ? null : c.id)
              }}
            >
              {/* Soft Colored Floor Aura */}
              {dark && (
                <rect
                  x={-HALF_W + 4}
                  y={-HALF_H + 6}
                  width={CARD_W - 8}
                  height={CARD_H - 4}
                  rx={16}
                  fill={isHead || isAnc ? palette.flashGold : toneHex}
                  opacity={isHead || isInspected ? 0.22 : 0.12}
                  filter="url(#git-soft-bloom)"
                />
              )}

              {/* Glowing HEAD / Ancestor Outer Focus Ring */}
              {(isHead || isInspected || isAnc) && (
                <rect
                  x={-HALF_W - 4.5}
                  y={-HALF_H - 4.5}
                  width={CARD_W + 9}
                  height={CARD_H + 9}
                  rx={18}
                  fill="none"
                  stroke={palette.flashGold}
                  strokeWidth={isHead || isInspected ? 2.1 : 1.4}
                  strokeDasharray={isHead ? '6 4' : undefined}
                  opacity={isHead || isInspected ? 0.92 : 0.6}
                  filter="url(#manim-glow)"
                />
              )}

              {/* Outer Beveled Smoked-Acrylic Commit Card */}
              <rect
                x={-HALF_W}
                y={-HALF_H}
                width={CARD_W}
                height={CARD_H}
                rx={14}
                fill="url(#git-card-glass)"
                stroke={isHead || isAnc ? palette.flashGold : 'url(#git-bevel-rim)'}
                strokeWidth={c.isMerge || isHead ? 2.1 : 1.75}
              />
              {/* Inner Hairline Accent Bevel + Diagonal Glass Sheen */}
              <rect
                x={-HALF_W + 3.5}
                y={-HALF_H + 3.5}
                width={CARD_W - 7}
                height={CARD_H - 7}
                rx={11}
                fill="url(#git-card-sheen)"
                stroke={toneHex}
                strokeWidth={1.15}
                strokeOpacity={dark ? 0.72 : 0.55}
              />
              {/* Top Specular Glass Rim Catchlight */}
              <line
                x1={-HALF_W + 16}
                y1={-HALF_H + 1.1}
                x2={HALF_W - 16}
                y2={-HALF_H + 1.1}
                stroke="#FFFFFF"
                strokeOpacity={dark ? 0.42 : 0.9}
                strokeWidth={1.15}
                strokeLinecap="round"
              />

              {/* Machined Metallic Left & Right Rail Pin Sockets */}
              {c.parents.length > 0 && (
                <g transform={`translate(${-HALF_W}, 0)`}>
                  <circle r={5.0} fill={dark ? '#080B11' : '#E6E2D8'} stroke="url(#git-metal-ring)" strokeWidth={1.25} />
                  <circle r={2.4} fill={toneHex} />
                </g>
              )}
              <g transform={`translate(${HALF_W}, 0)`}>
                <circle r={5.0} fill={dark ? '#080B11' : '#E6E2D8'} stroke="url(#git-metal-ring)" strokeWidth={1.25} />
                <circle r={2.4} fill={isHead ? palette.flashGold : toneHex} />
              </g>

              {/* TOP ROW: Symbol + Monospace SHA Pill + Author Initials Badge */}
              <text
                x={-HALF_W + 13}
                y={-15}
                fill={palette.ink}
                fontSize="15.5"
                fontWeight="600"
                fontStyle="italic"
                fontFamily="'STIX Two Text', Georgia, serif"
                style={{ pointerEvents: 'none', userSelect: 'none' }}
              >
                {c.symbol}
              </text>
              <g transform={`translate(${-HALF_W + (c.symbol.length >= 4 ? 50 : c.symbol.length === 3 ? 44 : 38)}, -27)`}>
                <rect width={40} height={16} rx={5} fill={palette.toneFill[c.tone]} stroke={toneHex} strokeOpacity={0.4} strokeWidth={0.8} />
                <text
                  x={20}
                  y={11.2}
                  textAnchor="middle"
                  fill={toneHex}
                  fontSize="9.6"
                  fontWeight="500"
                  fontFamily="'IBM Plex Mono', ui-monospace, monospace"
                  style={{ pointerEvents: 'none', userSelect: 'none' }}
                >
                  {c.hash}
                </text>
              </g>
              {/* Author Badge Circle */}
              <g transform={`translate(${HALF_W - 18}, -19)`}>
                <circle r={9.5} fill={dark ? '#182034' : '#ECE7DC'} stroke={toneHex} strokeOpacity={0.55} strokeWidth={1} />
                <text
                  y={3.2}
                  textAnchor="middle"
                  fill={palette.ink}
                  fontSize="8.2"
                  fontWeight="600"
                  fontFamily="'IBM Plex Mono', ui-monospace, monospace"
                  style={{ pointerEvents: 'none', userSelect: 'none' }}
                >
                  {c.author}
                </text>
              </g>

              {/* MIDDLE ROW: Concise Editorial Commit Message */}
              <text
                x={-HALF_W + 13}
                y={4.5}
                fill={palette.ink}
                fontSize="12"
                fontFamily="'STIX Two Text', Georgia, serif"
                opacity={0.92}
                style={{ pointerEvents: 'none', userSelect: 'none' }}
              >
                {c.message.length > 20 ? `${c.message.slice(0, 19)}…` : c.message}
              </text>

              {/* BOTTOM ROW: Live +/- Diff Sparkbar + Monospace Diff Readout */}
              <g transform={`translate(${-HALF_W + 13}, 18)`}>
                <rect width={addW} height={4.2} rx={2} fill={palette.addGreen} />
                <rect x={addW + 2} width={delW} height={4.2} rx={2} fill={palette.delRed} opacity={0.85} />
                <text
                  x={barTotalW + 8}
                  y={4.6}
                  fill={palette.addGreen}
                  fontSize="8.4"
                  fontFamily="'IBM Plex Mono', ui-monospace, monospace"
                  style={{ pointerEvents: 'none', userSelect: 'none' }}
                >
                  +{c.additions}
                </text>
                <text
                  x={barTotalW + 35}
                  y={4.6}
                  fill={palette.delRed}
                  fontSize="8.4"
                  fontFamily="'IBM Plex Mono', ui-monospace, monospace"
                  style={{ pointerEvents: 'none', userSelect: 'none' }}
                >
                  -{c.deletions}
                </text>
              </g>

              {/* Floating Branch Tag Pills stacked cleanly above tip cards */}
              {attachedBranches.map((b, bIdx) => {
                const bColor = palette.tones[b.tone]
                const isActiveBranch = b.name === repo.headBranch
                const tagText = isActiveBranch ? `HEAD · ${b.name}` : b.name
                const pillW = Math.max(66, tagText.length * 6.9 + 18)
                const pillY = -HALF_H - 22 - bIdx * 25
                return (
                  <g
                    key={b.name}
                    transform={`translate(0, ${pillY})`}
                    data-interactive="true"
                    style={{ cursor: 'pointer' }}
                    onClick={(e) => {
                      e.stopPropagation()
                      onSelectBranch(b.name)
                    }}
                  >
                    <line
                      x1={0}
                      y1={10}
                      x2={0}
                      y2={21}
                      stroke={isActiveBranch ? palette.flashGold : bColor}
                      strokeWidth="1.3"
                      strokeDasharray="2 2"
                      opacity={0.85}
                    />
                    <rect
                      x={-pillW * 0.5}
                      y={-10.5}
                      width={pillW}
                      height={21}
                      rx={10.5}
                      fill={dark ? '#111624' : '#FFFFFF'}
                      stroke={isActiveBranch ? palette.flashGold : bColor}
                      strokeWidth={isActiveBranch ? 1.8 : 1.3}
                    />
                    <text
                      x={0}
                      y={3.4}
                      textAnchor="middle"
                      fill={isActiveBranch ? palette.flashGold : bColor}
                      fontSize="10.4"
                      fontWeight="500"
                      fontFamily="'IBM Plex Mono', ui-monospace, monospace"
                      style={{ pointerEvents: 'none', userSelect: 'none' }}
                    >
                      {tagText}
                    </text>
                  </g>
                )
              })}
            </g>
          )
        })}
      </svg>

      {/* Whisper-quiet hovered/selected commit ancestor caption (hidden in ?cinematic=1) */}
      {!cinematic && inspectedCommit && activeAncestors && (
        <div className="ancestor-caption" data-testid="ancestor-caption">
          <span className="cap-symbol">{inspectedCommit.symbol}</span>
          <span className="cap-sep">·</span>
          <span className="cap-hash">{inspectedCommit.hash}</span>
          <span className="cap-sep">·</span>
          <span className="cap-msg">{inspectedCommit.message}</span>
          <span className="cap-sep">·</span>
          <span className="cap-anc">
            {activeAncestors.size} {activeAncestors.size === 1 ? 'commit' : 'commits'} in ancestor DAG
          </span>
        </div>
      )}
    </>
  )
}
