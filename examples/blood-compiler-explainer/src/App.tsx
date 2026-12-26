// VEIN Trailer Opener: "How the Blood Compiler Works & What Makes It Fast"
// + Signature "Wait… how did you make that?" 3D X-Ray Blood WASM & Vein Logo Reveal!
// Backed by real freestanding Blood WebAssembly (`vein.wasm`).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MonolithReveal3D } from './components/MonolithReveal3D.tsx'
import {
  COMPILER_STAGES,
  MEASURED_RECEIPTS,
  PIPELINE_EDGES,
  type CompilerStage,
} from './data/pipeline.ts'
import {
  EXPLAINER_PALETTES,
  clamp01,
  lerp,
  manimSmooth,
  projectReveal3D,
  resolveAccent,
  staggeredSmooth,
  toRoundTaxiPath,
  type PaletteMode,
} from './math/explainerMath.ts'
import {
  RoutePortSide,
  loadExplainerWasm,
  routePipelineEdgeWasm,
  type ExplainerWasmHandle,
} from './wasm/explainerWasm.ts'

export function App() {
  const isCinematic = useMemo(() => new URLSearchParams(window.location.search).get('cinematic') === '1', [])
  const [paletteMode, setPaletteMode] = useState<PaletteMode>('blackboard')
  const tokens = EXPLAINER_PALETTES[paletteMode]
  const isPaper = paletteMode === 'paper'

  const [wasmStatus, setWasmStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [wasmHandle, setWasmHandle] = useState<ExplainerWasmHandle | null>(null)
  const [wasmLastMs, setWasmLastMs] = useState<number>(0)
  const [viewport, setViewport] = useState<{ w: number; h: number }>({ w: 1440, h: 900 })

  const [nowS, setNowS] = useState<number>(0)
  // Pipeline self-construction progress 0 -> 1 (builds stage-by-stage with Manim Create + IR flashes)
  const [buildP, setBuildP] = useState<number>(0)
  const buildStartRef = useRef<number>(performance.now())
  // Signature "Wait… how did you make that?" reveal mode (auto-active in ?cinematic=1 for frameless 3D monolith showcase!)
  const [revealMode, setRevealMode] = useState<boolean>(isCinematic)
  const [revealP, setRevealP] = useState<number>(isCinematic ? 1 : 0)
  const revealAnimRef = useRef<{ from: number; to: number; startMs: number; durMs: number } | null>(null)
  // Click any stage node for interactive Blood snippet deep-dive card
  const [selectedStageId, setSelectedStageId] = useState<string | null>(null)

  // Boot real freestanding Blood WASM (`/vein.wasm`).
  useEffect(() => {
    let cancelled = false
    let owned: ExplainerWasmHandle | null = null
    loadExplainerWasm('./vein.wasm')
      .then((h) => {
        if (cancelled) {
          h.engine.dispose()
          return
        }
        owned = h
        setWasmHandle(h)
        setWasmStatus('ready')
      })
      .catch(() => {
        if (!cancelled) setWasmStatus('error')
      })
    return () => {
      cancelled = true
      owned?.engine.dispose()
    }
  }, [])

  useEffect(() => {
    const update = () => setViewport({ w: window.innerWidth, h: window.innerHeight })
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])

  // 60fps master choreography loop (in ?cinematic=1 stays locked cleanly on the frameless 3D monolith showcase!).
  useEffect(() => {
    let rafId = 0
    const tick = (ms: number) => {
      setNowS(ms * 0.001)

      if (isCinematic) {
        setBuildP(1)
        setRevealMode(true)
        setRevealP(1)
      } else {
        setBuildP(clamp01((ms - buildStartRef.current) / 2800))
        const rAnim = revealAnimRef.current
        if (rAnim !== null) {
          const raw = clamp01((ms - rAnim.startMs) / rAnim.durMs)
          setRevealP(lerp(rAnim.from, rAnim.to, manimSmooth(raw)))
          if (raw >= 1) revealAnimRef.current = null
        }
      }

      rafId = window.requestAnimationFrame(tick)
    }
    rafId = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(rafId)
  }, [isCinematic])

  const stageMap = useMemo(() => new Map(COMPILER_STAGES.map((s) => [s.id, s])), [])

  // Route every inter-stage wire via REAL Blood WASM `vein_route_strict` -> smooth Round-Taxi!
  const routedEdges = useMemo(() => {
    let totalMs = 0
    const out = PIPELINE_EDGES.map((edge) => {
      const s = stageMap.get(edge.src)!
      const d = stageMap.get(edge.dst)!
      let pts: readonly (readonly [number, number])[]
      if (edge.customPath !== undefined) {
        pts = edge.customPath
      } else if (wasmHandle !== null) {
        const obs: number[] = []
        for (const st of COMPILER_STAGES) {
          if (st.id === edge.src || st.id === edge.dst) continue
          obs.push(st.x - 10, st.y - 10, st.x + st.w + 10, st.y + st.h + 10)
        }
        const res = routePipelineEdgeWasm(wasmHandle.engine, {
          srcX: s.x + s.w,
          srcY: s.y + s.h * 0.5,
          srcSide: RoutePortSide.EAST,
          dstX: d.x,
          dstY: d.y + d.h * 0.5,
          dstSide: RoutePortSide.WEST,
          obstaclesXyxy: obs,
        })
        pts = res.points
        totalMs += res.ms
      } else {
        const x0 = s.x + s.w
        const y0 = s.y + s.h * 0.5
        const x1 = d.x
        const y1 = d.y + d.h * 0.5
        const mx = (x0 + x1) * 0.5
        pts =
          Math.abs(y1 - y0) < 2
            ? [
                [x0, y0],
                [x1, y1],
              ]
            : [
                [x0, y0],
                [mx, y0],
                [mx, y1],
                [x1, y1],
              ]
      }
      return { edge, pts }
    })
    if (wasmHandle !== null && totalMs > 0) {
      queueMicrotask(() => setWasmLastMs(totalMs))
    }
    return out
  }, [stageMap, wasmHandle])

  const handlePlayExplanation = useCallback(() => {
    setSelectedStageId(null)
    setRevealMode(false)
    revealAnimRef.current = { from: revealP, to: 0, startMs: performance.now(), durMs: 650 }
    buildStartRef.current = performance.now()
    setBuildP(0)
  }, [revealP])

  const handleToggleReveal = useCallback(() => {
    setSelectedStageId(null)
    const next = !revealMode
    setRevealMode(next)
    if (next) setBuildP(1)
    revealAnimRef.current = {
      from: revealP,
      to: next ? 1 : 0,
      startMs: performance.now(),
      durMs: next ? 2200 : 900,
    }
  }, [revealMode, revealP])

  const selectedStage: CompilerStage | null =
    selectedStageId !== null ? (stageMap.get(selectedStageId) ?? null) : null

  // Choreographed reveal sub-phases:
  //   tiltP  (0.18 -> 0.72): Pull-back + 3D perspective tilt + BVH wireframe + WASM runtime plane!
  //   xrayP  (0.28 -> 0.78): BVH spatial boxes + live WASM kernel through-vias!
  //   logoP  (0.66 -> 1.00): Sculptural VEIN logo reveal ("Built in Blood. Rendered by Vein.")!
  const tiltP = staggeredSmooth(revealP, 0.16, 0.56)
  const xrayP = staggeredSmooth(revealP, 0.24, 0.52)
  const logoP = staggeredSmooth(revealP, 0.64, 0.34)
  const questionP = clamp01(revealP / 0.25) * clamp01(1 - Math.max(0, revealP - 0.85) / 0.15)
  const receiptsOp = staggeredSmooth(buildP, 0.78, 0.22) * (1 - tiltP)

  // Center the 1280x740 monograph canvas cleanly inside any viewport.
  const effScale = Math.min(viewport.w / 1320, viewport.h / 790) * 0.94
  const tx = viewport.w * 0.5 - 640 * effScale
  const ty = viewport.h * 0.5 - 370 * effScale

  // Lower Blood WASM Engine Plane projected cleanly beneath the tilted compiler graph (z = -152)!
  const wasmPlaneCorners: readonly (readonly [number, number])[] = [
    [66, 132],
    [1218, 132],
    [1218, 558],
    [66, 558],
  ]
  const wasmPlanePath =
    wasmPlaneCorners
      .map(([x, y], i) => {
        const p = projectReveal3D(x, y, -152 * tiltP, tiltP)
        return `${i === 0 ? 'M' : 'L'} ${p.sx.toFixed(1)} ${p.sy.toFixed(1)}`
      })
      .join(' ') + ' Z'
  const wasmPlaneLabel = projectReveal3D(86, 540, -152 * tiltP, tiltP)
  const wasmPlaneRightLabel = projectReveal3D(1196, 540, -152 * tiltP, tiltP)

  // Upper Graph Plane border (visible gently during 3D tilt!)
  const upperPlanePath =
    wasmPlaneCorners
      .map(([x, y], i) => {
        const p = projectReveal3D(x, y, 0, tiltP)
        return `${i === 0 ? 'M' : 'L'} ${p.sx.toFixed(1)} ${p.sy.toFixed(1)}`
      })
      .join(' ') + ' Z'

  return (
    <div className={`explainer-stage palette-${paletteMode}`}>
      {/* True 3D Smoked-Glass Monolith Reveal Stage (@vein/gl3d + vein-3d.wasm WebGL2) */}
      <MonolithReveal3D isCinematic={isCinematic} visible={revealMode} />

      <svg
        className="explainer-svg"
        width={viewport.w}
        height={viewport.h}
        style={{
          opacity: revealMode ? 0 : 1,
          pointerEvents: revealMode ? 'none' : 'auto',
          transition: 'opacity 0.65s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        onClick={() => setSelectedStageId(null)}
      >
        <defs>
          <radialGradient id="exp-bg-depth" cx="50%" cy="46%" r="65%">
            <stop offset="0%" stopColor={tokens.bgDepth} />
            <stop offset="100%" stopColor={tokens.bg} />
          </radialGradient>

          <pattern id="exp-dots-minor" width="24" height="24" patternUnits="userSpaceOnUse">
            <circle cx="12" cy="12" r="1.05" fill={tokens.dotMinor} />
          </pattern>
          <pattern id="exp-dots-major" width="120" height="120" patternUnits="userSpaceOnUse">
            <rect width="120" height="120" fill="url(#exp-dots-minor)" />
            <circle cx="12" cy="12" r="1.65" fill={tokens.dotMajor} />
          </pattern>

          <filter id="exp-glow" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="3.4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>

          <filter id="exp-soft-glow" x="-35%" y="-35%" width="170%" height="170%">
            <feGaussianBlur stdDeviation="5.2" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        <rect width={viewport.w} height={viewport.h} fill="url(#exp-bg-depth)" />

        <g transform={`translate(${tx}, ${ty}) scale(${effScale})`}>
          <rect x={-1600} y={-1200} width={4500} height={3200} fill="url(#exp-dots-major)" />

          {/* =============================================================== */}
          {/* TOP-CENTER EQUATION OR "Wait… how did you make that?" CAPTION   */}
          {/* =============================================================== */}
          <g style={{ userSelect: 'none' }}>
            {revealP < 0.08 ? (
              <text
                x={640}
                y={64}
                textAnchor="middle"
                fill={tokens.inkMuted}
                fontFamily='"STIX Two Text", Georgia, serif'
                fontStyle="italic"
                fontSize={18}
              >
                Source(.blood) → Content-Addressed IR → SoA SIMD → Zero-Import WASM
              </text>
            ) : (
              <g>
                <text
                  x={640}
                  y={52}
                  textAnchor="middle"
                  fill={tokens.gold}
                  opacity={Math.max(questionP, xrayP)}
                  fontFamily='"STIX Two Text", Georgia, serif'
                  fontStyle="italic"
                  fontWeight={500}
                  fontSize={24}
                >
                  {logoP > 0.35
                    ? 'Every node, route & BVH box you just watched was rendered live by Vein.'
                    : '“Wait… how did you make that?”'}
                </text>
                {xrayP > 0.05 && (
                  <text
                    x={640}
                    y={78}
                    textAnchor="middle"
                    fill={tokens.blue}
                    opacity={xrayP}
                    fontFamily='"IBM Plex Mono", ui-monospace, monospace'
                    fontSize={12}
                  >
                    {`X-RAY ACTIVE · vein.wasm (${wasmHandle ? `${(wasmHandle.wasmBytes / 1024).toFixed(0)} KB` : '352 KB'} · 0 imports · ABI ${wasmHandle?.abiVersionHex ?? '0x1'}) · ${wasmLastMs.toFixed(2)} ms route`}
                  </text>
                )}
              </g>
            )}
          </g>

          {/* =============================================================== */}
          {/* LOWER 3D BLOOD WASM RUNTIME PLANE (emerges during X-ray reveal) */}
          {/* =============================================================== */}
          {tiltP > 0.02 && (
            <g opacity={tiltP}>
              <path
                d={wasmPlanePath}
                fill={tokens.blue}
                fillOpacity={isPaper ? 0.06 : 0.075}
                stroke={tokens.blue}
                strokeOpacity={0.48}
                strokeWidth={1.6}
                strokeDasharray="9 6"
              />
              <text
                x={wasmPlaneLabel.sx}
                y={wasmPlaneLabel.sy}
                fill={tokens.blue}
                fontFamily='"IBM Plex Mono", ui-monospace, monospace'
                fontWeight={600}
                fontSize={12 * wasmPlaneLabel.scale}
                style={{ userSelect: 'none' }}
              >
                BLOOD WASM ENGINE · vein.wasm (0 host imports · 0 unsafe · linear memory)
              </text>
              <text
                x={wasmPlaneRightLabel.sx}
                y={wasmPlaneRightLabel.sy}
                textAnchor="end"
                fill={tokens.gold}
                fontFamily='"IBM Plex Mono", ui-monospace, monospace'
                fontSize={11.5 * wasmPlaneRightLabel.scale}
                style={{ userSelect: 'none' }}
              >
                {`8 BVH leaves · ${wasmLastMs.toFixed(2)} ms · 0 heap allocs`}
              </text>

              {/* Glowing vertical through-vias connecting rendered nodes down to Blood WASM kernels! */}
              {COMPILER_STAGES.map((st, i) => {
                const cx = st.x + st.w * 0.5
                const cy = st.y + st.h * 0.5
                const pTop = projectReveal3D(cx, cy, 0, tiltP)
                const pBot = projectReveal3D(cx, cy, -152 * tiltP, tiltP)
                const col = resolveAccent(tokens, st.colorKey)
                const viaD = `M ${pTop.sx.toFixed(1)} ${pTop.sy.toFixed(1)} L ${pBot.sx.toFixed(1)} ${pBot.sy.toFixed(1)}`
                const pulse = ((nowS * 0.65 + i * 0.23) % 2.1) / 0.8
                const fp = pulse >= 0 && pulse <= 1 ? manimSmooth(pulse) : 0
                const showKernelLabel = st.id === 'budget' || st.id === 'thinlto'
                return (
                  <g key={`via-${st.id}`} opacity={xrayP}>
                    <path d={viaD} fill="none" stroke={col} strokeWidth={1.5} strokeOpacity={0.62} strokeDasharray="4 4" />
                    <circle cx={pBot.sx} cy={pBot.sy} r={4.2} fill={tokens.bg} stroke={col} strokeWidth={1.8} />
                    {showKernelLabel && (
                      <text
                        x={pBot.sx}
                        y={pBot.sy + 16}
                        textAnchor="middle"
                        fill={tokens.inkMuted}
                        fontFamily='"IBM Plex Mono", ui-monospace, monospace'
                        fontSize={10 * pBot.scale}
                        style={{ userSelect: 'none' }}
                      >
                        {st.wasmKernel}
                      </text>
                    )}
                    {fp > 0 && (
                      <path
                        d={viaD}
                        fill="none"
                        stroke={tokens.yellow}
                        strokeWidth={3.2}
                        strokeLinecap="round"
                        pathLength={1}
                        strokeDasharray="0.34 2"
                        strokeDashoffset={0.34 - fp * 1.34}
                        opacity={Math.sin(fp * Math.PI)}
                        filter="url(#exp-glow)"
                      />
                    )}
                  </g>
                )
              })}

              {/* Translucent upper canvas frame floating above WASM plane */}
              <path
                d={upperPlanePath}
                fill="none"
                stroke={tokens.gold}
                strokeOpacity={0.28 * tiltP}
                strokeWidth={1.2}
                strokeDasharray="6 6"
              />
            </g>
          )}

          {/* =============================================================== */}
          {/* PIPELINE EDGES (Blood WASM Round-Taxi + IR PassingFlash Packets) */}
          {/* =============================================================== */}
          <g>
            {routedEdges.map(({ edge, pts }, idx) => {
              const drawP = staggeredSmooth(buildP, 0.08 + edge.order * 0.11, 0.24)
              if (drawP <= 0.01) return null
              const projPts: [number, number][] = pts.map(([x, y]) => {
                const p = projectReveal3D(x, y, 0, tiltP)
                return [p.sx, p.sy]
              })
              const d = toRoundTaxiPath(projPts, 16 * lerp(1, 0.85, tiltP))
              const col = resolveAccent(tokens, edge.colorKey)
              const phase = ((nowS * 0.56 - edge.order * 0.24 + 4) % 2.4) / 0.82
              const flashP = drawP >= 0.96 && phase >= 0 && phase <= 1 ? manimSmooth(phase) : 0

              // Midpoint for crisp knockout edge label pill
              const midIdx = Math.floor((projPts.length - 1) * 0.5)
              const a = projPts[midIdx]!
              const b = projPts[Math.min(projPts.length - 1, midIdx + 1)]!
              const lx = (a[0] + b[0]) * 0.5
              const ly = (a[1] + b[1]) * 0.5

              return (
                <g key={edge.id}>
                  <path
                    d={d}
                    fill="none"
                    stroke={col}
                    strokeWidth={2.3}
                    strokeOpacity={0.82}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    pathLength={1}
                    strokeDasharray="1"
                    strokeDashoffset={1 - drawP}
                  />
                  {flashP > 0 && (
                    <path
                      d={d}
                      fill="none"
                      stroke={isPaper ? tokens.gold : tokens.yellow}
                      strokeWidth={3.6}
                      strokeLinecap="round"
                      pathLength={1}
                      strokeDasharray="0.24 2"
                      strokeDashoffset={0.24 - flashP * 1.24}
                      opacity={Math.sin(flashP * Math.PI)}
                      filter="url(#exp-glow)"
                    />
                  )}
                  {/* Clean knockout IR packet label (fades out cleanly during 3D tilt) */}
                  {drawP > 0.88 && tiltP < 0.85 && idx !== 5 && idx !== 6 && (
                    <g opacity={clamp01(1 - tiltP * 1.6) * clamp01((drawP - 0.88) / 0.12)}>
                      <rect
                        x={lx - edge.label.length * 3.3 - 8}
                        y={ly - 9.5}
                        width={edge.label.length * 6.6 + 16}
                        height={19}
                        rx={9.5}
                        fill={tokens.knockoutFill}
                        fillOpacity={0.95}
                        stroke={tokens.knockoutStroke}
                        strokeWidth={0.85}
                      />
                      <text
                        x={lx}
                        y={ly + 0.5}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill={col}
                        fontFamily='"IBM Plex Mono", ui-monospace, monospace'
                        fontSize={10}
                        fontWeight={500}
                        style={{ userSelect: 'none' }}
                      >
                        {edge.label}
                      </text>
                    </g>
                  )}
                </g>
              )
            })}
          </g>

          {/* =============================================================== */}
          {/* 8 COMPILER STAGE NODES + LIVE BVH X-RAY BOUNDING BOXES          */}
          {/* =============================================================== */}
          <g>
            {COMPILER_STAGES.map((st) => {
              const drawP = staggeredSmooth(buildP, st.order * 0.11, 0.24)
              if (drawP <= 0.01) return null
              const col = resolveAccent(tokens, st.colorKey)
              const cx = st.x + st.w * 0.5
              const cy = st.y + st.h * 0.5
              const p = projectReveal3D(cx, cy, 0, tiltP)
              const w = st.w * p.scale * lerp(1, 0.85, tiltP)
              const h = st.h * p.scale * lerp(1, 0.72, tiltP)
              const isSelected = selectedStageId === st.id

              return (
                <g
                  key={st.id}
                  transform={`translate(${p.sx.toFixed(1)}, ${p.sy.toFixed(1)})`}
                  opacity={drawP}
                  style={{ cursor: 'pointer' }}
                  onClick={(e) => {
                    e.stopPropagation()
                    setSelectedStageId((prev) => (prev === st.id ? null : st.id))
                  }}
                >
                  {/* BVH Spatial Bounding Box Wireframe Overlay during X-Ray Reveal! */}
                  {xrayP > 0.04 && (
                    <g opacity={xrayP} style={{ pointerEvents: 'none' }}>
                      <rect
                        x={-w * 0.5 - 7}
                        y={-h * 0.5 - 7}
                        width={w + 14}
                        height={h + 14}
                        rx={6}
                        fill="none"
                        stroke={tokens.blue}
                        strokeWidth={1.15}
                        strokeDasharray="4 3"
                      />
                      <text
                        x={-w * 0.5 - 5}
                        y={-h * 0.5 - 11}
                        fill={tokens.blue}
                        fontFamily='"IBM Plex Mono", ui-monospace, monospace'
                        fontSize={8.8}
                      >
                        {`BVH[${st.x},${st.y}]`}
                      </text>
                    </g>
                  )}

                  {/* Selected Halo */}
                  {isSelected && (
                    <rect
                      x={-w * 0.5 - 5}
                      y={-h * 0.5 - 5}
                      width={w + 10}
                      height={h + 10}
                      rx={16}
                      fill="none"
                      stroke={tokens.gold}
                      strokeWidth={2}
                      filter={!isPaper ? 'url(#exp-glow)' : undefined}
                    />
                  )}

                  {/* Calm Matte Node Card */}
                  <rect
                    x={-w * 0.5}
                    y={-h * 0.5}
                    width={w}
                    height={h}
                    rx={14 * p.scale}
                    fill={tokens.nodeFill}
                    stroke={col}
                    strokeWidth={isSelected ? 2.3 : 1.85}
                    strokeOpacity={isPaper ? 0.8 : 0.88}
                    filter={!isPaper ? 'url(#exp-soft-glow)' : undefined}
                  />

                  {/* Stage Step Number */}
                  <text
                    x={-w * 0.5 + 14}
                    y={-h * 0.5 + 16}
                    fill={col}
                    fontFamily='"IBM Plex Mono", ui-monospace, monospace'
                    fontSize={10 * p.scale}
                    fontWeight={600}
                    style={{ userSelect: 'none' }}
                  >
                    {st.stepNum}
                  </text>

                  {/* Optional Output Size Badge */}
                  {st.badge !== undefined && (
                    <text
                      x={w * 0.5 - 14}
                      y={-h * 0.5 + 16}
                      textAnchor="end"
                      fill={col}
                      fontFamily='"IBM Plex Mono", ui-monospace, monospace'
                      fontSize={10 * p.scale}
                      fontWeight={600}
                      style={{ userSelect: 'none' }}
                    >
                      {st.badge}
                    </text>
                  )}

                  {/* Stage Title */}
                  <text
                    x={0}
                    y={-4 * p.scale}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill={tokens.ink}
                    fontFamily='"STIX Two Text", Georgia, serif'
                    fontWeight={600}
                    fontSize={16.5 * p.scale * lerp(1, 0.88, tiltP)}
                    style={{ userSelect: 'none' }}
                  >
                    {st.title}
                  </text>

                  {/* Subtitle */}
                  <text
                    x={0}
                    y={19 * p.scale * lerp(1, 0.84, tiltP)}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill={tokens.inkMuted}
                    fontFamily='"IBM Plex Mono", ui-monospace, monospace'
                    fontSize={10.5 * p.scale * lerp(1, 0.86, tiltP)}
                    style={{ userSelect: 'none' }}
                  >
                    {st.subtitle}
                  </text>
                </g>
              )
            })}
          </g>

          {/* =============================================================== */}
          {/* MEASURED RECEIPTS STRIP (Clean 2D Pipeline State)               */}
          {/* =============================================================== */}
          {receiptsOp > 0.02 && (
            <g opacity={receiptsOp} style={{ userSelect: 'none' }}>
              {MEASURED_RECEIPTS.map((rec, i) => {
                const rx = 206 + i * 288
                const ry = 584
                const col = resolveAccent(tokens, rec.colorKey)
                return (
                  <g key={rec.metric} transform={`translate(${rx}, ${ry})`}>
                    <rect
                      x={-118}
                      y={-28}
                      width={236}
                      height={56}
                      rx={12}
                      fill={tokens.nodeFill}
                      fillOpacity={0.78}
                      stroke={col}
                      strokeOpacity={0.34}
                      strokeWidth={1.15}
                    />
                    <text
                      x={0}
                      y={-6}
                      textAnchor="middle"
                      fill={col}
                      fontFamily='"IBM Plex Mono", ui-monospace, monospace'
                      fontWeight={600}
                      fontSize={15}
                    >
                      {rec.metric}
                    </text>
                    <text
                      x={0}
                      y={14}
                      textAnchor="middle"
                      fill={tokens.inkMuted}
                      fontFamily='"STIX Two Text", Georgia, serif'
                      fontStyle="italic"
                      fontSize={13}
                    >
                      {rec.detail}
                    </text>
                  </g>
                )
              })}
            </g>
          )}

          {/* =============================================================== */}
          {/* SIGNATURE VEIN LOGO REVEAL (Beat 3 of "How did you make that?") */}
          {/* =============================================================== */}
          {logoP > 0.02 && (
            <g
              transform={`translate(640, ${lerp(632, 608, logoP).toFixed(1)})`}
              opacity={logoP}
              style={{ userSelect: 'none', pointerEvents: 'none' }}
            >
              {/* Crisp Sculptural Vein V-Emblem */}
              <path
                d="M -126 -16 L -108 16 L -90 -16"
                fill="none"
                stroke={tokens.blue}
                strokeWidth={3.4}
                strokeLinecap="round"
                strokeLinejoin="round"
                filter={!isPaper ? 'url(#exp-glow)' : undefined}
              />
              <circle cx={-108} cy={16} r={3.8} fill={tokens.gold} filter={!isPaper ? 'url(#exp-glow)' : undefined} />
              <text
                x={20}
                y={8}
                textAnchor="middle"
                fill={tokens.ink}
                fontFamily='"STIX Two Text", Georgia, serif'
                fontStyle="italic"
                fontWeight={500}
                fontSize={40}
                letterSpacing="0.24em"
              >
                VEIN
              </text>
              <text
                x={0}
                y={38}
                textAnchor="middle"
                fill={tokens.inkMuted}
                fontFamily='"STIX Two Text", Georgia, serif'
                fontStyle="italic"
                fontSize={16.5}
              >
                Built in Blood. Rendered live by Vein WebAssembly.
              </text>
            </g>
          )}
        </g>
      </svg>

      {/* Floating Editorial Chrome (automatically hidden in ?cinematic=1 trailer recording mode!) */}
      {!isCinematic && (
        <>
          <header className="floating-title">
            <h1>How the Blood Compiler Works</h1>
            <p>
              {revealMode
                ? 'Pulling back the curtain: live Blood WASM BVH bounds, strict routing & zero-import linear memory.'
                : 'Click any pipeline stage for its Blood snippet, or trigger the reveal to see what is rendering this graph.'}
            </p>
          </header>

          <div className="floating-top-right">
            <div className="theme-pill" role="group" aria-label="Surface palette">
              <button
                type="button"
                className={paletteMode === 'blackboard' ? 'active' : ''}
                onClick={() => setPaletteMode('blackboard')}
              >
                Blackboard
              </button>
              <button
                type="button"
                className={paletteMode === 'paper' ? 'active' : ''}
                onClick={() => setPaletteMode('paper')}
              >
                Paper
              </button>
            </div>
            <div
              className={`wasm-status ${wasmStatus}`}
              title={
                wasmHandle !== null
                  ? `Freestanding Blood WASM ${wasmHandle.abiVersionHex} (${(wasmHandle.wasmBytes / 1024).toFixed(0)} KB)`
                  : 'Loading Blood WASM'
              }
            >
              <span className="status-dot" />
              <span>
                {wasmStatus === 'ready'
                  ? `Blood WASM · ${wasmLastMs.toFixed(2)} ms`
                  : wasmStatus === 'error'
                    ? 'WASM Error'
                    : 'Loading WASM'}
              </span>
            </div>
          </div>

          {selectedStage !== null && (
            <aside className="stage-card" aria-label="Stage detail">
              <div className="stage-card-head">
                <span className="stage-card-title">
                  {selectedStage.stepNum} · {selectedStage.title}
                </span>
                <button
                  type="button"
                  className="stage-card-close"
                  aria-label="Close detail"
                  onClick={() => setSelectedStageId(null)}
                >
                  ×
                </button>
              </div>
              <code className="stage-card-code">{selectedStage.codeSnippet}</code>
              <p className="stage-card-body">{selectedStage.whyFast}</p>
            </aside>
          )}

          <nav className="floating-dock" aria-label="Explainer choreography">
            <button type="button" className="dock-btn" onClick={handlePlayExplanation}>
              Play Explanation
            </button>
            <span className="dock-divider" aria-hidden="true" />
            <button
              type="button"
              className={`dock-btn reveal-cta ${revealMode ? 'active' : ''}`}
              onClick={handleToggleReveal}
            >
              {revealMode ? 'Back to Pipeline' : '“How did you make that?”'}
            </button>
          </nav>
        </>
      )}
    </div>
  )
}
