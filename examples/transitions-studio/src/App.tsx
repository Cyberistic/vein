// VEIN // TRANSITIONS — Manim & Smoked-Glass Motion Choreography Studio
// 6 choreographed transition chapters + scrubbable 0.00 -> 1.00 master timeline + live Easing/Spring Phase Plot
// + frameless `?cinematic=1` 12-second looping showcase powered by freestanding Blood WebAssembly (`vein.wasm`).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { DiffSplitChapter } from './chapters/DiffSplitChapter.tsx'
import { PortalDiveChapter } from './chapters/PortalDiveChapter.tsx'
import { ShapeMorphChapter } from './chapters/ShapeMorphChapter.tsx'
import { Tilt3DChapter } from './chapters/Tilt3DChapter.tsx'
import { TopologyChapter } from './chapters/TopologyChapter.tsx'
import { WireMeltChapter } from './chapters/WireMeltChapter.tsx'
import { EasingPhasePlot } from './components/StudioPrimitives.tsx'
import {
  STUDIO_PALETTES,
  clamp01,
  type BackgroundVariant,
  type PaletteMode,
} from './math/motion.ts'
import { loadStudioWasm, type StudioWasmHandle } from './wasm/studioWasm.ts'

type ChapterId = 'topology' | 'wire-melt' | 'portal-dive' | 'shape-morph' | 'tilt-3d' | 'diff-split'

const CHAPTER_ORDER: readonly ChapterId[] = [
  'topology',
  'wire-melt',
  'portal-dive',
  'shape-morph',
  'tilt-3d',
  'diff-split',
]

const CHAPTER_META: Record<
  ChapterId,
  { readonly numeral: string; readonly short: string; readonly title: string; readonly prompt: string; readonly durationS: number }
> = {
  topology: {
    numeral: 'I',
    short: 'Topology',
    title: 'I. Staggered Topology Morph',
    prompt: '16 smoked-glass serif nodes ripple by depth across Sugiyama DAG, Radial, Force, Ring, Matrix & Blood WASM Auto-DAG.',
    durationS: 10.5,
  },
  'wire-melt': {
    numeral: 'II',
    short: 'Wire Melt',
    title: 'II. Continuous Wire Melt',
    prompt: 'Uniform 36-point arc-length resampling melts braided cables across Bézier, Blood WASM Round-Taxi, Rope, Vine & Ink.',
    durationS: 9.5,
  },
  'portal-dive': {
    numeral: 'III',
    short: 'Portal Dive',
    title: 'III. 4-Level van Wijk Portal Dive',
    prompt: 'Hyperbolic camera flight zooms seamlessly into nested borders: 8-Bit CPU › 4-Bit ALU › Full Adder › CMOS Transistors.',
    durationS: 9.0,
  },
  'shape-morph': {
    numeral: 'IV',
    short: 'Shape Morph',
    title: 'IV. Universal 10-SDF Geometry Morph',
    prompt: '48-vertex parameterized contours morph live connected nodes from Circle through IC Chip, Logic Gate & Cylinder.',
    durationS: 8.5,
  },
  'tilt-3d': {
    numeral: 'V',
    short: '2D ↔ 3D',
    title: 'V. 2D Schematic ↔ 3D Slab Extrusion',
    prompt: 'Flat schematic planes tilt smoothly to 52° isometric depth, revealing glowing vertical through-vias.',
    durationS: 6.5,
  },
  'diff-split': {
    numeral: 'VI',
    short: 'Diff & Split',
    title: 'VI. Create, Split & Passing Flash',
    prompt: 'ReplacementTransform cleaves a monolithic block into 3 pipelined kernels with staggered Create wires & golden waves.',
    durationS: 7.0,
  },
}

function parseInitialParams(): {
  readonly cinematic: boolean
  readonly chapter: ChapterId
  readonly initialT: number
  readonly fixedT: boolean
  readonly palette: PaletteMode
} {
  const q = new URLSearchParams(window.location.search)
  const cinematic = q.get('cinematic') === '1'
  const chParam = q.get('chapter')
  const validChapter = CHAPTER_ORDER.find((c) => c === chParam)
  const chapter: ChapterId = validChapter ?? (cinematic ? 'wire-melt' : 'topology')
  const tParam = q.get('t')
  const parsedT = tParam !== null ? Number(tParam) : Number.NaN
  const fixedT = Number.isFinite(parsedT)
  const initialT = fixedT ? clamp01(parsedT) : cinematic ? 0.44 : 0.24
  const palette: PaletteMode = q.get('palette') === 'paper' ? 'paper' : 'blackboard'
  return { cinematic, chapter, initialT, fixedT, palette }
}

export function App() {
  const init = useMemo(() => parseInitialParams(), [])
  const [chapter, setChapter] = useState<ChapterId>(init.chapter)
  const [paletteMode, setPaletteMode] = useState<PaletteMode>(init.palette)
  const [bgVariant, setBgVariant] = useState<BackgroundVariant>('dots')
  const [timelineT, setTimelineT] = useState<number>(init.initialT)
  const [playing, setPlaying] = useState<boolean>(!init.fixedT)
  const [autoReel, setAutoReel] = useState<boolean>(init.cinematic && !init.fixedT)
  const [speed, setSpeed] = useState<0.5 | 1 | 2>(1)
  const [nowS, setNowS] = useState<number>(0)

  const [wasmStatus, setWasmStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [wasmHandle, setWasmHandle] = useState<StudioWasmHandle | null>(null)
  const [wasmLastMs, setWasmLastMs] = useState<number>(0)
  const [viewport, setViewport] = useState<{ w: number; h: number }>({ w: 1440, h: 900 })

  const tokens = STUDIO_PALETTES[paletteMode]
  const isPaper = paletteMode === 'paper'

  const chapterRef = useRef<ChapterId>(chapter)
  chapterRef.current = chapter
  const playingRef = useRef<boolean>(playing)
  playingRef.current = playing
  const autoReelRef = useRef<boolean>(autoReel)
  autoReelRef.current = autoReel
  const speedRef = useRef<number>(speed)
  speedRef.current = speed

  useEffect(() => {
    let cancelled = false
    let owned: StudioWasmHandle | null = null
    loadStudioWasm('./vein.wasm')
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

  // Master 60fps choreography clock (12s seamless looping cycle in ?cinematic=1 Auto-Reel)
  useEffect(() => {
    let rafId = 0
    let lastMs = performance.now()
    const tick = (ms: number) => {
      const dt = Math.min(0.05, Math.max(0, (ms - lastMs) * 0.001))
      lastMs = ms
      setNowS(ms * 0.001)

      if (playingRef.current) {
        const dur = init.cinematic ? 12.0 : CHAPTER_META[chapterRef.current].durationS
        setTimelineT((prev) => {
          const next = prev + (dt * speedRef.current) / dur
          if (next <= 1) return next
          if (autoReelRef.current) {
            const curIdx = CHAPTER_ORDER.indexOf(chapterRef.current)
            const nextChapter = CHAPTER_ORDER[(curIdx + 1) % CHAPTER_ORDER.length]!
            setChapter(nextChapter)
            return 0
          }
          return next - 1
        })
      }
      rafId = window.requestAnimationFrame(tick)
    }
    rafId = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(rafId)
  }, [init.cinematic])

  const handleSelectChapter = useCallback((next: ChapterId) => {
    setChapter(next)
    setTimelineT(0)
  }, [])

  const handleScrub = useCallback((val: number) => {
    setPlaying(false)
    setAutoReel(false)
    setTimelineT(clamp01(val))
  }, [])

  const handleToggleAutoReel = useCallback(() => {
    setAutoReel((prev) => {
      const next = !prev
      if (next) setPlaying(true)
      return next
    })
  }, [])

  const handlePortalStep = useCallback((delta: number) => {
    setPlaying(false)
    setTimelineT((prev) => {
      const curStep = Math.round(prev * 3)
      const nextStep = Math.max(0, Math.min(3, curStep + delta))
      return nextStep / 3
    })
  }, [])

  // Gentle breathing macro framing in ?cinematic=1, spacious studio centering otherwise
  const breath = init.cinematic ? 1 + Math.sin(nowS * 0.45) * 0.016 : 1
  const baseFactor = init.cinematic ? 1.03 : 0.94
  const effScale = Math.min(viewport.w / 1300, viewport.h / 770) * baseFactor * breath
  const tx = viewport.w * 0.5 - 640 * effScale
  const ty = viewport.h * 0.5 - (init.cinematic ? 364 : 374) * effScale
  const meta = CHAPTER_META[chapter]

  // Sub-segment normalized phase [0..1] for the live studio Easing & Velocity Phase Plot
  const segCount = chapter === 'topology' ? 5 : chapter === 'wire-melt' ? 4 : 1
  const phaseT = (timelineT * segCount) % 1

  return (
    <div className={`studio-stage palette-${paletteMode}`} data-cinematic={init.cinematic ? '1' : '0'}>
      <svg className="studio-svg" width={viewport.w} height={viewport.h}>
        <defs>
          {/* Satin Obsidian Studio Spotlight + Directional Diagonal Key-Light */}
          <radialGradient id="studio-bg-depth" cx="44%" cy="38%" r="74%">
            <stop offset="0%" stopColor={tokens.bgDepth} />
            <stop offset="60%" stopColor={tokens.bg} />
            <stop offset="100%" stopColor={isPaper ? '#EBE5D8' : '#04060A'} />
          </radialGradient>

          <linearGradient id="studio-keylight" x1="8%" y1="0%" x2="88%" y2="100%">
            <stop offset="0%" stopColor={isPaper ? '#FFFFFF' : '#B8D4FF'} stopOpacity={isPaper ? 0.32 : 0.08} />
            <stop offset="48%" stopColor={isPaper ? '#FAF8F3' : '#58C4DD'} stopOpacity={isPaper ? 0 : 0.025} />
            <stop offset="100%" stopColor="#000000" stopOpacity={isPaper ? 0.04 : 0.28} />
          </linearGradient>

          <radialGradient id="studio-dot-mask-grad" cx="46%" cy="42%" r="58%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity={1} />
            <stop offset="68%" stopColor="#FFFFFF" stopOpacity={0.44} />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity={0.14} />
          </radialGradient>
          <mask id="studio-dot-keylight-mask">
            <rect x={-1600} y={-1200} width={4500} height={3200} fill="url(#studio-dot-mask-grad)" />
          </mask>

          {/* Tactile Smoked-Glass Node Materiality */}
          <linearGradient id="studio-glass-body" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#232C44" stopOpacity={0.95} />
            <stop offset="48%" stopColor="#13192A" stopOpacity={0.97} />
            <stop offset="100%" stopColor="#0B0F1A" stopOpacity={0.99} />
          </linearGradient>
          <linearGradient id="studio-glass-well" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#090C15" stopOpacity={0.92} />
            <stop offset="100%" stopColor="#161D2F" stopOpacity={0.86} />
          </linearGradient>
          <radialGradient id="studio-glass-circle" cx="34%" cy="28%" r="72%">
            <stop offset="0%" stopColor="#293350" />
            <stop offset="56%" stopColor="#13192B" />
            <stop offset="100%" stopColor="#0A0E18" />
          </radialGradient>
          <linearGradient id="studio-glass-sheen" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity={0.17} />
            <stop offset="36%" stopColor="#FFFFFF" stopOpacity={0.045} />
            <stop offset="50%" stopColor="#FFFFFF" stopOpacity={0} />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity={0} />
          </linearGradient>
          <linearGradient id="studio-bevel-rim" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity={0.44} />
            <stop offset="45%" stopColor="#94A3B8" stopOpacity={0.16} />
            <stop offset="100%" stopColor="#0F172A" stopOpacity={0.5} />
          </linearGradient>
          <linearGradient id="studio-metal-ring" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#E2E8F0" />
            <stop offset="50%" stopColor="#64748B" />
            <stop offset="100%" stopColor="#CBD5E1" />
          </linearGradient>

          <pattern id="studio-grid" width="40" height="40" patternUnits="userSpaceOnUse">
            <path d="M 40 0 L 0 0 0 40" fill="none" stroke={tokens.grid} strokeWidth="1" />
          </pattern>
          <pattern id="studio-grid-major" width="200" height="200" patternUnits="userSpaceOnUse">
            <rect width="200" height="200" fill="url(#studio-grid)" />
            <path d="M 200 0 L 0 0 0 200" fill="none" stroke={tokens.gridMajor} strokeWidth="1" />
          </pattern>

          <pattern id="studio-dots-minor" width="24" height="24" patternUnits="userSpaceOnUse">
            <circle cx="12" cy="12" r="1.05" fill={tokens.dotMinor} />
          </pattern>
          <pattern id="studio-dots-major" width="120" height="120" patternUnits="userSpaceOnUse">
            <rect width="120" height="120" fill="url(#studio-dots-minor)" />
            <circle cx="12" cy="12" r="1.65" fill={tokens.dotMajor} />
          </pattern>

          {/* userSpaceOnUse filters so horizontal wires & flashes never clip */}
          <filter id="studio-glow" filterUnits="userSpaceOnUse" x="-300" y="-300" width="2000" height="1400">
            <feGaussianBlur stdDeviation="3.4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>

          <filter id="studio-soft-glow" filterUnits="userSpaceOnUse" x="-300" y="-300" width="2000" height="1400">
            <feGaussianBlur stdDeviation="4.8" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>

          <filter id="studio-soft-bloom" filterUnits="userSpaceOnUse" x="-300" y="-300" width="2000" height="1400">
            <feGaussianBlur stdDeviation="6.5" />
          </filter>

          <filter id="studio-node-shadow" filterUnits="userSpaceOnUse" x="-300" y="-300" width="2000" height="1400">
            <feDropShadow dx="4" dy="13" stdDeviation="10" floodColor="#000000" floodOpacity={isPaper ? 0.14 : 0.7} />
          </filter>
        </defs>

        {/* Matte Surface + Studio Key-Light + Key-Lit Precision Micro-Dots / NumberPlane / Clean */}
        <rect width={viewport.w} height={viewport.h} fill="url(#studio-bg-depth)" />
        <rect width={viewport.w} height={viewport.h} fill="url(#studio-keylight)" />
        <g transform={`translate(${tx}, ${ty}) scale(${effScale})`}>
          {bgVariant === 'plane' && (
            <rect x={-1600} y={-1200} width={4500} height={3200} fill="url(#studio-grid-major)" />
          )}
          {bgVariant === 'dots' && (
            <rect
              x={-1600}
              y={-1200}
              width={4500}
              height={3200}
              fill="url(#studio-dots-major)"
              mask={!isPaper ? 'url(#studio-dot-keylight-mask)' : undefined}
            />
          )}

          {chapter === 'topology' && (
            <TopologyChapter
              t={timelineT}
              nowS={nowS}
              engine={wasmHandle?.engine ?? null}
              tokens={tokens}
              isPaper={isPaper}
              cinematic={init.cinematic}
              onReportWasmMs={setWasmLastMs}
            />
          )}

          {chapter === 'wire-melt' && (
            <WireMeltChapter
              t={timelineT}
              nowS={nowS}
              engine={wasmHandle?.engine ?? null}
              tokens={tokens}
              isPaper={isPaper}
              cinematic={init.cinematic}
              onReportWasmMs={setWasmLastMs}
            />
          )}

          {chapter === 'portal-dive' && (
            <PortalDiveChapter
              t={timelineT}
              nowS={nowS}
              tokens={tokens}
              isPaper={isPaper}
              onJumpT={(nextT) => {
                setPlaying(false)
                setTimelineT(nextT)
              }}
            />
          )}

          {chapter === 'shape-morph' && (
            <ShapeMorphChapter t={timelineT} nowS={nowS} tokens={tokens} isPaper={isPaper} />
          )}

          {chapter === 'tilt-3d' && (
            <Tilt3DChapter t={timelineT} nowS={nowS} tokens={tokens} isPaper={isPaper} />
          )}

          {chapter === 'diff-split' && (
            <DiffSplitChapter t={timelineT} nowS={nowS} tokens={tokens} isPaper={isPaper} />
          )}
        </g>
      </svg>

      {/* Studio Chrome (100% hidden in frameless ?cinematic=1 mode) */}
      {!init.cinematic && (
        <>
          <header className="floating-title">
            <h1>{meta.title}</h1>
            <p>{meta.prompt}</p>
          </header>

          <div className="floating-top-right">
            <div className="theme-pill" role="group" aria-label="Canvas background">
              {(['dots', 'plane', 'clean'] as const).map((v) => (
                <button key={v} type="button" className={bgVariant === v ? 'active' : ''} onClick={() => setBgVariant(v)}>
                  {v === 'dots' ? 'Dots' : v === 'plane' ? 'Plane' : 'Clean'}
                </button>
              ))}
            </div>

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
              data-wasm-status={wasmStatus}
              title={
                wasmHandle !== null
                  ? `Freestanding Blood WASM ${wasmHandle.abiVersionHex} (${(wasmHandle.wasmBytes / 1024).toFixed(0)} KB)`
                  : 'Loading Blood WASM'
              }
            >
              <span className="status-dot" />
              <span>
                {wasmStatus === 'ready'
                  ? wasmLastMs >= 0.05
                    ? `Blood WASM · ${wasmLastMs.toFixed(2)} ms`
                    : 'Blood WASM · <0.05 ms'
                  : wasmStatus === 'error'
                    ? 'WASM Error'
                    : 'Loading WASM'}
              </span>
            </div>
          </div>

          {/* Subtle Studio-Mode Easing & Velocity Phase Plot */}
          <EasingPhasePlot t={phaseT} tokens={tokens} isPaper={isPaper} />

          {/* Scrubbable Master Timeline Pill */}
          <div className="timeline-pill" role="group" aria-label="Master choreography timeline">
            <button
              type="button"
              className={`timeline-btn ${playing ? 'active' : ''}`}
              onClick={() => setPlaying((p) => !p)}
            >
              {playing ? 'Pause' : 'Play'}
            </button>

            <button
              type="button"
              className={`timeline-btn gold ${autoReel ? 'active' : ''}`}
              onClick={handleToggleAutoReel}
            >
              Auto-Reel
            </button>

            <span className="dock-divider" aria-hidden="true" />

            <input
              type="range"
              className="timeline-range"
              aria-label="Timeline scrub"
              min={0}
              max={1}
              step={0.002}
              value={timelineT}
              onChange={(e) => handleScrub(Number(e.target.value))}
            />
            <span className="timeline-readout">{timelineT.toFixed(2)}</span>

            <span className="dock-divider" aria-hidden="true" />

            <div className="speed-group" role="group" aria-label="Playback speed">
              {([0.5, 1, 2] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  className={`speed-btn ${speed === s ? 'active' : ''}`}
                  onClick={() => setSpeed(s)}
                >
                  {`${s}×`}
                </button>
              ))}
            </div>

            {chapter === 'portal-dive' && (
              <>
                <span className="dock-divider" aria-hidden="true" />
                <button type="button" className="timeline-btn" onClick={() => handlePortalStep(-1)}>
                  Ascend
                </button>
                <button type="button" className="timeline-btn gold" onClick={() => handlePortalStep(1)}>
                  Dive Deeper
                </button>
              </>
            )}
          </div>

          <nav className="floating-dock" aria-label="Transition chapters">
            {CHAPTER_ORDER.map((id) => (
              <button
                key={id}
                type="button"
                data-chapter={id}
                className={`dock-btn ${chapter === id ? 'active' : ''}`}
                onClick={() => handleSelectChapter(id)}
              >
                {CHAPTER_META[id].numeral} · {CHAPTER_META[id].short}
              </button>
            ))}
          </nav>
        </>
      )}
    </div>
  )
}
