import { useCallback, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { compileShaderGraph } from './compiler/compileGraph'
import type { PresetId, PreviewShape, ShaderGraph } from './graph/types'
import { ShaderGraphEditor } from './nodes/ShaderGraphEditor'
import { MATERIAL_PRESETS, getPreset } from './presets/presets'
import { ShaderballViewport } from './viewport/ShaderballViewport'

const EMPTY_SET: ReadonlySet<string> = new Set()

export default function App() {
  const [presetId, setPresetId] = useState<PresetId>('arterial-blood-glass')
  const [graph, setGraph] = useState<ShaderGraph>(() => getPreset('arterial-blood-glass').graph)
  const [shape, setShape] = useState<PreviewShape>('shaderball')
  const [turntable, setTurntable] = useState<boolean>(true)
  const [codeOpen, setCodeOpen] = useState<boolean>(false)
  const [splitPct, setSplitPct] = useState<number>(46)

  const workspaceRef = useRef<HTMLDivElement | null>(null)
  const resizingRef = useRef<boolean>(false)

  const activePreset = useMemo(() => getPreset(presetId), [presetId])
  const compileResult = useMemo(() => compileShaderGraph(graph), [graph])

  const selectPreset = useCallback((id: PresetId) => {
    const preset = getPreset(id)
    setPresetId(id)
    setGraph(preset.graph)
  }, [])

  const onSplitPointerDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    resizingRef.current = true
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const onSplitPointerMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (!resizingRef.current || !workspaceRef.current) return
    const rect = workspaceRef.current.getBoundingClientRect()
    const pct = ((e.clientX - rect.left) / rect.width) * 100
    setSplitPct(Math.max(28, Math.min(68, pct)))
  }

  const onSplitPointerUp = (e: ReactPointerEvent<HTMLDivElement>): void => {
    resizingRef.current = false
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
  }

  return (
    <div className="studio-shell">
      <header className="studio-header">
        <div className="brand-block">
          <span className="brand-mark" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
              <circle cx="12" cy="12" r="9.5" stroke="#dc1f3a" strokeWidth="1.6" />
              <path
                d="M12 4.5C9.2 8.4 7.5 11.2 7.5 13.7a4.5 4.5 0 0 0 9 0C16.5 11.2 14.8 8.4 12 4.5Z"
                fill="#f7091d"
              />
              <circle cx="10.4" cy="13.2" r="1.2" fill="#f7f2e8" opacity="0.9" />
            </svg>
          </span>
          <div className="brand-titles">
            <span className="brand-name">VEIN</span>
            <span className="brand-slash">//</span>
            <span className="brand-sub">SHADERBALL LOOKDEV</span>
          </div>
        </div>

        <nav className="preset-bar" aria-label="Material Presets">
          {MATERIAL_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={`preset-pill ${preset.id === presetId ? 'is-active' : ''}`}
              onClick={() => selectPreset(preset.id)}
              data-testid={`preset-${preset.id}`}
            >
              <span className="preset-swatch" style={{ background: preset.accent }} />
              <span>{preset.label}</span>
            </button>
          ))}
        </nav>

        <div className="header-right">
          <button
            type="button"
            className={`code-toggle-btn ${codeOpen ? 'is-active' : ''}`}
            onClick={() => setCodeOpen((v) => !v)}
            data-testid="toggle-code-btn"
          >
            {'</>'} GLSL / WGSL CODE
          </button>
        </div>
      </header>

      <main className="studio-workspace" ref={workspaceRef}>
        <div className="stage-col" style={{ flexBasis: `${splitPct}%` }}>
          <ShaderballViewport
            compileResult={compileResult}
            shape={shape}
            onShapeChange={setShape}
            turntable={turntable}
            onToggleTurntable={() => setTurntable((v) => !v)}
            presetTagline={activePreset.tagline}
            codeOpen={codeOpen}
            onToggleCode={() => setCodeOpen((v) => !v)}
          />
        </div>

        <div
          className="split-handle"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize viewport and node graph"
          onPointerDown={onSplitPointerDown}
          onPointerMove={onSplitPointerMove}
          onPointerUp={onSplitPointerUp}
        />

        <div className="graph-col" style={{ flexBasis: `${100 - splitPct}%` }}>
          <ShaderGraphEditor
            graph={graph}
            onChange={setGraph}
            activeNodeIds={compileResult.ok ? compileResult.activeNodeIds : EMPTY_SET}
            activeWireIds={compileResult.ok ? compileResult.activeWireIds : EMPTY_SET}
            cycleNodeIds={compileResult.ok ? EMPTY_SET : compileResult.cycleNodeIds}
            presetKey={presetId}
          />
        </div>
      </main>
    </div>
  )
}
