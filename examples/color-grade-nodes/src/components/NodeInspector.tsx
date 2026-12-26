import { useEffect, useRef, useState } from 'react'
import type { GradeNode, GradeParams, KeyMixOp } from '../engine/types'

export type GradeSliderKey = keyof Omit<GradeParams, 'keyOp'>

interface NodeInspectorProps {
  node: GradeNode
  activeSlider?: GradeSliderKey | null
  onPatchParams: (nodeId: string, patch: Partial<GradeParams>) => void
  onToggleBypass: (nodeId: string) => void
}

interface SliderSpec {
  key: keyof Omit<GradeParams, 'keyOp'>
  label: string
  min: number
  max: number
  step: number
  format: (v: number) => string
  violet?: boolean
}

const GRADE_SLIDERS: SliderSpec[] = [
  { key: 'exposure', label: 'Exposure', min: -1.2, max: 1.2, step: 0.02, format: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)} EV` },
  { key: 'temp', label: 'Temp', min: -0.9, max: 0.9, step: 0.02, format: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}` },
  { key: 'lift', label: 'Lift', min: -0.25, max: 0.25, step: 0.01, format: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}` },
  { key: 'gamma', label: 'Gamma', min: 0.65, max: 1.45, step: 0.01, format: (v) => v.toFixed(2) },
  { key: 'gain', label: 'Gain', min: 0.65, max: 1.5, step: 0.01, format: (v) => v.toFixed(2) },
  { key: 'contrast', label: 'Contrast', min: 0.65, max: 1.55, step: 0.01, format: (v) => v.toFixed(2) },
  { key: 'saturation', label: 'Saturation', min: 0.0, max: 1.8, step: 0.02, format: (v) => `${Math.round(v * 100)}%` },
]

const CHANNEL_SLIDERS: SliderSpec[] = [
  { key: 'lift', label: 'Channel Lift', min: -0.25, max: 0.25, step: 0.01, format: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}` },
  { key: 'gamma', label: 'Channel Gamma', min: 0.65, max: 1.45, step: 0.01, format: (v) => v.toFixed(2) },
  { key: 'gain', label: 'Channel Gain', min: 0.65, max: 1.5, step: 0.01, format: (v) => v.toFixed(2) },
  { key: 'contrast', label: 'Channel Contrast', min: 0.7, max: 1.5, step: 0.01, format: (v) => v.toFixed(2) },
]

const QUALIFIER_SLIDERS: SliderSpec[] = [
  { key: 'hueKeyCenter', label: 'Hue Key Center', min: 0, max: 360, step: 1, format: (v) => `${Math.round(v)}°`, violet: true },
  { key: 'hueKeyWidth', label: 'Hue Key Width', min: 10, max: 85, step: 1, format: (v) => `±${Math.round(v)}°`, violet: true },
]

const VIGNETTE_SLIDERS: SliderSpec[] = [
  { key: 'vignetteFeather', label: 'Vignette Feather', min: 0.08, max: 0.95, step: 0.02, format: (v) => `${Math.round(v * 100)}%`, violet: true },
]

const MIX_SLIDER: SliderSpec[] = [
  { key: 'mixWeight', label: 'Mix Weight', min: 0.0, max: 1.0, step: 0.02, format: (v) => `${Math.round(v * 100)}%` },
]

const KEY_OPS: Array<{ id: KeyMixOp; label: string }> = [
  { id: 'add', label: 'Add' },
  { id: 'subtract', label: 'Subtract' },
  { id: 'intersect', label: 'Intersect' },
]

export function NodeInspector({ node, activeSlider = null, onPatchParams, onToggleBypass }: NodeInspectorProps) {
  const secRef = useRef<HTMLDivElement | null>(null)
  const [cursorPt, setCursorPt] = useState<{ x: number; y: number } | null>(null)

  useEffect(() => {
    if (!activeSlider) {
      setCursorPt(null)
      return
    }
    const sec = secRef.current
    if (!sec) return
    const input = sec.querySelector(`input[data-slider-key="${activeSlider}"]`) as HTMLInputElement | null
    if (!input) {
      setCursorPt(null)
      return
    }
    const sr = sec.getBoundingClientRect()
    const ir = input.getBoundingClientRect()
    const min = Number(input.min)
    const max = Number(input.max)
    const val = node.params[activeSlider]
    const frac = max > min ? Math.max(0, Math.min(1, (val - min) / (max - min))) : 0.5
    setCursorPt({
      x: ir.left - sr.left + 6 + frac * Math.max(4, ir.width - 12),
      y: ir.top - sr.top + ir.height * 0.5,
    })
  }, [activeSlider, node])
  let sliders: SliderSpec[] = []
  if (node.kind === 'serial' || node.kind === 'outside') {
    sliders = [...GRADE_SLIDERS]
    if (node.id === 'qualifier') {
      sliders = [...QUALIFIER_SLIDERS, ...GRADE_SLIDERS.slice(0, 6)]
    } else if (node.id === 'par-vig') {
      sliders = [...VIGNETTE_SLIDERS, ...GRADE_SLIDERS.slice(0, 5)]
    }
  } else if (node.kind === 'channel_grade') {
    sliders = CHANNEL_SLIDERS
  } else if (node.kind === 'parallel_mixer' || node.kind === 'layer_mixer') {
    sliders = MIX_SLIDER
  } else if (node.kind === 'key_mixer') {
    sliders = [{ ...MIX_SLIDER[0]!, label: 'Key Gain', violet: true }]
  }

  const canBypass = node.kind !== 'source' && node.kind !== 'output'

  return (
    <div ref={secRef} className="inspector-section" style={{ position: 'relative' }}>
      <div className="inspector-head">
        <div className="inspector-title">
          <span className="inspector-node-name">
            {node.indexLabel} · {node.name}
          </span>
          <span className="inspector-node-kind">{node.kind.replace('_', ' ')}</span>
        </div>
        {canBypass && (
          <button
            type="button"
            className={`pill-btn ${node.bypassed ? 'active' : ''}`}
            onClick={() => onToggleBypass(node.id)}
          >
            {node.bypassed ? 'Bypassed' : 'Active'}
          </button>
        )}
      </div>

      {node.kind === 'key_mixer' && (
        <div className="key-op-row">
          <span style={{ fontSize: 10, color: 'var(--text-muted)', marginRight: 4 }}>KEY ALGEBRA</span>
          {KEY_OPS.map((op) => (
            <button
              key={op.id}
              type="button"
              className={`pill-btn violet ${node.params.keyOp === op.id ? 'active' : ''}`}
              onClick={() => onPatchParams(node.id, { keyOp: op.id })}
            >
              {op.label}
            </button>
          ))}
        </div>
      )}

      {sliders.length > 0 ? (
        <div className="sliders-grid">
          {sliders.map((spec) => {
            const val = node.params[spec.key]
            const isDragged = activeSlider === spec.key
            return (
              <label key={spec.key} className={`slider-row ${isDragged ? 'is-active-drag' : ''}`}>
                <span className="slider-label">
                  <span>{spec.label}</span>
                  <span className="slider-val">{spec.format(val)}</span>
                </span>
                <input
                  type="range"
                  data-slider-key={spec.key}
                  className={`grade-range ${spec.violet ? 'violet' : ''}`}
                  min={spec.min}
                  max={spec.max}
                  step={spec.step}
                  value={val}
                  onChange={(e) => onPatchParams(node.id, { [spec.key]: Number(e.target.value) })}
                />
              </label>
            )
          })}
        </div>
      ) : (
        <p className="inspector-note">{node.description}</p>
      )}

      {cursorPt !== null && (
        <svg className="grade-cursor-overlay" aria-hidden="true">
          <g transform={`translate(${cursorPt.x.toFixed(1)}, ${cursorPt.y.toFixed(1)})`}>
            <circle r={14} fill="rgba(248, 200, 84, 0.26)" stroke="#F8C854" strokeWidth={1.6} />
            <path
              d="M 0 0 L 0 20 L 5.2 15.2 L 9.8 22.8 L 12.8 21.0 L 8.2 13.6 L 15.2 13.6 Z"
              fill="#FFFFFF"
              stroke="#090D16"
              strokeWidth={1.4}
              strokeLinejoin="round"
            />
          </g>
        </svg>
      )}
    </div>
  )
}
