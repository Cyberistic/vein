import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  HEAD_METAS,
  PROMPT_PRESETS,
  runTransformer,
  smoothEase,
  type HeadId,
  type SurfaceTheme,
} from './model/transformerMath.ts'
import { TransformerStage } from './components/TransformerStage.tsx'

const EXPAND_DURATION_MS = 640

function parseInitialParams(): {
  readonly cinematic: boolean
  readonly initialHead: HeadId
  readonly initialExpanded: boolean
} {
  if (typeof window === 'undefined') {
    return { cinematic: false, initialHead: 0, initialExpanded: false }
  }
  const params = new URLSearchParams(window.location.search)
  const cinematic = params.get('cinematic') === '1'
  const rawHead = Number(params.get('head'))
  const initialHead: HeadId = rawHead === 1 ? 1 : rawHead === 2 ? 2 : 0
  const initialExpanded = params.get('expanded') === '1'
  return { cinematic, initialHead, initialExpanded }
}

export function App() {
  const initial = useMemo(() => parseInitialParams(), [])
  const [promptText, setPromptText] = useState<string>(PROMPT_PRESETS[0]!.text)
  const [activePresetId, setActivePresetId] = useState<string>(PROMPT_PRESETS[0]!.id)
  const [activeHead, setActiveHead] = useState<HeadId>(initial.initialHead)
  const [focusIdx, setFocusIdx] = useState<number>(PROMPT_PRESETS[0]!.defaultFocus)
  const [hoveredTokenIdx, setHoveredTokenIdx] = useState<number | null>(null)
  const [temperature, setTemperature] = useState<number>(0.85)
  const [causal, setCausal] = useState<boolean>(true)
  const [theme, setTheme] = useState<SurfaceTheme>('blackboard')
  const [expanded, setExpanded] = useState<boolean>(initial.initialExpanded)
  const [expandT, setExpandT] = useState<number>(initial.initialExpanded ? 1 : 0)

  const expandTRef = useRef<number>(expandT)
  expandTRef.current = expandT

  // Smooth ReplacementTransform (0 <-> 1) between full architecture & deep Q/K/V view
  useEffect(() => {
    const target = expanded ? 1 : 0
    const startVal = expandTRef.current
    if (Math.abs(target - startVal) < 0.001) {
      setExpandT(target)
      return
    }
    let rafId = 0
    const startTime = performance.now()
    const step = (now: number): void => {
      const raw = Math.min(1, (now - startTime) / EXPAND_DURATION_MS)
      const eased = smoothEase(raw)
      setExpandT(startVal + (target - startVal) * eased)
      if (raw < 1) {
        rafId = requestAnimationFrame(step)
      }
    }
    rafId = requestAnimationFrame(step)
    return () => cancelAnimationFrame(rafId)
  }, [expanded])

  const trace = useMemo(
    () => runTransformer(promptText, temperature, causal),
    [promptText, temperature, causal],
  )

  const safeFocus = Math.max(0, Math.min(trace.tokens.length - 1, focusIdx))
  useEffect(() => {
    if (focusIdx !== safeFocus) setFocusIdx(safeFocus)
  }, [focusIdx, safeFocus])

  // Auto-token-sweep & attention-head choreography in frameless ?cinematic=1 mode
  useEffect(() => {
    if (!initial.cinematic) return
    const n = trace.tokens.length
    if (n < 2) return
    const sweepSteps: readonly { readonly token: number; readonly head: HeadId }[] = [
      { token: n - 1, head: 0 },
      { token: Math.max(1, n - 2), head: 1 },
      { token: n - 1, head: 1 },
      { token: Math.max(2, n - 3), head: 2 },
      { token: n - 1, head: 2 },
      { token: Math.max(1, n - 2), head: 0 },
    ]
    let stepIdx = 0
    const timer = window.setInterval(() => {
      stepIdx = (stepIdx + 1) % sweepSteps.length
      const next = sweepSteps[stepIdx]!
      setFocusIdx(next.token)
      setActiveHead(next.head)
    }, 3200)
    return () => window.clearInterval(timer)
  }, [initial.cinematic, trace.tokens.length])

  const handleSelectPreset = useCallback((presetId: string) => {
    const found = PROMPT_PRESETS.find((p) => p.id === presetId)
    if (!found) return
    setActivePresetId(found.id)
    setPromptText(found.text)
    setFocusIdx(found.defaultFocus)
    setHoveredTokenIdx(null)
  }, [])

  const handlePromptChange = useCallback((value: string) => {
    setActivePresetId('custom')
    setPromptText(value)
    setHoveredTokenIdx(null)
  }, [])

  const headMeta = HEAD_METAS[activeHead]!
  const focusEntropy = trace.heads[activeHead].entropies[safeFocus] ?? 0

  return (
    <div
      className={`transformer-shell ${theme === 'paper' ? 'is-paper' : 'is-blackboard'} ${initial.cinematic ? 'is-cinematic' : ''}`}
      data-theme={theme}
      data-expanded={expanded ? 'true' : 'false'}
      data-head={activeHead}
      data-cinematic={initial.cinematic ? 'true' : 'false'}
    >
      <TransformerStage
        trace={trace}
        activeHead={activeHead}
        focusIdx={safeFocus}
        hoveredTokenIdx={hoveredTokenIdx}
        expandT={expandT}
        theme={theme}
        cinematic={initial.cinematic}
        onSelectToken={setFocusIdx}
        onHoverToken={setHoveredTokenIdx}
        onSelectHead={setActiveHead}
        onToggleExpand={() => setExpanded((v) => !v)}
      />

      {!initial.cinematic && (
        <>
          {/* Whisper-quiet top-left editorial title & equation */}
          <header className="editorial-header">
            <div className="editorial-title-row">
              <span className="brand-word">Vein</span>
              <span className="brand-dot">·</span>
              <span className="brand-sub">Smoked-Glass Transformer Attention</span>
            </div>
            <div className="editorial-eq">
              <span className="eq-formula">
                α<sub>ij</sub>
                <sup>({activeHead + 1})</sup> = softmax<sub>j</sub>( q<sub>i</sub>·k<sub>j</sub> / τ√d
                <sub>k</sub> + M<sub>ij</sub> )
              </span>
              <span className="mode-badge" data-testid="view-mode-badge">
                {expanded ? 'Deep Q/K/V DAG' : 'Full Architecture'}
              </span>
            </div>
          </header>

          {/* Whisper-quiet top-right telemetry capsule (zero overlap with LM Head card) */}
          <aside className="telemetry-pill" data-testid="telemetry-pill" aria-label="Attention Telemetry">
            <span className="telemetry-item">
              <span className="telemetry-k">HEAD</span>
              <span className="telemetry-v">{headMeta.name} · {headMeta.role}</span>
            </span>
            <span className="dock-sep" />
            <span className="telemetry-item">
              <span className="telemetry-k">H</span>
              <span className="telemetry-v">{focusEntropy.toFixed(2)} b</span>
            </span>
            <span className="dock-sep" />
            <span className="telemetry-item">
              <span className="telemetry-k">MASK</span>
              <span className="telemetry-v">{causal ? 'Causal' : 'Bi-Dir'}</span>
            </span>
          </aside>

          {/* Floating bottom smoked-obsidian glass dock */}
          <nav className="floating-dock" aria-label="Transformer Controls">
            <div className="dock-row dock-prompt-row">
              {PROMPT_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`preset-${preset.id}`}
                  className={`dock-btn ${activePresetId === preset.id ? 'is-active' : ''}`}
                  onClick={() => handleSelectPreset(preset.id)}
                >
                  {preset.label}
                </button>
              ))}
              <span className="dock-sep" />
              <input
                type="text"
                aria-label="Custom token prompt"
                data-testid="prompt-input"
                className="prompt-input"
                value={promptText}
                onChange={(e) => handlePromptChange(e.target.value)}
                placeholder="Type tokens..."
              />
            </div>

            <div className="dock-row">
              {HEAD_METAS.map((hm) => {
                const swatch = theme === 'paper' ? hm.paperColor : hm.darkColor
                return (
                  <button
                    key={hm.id}
                    type="button"
                    data-testid={`head-${hm.id}`}
                    className={`dock-btn ${activeHead === hm.id ? 'is-active' : ''}`}
                    onClick={() => setActiveHead(hm.id)}
                  >
                    <span className="head-swatch" style={{ background: swatch }} />
                    {hm.name} · {hm.role}
                  </button>
                )
              })}

              <span className="dock-sep" />

              <label className="tau-control">
                <span className="tau-label">τ</span>
                <input
                  type="range"
                  min={0.25}
                  max={2.5}
                  step={0.05}
                  value={temperature}
                  data-testid="tau-slider"
                  className="tau-slider"
                  onChange={(e) => setTemperature(Number(e.target.value))}
                />
                <span className="tau-value" data-testid="tau-value">
                  {temperature.toFixed(2)}
                </span>
              </label>

              <span className="dock-sep" />

              <button
                type="button"
                data-testid="mask-causal"
                className={`dock-btn ${causal ? 'is-active' : ''}`}
                onClick={() => setCausal(true)}
              >
                Causal
              </button>
              <button
                type="button"
                data-testid="mask-bidir"
                className={`dock-btn ${!causal ? 'is-active' : ''}`}
                onClick={() => setCausal(false)}
              >
                Bidirectional
              </button>

              <span className="dock-sep" />

              <button
                type="button"
                data-testid="toggle-expand"
                className={`dock-btn is-expand ${expanded ? 'is-expanded' : ''}`}
                onClick={() => setExpanded((v) => !v)}
              >
                {expanded ? 'Full Pipeline' : 'Deep Q/K/V'}
              </button>

              <span className="dock-sep" />

              <button
                type="button"
                data-testid="theme-blackboard"
                className={`dock-btn ${theme === 'blackboard' ? 'is-active' : ''}`}
                onClick={() => setTheme('blackboard')}
              >
                Obsidian
              </button>
              <button
                type="button"
                data-testid="theme-paper"
                className={`dock-btn ${theme === 'paper' ? 'is-active' : ''}`}
                onClick={() => setTheme('paper')}
              >
                Paper
              </button>
            </div>
          </nav>
        </>
      )}
    </div>
  )
}
