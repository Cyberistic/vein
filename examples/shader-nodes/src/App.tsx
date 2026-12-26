import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  DEFAULT_PARAMS_CHECKER,
  DEFAULT_PARAMS_SPHERES,
  getGraphForMode,
  type ShaderParams,
  type ViewportMode,
} from './model/shaderGraph.ts'
import { ShaderNodeGraph } from './components/ShaderNodeGraph.tsx'
import { WebGL2SphereStage } from './components/WebGL2SphereStage.tsx'
import { StudioTabletopStage } from './components/StudioTabletopStage.tsx'

type StageView = 'tabletop' | 'spheres' | 'checker'

interface QuickSlider {
  readonly key: keyof ShaderParams
  readonly label: string
  readonly min: number
  readonly max: number
  readonly step: number
}

const TABLETOP_SLIDERS: readonly QuickSlider[] = [
  { key: 'stripeWidth', label: 'Stripe Width', min: 0.14, max: 0.82, step: 0.02 },
  { key: 'noiseScale', label: 'Normal Freq', min: 1.5, max: 11.0, step: 0.25 },
  { key: 'bumpStrength', label: 'Normal Depth', min: 0.0, max: 1.2, step: 0.02 },
  { key: 'mixFactor', label: 'Film Warmth', min: 0.0, max: 1.0, step: 0.02 },
  { key: 'roughness', label: 'Glass Rough', min: 0.04, max: 0.65, step: 0.02 },
  { key: 'clearcoat', label: 'Clearcoat', min: 0.0, max: 1.0, step: 0.02 },
  { key: 'ior', label: 'Refractive IOR', min: 1.15, max: 2.1, step: 0.02 },
]

function isCinematicQuery(): boolean {
  if (typeof window === 'undefined') return false
  const q = new URLSearchParams(window.location.search)
  return q.get('cinematic') === '1'
}

export function App() {
  const [cinematic] = useState<boolean>(isCinematicQuery)
  const [view, setView] = useState<StageView>(() => (isCinematicQuery() ? 'checker' : 'checker'))
  const [params, setParams] = useState<ShaderParams>(DEFAULT_PARAMS_CHECKER)
  const [activeSlider, setActiveSlider] = useState<keyof ShaderParams | null>(null)
  const [pulseGen, setPulseGen] = useState<number>(0)
  const [compileMs, setCompileMs] = useState<number>(4.2)
  const [wasmGenMs, setWasmGenMs] = useState<number | null>(null)
  const [tuneOpen, setTuneOpen] = useState<boolean>(false)

  // ?cinematic=1 Live Shader Slider-Drag Choreography:
  // 0.0-1.2s Clean smooth porcelain Shaderball -> 1.2-3.4s Drag Bump Strength 0.06->1.32 (3D eruption!)
  // -> 3.4-5.4s Drag Mix Factor 0.08->0.96 (molten gold & sapphire!) -> 5.4-7.4s Drag Metallic 0.08->1.00 + Roughness sweep
  // -> 7.4-9.4s Drag Noise Scale 2.8->11.2 (fine Damascus sculptural micro-ridges!)
  useEffect(() => {
    if (!cinematic) return
    let rafId = 0
    let startMs = performance.now()
    let lastPulseBucket = -1
    const smooth = (u: number) => {
      const c = Math.max(0, Math.min(1, u))
      return c * c * (3 - 2 * c)
    }

    const reset = () => {
      startMs = performance.now()
      lastPulseBucket = -1
      setView('checker')
      setActiveSlider(null)
      setParams({
        ...DEFAULT_PARAMS_CHECKER,
        bumpStrength: 0.06,
        mixFactor: 0.08,
        metallic: 0.08,
        roughness: 0.14,
        noiseScale: 3.2,
        clearcoat: 0.92,
      })
      setPulseGen((g) => g + 1)
    }

    reset()
    const win = window as unknown as { __VEIN_SHADER_READY?: boolean; __VEIN_SHADER_RESET?: () => void }
    win.__VEIN_SHADER_RESET = reset
    win.__VEIN_SHADER_READY = true

    const step = (now: number) => {
      const t = ((now - startMs) * 0.001) % 9.8
      const bucket = Math.floor(t * 2.5)
      if (bucket !== lastPulseBucket) {
        lastPulseBucket = bucket
        setPulseGen((g) => g + 1)
      }

      let bumpStrength = 0.06
      let mixFactor = 0.08
      let metallic = 0.08
      let roughness = 0.14
      let noiseScale = 3.2
      let active: keyof ShaderParams | null = null

      if (t < 1.15) {
        active = null
      } else if (t < 3.35) {
        active = 'bumpStrength'
        bumpStrength = 0.06 + (1.32 - 0.06) * smooth((t - 1.15) / 2.15)
      } else if (t < 5.40) {
        bumpStrength = 1.32
        active = 'mixFactor'
        mixFactor = 0.08 + (0.96 - 0.08) * smooth((t - 3.35) / 2.0)
      } else if (t < 7.45) {
        bumpStrength = 1.32
        mixFactor = 0.96
        if (t < 6.45) {
          active = 'metallic'
          metallic = 0.08 + (1.0 - 0.08) * smooth((t - 5.40) / 1.0)
        } else {
          metallic = 1.0
          active = 'roughness'
          const u = (t - 6.45) / 1.0
          roughness = 0.14 + Math.sin(u * Math.PI) * 0.56
        }
      } else {
        bumpStrength = 1.24
        mixFactor = 0.96
        metallic = 0.96
        roughness = 0.12
        active = 'noiseScale'
        noiseScale = 3.2 + (11.2 - 3.2) * smooth((t - 7.45) / 1.95)
      }

      setActiveSlider(active)
      setParams((prev) => ({
        ...prev,
        bumpStrength,
        mixFactor,
        metallic,
        roughness,
        noiseScale,
      }))

      rafId = requestAnimationFrame(step)
    }

    rafId = requestAnimationFrame(step)
    return () => {
      cancelAnimationFrame(rafId)
      delete win.__VEIN_SHADER_RESET
      win.__VEIN_SHADER_READY = false
    }
  }, [cinematic])

  const splitMode: ViewportMode = view === 'checker' ? 'checker' : 'spheres'
  const graphMeta = useMemo(() => getGraphForMode(splitMode), [splitMode])

  const handleSelectView = useCallback((nextView: StageView) => {
    setView(nextView)
    setParams(nextView === 'checker' ? DEFAULT_PARAMS_CHECKER : DEFAULT_PARAMS_SPHERES)
    setPulseGen((g) => g + 1)
  }, [])

  const handleChangeParam = useCallback((key: keyof ShaderParams, value: number) => {
    setParams((prev) => ({ ...prev, [key]: value }))
    setPulseGen((g) => g + 1)
  }, [])

  const handleReset = useCallback(() => {
    setParams(view === 'checker' ? DEFAULT_PARAMS_CHECKER : DEFAULT_PARAMS_SPHERES)
    setPulseGen((g) => g + 1)
  }, [view])

  return (
    <div
      className={`shader-nodes-shell ${cinematic ? 'is-cinematic' : ''}`}
      data-mode={view}
      data-cinematic={cinematic ? 'true' : 'false'}
    >
      {/* Whisper-quiet top-left editorial header */}
      {!cinematic && (
        <header className="editorial-header">
          <div className="editorial-title-row">
            <span className="brand-word">VEIN</span>
            <span className="brand-slash">//</span>
            <span className="brand-sub">Blood Shader Nodes</span>
          </div>
          <div className="editorial-meta">
            <span className="meta-pill" data-testid="graph-counts">
              {view === 'tabletop'
                ? '4 glass tiles · 7 braided cables · 9 PBR spheres'
                : `${graphMeta.nodes.length} nodes · ${graphMeta.edges.length} wires`}
            </span>
            <span className="meta-mono" data-testid="compile-ms">
              WebGL2 {compileMs.toFixed(1)} ms
            </span>
            {view === 'tabletop' && wasmGenMs !== null && (
              <span
                className="meta-wasm"
                data-testid="wasm3d-badge"
                title={`Pure-Blood vein-3d.wasm meshes built in ${wasmGenMs.toFixed(1)} ms`}
              >
                <span className="meta-wasm-dot" aria-hidden="true" />
                vein-3d.wasm · 19.9 KB
              </span>
            )}
          </div>
        </header>
      )}

      {/* Main Stage: Unified 3D Studio Tabletop OR Interactive 10-Node Split View */}
      {view === 'tabletop' ? (
        <StudioTabletopStage
          params={params}
          cinematic={cinematic}
          onCompileMs={setCompileMs}
          onWasmReady={setWasmGenMs}
        />
      ) : (
        <main className="split-stage">
          <ShaderNodeGraph
            mode={splitMode}
            params={params}
            pulseGen={pulseGen}
            activeSlider={activeSlider}
            onChangeParam={handleChangeParam}
          />
          <WebGL2SphereStage
            mode={splitMode}
            params={params}
            cinematic={cinematic}
            onCompileMs={setCompileMs}
          />
        </main>
      )}

      {/* Collapsible live parameter popover for 3D Studio Tabletop mode */}
      {!cinematic && view === 'tabletop' && tuneOpen && (
        <aside className="tune-drawer" data-testid="tune-drawer">
          <div className="tune-title">Live Shader Parameters</div>
          {TABLETOP_SLIDERS.map((sl) => (
            <label className="node-slider-row" key={sl.key}>
              <div className="slider-meta">
                <span className="slider-name">{sl.label}</span>
                <span className="slider-num" data-testid={`val-${sl.key}`}>
                  {params[sl.key].toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                className="node-range"
                data-testid={`slider-${sl.key}`}
                min={sl.min}
                max={sl.max}
                step={sl.step}
                value={params[sl.key]}
                onChange={(e) => handleChangeParam(sl.key, Number(e.target.value))}
              />
            </label>
          ))}
        </aside>
      )}

      {/* Compact Floating Glass Mode Dock */}
      {!cinematic && (
        <nav className="floating-dock" aria-label="Material Viewport Controls">
          <button
            type="button"
            data-testid="mode-tabletop"
            className={`dock-btn ${view === 'tabletop' ? 'is-active' : ''}`}
            onClick={() => handleSelectView('tabletop')}
          >
            3D Studio Tabletop
          </button>
          <button
            type="button"
            data-testid="mode-spheres"
            className={`dock-btn ${view === 'spheres' ? 'is-active' : ''}`}
            onClick={() => handleSelectView('spheres')}
          >
            10-Node · 4×4 Spheres
          </button>
          <button
            type="button"
            data-testid="mode-checker"
            className={`dock-btn ${view === 'checker' ? 'is-active' : ''}`}
            onClick={() => handleSelectView('checker')}
          >
            Hero Checker + Bump
          </button>
          {view === 'tabletop' && (
            <>
              <span className="dock-sep" />
              <button
                type="button"
                data-testid="toggle-tune"
                className={`dock-btn ${tuneOpen ? 'is-active' : ''}`}
                onClick={() => setTuneOpen((v) => !v)}
              >
                Tune Material
              </button>
            </>
          )}
          <span className="dock-sep" />
          <button
            type="button"
            data-testid="reset-material"
            className="dock-btn"
            onClick={handleReset}
          >
            Reset
          </button>
        </nav>
      )}
    </div>
  )
}
