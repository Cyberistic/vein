import { useEffect, useMemo, useState } from 'react'
import { CinemaViewport } from './components/CinemaViewport'
import { NodeGraphCanvas } from './components/NodeGraphCanvas'
import { NodeInspector, type GradeSliderKey } from './components/NodeInspector'
import { RgbParadeScope } from './components/RgbParadeScope'
import { Vectorscope } from './components/Vectorscope'
import {
  applyLookPreset,
  computeRgbParade,
  createInitialGraph,
  evaluateGradeGraph,
} from './engine/gradeGraph'
import { createCinemaTestPlate, loadCinemaImagePlate } from './engine/testPlate'
import type { FrameBuffer, GradeParams, LookPresetId } from './engine/types'

const MONITOR_W = 480
const MONITOR_H = 270
const THUMB_W = 120
const THUMB_H = 68

const LOOKS: ReadonlyArray<{ readonly id: LookPresetId; readonly label: string }> = [
  { id: 'teal-amber', label: 'Teal & Amber' },
  { id: 'midnight-crimson', label: 'Midnight Crimson' },
  { id: 'bleach-bypass', label: 'Film Bleach Bypass' },
  { id: 'neutral', label: 'Neutral' },
]

function initialCinematicMode(): boolean {
  if (typeof window === 'undefined') return false
  return new URLSearchParams(window.location.search).get('cinematic') === '1'
}

export function App() {
  const initialGraph = useMemo(() => createInitialGraph(), [])
  const [nodes, setNodes] = useState(initialGraph.nodes)
  const edges = initialGraph.edges

  const [selectedNodeId, setSelectedNodeId] = useState<string>('primary')
  const [activeLook, setActiveLook] = useState<LookPresetId>('teal-amber')
  const [wipeEnabled, setWipeEnabled] = useState<boolean>(true)
  const [wipeRatio, setWipeRatio] = useState<number>(0.42)
  const [showMattePeek, setShowMattePeek] = useState<boolean>(false)
  const [compoundCollapsed, setCompoundCollapsed] = useState<boolean>(false)
  const [cinematic, setCinematic] = useState<boolean>(initialCinematicMode)
  const [activeSlider, setActiveSlider] = useState<GradeSliderKey | null>(null)
  const [cursorOnWipe, setCursorOnWipe] = useState<boolean>(false)
  const [frameTick, setFrameTick] = useState<number>(0)

  const [monitorPlate, setMonitorPlate] = useState<FrameBuffer>(() => createCinemaTestPlate(MONITOR_W, MONITOR_H))
  const [thumbPlate, setThumbPlate] = useState<FrameBuffer>(() => createCinemaTestPlate(THUMB_W, THUMB_H))
  const [plateLoaded, setPlateLoaded] = useState<boolean>(false)

  // Load real 35mm anamorphic Tokyo cinema still into linear HDR buffers
  useEffect(() => {
    let alive = true
    Promise.all([
      loadCinemaImagePlate('./cinema-plate.jpg', MONITOR_W, MONITOR_H),
      loadCinemaImagePlate('./cinema-plate.jpg', THUMB_W, THUMB_H),
    ])
      .then(([mon, th]) => {
        if (!alive) return
        setMonitorPlate(mon)
        setThumbPlate(th)
        setPlateLoaded(true)
      })
      .catch(() => {
        if (alive) setPlateLoaded(true)
      })
    return () => {
      alive = false
    }
  }, [])

  // Allow Escape key to exit cinematic mode cleanly without putting any chrome buttons on screen
  useEffect(() => {
    if (!cinematic) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCinematic(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [cinematic])

  // ?cinematic=1 Live Cinema Grading & Slider-Drag Choreography:
  // 0.0-1.1s Neutral raw 35mm film -> 1.1-3.1s Drag Temp 0 -> -0.72 (Tokyo twilight teal!)
  // -> 3.1-5.1s Drag Contrast 1.0->1.48 & Saturation 1.0->1.62 -> 5.1-7.1s Select Outside node, drag Exposure -> -0.82 + Key Peek matte flash
  // -> 7.1-9.5s Grab Split Wipe divider and sweep left-to-right-to-center!
  useEffect(() => {
    if (!cinematic || !plateLoaded) return
    let rafId = 0
    let startMs = performance.now()
    let lastUpdateMs = 0
    const smooth = (u: number) => {
      const c = Math.max(0, Math.min(1, u))
      return c * c * (3 - 2 * c)
    }
    const baseNeutral = applyLookPreset(initialGraph.nodes, 'neutral')

    const reset = () => {
      startMs = performance.now()
      lastUpdateMs = 0
      setNodes(baseNeutral)
      setSelectedNodeId('primary')
      setActiveLook('neutral')
      setWipeEnabled(true)
      setWipeRatio(0.10)
      setShowMattePeek(false)
      setActiveSlider(null)
      setCursorOnWipe(false)
    }

    reset()
    const win = window as unknown as { __VEIN_GRADE_READY?: boolean; __VEIN_GRADE_RESET?: () => void }
    win.__VEIN_GRADE_RESET = reset
    win.__VEIN_GRADE_READY = true

    const step = (now: number) => {
      if (now - lastUpdateMs >= 40) {
        lastUpdateMs = now
        const t = ((now - startMs) * 0.001) % 9.9
        setFrameTick(Math.floor(t * 24))

        let temp = 0.0
        let contrast = 1.0
        let saturation = 1.0
        let outExp = 0.0
        let wipe = 0.10
        let sel = 'primary'
        let sl: GradeSliderKey | null = null
        let peek = false
        let onWipe = false
        let look: LookPresetId = 'teal-amber'

        if (t < 1.1) {
          look = 'neutral'
        } else if (t < 3.1) {
          sel = 'primary'
          sl = 'temp'
          temp = -0.74 * smooth((t - 1.1) / 1.95)
        } else if (t < 5.1) {
          temp = -0.74
          sel = 'primary'
          if (t < 4.1) {
            sl = 'contrast'
            contrast = 1.0 + 0.48 * smooth((t - 3.1) / 0.95)
          } else {
            contrast = 1.48
            sl = 'saturation'
            saturation = 1.0 + 0.62 * smooth((t - 4.1) / 0.95)
          }
        } else if (t < 7.1) {
          temp = -0.74
          contrast = 1.48
          saturation = 1.62
          sel = 'outside'
          sl = 'exposure'
          outExp = -0.82 * smooth((t - 5.1) / 1.4)
          peek = t >= 6.05 && t <= 6.80
        } else {
          temp = -0.74
          contrast = 1.48
          saturation = 1.62
          outExp = -0.82
          sel = 'outside'
          sl = null
          onWipe = true
          const u = (t - 7.1) / 2.4
          wipe = u < 0.55 ? 0.10 + 0.78 * smooth(u / 0.55) : 0.88 - 0.44 * smooth((u - 0.55) / 0.45)
        }

        setSelectedNodeId(sel)
        setActiveLook(look)
        setActiveSlider(sl)
        setShowMattePeek(peek)
        setCursorOnWipe(onWipe)
        setWipeRatio(wipe)
        setNodes(
          baseNeutral.map((n) => {
            if (n.id === 'primary') {
              return { ...n, params: { ...n.params, temp, contrast, saturation, gain: 1.08, lift: -0.04 } }
            }
            if (n.id === 'outside') {
              return { ...n, params: { ...n.params, exposure: outExp, temp: temp * 0.45 } }
            }
            return n
          }),
        )
      }
      rafId = requestAnimationFrame(step)
    }

    rafId = requestAnimationFrame(step)
    return () => {
      cancelAnimationFrame(rafId)
      delete win.__VEIN_GRADE_RESET
      win.__VEIN_GRADE_READY = false
    }
  }, [cinematic, plateLoaded, initialGraph.nodes])

  const { monitorEval, thumbEval, parade, evalMs } = useMemo(() => {
    const t0 = performance.now()
    const mEval = evaluateGradeGraph(monitorPlate, nodes, edges, selectedNodeId)
    const tEval = evaluateGradeGraph(thumbPlate, nodes, edges, selectedNodeId)
    const pData = computeRgbParade(mEval.finalRgba, MONITOR_W, MONITOR_H)
    const elapsed = performance.now() - t0
    return {
      monitorEval: mEval,
      thumbEval: tEval,
      parade: pData,
      evalMs: elapsed,
    }
  }, [monitorPlate, thumbPlate, nodes, edges, selectedNodeId])

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? nodes[0]!,
    [nodes, selectedNodeId],
  )

  const handleSelectLook = (preset: LookPresetId) => {
    setActiveLook(preset)
    setNodes((prev) => applyLookPreset(prev, preset))
  }

  const handlePatchParams = (nodeId: string, patch: Partial<GradeParams>) => {
    setNodes((prev) =>
      prev.map((n) => (n.id === nodeId ? { ...n, params: { ...n.params, ...patch } } : n)),
    )
  }

  const handleToggleBypass = (nodeId: string) => {
    setNodes((prev) => prev.map((n) => (n.id === nodeId ? { ...n, bypassed: !n.bypassed } : n)))
  }

  const lookLabel = LOOKS.find((l) => l.id === activeLook)?.label ?? 'Custom'
  const tcSec = 24 + Math.floor(frameTick / 24)
  const tcFrm = frameTick % 24
  const timecode = `01:08:${String(tcSec).padStart(2, '0')}:${String(tcFrm).padStart(2, '0')}`

  return (
    <div
      className={`app-shell ${cinematic ? 'cinematic' : ''}`}
      data-cinematic={cinematic ? 'true' : 'false'}
      data-look={activeLook}
    >
      {!cinematic && (
        <header className="top-bar">
          <div className="brand-group">
            <div className="brand-title">
              VEIN <span>//</span> Cinema Color Grade
            </div>
            <div className="brand-meta">Dual-Channel RGB + Key Matte DAG</div>
          </div>

          <div className="look-bar">
            {LOOKS.map((look) => (
              <button
                key={look.id}
                type="button"
                data-testid={`look-${look.id}`}
                className={`pill-btn ${activeLook === look.id ? 'active' : ''}`}
                onClick={() => handleSelectLook(look.id)}
              >
                {look.label}
              </button>
            ))}
          </div>

          <div className="top-actions">
            <button
              type="button"
              className={`pill-btn green ${wipeEnabled ? 'active' : ''}`}
              onClick={() => setWipeEnabled((w) => !w)}
            >
              Split Wipe
            </button>
            <button
              type="button"
              className={`pill-btn violet ${showMattePeek ? 'active' : ''}`}
              onClick={() => setShowMattePeek((m) => !m)}
            >
              Key Peek
            </button>
            <button
              type="button"
              className="pill-btn"
              onClick={() => setCinematic(true)}
            >
              Cinematic
            </button>
          </div>
        </header>
      )}

      <section className={`upper-stage ${cinematic ? 'is-cinematic-upper' : ''}`}>
        <CinemaViewport
          width={MONITOR_W}
          height={MONITOR_H}
          sourceRgba={monitorEval.sourceRgba}
          finalRgba={monitorEval.finalRgba}
          activeMatteRgba={monitorEval.activeMatteRgba}
          wipeEnabled={wipeEnabled}
          wipeRatio={wipeRatio}
          onWipeChange={setWipeRatio}
          showMattePeek={showMattePeek}
          activeNodeLabel={`${selectedNode.indexLabel} ${selectedNode.name}`}
          lookLabel={lookLabel}
          evalMs={evalMs}
          timecode={timecode}
          cursorOnWipe={cursorOnWipe}
        />

        <aside className={`telemetry-pane ${cinematic ? 'is-cinematic-scopes' : ''}`}>
          <div className="dual-scopes-row">
            <RgbParadeScope parade={parade} />
            <Vectorscope rgba={monitorEval.finalRgba} width={MONITOR_W} height={MONITOR_H} />
          </div>
          <NodeInspector
            node={selectedNode}
            activeSlider={activeSlider}
            onPatchParams={handlePatchParams}
            onToggleBypass={handleToggleBypass}
          />
        </aside>
      </section>

      <NodeGraphCanvas
        nodes={nodes}
        edges={edges}
        thumbFrames={thumbEval.frames}
        selectedNodeId={selectedNodeId}
        onSelectNode={setSelectedNodeId}
        compoundCollapsed={compoundCollapsed}
        onToggleCompound={() => setCompoundCollapsed((c) => !c)}
        cinematic={cinematic}
      />
    </div>
  )
}
