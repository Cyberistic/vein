import { useCallback, useEffect, useRef, useState } from 'react'
import {
  MANIM_PALETTES,
  manimSmooth,
  type ManimPaletteMode,
} from './math/manim.ts'
import {
  CLEAN_DAG_NODES,
  DAG_EDGES,
  K33_RAC_NODES,
  ShakeGestureDetector,
  buildTangledDagNodes,
  evalPhase1ShakePos,
  type CrossingStyle,
  type ShakeNode,
  type ShakePreset,
} from './math/shake.ts'
import {
  createPresetArtStrokes,
  type ArtStrokeWire,
  type Vec2,
  type WireDriverMode,
  type WireTieCollar,
} from './math/wires.ts'
import {
  COMPOUND_EDGES,
  CompoundScene,
  INITIAL_COMPOUND_NODES,
  computeGroupBounds,
  type CompoundNodeState,
} from './scenes/CompoundScene.tsx'
import {
  ExpressiveWiresScene,
  INITIAL_WIRE_NODES,
  type WireNodeState,
} from './scenes/ExpressiveWiresScene.tsx'
import {
  ShakeUntangleScene,
  type ShakePhase,
} from './scenes/ShakeUntangleScene.tsx'
import {
  INITIAL_MARKOV_MATRIX,
  INITIAL_MARKOV_NODES,
  MarkovScene,
  type MarkovNodeState,
} from './scenes/MarkovScene.tsx'
import {
  INITIAL_NEURAL_NODES,
  NeuralScene,
  type NeuralNodeState,
} from './scenes/NeuralScene.tsx'
import {
  INITIAL_SCHEMATIC_BLOCKS,
  SchematicScene,
  type SchematicBlockState,
  type SchematicInputs,
} from './scenes/SchematicScene.tsx'
import {
  layoutCompoundNodesWasm,
  loadManimWasm,
  solveMarkovEquilibriumWasm,
  type ManimWasmHandle,
} from './wasm/manimWasm.ts'

type SceneId = 'neural' | 'schematic' | 'markov' | 'compound' | 'wires' | 'shake'
type BackgroundVariant = 'dots' | 'plane' | 'clean'

const WIRE_MODE_META: Record<WireDriverMode, { readonly label: string; readonly prompt: string }> = {
  physics: {
    label: 'Physics Rope',
    prompt: 'Drag nodes to sway Verlet gravity wires, Tie Bundle into a movable golden collar, or click a collar to snip.',
  },
  art: {
    label: 'Art Draw',
    prompt: 'Drag from any port ring to paint a calligraphic wire between nodes, or drag nodes to watch your ink deform.',
  },
  organic: {
    label: 'Organic Grow',
    prompt: 'Living botanical tendrils grow smoothly from source to target sockets; click Grow All to replay staggered growth.',
  },
  taxi: {
    label: 'Round-Taxi',
    prompt: 'Exact same decoupled nodes routed through Blood WASM zero-collision round-taxi orthogonal wires.',
  },
}

const SCENE_META: Record<SceneId, { readonly numeral: string; readonly short: string; readonly title: string; readonly prompt: string }> = {
  neural: {
    numeral: 'I',
    short: 'Neural',
    title: 'I. Neural Forward & Backpropagation',
    prompt: 'Scrub any input slider xᵢ, drag neurons freely, or trigger Backprop to watch ∇ℒ gradients flow.',
  },
  schematic: {
    numeral: 'II',
    short: 'Schematic',
    title: 'II. Digital Schematic & Orthogonal Routing',
    prompt: 'Click CLK, EN, or active-low reset to toggle live signals along Blood WASM round-taxi wires.',
  },
  markov: {
    numeral: 'III',
    short: 'Markov',
    title: 'III. Markov Chain Equilibrium',
    prompt: 'Click any edge probability pill to shift transition weights and watch Blood WASM re-solve πP = π.',
  },
  compound: {
    numeral: 'IV',
    short: 'Compound',
    title: 'IV. Compound Attention Architecture',
    prompt: 'Drag nodes inside translucent parent groups, Focus Attention for an eased camera fly-in, or Re-Layout.',
  },
  wires: {
    numeral: 'V',
    short: 'Wires',
    title: 'V. Expressive Decoupled Wires',
    prompt: WIRE_MODE_META.physics.prompt,
  },
  shake: {
    numeral: 'VI',
    short: 'Shake',
    title: 'VI. Shake, Untangle & Zero-Crossover',
    prompt: 'Grab and shake any node, or click Shake & Untangle to collapse crossings to 0 via Blood WASM.',
  },
}

interface CameraState {
  readonly cx: number
  readonly cy: number
  readonly zoom: number
}

const DEFAULT_CAMERA: CameraState = { cx: 640, cy: 372, zoom: 1.0 }

function parseInitialUrl(): {
  readonly cinematic: boolean
  readonly scene: SceneId
  readonly wireMode: WireDriverMode
  readonly bgVariant: BackgroundVariant
  readonly autoUntangle: boolean
} {
  if (typeof window === 'undefined') {
    return { cinematic: false, scene: 'neural', wireMode: 'physics', bgVariant: 'plane', autoUntangle: false }
  }
  const sp = new URLSearchParams(window.location.search)
  const cinematic = sp.get('cinematic') === '1'
  const rawScene = (sp.get('scene') ?? '').toLowerCase()
  const sceneMap: Record<string, SceneId> = {
    '1': 'neural', neural: 'neural',
    '2': 'schematic', schematic: 'schematic',
    '3': 'markov', markov: 'markov',
    '4': 'compound', compound: 'compound',
    '5': 'wires', wires: 'wires',
    '6': 'shake', shake: 'shake',
  }
  const scene: SceneId = sceneMap[rawScene] ?? 'neural'
  const rawWire = (sp.get('wire') ?? '').toLowerCase()
  const wireMode: WireDriverMode =
    rawWire === 'art' || rawWire === 'organic' || rawWire === 'taxi' || rawWire === 'physics'
      ? rawWire
      : 'physics'
  const rawBg = (sp.get('bg') ?? '').toLowerCase()
  const defaultBg: BackgroundVariant = scene === 'wires' || scene === 'shake' ? 'dots' : 'plane'
  const bgVariant: BackgroundVariant =
    rawBg === 'dots' || rawBg === 'plane' || rawBg === 'clean' ? rawBg : defaultBg
  const autoUntangle = (cinematic && scene === 'shake') || sp.get('untangle') === '1'
  return { cinematic, scene, wireMode, bgVariant, autoUntangle }
}

function nudgeRowMatrix(matrix: Float64Array, n: number, row: number, col: number, delta: number): Float64Array {
  const next = new Float64Array(matrix)
  const base = row * n
  const cur = next[base + col] ?? 0
  const target = Math.min(0.88, Math.max(0.04, cur + delta))
  next[base + col] = target
  const remain = 1 - target
  let otherSum = 0
  for (let j = 0; j < n; j++) {
    if (j !== col) otherSum += matrix[base + j] ?? 0
  }
  if (otherSum > 1e-6) {
    const scale = remain / otherSum
    for (let j = 0; j < n; j++) {
      if (j !== col) next[base + j] = (matrix[base + j] ?? 0) * scale
    }
  } else {
    const share = remain / Math.max(1, n - 1)
    for (let j = 0; j < n; j++) {
      if (j !== col) next[base + j] = share
    }
  }
  // Exact row-sum normalization cleanup.
  let sum = 0
  let maxJ = col === 0 ? 1 : 0
  for (let j = 0; j < n; j++) {
    const v = Math.max(0, next[base + j] ?? 0)
    next[base + j] = v
    sum += v
    if (j !== col && v > (next[base + maxJ] ?? 0)) maxJ = j
  }
  next[base + maxJ] = Math.max(0, (next[base + maxJ] ?? 0) + (1 - sum))
  return next
}

export function App() {
  const initialUrl = useRef(parseInitialUrl()).current
  const isCinematic = initialUrl.cinematic
  const [scene, setScene] = useState<SceneId>(initialUrl.scene)
  const [paletteMode, setPaletteMode] = useState<ManimPaletteMode>('blackboard')
  const [bgVariant, setBgVariant] = useState<BackgroundVariant>(initialUrl.bgVariant)
  const tokens = MANIM_PALETTES[paletteMode]
  const isPaper = paletteMode === 'paper'

  // --- Truthful Blood WASM Runtime ---
  const [wasmStatus, setWasmStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [wasmHandle, setWasmHandle] = useState<ManimWasmHandle | null>(null)
  const [wasmLastMs, setWasmLastMs] = useState<number>(0)

  // --- Shared Manim Animation Clock & Reveal ---
  const [nowS, setNowS] = useState<number>(0)
  const [revealT, setRevealT] = useState<number>(0)
  const revealStartRef = useRef<number>(performance.now())
  const [indicate, setIndicate] = useState<{ readonly id: string; readonly startS: number } | null>(null)

  // --- MovingCameraScene State ---
  const [camera, setCamera] = useState<CameraState>(DEFAULT_CAMERA)
  const cameraRef = useRef<CameraState>(DEFAULT_CAMERA)
  cameraRef.current = camera
  const camAnimRef = useRef<{
    from: CameraState
    to: CameraState
    startMs: number
    durMs: number
  } | null>(null)
  const svgRef = useRef<SVGSVGElement | null>(null)
  const [viewport, setViewport] = useState<{ w: number; h: number }>({ w: 1440, h: 900 })

  // --- Scene I: Neural ---
  const [neuralNodes, setNeuralNodes] = useState<readonly NeuralNodeState[]>(INITIAL_NEURAL_NODES)
  const [neuralInputs, setNeuralInputs] = useState<readonly [number, number, number]>([0.85, 0.35, 0.70])
  const [selectedNeuralId, setSelectedNeuralId] = useState<string | null>(null)
  const [backpropStartS, setBackpropStartS] = useState<number | null>(null)
  const [forwardStartS, setForwardStartS] = useState<number | null>(null)

  // --- Scene II: Schematic ---
  const [schematicBlocks, setSchematicBlocks] = useState<readonly SchematicBlockState[]>(INITIAL_SCHEMATIC_BLOCKS)
  const [schematicInputs, setSchematicInputs] = useState<SchematicInputs>({ clk: true, en: true, nRst: true })
  const [pulseStartS, setPulseStartS] = useState<number | null>(null)

  // --- Scene III: Markov ---
  const [markovNodes, setMarkovNodes] = useState<readonly MarkovNodeState[]>(INITIAL_MARKOV_NODES)
  const [markovMatrix, setMarkovMatrix] = useState<Float64Array>(() => Float64Array.from(INITIAL_MARKOV_MATRIX))
  const [markovSeed, setMarkovSeed] = useState<bigint>(7n)
  const [markovEq, setMarkovEq] = useState<{
    readonly stationary: Float64Array
    readonly empirical: Float64Array
    readonly l1Residual: number
  } | null>(null)

  // --- Scene IV: Compound ---
  const [compoundNodes, setCompoundNodes] = useState<readonly CompoundNodeState[]>(INITIAL_COMPOUND_NODES)
  const [focusedGroup, setFocusedGroup] = useState<'attention' | null>(null)
  const layoutAnimRef = useRef<{
    from: readonly CompoundNodeState[]
    to: readonly CompoundNodeState[]
    startMs: number
    durMs: number
  } | null>(null)

  // --- Scene V: Expressive Decoupled Wires ---
  const [wireNodes, setWireNodes] = useState<readonly WireNodeState[]>(INITIAL_WIRE_NODES)
  const [wireMode, setWireMode] = useState<WireDriverMode>(initialUrl.wireMode)
  const [wireTies, setWireTies] = useState<readonly WireTieCollar[]>([])
  const [tieBundleNonce, setTieBundleNonce] = useState<number>(0)
  const [customTieReq, setCustomTieReq] = useState<{ readonly id: string; readonly x: number; readonly y: number; readonly radius: number } | null>(null)
  const [lassoPreview, setLassoPreview] = useState<{ readonly x: number; readonly y: number; readonly r: number } | null>(null)
  const [artStrokes, setArtStrokes] = useState<readonly ArtStrokeWire[]>(() => createPresetArtStrokes())
  const [organicStartS, setOrganicStartS] = useState<number>(() => performance.now() * 0.001)

  // --- Scene VI: Shake, Untangle & Zero-Crossover ---
  const [shakePreset, setShakePreset] = useState<ShakePreset>('tangled-dag')
  const [shakeNodes, setShakeNodes] = useState<readonly ShakeNode[]>(() => buildTangledDagNodes(0))
  const [shakePhase, setShakePhase] = useState<ShakePhase>('idle')
  const [crossingStyle, setCrossingStyle] = useState<CrossingStyle>('gap')
  const [scrambleSeed, setScrambleSeed] = useState<number>(0)
  const [cascadeStartS, setCascadeStartS] = useState<number | null>(null)
  const [shakeNotice, setShakeNotice] = useState<string | null>(null)
  const shakeDetectorRef = useRef<ShakeGestureDetector>(new ShakeGestureDetector())
  const shakeAnimRef = useRef<{
    readonly from: readonly ShakeNode[]
    readonly to: readonly ShakeNode[]
    readonly startMs: number
    readonly phase1Ms: number
    readonly phase2Ms: number
  } | null>(null)

  // Boot real Blood WASM (`vein.wasm`) once.
  useEffect(() => {
    let cancelled = false
    let owned: ManimWasmHandle | null = null
    loadManimWasm('./vein.wasm')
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

  // Solve Scene III Markov equilibrium live via REAL Blood WASM `vein_markov_step`.
  useEffect(() => {
    if (wasmHandle === null) return
    const res = solveMarkovEquilibriumWasm(wasmHandle.engine, markovNodes.length, markovMatrix, markovSeed)
    setMarkovEq({
      stationary: res.stationary,
      empirical: res.empirical,
      l1Residual: res.l1Residual,
    })
    setWasmLastMs(res.ms)
  }, [wasmHandle, markovMatrix, markovNodes.length, markovSeed])

  // Track window viewport cleanly for responsive SVG scaling.
  useEffect(() => {
    const update = () => setViewport({ w: window.innerWidth, h: window.innerHeight })
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])

  // Unified 60fps Manim choreography loop (Create reveal, ShowPassingFlash, MovingCameraScene, spring layout).
  useEffect(() => {
    let rafId = 0
    const tick = (nowMs: number) => {
      setNowS(nowMs * 0.001)
      const revP = Math.min(1, Math.max(0, (nowMs - revealStartRef.current) / 1150))
      setRevealT(revP)

      const camAnim = camAnimRef.current
      if (camAnim !== null) {
        const raw = Math.min(1, (nowMs - camAnim.startMs) / camAnim.durMs)
        const e = manimSmooth(raw)
        setCamera({
          cx: camAnim.from.cx + (camAnim.to.cx - camAnim.from.cx) * e,
          cy: camAnim.from.cy + (camAnim.to.cy - camAnim.from.cy) * e,
          zoom: camAnim.from.zoom + (camAnim.to.zoom - camAnim.from.zoom) * e,
        })
        if (raw >= 1) camAnimRef.current = null
      }

      const layAnim = layoutAnimRef.current
      if (layAnim !== null) {
        const raw = Math.min(1, (nowMs - layAnim.startMs) / layAnim.durMs)
        const e = manimSmooth(raw)
        setCompoundNodes(
          layAnim.to.map((dst, i) => {
            const src = layAnim.from[i] ?? dst
            return {
              ...dst,
              x: src.x + (dst.x - src.x) * e,
              y: src.y + (dst.y - src.y) * e,
            }
          }),
        )
        if (raw >= 1) layoutAnimRef.current = null
      }

      const shAnim = shakeAnimRef.current
      if (shAnim !== null) {
        const elapsed = nowMs - shAnim.startMs
        if (elapsed < shAnim.phase1Ms) {
          const p1 = Math.min(1, Math.max(0, elapsed / shAnim.phase1Ms))
          setShakePhase('phase1')
          setShakeNodes(
            shAnim.to.map((dst, i) => {
              const src = shAnim.from[i] ?? dst
              const pt = evalPhase1ShakePos(src, dst, i, p1)
              return { ...dst, x: pt.x, y: pt.y }
            }),
          )
        } else {
          const p2Raw = Math.min(1, Math.max(0, (elapsed - shAnim.phase1Ms) / shAnim.phase2Ms))
          const e = manimSmooth(p2Raw)
          setShakePhase(p2Raw >= 1 ? 'settled' : 'phase2')
          setShakeNodes(
            shAnim.to.map((dst, i) => {
              const src = shAnim.from[i] ?? dst
              const p1End = evalPhase1ShakePos(src, dst, i, 1)
              return {
                ...dst,
                x: p1End.x + (dst.x - p1End.x) * e,
                y: p1End.y + (dst.y - p1End.y) * e,
              }
            }),
          )
          if (p2Raw >= 1) {
            shakeAnimRef.current = null
            setShakeNotice(null)
            setCascadeStartS(nowMs * 0.001)
          }
        }
      }

      rafId = window.requestAnimationFrame(tick)
    }
    rafId = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(rafId)
  }, [])

  const animateCameraTo = useCallback((target: CameraState, durMs = 820) => {
    camAnimRef.current = {
      from: cameraRef.current,
      to: target,
      startMs: performance.now(),
      durMs,
    }
  }, [])

  const triggerReplay = useCallback(() => {
    revealStartRef.current = performance.now()
    setRevealT(0)
  }, [])

  const handleSelectScene = useCallback(
    (next: SceneId) => {
      setScene(next)
      if (next === 'wires' || next === 'shake') {
        setBgVariant('dots')
        setOrganicStartS(performance.now() * 0.001)
      } else if (scene === 'wires' || scene === 'shake') {
        setBgVariant('plane')
      }
      setSelectedNeuralId(null)
      setFocusedGroup(null)
      setBackpropStartS(null)
      setForwardStartS(null)
      animateCameraTo(DEFAULT_CAMERA, 600)
      revealStartRef.current = performance.now()
      setRevealT(0)
    },
    [animateCameraTo, scene],
  )

  const handleSelectWireMode = useCallback((nextMode: WireDriverMode) => {
    setWireMode(nextMode)
    if (nextMode === 'organic') {
      setOrganicStartS(performance.now() * 0.001)
    } else if (nextMode === 'taxi') {
      revealStartRef.current = performance.now()
      setRevealT(0)
    }
  }, [])

  const handleFitCamera = useCallback(() => {
    setFocusedGroup(null)
    animateCameraTo(DEFAULT_CAMERA, 720)
  }, [animateCameraTo])

  // Compute SVG world transform centered smoothly in viewport.
  const baseScale = Math.min(viewport.w / 1320, viewport.h / 790) * 0.94
  const effScale = baseScale * camera.zoom
  const tx = viewport.w * 0.5 - camera.cx * effScale
  const ty = viewport.h * 0.5 - camera.cy * effScale

  const screenToWorld = useCallback(
    (clientX: number, clientY: number): Vec2 => {
      const rect = svgRef.current?.getBoundingClientRect()
      const sx = clientX - (rect?.left ?? 0)
      const sy = clientY - (rect?.top ?? 0)
      return {
        x: (sx - tx) / effScale,
        y: (sy - ty) / effScale,
      }
    },
    [tx, ty, effScale],
  )

  // Non-passive smooth wheel zoom anchored on cursor.
  useEffect(() => {
    const svg = svgRef.current
    if (svg === null) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      camAnimRef.current = null
      const factor = e.deltaY < 0 ? 1.1 : 0.91
      setCamera((c) => ({ ...c, zoom: Math.max(0.38, Math.min(2.6, c.zoom * factor)) }))
    }
    svg.addEventListener('wheel', onWheel, { passive: false })
    return () => svg.removeEventListener('wheel', onWheel)
  }, [])

  // Background pan drag (or Shift-drag lasso cinch in Scene V Physics Rope mode!).
  const panDragRef = useRef<{ startX: number; startY: number; origCx: number; origCy: number } | null>(null)
  const lassoDragRef = useRef<{ cx: number; cy: number; r: number } | null>(null)
  const handleBgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    setSelectedNeuralId(null)
    camAnimRef.current = null
    if (e.shiftKey && scene === 'wires' && wireMode === 'physics') {
      const wPt = screenToWorld(e.clientX, e.clientY)
      lassoDragRef.current = { cx: wPt.x, cy: wPt.y, r: 72 }
      setLassoPreview({ x: wPt.x, y: wPt.y, r: 72 })
      e.currentTarget.setPointerCapture(e.pointerId)
      return
    }
    panDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origCx: cameraRef.current.cx,
      origCy: cameraRef.current.cy,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handleBgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (lassoDragRef.current !== null) {
      const wPt = screenToWorld(e.clientX, e.clientY)
      const r = Math.max(54, Math.min(240, Math.hypot(wPt.x - lassoDragRef.current.cx, wPt.y - lassoDragRef.current.cy)))
      lassoDragRef.current.r = r
      setLassoPreview({ x: lassoDragRef.current.cx, y: lassoDragRef.current.cy, r })
      return
    }
    if (panDragRef.current === null) return
    const dx = (e.clientX - panDragRef.current.startX) / effScale
    const dy = (e.clientY - panDragRef.current.startY) / effScale
    setCamera((c) => ({
      ...c,
      cx: panDragRef.current!.origCx - dx,
      cy: panDragRef.current!.origCy - dy,
    }))
  }

  const handleBgPointerUp = () => {
    if (lassoDragRef.current !== null) {
      const { cx, cy, r } = lassoDragRef.current
      lassoDragRef.current = null
      setLassoPreview(null)
      setCustomTieReq({ id: `tie-${Date.now()}`, x: cx, y: cy, radius: r })
      return
    }
    panDragRef.current = null
  }

  // Generic smooth world-space node drag helper across all 4 scenes.
  const startWorldDrag = useCallback(
    (e: React.PointerEvent<SVGGElement>, onDelta: (dx: number, dy: number) => void, onClickOnly?: () => void) => {
      e.stopPropagation()
      const startX = e.clientX
      const startY = e.clientY
      let moved = false
      const scaleAtDown = effScale
      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX
        const dy = ev.clientY - startY
        if (Math.hypot(dx, dy) > 3) moved = true
        onDelta(dx / scaleAtDown, dy / scaleAtDown)
      }
      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        if (!moved && onClickOnly !== undefined) onClickOnly()
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    },
    [effScale],
  )

  const handleNeuralDrag = useCallback(
    (e: React.PointerEvent<SVGGElement>, id: string) => {
      const orig = neuralNodes.find((n) => n.id === id)
      if (orig === undefined) return
      startWorldDrag(
        e,
        (dx, dy) => {
          setNeuralNodes((prev) =>
            prev.map((n) => (n.id === id ? { ...n, x: orig.x + dx, y: orig.y + dy } : n)),
          )
        },
        () => {
          setSelectedNeuralId((prev) => (prev === id ? null : id))
          setIndicate({ id, startS: performance.now() * 0.001 })
        },
      )
    },
    [neuralNodes, startWorldDrag],
  )

  const handleSchematicDrag = useCallback(
    (e: React.PointerEvent<SVGGElement>, id: string) => {
      const orig = schematicBlocks.find((b) => b.id === id)
      if (orig === undefined) return
      startWorldDrag(
        e,
        (dx, dy) => {
          setSchematicBlocks((prev) =>
            prev.map((b) => (b.id === id ? { ...b, x: orig.x + dx, y: orig.y + dy } : b)),
          )
        },
        () => setIndicate({ id, startS: performance.now() * 0.001 }),
      )
    },
    [schematicBlocks, startWorldDrag],
  )

  const handleMarkovDrag = useCallback(
    (e: React.PointerEvent<SVGGElement>, id: string) => {
      const orig = markovNodes.find((n) => n.id === id)
      if (orig === undefined) return
      startWorldDrag(
        e,
        (dx, dy) => {
          setMarkovNodes((prev) =>
            prev.map((n) => (n.id === id ? { ...n, x: orig.x + dx, y: orig.y + dy } : n)),
          )
        },
        () => setIndicate({ id, startS: performance.now() * 0.001 }),
      )
    },
    [markovNodes, startWorldDrag],
  )

  const handleCompoundDrag = useCallback(
    (e: React.PointerEvent<SVGGElement>, id: string) => {
      const orig = compoundNodes.find((n) => n.id === id)
      if (orig === undefined) return
      layoutAnimRef.current = null
      startWorldDrag(
        e,
        (dx, dy) => {
          setCompoundNodes((prev) =>
            prev.map((n) => (n.id === id ? { ...n, x: orig.x + dx, y: orig.y + dy } : n)),
          )
        },
        () => setIndicate({ id, startS: performance.now() * 0.001 }),
      )
    },
    [compoundNodes, startWorldDrag],
  )

  const handleWireNodeDrag = useCallback(
    (e: React.PointerEvent<SVGGElement>, id: string) => {
      const orig = wireNodes.find((n) => n.id === id)
      if (orig === undefined) return
      startWorldDrag(
        e,
        (dx, dy) => {
          setWireNodes((prev) =>
            prev.map((n) => (n.id === id ? { ...n, x: orig.x + dx, y: orig.y + dy } : n)),
          )
        },
        () => setIndicate({ id, startS: performance.now() * 0.001 }),
      )
    },
    [wireNodes, startWorldDrag],
  )

  const handleTieBundle = useCallback(() => {
    setTieBundleNonce((n) => n + 1)
  }, [])

  const handleSnipAllTies = useCallback(() => {
    setWireTies([])
  }, [])

  const handleGrowOrganic = useCallback(() => {
    setOrganicStartS(performance.now() * 0.001)
  }, [])

  const handleResetArtDemo = useCallback(() => {
    setArtStrokes(createPresetArtStrokes())
    revealStartRef.current = performance.now()
    setRevealT(0)
  }, [])

  const handleClearArtInk = useCallback(() => {
    setArtStrokes([])
  }, [])

  // --- Scene VI: Shake & Untangle Actions ---
  const handleShakeAndUntangle = useCallback(() => {
    setCascadeStartS(null)
    if (shakePreset === 'k33') {
      shakeAnimRef.current = {
        from: shakeNodes,
        to: K33_RAC_NODES,
        startMs: performance.now(),
        phase1Ms: 360,
        phase2Ms: 420,
      }
      return
    }

    // Run REAL Blood WASM `vein_layout_layered` on the 10-node DAG to compute exact 0-crossing order & timing!
    let targetNodes: readonly ShakeNode[] = CLEAN_DAG_NODES
    if (wasmHandle !== null) {
      const idToIdx = new Map(CLEAN_DAG_NODES.map((n, i) => [n.id, i]))
      const edges = DAG_EDGES.map((e) => [idToIdx.get(e.src) ?? 0, idToIdx.get(e.dst) ?? 0] as const)
      const out = layoutCompoundNodesWasm(
        wasmHandle.engine,
        CLEAN_DAG_NODES.map((n) => n.h),
        CLEAN_DAG_NODES.map((n) => n.w),
        edges,
      )
      setWasmLastMs(out.ms)
      if (out.crossings === 0) {
        // Transpose Blood WASM vertical Sugiyama layers cleanly onto our horizontal 4-column stage.
        let minX = Infinity
        let maxX = -Infinity
        let minY = Infinity
        let maxY = -Infinity
        const raw = CLEAN_DAG_NODES.map((n, i) => {
          const rx = out.ys[i] ?? n.x
          const ry = out.xs[i] ?? n.y
          minX = Math.min(minX, rx)
          maxX = Math.max(maxX, rx)
          minY = Math.min(minY, ry)
          maxY = Math.max(maxY, ry)
          return { ...n, rx, ry }
        })
        const spanX = Math.max(1, maxX - minX)
        const spanY = Math.max(1, maxY - minY)
        targetNodes = raw.map((n) => ({
          id: n.id,
          name: n.name,
          symbol: n.symbol,
          sub: n.sub,
          layer: n.layer,
          colorKey: n.colorKey,
          w: n.w,
          h: n.h,
          x: 120 + ((n.rx - minX) / spanX) * 910,
          y: 165 + ((n.ry - minY) / spanY) * 355,
        }))
      }
    }

    shakeAnimRef.current = {
      from: shakeNodes,
      to: targetNodes,
      startMs: performance.now(),
      phase1Ms: 620,
      phase2Ms: 480,
    }
  }, [shakeNodes, shakePreset, wasmHandle])

  // Auto-trigger Scene VI Blood WASM untangle choreography when launched via `?cinematic=1&scene=6`!
  const autoUntangledRef = useRef<boolean>(false)
  useEffect(() => {
    if (!initialUrl.autoUntangle || autoUntangledRef.current || wasmHandle === null || scene !== 'shake') {
      return
    }
    autoUntangledRef.current = true
    const timer = window.setTimeout(() => {
      handleShakeAndUntangle()
    }, 650)
    return () => window.clearTimeout(timer)
  }, [handleShakeAndUntangle, initialUrl.autoUntangle, scene, wasmHandle])

  const handleScrambleDag = useCallback(() => {
    shakeAnimRef.current = null
    setCascadeStartS(null)
    setShakeNotice(null)
    setShakePreset('tangled-dag')
    setShakePhase('idle')
    const nextSeed = scrambleSeed + 1
    setScrambleSeed(nextSeed)
    setShakeNodes(buildTangledDagNodes(nextSeed))
  }, [scrambleSeed])

  const handleSelectShakePreset = useCallback((next: ShakePreset) => {
    shakeAnimRef.current = null
    setCascadeStartS(null)
    setShakeNotice(null)
    setShakePreset(next)
    setShakePhase(next === 'k33' ? 'settled' : 'idle')
    setShakeNodes(next === 'k33' ? K33_RAC_NODES : buildTangledDagNodes(scrambleSeed))
    revealStartRef.current = performance.now()
    setRevealT(0)
  }, [scrambleSeed])

  const handleShakeNodeDrag = useCallback(
    (e: React.PointerEvent<SVGGElement>, id: string) => {
      const orig = shakeNodes.find((n) => n.id === id)
      if (orig === undefined) return
      shakeAnimRef.current = null
      setShakePhase('idle')
      shakeDetectorRef.current.reset(e.clientX, e.clientY, performance.now())

      e.stopPropagation()
      const startX = e.clientX
      const startY = e.clientY
      let moved = false
      let triggeredShake = false
      const scaleAtDown = effScale

      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX
        const dy = ev.clientY - startY
        if (Math.hypot(dx, dy) > 3) moved = true
        setShakeNodes((prev) =>
          prev.map((n) => (n.id === id ? { ...n, x: orig.x + dx / scaleAtDown, y: orig.y + dy / scaleAtDown } : n)),
        )
        if (!triggeredShake && shakeDetectorRef.current.push(ev.clientX, ev.clientY, performance.now())) {
          triggeredShake = true
          setIndicate({ id, startS: performance.now() * 0.001 })
          setShakeNotice('Shake gesture detected · untangling…')
          window.removeEventListener('pointermove', onMove)
          window.removeEventListener('pointerup', onUp)
          handleShakeAndUntangle()
        }
      }
      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        if (!moved) setIndicate({ id, startS: performance.now() * 0.001 })
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    },
    [effScale, handleShakeAndUntangle, shakeNodes],
  )

  // Scene-specific primary actions.
  const handleTriggerBackprop = useCallback(() => {
    setForwardStartS(null)
    setBackpropStartS(performance.now() * 0.001)
  }, [])

  const handleInputChange = useCallback((idx: 0 | 1 | 2, val: number) => {
    setNeuralInputs((prev) => {
      const next: [number, number, number] = [prev[0], prev[1], prev[2]]
      next[idx] = val
      return next
    })
    setBackpropStartS(null)
    setForwardStartS(performance.now() * 0.001)
  }, [])

  const handleToggleSchematicInput = useCallback((key: keyof SchematicInputs) => {
    setSchematicInputs((prev) => ({ ...prev, [key]: !prev[key] }))
    setPulseStartS(performance.now() * 0.001)
  }, [])

  const handlePulseClock = useCallback(() => {
    setSchematicInputs((prev) => ({ ...prev, clk: true, nRst: true }))
    setPulseStartS(performance.now() * 0.001)
    setIndicate({ id: 'alu', startS: performance.now() * 0.001 })
  }, [])

  const handleNudgeMarkovEdge = useCallback((row: number, col: number) => {
    setMarkovMatrix((prev) => nudgeRowMatrix(prev, INITIAL_MARKOV_NODES.length, row, col, 0.14))
    setMarkovSeed((s) => s + 19n)
    setIndicate({ id: `s${col}`, startS: performance.now() * 0.001 })
  }, [])

  const handlePerturbMarkov = useCallback(() => {
    setMarkovMatrix((prev) => {
      const m1 = nudgeRowMatrix(prev, 5, 0, 4, 0.16)
      const m2 = nudgeRowMatrix(m1, 5, 2, 2, 0.14)
      return nudgeRowMatrix(m2, 5, 3, 0, -0.12)
    })
    setMarkovSeed((s) => s + 31n)
  }, [])

  const handleFocusAttention = useCallback(() => {
    if (focusedGroup === 'attention') {
      setFocusedGroup(null)
      animateCameraTo(DEFAULT_CAMERA, 820)
      return
    }
    const b = computeGroupBounds(compoundNodes, 'attention')
    setFocusedGroup('attention')
    animateCameraTo({ cx: b.x + b.w * 0.5, cy: b.y + b.h * 0.5, zoom: 1.62 }, 860)
  }, [animateCameraTo, compoundNodes, focusedGroup])

  const handleRelayoutCompound = useCallback(() => {
    if (wasmHandle === null) return
    const idToIdx = new Map(compoundNodes.map((n, i) => [n.id, i]))
    const edges = COMPOUND_EDGES.map((e) => [idToIdx.get(e.src) ?? 0, idToIdx.get(e.dst) ?? 0] as const)
    const out = layoutCompoundNodesWasm(
      wasmHandle.engine,
      compoundNodes.map((n) => n.h),
      compoundNodes.map((n) => n.w),
      edges,
    )
    setWasmLastMs(out.ms)

    // Transpose Blood WASM vertical Sugiyama layers into graceful left-to-right Manim monograph flow.
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    const raw = compoundNodes.map((n, i) => {
      const nx = out.ys[i] ?? n.x
      const ny = out.xs[i] ?? n.y
      minX = Math.min(minX, nx)
      minY = Math.min(minY, ny)
      maxX = Math.max(maxX, nx + n.w)
      maxY = Math.max(maxY, ny + n.h)
      return { ...n, x: nx, y: ny }
    })
    const offX = 640 - (minX + maxX) * 0.5
    const offY = 385 - (minY + maxY) * 0.5
    const target = raw.map((n) => ({ ...n, x: n.x + offX, y: n.y + offY }))

    layoutAnimRef.current = {
      from: compoundNodes,
      to: target,
      startMs: performance.now(),
      durMs: 680,
    }
  }, [compoundNodes, wasmHandle])

  const meta = SCENE_META[scene]

  return (
    <div className={`manim-stage palette-${paletteMode}`}>
      {/* Full-Bleed 100vw x 100vh Razor-Sharp Vector SVG Stage */}
      <svg
        ref={svgRef}
        className="manim-svg"
        width={viewport.w}
        height={viewport.h}
        onPointerDown={handleBgPointerDown}
        onPointerMove={handleBgPointerMove}
        onPointerUp={handleBgPointerUp}
        onPointerCancel={handleBgPointerUp}
      >
        <defs>
          <radialGradient id="manim-bg-depth" cx="50%" cy="46%" r="65%">
            <stop offset="0%" stopColor={tokens.bgDepth} />
            <stop offset="100%" stopColor={tokens.bg} />
          </radialGradient>

          {/* Whisper-faint Manim NumberPlane grid */}
          <pattern id="manim-grid" width="40" height="40" patternUnits="userSpaceOnUse">
            <path d="M 40 0 L 0 0 0 40" fill="none" stroke={tokens.grid} strokeWidth="1" />
          </pattern>
          <pattern id="manim-grid-major" width="200" height="200" patternUnits="userSpaceOnUse">
            <rect width="200" height="200" fill="url(#manim-grid)" />
            <path d="M 200 0 L 0 0 0 200" fill="none" stroke={tokens.gridMajor} strokeWidth="1" />
          </pattern>

          {/* Crisp Zoom-Synchronized Precision Dotted Canvas Background (minor 24px + major 120px cadence) */}
          <pattern id="manim-dots-minor" width="24" height="24" patternUnits="userSpaceOnUse">
            <circle cx="12" cy="12" r="1.05" fill={tokens.dotMinor} />
          </pattern>
          <pattern id="manim-dots-major" width="120" height="120" patternUnits="userSpaceOnUse">
            <rect width="120" height="120" fill="url(#manim-dots-minor)" />
            <circle cx="12" cy="12" r="1.65" fill={tokens.dotMajor} />
          </pattern>

          <filter id="manim-glow" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="3.4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>

          <filter id="manim-soft-glow" x="-35%" y="-35%" width="170%" height="170%">
            <feGaussianBlur stdDeviation="5.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>

          <marker id="manim-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">
            <path d="M 0 1.4 L 9 5 L 0 8.6 z" fill={tokens.inkMuted} />
          </marker>
        </defs>

        {/* Matte Blackboard / Paper Surface + Dots / NumberPlane / Clean */}
        <rect width={viewport.w} height={viewport.h} fill="url(#manim-bg-depth)" />
        <g transform={`translate(${tx}, ${ty}) scale(${effScale})`}>
          {bgVariant === 'plane' && (
            <rect x={-1600} y={-1200} width={4500} height={3200} fill="url(#manim-grid-major)" />
          )}
          {bgVariant === 'dots' && (
            <rect x={-1600} y={-1200} width={4500} height={3200} fill="url(#manim-dots-major)" />
          )}

          {scene === 'neural' && (
            <NeuralScene
              nodes={neuralNodes}
              inputs={neuralInputs}
              tokens={tokens}
              isPaper={isPaper}
              zoom={camera.zoom}
              revealT={revealT}
              nowS={nowS}
              backpropStartS={backpropStartS}
              forwardStartS={forwardStartS}
              selectedId={selectedNeuralId}
              indicate={indicate}
              onInputChange={handleInputChange}
              onNodePointerDown={handleNeuralDrag}
              onSelectNode={(id) => {
                setSelectedNeuralId((prev) => (prev === id ? null : id))
                setIndicate({ id, startS: performance.now() * 0.001 })
              }}
            />
          )}

          {scene === 'schematic' && (
            <SchematicScene
              blocks={schematicBlocks}
              inputs={schematicInputs}
              engine={wasmHandle?.engine ?? null}
              tokens={tokens}
              zoom={camera.zoom}
              revealT={revealT}
              nowS={nowS}
              pulseStartS={pulseStartS}
              indicate={indicate}
              onToggleInput={handleToggleSchematicInput}
              onBlockPointerDown={handleSchematicDrag}
              onReportWasmMs={setWasmLastMs}
            />
          )}

          {scene === 'markov' && (
            <MarkovScene
              nodes={markovNodes}
              matrix={markovMatrix}
              stationary={markovEq?.stationary ?? null}
              empirical={markovEq?.empirical ?? null}
              l1Residual={markovEq?.l1Residual ?? null}
              tokens={tokens}
              isPaper={isPaper}
              zoom={camera.zoom}
              revealT={revealT}
              nowS={nowS}
              indicate={indicate}
              onNudgeEdge={handleNudgeMarkovEdge}
              onNodePointerDown={handleMarkovDrag}
            />
          )}

          {scene === 'compound' && (
            <CompoundScene
              nodes={compoundNodes}
              tokens={tokens}
              isPaper={isPaper}
              zoom={camera.zoom}
              revealT={revealT}
              nowS={nowS}
              focusedGroup={focusedGroup}
              indicate={indicate}
              onNodePointerDown={handleCompoundDrag}
            />
          )}

          {scene === 'wires' && (
            <ExpressiveWiresScene
              nodes={wireNodes}
              mode={wireMode}
              ties={wireTies}
              artStrokes={artStrokes}
              tieBundleNonce={tieBundleNonce}
              customTieReq={customTieReq}
              lassoPreview={lassoPreview}
              organicStartS={organicStartS}
              engine={wasmHandle?.engine ?? null}
              tokens={tokens}
              isPaper={isPaper}
              zoom={camera.zoom}
              revealT={revealT}
              nowS={nowS}
              indicate={indicate}
              screenToWorld={screenToWorld}
              onNodePointerDown={handleWireNodeDrag}
              onSetTies={setWireTies}
              onAddArtStroke={(stroke) => setArtStrokes((prev) => [...prev, stroke])}
              onTriggerIndicate={(id) => setIndicate({ id, startS: performance.now() * 0.001 })}
              onReportWasmMs={setWasmLastMs}
            />
          )}

          {scene === 'shake' && (
            <ShakeUntangleScene
              preset={shakePreset}
              nodes={shakeNodes}
              phase={shakePhase}
              crossingStyle={crossingStyle}
              cascadeStartS={cascadeStartS}
              shakeNotice={shakeNotice}
              engine={wasmHandle?.engine ?? null}
              tokens={tokens}
              isPaper={isPaper}
              zoom={camera.zoom}
              revealT={revealT}
              nowS={nowS}
              indicate={indicate}
              onNodePointerDown={handleShakeNodeDrag}
              onReportWasmMs={setWasmLastMs}
            />
          )}
        </g>
      </svg>

      {/* Whisper-Quiet Top-Left Editorial Title */}
      {!isCinematic && (
      <header className="floating-title">
        <h1>{meta.title}</h1>
        <p>
          {scene === 'schematic' ? (
            <>
              Click CLK, EN, or active-low{' '}
              <span style={{ textDecoration: 'overline' }}>RST</span> to toggle live signals along Blood WASM round-taxi wires.
            </>
          ) : scene === 'wires' ? (
            WIRE_MODE_META[wireMode].prompt
          ) : scene === 'shake' ? (
            shakePreset === 'k33' ? (
              'Non-planar K₃,₃ utility graph proving cr = 1 at 90° RAC; toggle IEEE 315 Gap Break vs Arc Bridge.'
            ) : (
              meta.prompt
            )
          ) : (
            meta.prompt
          )}
        </p>
      </header>
      )}

      {/* Whisper-Quiet Top-Right Background, Theme & Blood WASM Pills */}
      {!isCinematic && (
      <div className="floating-top-right">
        <div className="theme-pill" role="group" aria-label="Canvas background">
          {(['dots', 'plane', 'clean'] as const).map((variant) => (
            <button
              key={variant}
              type="button"
              className={bgVariant === variant ? 'active' : ''}
              onClick={() => setBgVariant(variant)}
            >
              {variant === 'dots' ? 'Dots' : variant === 'plane' ? 'Plane' : 'Clean'}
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
      )}

      {/* Whisper-Quiet Scene V Decoupled Connection Driver Selector */}
      {!isCinematic && scene === 'wires' && (
        <div className="wire-mode-pill" role="group" aria-label="Connection driver">
          {(['physics', 'art', 'organic', 'taxi'] as const).map((m) => (
            <button
              key={m}
              type="button"
              className={`wire-mode-btn ${wireMode === m ? 'active' : ''}`}
              onClick={() => handleSelectWireMode(m)}
            >
              {WIRE_MODE_META[m].label}
            </button>
          ))}
        </div>
      )}

      {/* Whisper-Quiet Scene VI Shake & Zero-Cross Floating Sub-Pill */}
      {!isCinematic && scene === 'shake' && (
        <div className="wire-mode-pill" role="group" aria-label="Shake and crossing controls">
          <button
            type="button"
            className={`wire-mode-btn ${shakePreset === 'tangled-dag' ? 'active' : ''}`}
            onClick={() => handleSelectShakePreset('tangled-dag')}
          >
            Tangled DAG
          </button>
          <button
            type="button"
            className={`wire-mode-btn ${shakePreset === 'k33' ? 'active' : ''}`}
            onClick={() => handleSelectShakePreset('k33')}
          >
            Non-Planar K₃,₃
          </button>
          <span className="wire-mode-divider" aria-hidden="true" />
          <button type="button" className="wire-mode-btn accent-gold" onClick={handleShakeAndUntangle}>
            Shake &amp; Untangle
          </button>
          <button type="button" className="wire-mode-btn" onClick={handleScrambleDag}>
            Scramble
          </button>
          <span className="wire-mode-divider" aria-hidden="true" />
          <button
            type="button"
            className={`wire-mode-btn ${crossingStyle === 'gap' ? 'active' : ''}`}
            onClick={() => setCrossingStyle('gap')}
          >
            Gap Break
          </button>
          <button
            type="button"
            className={`wire-mode-btn ${crossingStyle === 'arc' ? 'active' : ''}`}
            onClick={() => setCrossingStyle('arc')}
          >
            Arc Bridge
          </button>
        </div>
      )}

      {/* Whisper-Quiet Bottom-Center Floating Glass Dock */}
      {!isCinematic && (
      <nav className="floating-dock" aria-label="Scene navigation">
        <div className="dock-group">
          {(['neural', 'schematic', 'markov', 'compound', 'wires', 'shake'] as const).map((id) => (
            <button
              key={id}
              type="button"
              className={`dock-btn ${scene === id ? 'active' : ''}`}
              onClick={() => handleSelectScene(id)}
            >
              {SCENE_META[id].numeral} · {SCENE_META[id].short}
            </button>
          ))}
        </div>

        <span className="dock-divider" aria-hidden="true" />

        <div className="dock-group">
          {scene !== 'wires' && scene !== 'shake' && (
            <button type="button" className="dock-btn subtle" onClick={triggerReplay}>
              Replay
            </button>
          )}

          {scene === 'neural' && (
            <button type="button" className="dock-btn accent-coral" onClick={handleTriggerBackprop}>
              Backprop
            </button>
          )}
          {scene === 'schematic' && (
            <button type="button" className="dock-btn accent-gold" onClick={handlePulseClock}>
              Pulse Clock
            </button>
          )}
          {scene === 'markov' && (
            <button type="button" className="dock-btn accent-gold" onClick={handlePerturbMarkov}>
              Perturb P
            </button>
          )}
          {scene === 'compound' && (
            <>
              <button
                type="button"
                className={`dock-btn ${focusedGroup === 'attention' ? 'active' : 'accent-gold'}`}
                onClick={handleFocusAttention}
              >
                {focusedGroup === 'attention' ? 'Zoom Out' : 'Focus Subgraph'}
              </button>
              <button type="button" className="dock-btn subtle" onClick={handleRelayoutCompound}>
                Re-Layout
              </button>
            </>
          )}
          {scene === 'wires' && wireMode === 'physics' && (
            <>
              <button type="button" className="dock-btn accent-gold" onClick={handleTieBundle}>
                Tie Bundle
              </button>
              {wireTies.length > 0 && (
                <button type="button" className="dock-btn accent-coral" onClick={handleSnipAllTies}>
                  Snip Ties
                </button>
              )}
            </>
          )}
          {scene === 'wires' && wireMode === 'art' && (
            <>
              <button type="button" className="dock-btn accent-gold" onClick={handleResetArtDemo}>
                Sketch Demo
              </button>
              <button type="button" className="dock-btn subtle" onClick={handleClearArtInk}>
                Clear Ink
              </button>
            </>
          )}
          {scene === 'wires' && wireMode === 'organic' && (
            <button type="button" className="dock-btn accent-gold" onClick={handleGrowOrganic}>
              Grow All
            </button>
          )}
          {scene === 'wires' && wireMode === 'taxi' && (
            <button type="button" className="dock-btn subtle" onClick={triggerReplay}>
              Replay
            </button>
          )}

          <button type="button" className="dock-btn subtle" onClick={handleFitCamera}>
            Fit
          </button>
        </div>
      </nav>
      )}
    </div>
  )
}
