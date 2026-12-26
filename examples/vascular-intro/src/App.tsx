import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  createVascularSim,
  manimSmooth,
  resetVascularPositions,
  stepVascularSim,
} from './sim/vascularSim.ts'
import { VascularScene3D } from './renderer/VascularScene3D.ts'
import { VascularFoleyEngine } from './audio/vascularFoley.ts'
import { ManimGraphOverlay, type ScreenPt } from './components/ManimGraphOverlay.tsx'

type LightPreset = 'studio' | 'lowceiling'

function getQueryConfig(): {
  readonly cinematic: boolean
  readonly initialCryst: number
  readonly freezeCryst: boolean
  readonly initialLight: LightPreset
} {
  if (typeof window === 'undefined') {
    return { cinematic: false, initialCryst: 0.12, freezeCryst: false, initialLight: 'studio' }
  }
  const params = new URLSearchParams(window.location.search)
  const cinematic = params.get('cinematic') === '1'
  const initialLight: LightPreset = params.get('light') === 'lowceiling' ? 'lowceiling' : 'studio'
  const rawCryst = params.get('cryst')
  if (rawCryst !== null && Number.isFinite(Number(rawCryst))) {
    return {
      cinematic,
      initialCryst: Math.max(0, Math.min(1, Number(rawCryst))),
      freezeCryst: true,
      initialLight,
    }
  }
  return { cinematic, initialCryst: 0.12, freezeCryst: false, initialLight }
}

export function App() {
  const queryCfg = useMemo(() => getQueryConfig(), [])
  const { cinematic, initialCryst, freezeCryst, initialLight } = queryCfg

  const stageRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const simRef = useRef(createVascularSim())
  const sceneRef = useRef<VascularScene3D | null>(null)
  const foleyRef = useRef<VascularFoleyEngine | null>(null)

  const [size, setSize] = useState<{ readonly w: number; readonly h: number }>(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1440,
    h: typeof window !== 'undefined' ? window.innerHeight : 900,
  }))
  const [crystallize, setCrystallize] = useState<number>(initialCryst)
  const [playingIntro, setPlayingIntro] = useState<boolean>(cinematic && !freezeCryst)
  const [bpm, setBpm] = useState<number>(72)
  const [lightPreset, setLightPreset] = useState<LightPreset>(initialLight)
  const [foleyOn, setFoleyOn] = useState<boolean>(false)
  const [nodePts, setNodePts] = useState<readonly ScreenPt[]>([])
  const [cursorGrab, setCursorGrab] = useState<boolean>(false)

  const crystRef = useRef<number>(initialCryst)
  const playingRef = useRef<boolean>(cinematic && !freezeCryst)
  const lightRef = useRef<LightPreset>(initialLight)
  const introPhaseRef = useRef<number>(0)

  crystRef.current = crystallize
  playingRef.current = playingIntro
  lightRef.current = lightPreset
  simRef.current.bpm = bpm

  // Track viewport size cleanly
  useEffect(() => {
    const onResize = (): void => {
      const w = window.innerWidth
      const h = window.innerHeight
      setSize({ w, h })
      sceneRef.current?.resize(w, h)
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // Mount @vein/gl3d raw WebGL2 3D vascular engine & procedural WebAudio foley with leak-free disposal
  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas === null) return
    const scene3d = VascularScene3D.tryCreate(canvas)
    sceneRef.current = scene3d
    const foley = new VascularFoleyEngine()
    foleyRef.current = foley
    return () => {
      scene3d?.dispose()
      if (sceneRef.current === scene3d) {
        sceneRef.current = null
      }
      foley.dispose()
      if (foleyRef.current === foley) {
        foleyRef.current = null
      }
    }
  }, [])

  // Main 60fps simulation + @vein/gl3d WebGL2 render + 1:1 SVG reticle/Manim projection loop
  useEffect(() => {
    let rafId = 0
    let lastNow = performance.now()
    let frame = 0

    const loop = (now: number): void => {
      const dt = Math.min(0.033, Math.max(0.001, (now - lastNow) * 0.001))
      lastNow = now

      if (playingRef.current) {
        if (cinematic) {
          // Hold iconic crystallize=0.12 hero pose for first 4.5s, then smoothly crystallize -> Vein Graph -> back
          introPhaseRef.current = (introPhaseRef.current + dt / 14.0) % 1.0
          const p = introPhaseRef.current
          let nextC = 0.12
          if (p < 0.34) {
            nextC = 0.12
          } else if (p < 0.64) {
            nextC = 0.12 + 0.88 * manimSmooth((p - 0.34) / 0.30)
          } else if (p < 0.84) {
            nextC = 1.0
          } else {
            nextC = 1.0 - 0.88 * manimSmooth((p - 0.84) / 0.16)
          }
          crystRef.current = nextC
          setCrystallize(nextC)
        } else {
          const nextC = Math.min(1, crystRef.current + dt * 0.32)
          crystRef.current = nextC
          setCrystallize(nextC)
          if (nextC >= 1) {
            playingRef.current = false
            setPlayingIntro(false)
          }
        }
      }

      const cVal = crystRef.current
      const sim = simRef.current
      stepVascularSim(sim, dt, cVal)

      const foley = foleyRef.current
      if (foley !== null && foley.enabled) {
        let dragTension = 0
        for (const n of sim.nodes) {
          dragTension = Math.max(dragTension, Math.hypot(n.vx, n.vy) * 0.6)
        }
        foley.update(sim.timeSec, sim.bpm, sim.nodes[0]?.pulse ?? 0, dragTension, cVal)
      }

      const scene3d = sceneRef.current
      if (scene3d !== null) {
        scene3d.render(sim, dt, cVal, cinematic, lightRef.current === 'lowceiling')
        frame += 1
        if (frame === 1 || cVal > 0.02 || frame % 2 === 0) {
          const w = window.innerWidth
          const h = window.innerHeight
          setNodePts(sim.nodes.map((n) => scene3d.projectToScreen(n.x, n.y, n.z, w, h)))
        }
      }

      rafId = requestAnimationFrame(loop)
    }

    rafId = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(rafId)
  }, [cinematic])

  // Interactive pointer drag on any foreground knotted arterial hub
  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if ((e.target as HTMLElement).closest('.vascular-dock') !== null) return
      const scene3d = sceneRef.current
      if (scene3d === null) return
      const wPt = scene3d.unprojectToWorld(e.clientX, e.clientY, size.w, size.h)
      const sim = simRef.current
      let bestIdx: number | null = null
      let bestD = 0.65
      for (let i = 0; i < sim.nodes.length; i++) {
        const n = sim.nodes[i]!
        const d = Math.hypot(n.x - wPt.x, n.y - wPt.y)
        if (d < bestD) {
          bestD = d
          bestIdx = i
        }
      }
      if (bestIdx !== null) {
        sim.draggedIndex = bestIdx
        sim.dragTargetX = wPt.x
        sim.dragTargetY = wPt.y
        setCursorGrab(true)
        stageRef.current?.setPointerCapture?.(e.pointerId)
      }
    },
    [size.w, size.h],
  )

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const sim = simRef.current
      const scene3d = sceneRef.current
      if (sim.draggedIndex === null || scene3d === null) return
      const wPt = scene3d.unprojectToWorld(e.clientX, e.clientY, size.w, size.h)
      sim.dragTargetX = wPt.x
      sim.dragTargetY = wPt.y
    },
    [size.w, size.h],
  )

  const handlePointerUp = useCallback(() => {
    simRef.current.draggedIndex = null
    setCursorGrab(false)
  }, [])

  const handlePlayToggle = useCallback(() => {
    if (playingIntro) {
      setPlayingIntro(false)
    } else {
      if (crystRef.current >= 0.99) {
        crystRef.current = 0
        setCrystallize(0)
      }
      setPlayingIntro(true)
    }
  }, [playingIntro])

  const setExactCrystallize = useCallback((v: number) => {
    setPlayingIntro(false)
    crystRef.current = v
    setCrystallize(v)
  }, [])

  const handleToggleFoley = useCallback(() => {
    const foley = foleyRef.current
    if (foley === null) return
    void foley.setEnabled(!foley.enabled).then((active) => {
      setFoleyOn(active)
    })
  }, [])

  const aorticPulse = simRef.current.nodes[0]?.pulse ?? 0
  const phaseLabel =
    crystallize < 0.22
      ? 'Oxblood Arterial'
      : crystallize > 0.88
        ? 'Manim Vector'
        : 'Crystallizing'

  return (
    <div
      ref={stageRef}
      className="vascular-stage"
      data-crystallize={crystallize.toFixed(2)}
      style={{ cursor: cursorGrab ? 'grabbing' : 'grab' }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      <canvas ref={canvasRef} className="vascular-canvas" data-testid="vascular-canvas" />

      <ManimGraphOverlay
        sim={simRef.current}
        nodePts={nodePts}
        width={size.w}
        height={size.h}
        crystallize={crystallize}
      />

      {!cinematic && (
        <>
          <header className="vascular-title">
            <h1>VEIN // Vascular Origin</h1>
            <div className="vascular-sub">
              <span
                className="pulse-dot"
                style={{
                  transform: `scale(${(0.9 + aorticPulse * 0.55).toFixed(2)})`,
                  opacity: 0.55 + aorticPulse * 0.45,
                }}
              />
              <span>Living Arterial Nodes</span>
              <span>&middot;</span>
              <span data-testid="bpm-readout">{bpm} BPM</span>
              <span>&middot;</span>
              <span data-testid="phase-readout">{phaseLabel}</span>
            </div>
          </header>

          <div className="vascular-hint">Drag any arterial hub to stretch &amp; fuse</div>

          <nav className="vascular-dock" aria-label="Vascular Intro Controls">
            <button
              type="button"
              data-testid="btn-play"
              className={`dock-btn ${playingIntro ? 'dock-btn-active' : ''}`}
              onClick={handlePlayToggle}
            >
              {playingIntro ? 'Pause' : 'Crystallize → Vein'}
            </button>

            <span className="dock-divider" />

            <label className="dock-slider-wrap">
              <span>Morph</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={crystallize}
                data-testid="crystallize-slider"
                className="dock-slider"
                onChange={(e) => setExactCrystallize(Number(e.target.value))}
              />
              <strong>{crystallize.toFixed(2)}</strong>
            </label>

            <span className="dock-divider" />

            <button
              type="button"
              data-testid="preset-arteries"
              className={`dock-btn ${crystallize < 0.2 ? 'dock-btn-active' : ''}`}
              onClick={() => setExactCrystallize(0.12)}
            >
              Arteries
            </button>
            <button
              type="button"
              data-testid="preset-mid"
              className={`dock-btn ${crystallize >= 0.42 && crystallize <= 0.58 ? 'dock-btn-active' : ''}`}
              onClick={() => setExactCrystallize(0.5)}
            >
              Morph
            </button>
            <button
              type="button"
              data-testid="preset-graph"
              className={`dock-btn ${crystallize > 0.95 ? 'dock-btn-active' : ''}`}
              onClick={() => setExactCrystallize(1)}
            >
              Vein Graph
            </button>

            <span className="dock-divider" />

            <button
              type="button"
              data-testid="btn-light"
              className={`dock-btn ${lightPreset === 'lowceiling' ? 'dock-btn-active' : ''}`}
              onClick={() => setLightPreset((m) => (m === 'studio' ? 'lowceiling' : 'studio'))}
            >
              {lightPreset === 'lowceiling' ? 'Low Ceiling' : 'Studio Rim'}
            </button>
            <button
              type="button"
              data-testid="btn-foley"
              className={`dock-btn ${foleyOn ? 'dock-btn-active' : ''}`}
              onClick={handleToggleFoley}
            >
              {foleyOn ? 'Foley Live' : 'Sound Off'}
            </button>
            <button
              type="button"
              data-testid="btn-bpm"
              className="dock-btn"
              onClick={() => setBpm((b) => (b === 72 ? 120 : 72))}
            >
              {bpm} BPM
            </button>
            <button
              type="button"
              data-testid="btn-reset"
              className="dock-btn"
              onClick={() => resetVascularPositions(simRef.current)}
            >
              Reset
            </button>
          </nav>
        </>
      )}
    </div>
  )
}
