import { useEffect, useMemo, useState } from 'react'
import { CommitDagStage, type GridStyle, type ThemeMode } from './components/CommitDagStage.tsx'
import {
  applyBranch,
  applyCherryPick,
  applyCommit,
  applyMerge,
  applyRebase,
  applySquash,
  createInitialRepo,
  findCherryPickCandidate,
  findMergeCandidate,
  findRebaseCandidate,
  findSquashCandidate,
  switchHeadBranch,
  type RepoState,
} from './model/vcsEngine.ts'
import { layoutCommitDag, loadDagWasm, type DagWasmHandle } from './wasm/dagWasm.ts'

function buildCinematicReel(): readonly RepoState[] {
  const s0 = createInitialRepo()
  const s1 = applyCommit(s0)
  const s2 = applyCherryPick(s1)
  const s3 = applyRebase(switchHeadBranch(s2, 'perf/simd-bvh'))
  const s4 = applyMerge(s3)
  return [s0, s1, s2, s3, s4]
}

export function App() {
  const initCfg = useMemo(() => {
    const q = new URLSearchParams(window.location.search)
    const cinematic = q.get('cinematic') === '1'
    const stepParam = q.get('step')
    const parsedStep = stepParam !== null ? Number(stepParam) : Number.NaN
    const hasFixedStep = Number.isFinite(parsedStep)
    const theme: ThemeMode = q.get('theme') === 'paper' ? 'paper' : 'blackboard'
    return { cinematic, hasFixedStep, fixedStep: hasFixedStep ? Math.max(0, Math.min(4, Math.round(parsedStep))) : 0, theme }
  }, [])

  const [theme, setTheme] = useState<ThemeMode>(initCfg.theme)
  const [gridStyle, setGridStyle] = useState<GridStyle>('dots')
  const [wasm, setWasm] = useState<DagWasmHandle | null>(null)
  const [wasmErr, setWasmErr] = useState<string | null>(null)

  const [history, setHistory] = useState<readonly RepoState[]>(() =>
    initCfg.cinematic ? buildCinematicReel() : [createInitialRepo()],
  )
  const [stepIdx, setStepIdx] = useState<number>(() => (initCfg.cinematic ? initCfg.fixedStep : 0))
  const [transitionSeq, setTransitionSeq] = useState<number>(0)
  const [selectedCommitId, setSelectedCommitId] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    let handle: DagWasmHandle | null = null
    loadDagWasm('./vein.wasm')
      .then((h) => {
        if (!active) {
          h.engine.dispose()
          return
        }
        handle = h
        setWasm(h)
      })
      .catch((err: unknown) => {
        if (!active) return
        setWasmErr(err instanceof Error ? err.message : String(err))
      })
    return () => {
      active = false
      handle?.engine.dispose()
    }
  }, [])

  // Auto-Time-Travel choreography loop in ?cinematic=1 (unless ?step=N locks a specific still)
  useEffect(() => {
    if (!initCfg.cinematic || initCfg.hasFixedStep) return
    const id = window.setInterval(() => {
      setStepIdx((prev) => (prev + 1) % history.length)
      setTransitionSeq((s) => s + 1)
    }, 2600)
    return () => window.clearInterval(id)
  }, [initCfg.cinematic, initCfg.hasFixedStep, history.length])

  const currentRepo = history[stepIdx] ?? history[0]
  if (!currentRepo) {
    throw new Error('vein: empty VCS history timeline')
  }

  const layout = useMemo(
    () => layoutCommitDag(currentRepo, wasm?.engine ?? null),
    [currentRepo, wasm],
  )

  const pushState = (next: RepoState) => {
    if (next === currentRepo) return
    const trimmed = history.slice(0, stepIdx + 1)
    setHistory([...trimmed, next])
    setStepIdx(trimmed.length)
    setTransitionSeq((s) => s + 1)
    setSelectedCommitId(null)
  }

  const scrubTo = (idx: number) => {
    const clamped = Math.max(0, Math.min(history.length - 1, idx))
    if (clamped === stepIdx) return
    setStepIdx(clamped)
    setTransitionSeq((s) => s + 1)
  }

  const handleSelectBranch = (name: string) => {
    const updated = switchHeadBranch(currentRepo, name)
    if (updated === currentRepo) return
    setHistory((prev) => prev.map((st, idx) => (idx === stepIdx ? updated : st)))
  }

  const handleReset = () => {
    setHistory([createInitialRepo()])
    setStepIdx(0)
    setTransitionSeq((s) => s + 1)
    setSelectedCommitId(null)
  }

  const canMerge = findMergeCandidate(currentRepo) !== undefined
  const canRebase = findRebaseCandidate(currentRepo) !== null
  const canCherryPick = findCherryPickCandidate(currentRepo) !== null
  const canSquash = findSquashCandidate(currentRepo) !== null

  const wasmLabel = wasmErr
    ? 'WASM error'
    : wasm
      ? `Blood WASM · ${layout.ms >= 0.05 ? `${layout.ms.toFixed(2)} ms` : '<0.05 ms'} · ${layout.crossings} cross`
      : 'Loading vein.wasm…'

  return (
    <main className={`manim-stage palette-${theme}`} data-cinematic={initCfg.cinematic ? '1' : '0'}>
      <CommitDagStage
        repo={currentRepo}
        layout={layout}
        transitionSeq={transitionSeq}
        theme={theme}
        gridStyle={gridStyle}
        cinematic={initCfg.cinematic}
        selectedCommitId={selectedCommitId}
        onSelectCommit={setSelectedCommitId}
        onSelectBranch={handleSelectBranch}
      />

      {!initCfg.cinematic && (
        <>
          {/* Whisper-quiet top-left editorial serif title */}
          <header className="floating-title">
            <h1>Git &amp; Jujutsu DAG Choreography</h1>
            <p>Smoked-glass commit ancestry, luminous branch rails &amp; Blood WASM layering</p>
          </header>

          {/* Whisper-quiet top-center mathematical operation narration */}
          <div className="floating-equation" data-testid="op-equation">
            <span className="eq-text">{currentRepo.cue.equation}</span>
          </div>

          {/* Whisper-quiet top-right theme + grid + truthful Blood WASM badge */}
          <div className="floating-top-right">
            <div className="theme-pill" role="group" aria-label="Canvas grid style">
              {(['dots', 'plane', 'clean'] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  className={gridStyle === g ? 'active' : undefined}
                  onClick={() => setGridStyle(g)}
                >
                  {g === 'dots' ? 'Dots' : g === 'plane' ? 'Plane' : 'Clean'}
                </button>
              ))}
            </div>
            <div className="theme-pill" role="group" aria-label="Color theme">
              <button
                type="button"
                className={theme === 'blackboard' ? 'active' : undefined}
                onClick={() => setTheme('blackboard')}
              >
                Blackboard
              </button>
              <button
                type="button"
                className={theme === 'paper' ? 'active' : undefined}
                onClick={() => setTheme('paper')}
              >
                Paper
              </button>
            </div>
            <div
              className={`wasm-status ${wasmErr ? 'error' : wasm ? 'ready' : 'loading'}`}
              data-wasm-ready={wasm ? 'true' : 'false'}
            >
              <span className="status-dot" />
              <span>{wasmLabel}</span>
            </div>
          </div>

          {/* Whisper-quiet Time-Travel History Scrubber pill floating above main dock */}
          <div className="timeline-pill" aria-label="Time-travel history scrubber">
            <button
              type="button"
              className="step-btn"
              disabled={stepIdx === 0}
              onClick={() => scrubTo(stepIdx - 1)}
              title="Step backward in repo history"
            >
              ‹
            </button>
            <span className="step-counter">
              Step {stepIdx + 1} / {history.length}
            </span>
            <input
              type="range"
              className="step-slider"
              min={0}
              max={Math.max(0, history.length - 1)}
              value={stepIdx}
              disabled={history.length <= 1}
              onChange={(e) => scrubTo(Number(e.target.value))}
              aria-label="Scrub repository history"
            />
            <span className="step-label">{currentRepo.cue.label}</span>
            <button
              type="button"
              className="step-btn"
              disabled={stepIdx >= history.length - 1}
              onClick={() => scrubTo(stepIdx + 1)}
              title="Step forward in repo history"
            >
              ›
            </button>
          </div>

          {/* Single translucent bottom-center floating glass dock */}
          <nav className="floating-dock" aria-label="Repository actions">
            <div className="dock-group">
              <button type="button" className="dock-btn" onClick={() => pushState(applyCommit(currentRepo))}>
                Commit
              </button>
              <button type="button" className="dock-btn" onClick={() => pushState(applyBranch(currentRepo))}>
                Branch
              </button>
              <button
                type="button"
                className="dock-btn accent-gold"
                disabled={!canRebase}
                onClick={() => pushState(applyRebase(currentRepo))}
              >
                Rebase
              </button>
              <button
                type="button"
                className="dock-btn accent-green"
                disabled={!canMerge}
                onClick={() => pushState(applyMerge(currentRepo))}
              >
                Merge
              </button>
              <button
                type="button"
                className="dock-btn accent-coral"
                disabled={!canCherryPick}
                onClick={() => pushState(applyCherryPick(currentRepo))}
              >
                Cherry-Pick
              </button>
              <button
                type="button"
                className="dock-btn"
                disabled={!canSquash}
                onClick={() => pushState(applySquash(currentRepo))}
              >
                Squash
              </button>
            </div>

            <span className="dock-divider" />

            <div className="dock-group">
              {currentRepo.branches.map((b) => (
                <button
                  key={b.name}
                  type="button"
                  className={`dock-btn mono-branch ${currentRepo.headBranch === b.name ? 'active' : ''}`}
                  onClick={() => handleSelectBranch(b.name)}
                  title={`Switch HEAD to ${b.name}`}
                >
                  {b.name}
                </button>
              ))}
            </div>

            <span className="dock-divider" />

            <button type="button" className="dock-btn accent-coral" onClick={handleReset}>
              Reset
            </button>
          </nav>
        </>
      )}
    </main>
  )
}
