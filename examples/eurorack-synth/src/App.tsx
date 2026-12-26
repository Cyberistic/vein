import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { EurorackAudioEngine, type DspRuntimeStatus } from './audio/synthEngine'
import { BloodFluidBackdrop } from './components/BloodFluidBackdrop'
import { RotaryKnob } from './components/RotaryKnob'
import { OscilloscopeScreen, SpectrumScreen, StereoVuMeter } from './components/ScopeCanvases'
import { SequencerBar } from './components/SequencerBar'
import { SYNTH_PRESETS, getPreset } from './synth/presets'
import {
  CABLE_COLORS,
  INITIAL_MODULES,
  KEYBOARD_KEYS,
  LFO_LABELS,
  WAVE_LABELS,
  deriveRoutes,
  type JackSignalKind,
  type ModuleId,
  type ModuleLayout,
  type PatchCable,
  type PresetId,
  type SequencerStep,
  type SynthParams,
  type SynthTelemetry,
} from './synth/types'
import {
  cableCrossesSegment,
  cableToSmoothSvgPath,
  computeLoomTargets,
  createVerletCable,
  stepVerletCable,
  type VerletCableState,
} from './synth/verletCables'

interface DraftPatch {
  readonly fromModule: ModuleId
  readonly fromJack: string
  readonly fromDir: 'in' | 'out'
  readonly kind: JackSignalKind
  readonly startX: number
  readonly startY: number
  readonly curX: number
  readonly curY: number
}

interface CinchLine {
  readonly x0: number
  readonly y0: number
  readonly x1: number
  readonly y1: number
}

const RACK_BASE_W = 1324
const RACK_BASE_H = 616

function jackKey(modId: ModuleId, jackId: string): string {
  return `${modId}:${jackId}`
}

function busRmsFor(modId: ModuleId, tel: SynthTelemetry): number {
  const r = tel.rms
  if (modId === 'vco1') return r.vco1
  if (modId === 'vco2') return r.vco2
  if (modId === 'lfo') return r.lfo
  if (modId === 'adsr') return r.adsr
  if (modId === 'vcf') return r.vcf
  if (modId === 'drive') return r.drive
  if (modId === 'delay') return r.delay
  return (r.masterL + r.masterR) * 0.5
}

export default function App() {
  const initialPreset = SYNTH_PRESETS[0]!
  const isCinematic = useMemo(
    () => new URLSearchParams(window.location.search).get('cinematic') === '1',
    [],
  )

  const [presetId, setPresetId] = useState<PresetId>(initialPreset.id)
  const [modules, setModules] = useState<readonly ModuleLayout[]>(() => INITIAL_MODULES.map((m) => ({ ...m })))
  const [params, setParams] = useState<SynthParams>(() => ({ ...initialPreset.params }))
  const [cables, setCables] = useState<readonly PatchCable[]>(() => initialPreset.cables.map((c) => ({ ...c })))
  const [steps, setSteps] = useState<readonly SequencerStep[]>(() => initialPreset.steps.map((s) => ({ ...s })))
  const [bpm, setBpm] = useState<number>(initialPreset.bpm)
  const [seqPlaying, setSeqPlaying] = useState<boolean>(true)
  const [activeStep, setActiveStep] = useState<number>(0)
  const [activeMidi, setActiveMidi] = useState<number | null>(null)
  const [audioLive, setAudioLive] = useState<boolean>(false)
  const [bloodBackdrop, setBloodBackdrop] = useState<boolean>(true)
  const [loomed, setLoomed] = useState<boolean>(false)
  const [rackScale, setRackScale] = useState<number>(1)
  const [hoveredCableId, setHoveredCableId] = useState<string | null>(null)
  const [draftPatch, setDraftPatch] = useState<DraftPatch | null>(null)
  const [cinchLine, setCinchLine] = useState<CinchLine | null>(null)
  const [dspStatus, setDspStatus] = useState<DspRuntimeStatus>({ kind: 'loading' })

  const routes = useMemo(() => deriveRoutes(cables), [cables])
  const activePreset = useMemo(() => getPreset(presetId), [presetId])

  const engineRef = useRef<EurorackAudioEngine | null>(null)
  if (!engineRef.current) {
    engineRef.current = new EurorackAudioEngine(
      initialPreset.params,
      deriveRoutes(initialPreset.cables),
      (nextStatus) => setDspStatus(nextStatus),
    )
  }
  const telemetryRef = useRef<SynthTelemetry>(engineRef.current.telemetry)
  const pulseStampRef = useRef<number>(performance.now())

  const stageRef = useRef<HTMLDivElement | null>(null)
  const rackRef = useRef<HTMLDivElement | null>(null)
  const jackElMap = useRef<Map<string, HTMLButtonElement>>(new Map())
  const cablePhysicsRef = useRef<Map<string, VerletCableState>>(new Map())
  const cableShadowMap = useRef<Map<string, SVGPathElement>>(new Map())
  const cablePathMap = useRef<Map<string, SVGPathElement>>(new Map())
  const cableWeaveDarkMap = useRef<Map<string, SVGPathElement>>(new Map())
  const cableWeaveMap = useRef<Map<string, SVGPathElement>>(new Map())
  const cableSpecMap = useRef<Map<string, SVGPathElement>>(new Map())
  const cableGlowMap = useRef<Map<string, SVGPathElement>>(new Map())
  const cableHitMap = useRef<Map<string, SVGPathElement>>(new Map())
  const cablePlugAMap = useRef<Map<string, SVGCircleElement>>(new Map())
  const cablePlugBMap = useRef<Map<string, SVGCircleElement>>(new Map())
  const loomCollarRef = useRef<SVGGElement | null>(null)

  const cablesRef = useRef(cables)
  cablesRef.current = cables
  const rackScaleRef = useRef(rackScale)
  rackScaleRef.current = rackScale
  const stepsRef = useRef(steps)
  stepsRef.current = steps
  const bpmRef = useRef(bpm)
  bpmRef.current = bpm
  const seqPlayingRef = useRef(seqPlaying)
  seqPlayingRef.current = seqPlaying

  const modDragRef = useRef<{
    id: ModuleId
    startX: number
    startY: number
    origX: number
    origY: number
  } | null>(null)
  const jackDragStartRef = useRef<{ x: number; y: number } | null>(null)
  const cinchStartRef = useRef<{ x: number; y: number } | null>(null)

  // Responsive rack scaling so all 10 Eurorack modules fit cleanly at 1440x900
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const update = (): void => {
      const padW = isCinematic ? 128 : 20
      const padH = isCinematic ? 116 : 16
      const cw = Math.max(320, el.clientWidth - padW)
      const ch = Math.max(240, el.clientHeight - padH)
      const maxScale = isCinematic ? 0.96 : 1.06
      setRackScale(Math.min(maxScale, Math.min(cw / RACK_BASE_W, ch / RACK_BASE_H)))
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [isCinematic])

  // Sync params & patch routes into 48 kHz AudioWorklet + deterministic preview DSP
  useEffect(() => {
    engineRef.current?.setParams(params)
  }, [params])

  useEffect(() => {
    engineRef.current?.setRoutes(routes)
  }, [routes])

  useEffect(() => {
    return () => {
      engineRef.current?.dispose()
    }
  }, [])

  // Measure jack positions in rack-local coordinates
  const getJackPos = useCallback((modId: ModuleId, jackId: string): { x: number; y: number } | null => {
    const rack = rackRef.current
    const btn = jackElMap.current.get(jackKey(modId, jackId))
    if (!rack || !btn) return null
    const rr = rack.getBoundingClientRect()
    const jr = btn.getBoundingClientRect()
    const sc = rackScaleRef.current
    return {
      x: (jr.left + jr.width * 0.5 - rr.left) / sc,
      y: (jr.top + jr.height * 0.5 - rr.top) / sc,
    }
  }, [])

  const clientToRack = useCallback((cx: number, cy: number): { x: number; y: number } => {
    const rack = rackRef.current
    if (!rack) return { x: 0, y: 0 }
    const rr = rack.getBoundingClientRect()
    const sc = rackScaleRef.current
    return {
      x: (cx - rr.left) / sc,
      y: (cy - rr.top) / sc,
    }
  }, [])

  // Main 60-120 FPS animation loop: preview DSP + 16-step sequencer clock + Verlet cables!
  useEffect(() => {
    let rafId = 0
    let lastNow = performance.now()
    let stepAccum = 0
    let curStepIdx = -1
    let gateReleaseAt = 0

    // Trigger initial step immediately so Blood WASM scopes are alive on frame 1!
    const initStep = stepsRef.current[0]
    if (initStep && initStep.active) {
      engineRef.current?.noteOnMidi(initStep.midi, initStep.accent)
      pulseStampRef.current = lastNow
    }

    const tick = (now: number): void => {
      rafId = requestAnimationFrame(tick)
      const dt = Math.min(0.033, Math.max(0.001, (now - lastNow) / 1000))
      lastNow = now

      // 1. Sequencer 16th-note clock
      if (seqPlayingRef.current) {
        const stepDurSec = 60 / Math.max(40, bpmRef.current) / 4
        stepAccum += dt
        if (stepAccum >= stepDurSec) {
          stepAccum -= stepDurSec
          curStepIdx = (curStepIdx + 1) & 15
          setActiveStep(curStepIdx)
          const st = stepsRef.current[curStepIdx]
          if (st && st.active) {
            engineRef.current?.noteOnMidi(st.midi, st.accent)
            setActiveMidi(st.midi)
            pulseStampRef.current = now
            gateReleaseAt = now + stepDurSec * 1000 * (st.accent ? 0.85 : 0.62)
          } else {
            engineRef.current?.noteOff()
            setActiveMidi(null)
          }
        }
        if (gateReleaseAt > 0 && now >= gateReleaseAt) {
          gateReleaseAt = 0
          engineRef.current?.noteOff()
        }
      }

      // 2. Advance live audio/preview telemetry frame
      const eng = engineRef.current
      if (eng) {
        telemetryRef.current = eng.stepVisualFrame()
      }
      const tel = telemetryRef.current

      // 3. Step physical Verlet patch cables & update SVG DOM directly (zero React churn!)
      const activeCables = cablesRef.current
      const physMap = cablePhysicsRef.current
      const activeIds = new Set<string>()
      let anyTidy = false
      let collarSumX = 0
      let collarSumY = 0
      let collarCount = 0

      for (let idx = 0; idx < activeCables.length; idx += 1) {
        const c = activeCables[idx]!
        activeIds.add(c.id)
        const p0 = getJackPos(c.fromModule, c.fromJack)
        const p1 = getJackPos(c.toModule, c.toJack)
        if (!p0 || !p1) continue

        let st = physMap.get(c.id)
        const cinematicLoomIds = new Set(['c1', 'c3', 'c4', 'c5', 'c6'])
        const cinematicLaneOffset =
          c.id === 'c1' ? -6 : c.id === 'c3' ? -2 : c.id === 'c4' ? 2 : c.id === 'c5' ? 5 : 8
        if (!st) {
          const lane = ((idx % 7) - 3) * 6
          st = createVerletCable(c.id, p0.x, p0.y, p1.x, p1.y, lane)
          // In cinematic macro mode, cleanly route cross-rack audio + CV bus cables through the mid-rail brass loom
          if (isCinematic && cinematicLoomIds.has(c.id)) {
            computeLoomTargets(st, p0.x, p0.y, p1.x, p1.y, 314 + cinematicLaneOffset)
            st.targetTidy = 1
            st.tidyBlend = 1
          }
          physMap.set(c.id, st)
        }
        if (st.targetTidy > 0.5) {
          computeLoomTargets(
            st,
            p0.x,
            p0.y,
            p1.x,
            p1.y,
            isCinematic && !loomed ? 314 + cinematicLaneOffset : undefined,
          )
          anyTidy = true
          const mid = Math.floor(st.count * 0.5)
          collarSumX += st.xs[mid] ?? 660
          collarSumY += st.ys[mid] ?? 314
          collarCount += 1
        }
        const rms = busRmsFor(c.fromModule, tel)
        stepVerletCable(st, p0.x, p0.y, p1.x, p1.y, dt, rms)

        const d = cableToSmoothSvgPath(st)
        const shadowEl = cableShadowMap.current.get(c.id)
        const pathEl = cablePathMap.current.get(c.id)
        const weaveDarkEl = cableWeaveDarkMap.current.get(c.id)
        const weaveEl = cableWeaveMap.current.get(c.id)
        const specEl = cableSpecMap.current.get(c.id)
        const glowEl = cableGlowMap.current.get(c.id)
        const hitEl = cableHitMap.current.get(c.id)
        const plugA = cablePlugAMap.current.get(c.id)
        const plugB = cablePlugBMap.current.get(c.id)

        if (shadowEl) {
          shadowEl.setAttribute('d', d)
        }
        if (pathEl) {
          pathEl.setAttribute('d', d)
          pathEl.style.strokeWidth = `${(5.0 + rms * 0.7).toFixed(2)}px`
        }
        if (weaveDarkEl) {
          weaveDarkEl.setAttribute('d', d)
        }
        if (weaveEl) {
          weaveEl.setAttribute('d', d)
        }
        if (specEl) {
          specEl.setAttribute('d', d)
        }
        if (glowEl) {
          glowEl.setAttribute('d', d)
          glowEl.style.opacity = `${(0.15 + rms * 0.34).toFixed(2)}`
          glowEl.style.strokeWidth = `${(6.2 + rms * 2.8).toFixed(2)}px`
        }
        if (hitEl) {
          hitEl.setAttribute('d', d)
        }
        if (plugA) {
          plugA.setAttribute('cx', p0.x.toFixed(1))
          plugA.setAttribute('cy', p0.y.toFixed(1))
        }
        if (plugB) {
          plugB.setAttribute('cx', p1.x.toFixed(1))
          plugB.setAttribute('cy', p1.y.toFixed(1))
        }
      }

      // Position sculpted machined-brass Tidy Loom collar cleanly on the mid-rail bundle
      const collar = loomCollarRef.current
      if (collar) {
        if (anyTidy && collarCount > 0) {
          const cx = isCinematic && !loomed ? 726 : collarSumX / collarCount
          const cy = isCinematic && !loomed ? 315 : collarSumY / collarCount
          collar.setAttribute('transform', `translate(${cx.toFixed(1)}, ${cy.toFixed(1)})`)
          collar.style.opacity = '1'
        } else {
          collar.style.opacity = '0'
        }
      }

      // Subtle macro studio camera drift in ?cinematic=1 frameless mode
      if (isCinematic && rackRef.current) {
        const t = now * 0.00045
        const rx = 5.2 + Math.sin(t * 0.9) * 1.2
        const ry = -2.8 + Math.cos(t * 0.7) * 1.4
        const sc = rackScaleRef.current * (0.985 + Math.sin(t * 0.55) * 0.01)
        rackRef.current.style.transform = `perspective(1900px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) translateY(-12px) scale(${sc.toFixed(4)})`
      }

      // Prune removed cables from physics map
      for (const id of physMap.keys()) {
        if (!activeIds.has(id)) physMap.delete(id)
      }
    }

    rafId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafId)
  }, [getJackPos, isCinematic, loomed])

  // Tidy Loom / Loosen cables
  const toggleTidyLoom = useCallback(() => {
    setLoomed((prev) => {
      const next = !prev
      for (const c of cablesRef.current) {
        const st = cablePhysicsRef.current.get(c.id)
        const p0 = getJackPos(c.fromModule, c.fromJack)
        const p1 = getJackPos(c.toModule, c.toJack)
        if (st && p0 && p1) {
          if (next) computeLoomTargets(st, p0.x, p0.y, p1.x, p1.y)
          st.targetTidy = next ? 1 : 0
        }
      }
      return next
    })
  }, [getJackPos])

  // Keyboard play (`A W S E D F T G Y H U J K`) + `W` tidy loom + `Space` seq toggle
  useEffect(() => {
    const keyMap = new Map(KEYBOARD_KEYS.map((k) => [k.key, k.midi]))
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.repeat) return
      if (e.target instanceof HTMLInputElement) return
      const lower = e.key.toLowerCase()
      if (lower === 'w' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        // 'w' is C#2 on piano; Shift+W tidies loom cleanly
      }
      if (e.key === 'W' && e.shiftKey) {
        toggleTidyLoom()
        return
      }
      if (e.key === ' ') {
        e.preventDefault()
        setSeqPlaying((p) => !p)
        return
      }
      const midi = keyMap.get(lower)
      if (midi !== undefined) {
        engineRef.current?.noteOnMidi(midi, true)
        setActiveMidi(midi)
        pulseStampRef.current = performance.now()
      }
    }
    const onKeyUp = (e: KeyboardEvent): void => {
      const midi = keyMap.get(e.key.toLowerCase())
      if (midi !== undefined) {
        engineRef.current?.noteOff()
        setActiveMidi((cur) => (cur === midi ? null : cur))
      }
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [toggleTidyLoom])

  const loadPreset = (id: PresetId): void => {
    const p = getPreset(id)
    const nextParams = { ...p.params }
    const nextCables = p.cables.map((c) => ({ ...c }))
    setPresetId(id)
    setParams(nextParams)
    setBpm(p.bpm)
    setSteps(p.steps.map((s) => ({ ...s })))
    setCables(nextCables)
    setLoomed(false)
    cablePhysicsRef.current.clear()
    engineRef.current?.loadPreset(id, nextParams, deriveRoutes(nextCables))
    pulseStampRef.current = performance.now()
  }

  const updateParam = <K extends keyof SynthParams>(key: K, val: SynthParams[K]): void => {
    setParams((prev) => ({ ...prev, [key]: val }))
  }

  const handleToggleAudio = async (): Promise<void> => {
    const eng = engineRef.current
    if (!eng) return
    const live = await eng.toggleAudio()
    setAudioLive(live)
  }

  // Stage pointer events: Shift+drag Rope-Cinch lasso, module dragging, and jack-to-jack patching
  const onStagePointerDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (e.shiftKey && e.button === 0) {
      const pt = clientToRack(e.clientX, e.clientY)
      cinchStartRef.current = pt
      setCinchLine({ x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y })
      e.currentTarget.setPointerCapture(e.pointerId)
    }
  }

  const onStagePointerMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (cinchStartRef.current) {
      const pt = clientToRack(e.clientX, e.clientY)
      setCinchLine({ x0: cinchStartRef.current.x, y0: cinchStartRef.current.y, x1: pt.x, y1: pt.y })
      return
    }
    if (modDragRef.current) {
      const d = modDragRef.current
      const sc = rackScaleRef.current
      const nx = Math.max(8, Math.min(RACK_BASE_W - 140, Math.round(d.origX + (e.clientX - d.startX) / sc)))
      const ny = Math.max(8, Math.min(RACK_BASE_H - 120, Math.round(d.origY + (e.clientY - d.startY) / sc)))
      setModules((prev) => prev.map((m) => (m.id === d.id ? { ...m, x: nx, y: ny } : m)))
      return
    }
    if (draftPatch) {
      const pt = clientToRack(e.clientX, e.clientY)
      setDraftPatch((prev) => (prev ? { ...prev, curX: pt.x, curY: pt.y } : null))
    }
  }

  const onStagePointerUp = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    if (cinchStartRef.current && cinchLine) {
      const midY = (cinchLine.y0 + cinchLine.y1) * 0.5
      let hitCount = 0
      for (const c of cablesRef.current) {
        const st = cablePhysicsRef.current.get(c.id)
        if (!st) continue
        if (cableCrossesSegment(st, cinchLine.x0, cinchLine.y0, cinchLine.x1, cinchLine.y1)) {
          const p0 = getJackPos(c.fromModule, c.fromJack)
          const p1 = getJackPos(c.toModule, c.toJack)
          if (p0 && p1) {
            computeLoomTargets(st, p0.x, p0.y, p1.x, p1.y, midY + (hitCount - 1) * 8)
            st.targetTidy = 1
            hitCount += 1
          }
        }
      }
      if (hitCount > 0) setLoomed(true)
      cinchStartRef.current = null
      setCinchLine(null)
      return
    }

    modDragRef.current = null

    if (draftPatch) {
      const under = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null
      const jackEl = under?.closest<HTMLElement>('[data-jack-mod]')
      if (jackEl) {
        const toMod = jackEl.dataset['jackMod'] as ModuleId | undefined
        const toJack = jackEl.dataset['jackId']
        const toDir = jackEl.dataset['jackDir'] as 'in' | 'out' | undefined
        if (toMod && toJack && toDir && toMod !== draftPatch.fromModule && toDir !== draftPatch.fromDir) {
          const fromModule = draftPatch.fromDir === 'out' ? draftPatch.fromModule : toMod
          const fromJack = draftPatch.fromDir === 'out' ? draftPatch.fromJack : toJack
          const targetModule = draftPatch.fromDir === 'out' ? toMod : draftPatch.fromModule
          const targetJack = draftPatch.fromDir === 'out' ? toJack : draftPatch.fromJack
          const kind = draftPatch.kind
          setCables((prev) => {
            const withoutDup = prev.filter((c) => !(c.toModule === targetModule && c.toJack === targetJack))
            return [
              ...withoutDup,
              {
                id: `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
                fromModule,
                fromJack,
                toModule: targetModule,
                toJack: targetJack,
                kind,
                color: CABLE_COLORS[kind],
              },
            ]
          })
        }
      }
      setDraftPatch(null)
    }
  }

  const startModuleDrag = (e: ReactPointerEvent<HTMLElement>, mod: ModuleLayout): void => {
    if (e.button !== 0 || e.shiftKey) return
    e.stopPropagation()
    modDragRef.current = {
      id: mod.id,
      startX: e.clientX,
      startY: e.clientY,
      origX: mod.x,
      origY: mod.y,
    }
    stageRef.current?.setPointerCapture(e.pointerId)
  }

  const startJackDrag = (
    e: ReactPointerEvent<HTMLButtonElement>,
    modId: ModuleId,
    jackId: string,
    dir: 'in' | 'out',
    kind: JackSignalKind,
  ): void => {
    e.stopPropagation()
    jackDragStartRef.current = { x: e.clientX, y: e.clientY }
    const pos = getJackPos(modId, jackId) ?? clientToRack(e.clientX, e.clientY)
    setDraftPatch({
      fromModule: modId,
      fromJack: jackId,
      fromDir: dir,
      kind,
      startX: pos.x,
      startY: pos.y,
      curX: pos.x,
      curY: pos.y,
    })
    stageRef.current?.setPointerCapture(e.pointerId)
  }

  const clickJack = (e: ReactMouseEvent<HTMLButtonElement>, modId: ModuleId, jackId: string, dir: 'in' | 'out'): void => {
    e.stopPropagation()
    const st = jackDragStartRef.current
    if (st && Math.hypot(e.clientX - st.x, e.clientY - st.y) > 4) return
    if (dir === 'in') {
      setCables((prev) => prev.filter((c) => !(c.toModule === modId && c.toJack === jackId)))
    }
  }

  const unplugCable = (id: string): void => {
    setCables((prev) => prev.filter((c) => c.id !== id))
  }

  const connectedJacks = useMemo(() => {
    const s = new Set<string>()
    for (const c of cables) {
      s.add(jackKey(c.fromModule, c.fromJack))
      s.add(jackKey(c.toModule, c.toJack))
    }
    return s
  }, [cables])

  const renderModuleBody = (mod: ModuleLayout) => {
    switch (mod.id) {
      case 'vco1':
        return (
          <>
            <div className="wave-strip">
              {WAVE_LABELS.map((w, idx) => (
                <button
                  key={w}
                  type="button"
                  className={`mini-chip ${params.vco1Wave === idx ? 'is-on' : ''}`}
                  onClick={() => updateParam('vco1Wave', idx)}
                >
                  {w}
                </button>
              ))}
            </div>
            <div className="knob-grid cols-2">
              <RotaryKnob
                label="COARSE"
                value={params.vco1Coarse}
                min={-12}
                max={12}
                defaultValue={0}
                accent="#58c4dd"
                format={(v) => `${v >= 0 ? '+' : ''}${Math.round(v)}st`}
                onChange={(v) => updateParam('vco1Coarse', Math.round(v))}
              />
              <RotaryKnob
                label="SUB -1"
                value={params.vco1Sub}
                min={0}
                max={1}
                defaultValue={0.6}
                accent="#f0ac5f"
                format={(v) => `${Math.round(v * 100)}%`}
                onChange={(v) => updateParam('vco1Sub', v)}
              />
            </div>
          </>
        )
      case 'vco2':
        return (
          <>
            <div className="wave-strip">
              {WAVE_LABELS.map((w, idx) => (
                <button
                  key={w}
                  type="button"
                  className={`mini-chip ${params.vco2Wave === idx ? 'is-on' : ''}`}
                  onClick={() => updateParam('vco2Wave', idx)}
                >
                  {w}
                </button>
              ))}
            </div>
            <div className="knob-grid cols-3">
              <RotaryKnob
                label="SEMI"
                value={params.vco2Semi}
                min={-12}
                max={12}
                defaultValue={7}
                accent="#58c4dd"
                format={(v) => `${v >= 0 ? '+' : ''}${Math.round(v)}`}
                onChange={(v) => updateParam('vco2Semi', Math.round(v))}
              />
              <RotaryKnob
                label="DETUNE"
                value={params.vco2Detune}
                min={-40}
                max={40}
                defaultValue={10}
                accent="#58c4dd"
                format={(v) => `${Math.round(v)}c`}
                onChange={(v) => updateParam('vco2Detune', v)}
              />
              <RotaryKnob
                label="MIX"
                value={params.vco2Mix}
                min={0}
                max={1}
                defaultValue={0.5}
                accent="#f0ac5f"
                format={(v) => `${Math.round(v * 100)}%`}
                onChange={(v) => updateParam('vco2Mix', v)}
              />
            </div>
          </>
        )
      case 'lfo':
        return (
          <>
            <div className="wave-strip">
              {LFO_LABELS.map((w, idx) => (
                <button
                  key={w}
                  type="button"
                  className={`mini-chip ${params.lfoShape === idx ? 'is-on' : ''}`}
                  onClick={() => updateParam('lfoShape', idx)}
                >
                  {w}
                </button>
              ))}
            </div>
            <div className="knob-grid cols-2">
              <RotaryKnob
                label="RATE"
                value={params.lfoRate}
                min={0.1}
                max={14}
                defaultValue={2.0}
                accent="#f0ac5f"
                format={(v) => `${v.toFixed(1)}Hz`}
                onChange={(v) => updateParam('lfoRate', v)}
              />
              <RotaryKnob
                label="DEPTH"
                value={params.lfoDepth}
                min={0}
                max={1}
                defaultValue={0.4}
                accent="#f0ac5f"
                format={(v) => `${Math.round(v * 100)}%`}
                onChange={(v) => updateParam('lfoDepth', v)}
              />
            </div>
          </>
        )
      case 'adsr':
        return (
          <div className="knob-grid cols-2 tight">
            <RotaryKnob
              label="ATTACK"
              value={params.attack}
              min={0.004}
              max={1.0}
              defaultValue={0.01}
              accent="#f0ac5f"
              format={(v) => `${Math.round(v * 1000)}ms`}
              onChange={(v) => updateParam('attack', v)}
            />
            <RotaryKnob
              label="DECAY"
              value={params.decay}
              min={0.03}
              max={1.2}
              defaultValue={0.22}
              accent="#f0ac5f"
              format={(v) => `${Math.round(v * 1000)}ms`}
              onChange={(v) => updateParam('decay', v)}
            />
            <RotaryKnob
              label="SUSTAIN"
              value={params.sustain}
              min={0}
              max={1}
              defaultValue={0.25}
              accent="#f0ac5f"
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => updateParam('sustain', v)}
            />
            <RotaryKnob
              label="RELEASE"
              value={params.release}
              min={0.04}
              max={1.5}
              defaultValue={0.2}
              accent="#f0ac5f"
              format={(v) => `${Math.round(v * 1000)}ms`}
              onChange={(v) => updateParam('release', v)}
            />
          </div>
        )
      case 'vcf':
        return (
          <div className="knob-grid cols-3">
            <RotaryKnob
              label="CUTOFF"
              value={params.cutoff}
              min={80}
              max={10000}
              defaultValue={920}
              accent="#e6324b"
              format={(v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)}Hz`)}
              onChange={(v) => updateParam('cutoff', v)}
            />
            <RotaryKnob
              label="RESO"
              value={params.resonance}
              min={0}
              max={0.94}
              defaultValue={0.7}
              accent="#e6324b"
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => updateParam('resonance', v)}
            />
            <RotaryKnob
              label="ENV AMT"
              value={params.envAmt}
              min={0}
              max={1}
              defaultValue={0.75}
              accent="#f0ac5f"
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => updateParam('envAmt', v)}
            />
          </div>
        )
      case 'drive':
        return (
          <div className="knob-grid cols-3">
            <RotaryKnob
              label="DRIVE"
              value={params.drive}
              min={0}
              max={1}
              defaultValue={0.5}
              accent="#e6324b"
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => updateParam('drive', v)}
            />
            <RotaryKnob
              label="TONE"
              value={params.driveTone}
              min={0}
              max={1}
              defaultValue={0.7}
              accent="#f0ac5f"
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => updateParam('driveTone', v)}
            />
            <RotaryKnob
              label="MIX"
              value={params.driveMix}
              min={0}
              max={1}
              defaultValue={0.6}
              accent="#e6324b"
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => updateParam('driveMix', v)}
            />
          </div>
        )
      case 'delay':
        return (
          <div className="knob-grid cols-3">
            <RotaryKnob
              label="TIME"
              value={params.delayTime}
              min={0.06}
              max={0.72}
              defaultValue={0.25}
              accent="#58c4dd"
              format={(v) => `${Math.round(v * 1000)}ms`}
              onChange={(v) => updateParam('delayTime', v)}
            />
            <RotaryKnob
              label="FDBK"
              value={params.delayFeedback}
              min={0}
              max={0.82}
              defaultValue={0.42}
              accent="#58c4dd"
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => updateParam('delayFeedback', v)}
            />
            <RotaryKnob
              label="WET"
              value={params.delayWet}
              min={0}
              max={0.85}
              defaultValue={0.3}
              accent="#f0ac5f"
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => updateParam('delayWet', v)}
            />
          </div>
        )
      case 'scope':
        return (
          <div className="screen-well">
            <OscilloscopeScreen telemetryRef={telemetryRef} connected={routes.scopeConnected} />
          </div>
        )
      case 'fft':
        return (
          <div className="screen-well">
            <SpectrumScreen telemetryRef={telemetryRef} connected={routes.fftConnected} />
          </div>
        )
      case 'master':
        return (
          <div className="master-body">
            <RotaryKnob
              label="VOLUME"
              value={params.masterVol}
              min={0}
              max={1}
              defaultValue={0.8}
              accent="#f7091d"
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => updateParam('masterVol', v)}
            />
            <StereoVuMeter telemetryRef={telemetryRef} />
          </div>
        )
    }
  }

  return (
    <div className={`euro-shell ${isCinematic ? 'is-cinematic' : ''}`} data-cinematic={isCinematic ? 'true' : 'false'}>
      <BloodFluidBackdrop enabled={bloodBackdrop} telemetryRef={telemetryRef} pulseStampRef={pulseStampRef} />

      {!isCinematic && (
        <header className="euro-header">
          <div className="brand-wrap">
            <span className="brand-dot" />
            <span className="brand-title">VEIN // EURORACK</span>
            <span
              className={`brand-badge ${
                dspStatus.kind === 'blood-wasm' ? 'is-wasm' : dspStatus.kind === 'fallback' ? 'is-fallback' : ''
              }`}
              data-testid="dsp-engine-badge"
              data-dsp-engine={dspStatus.kind}
              title={
                dspStatus.kind === 'blood-wasm'
                  ? `vein-dsp.wasm (${dspStatus.rawBytes.toLocaleString()} B raw, 0 imports, ABI ${dspStatus.abiVersion})`
                  : dspStatus.kind === 'fallback'
                    ? `Fallback DSP: ${dspStatus.reason}`
                    : 'Loading /vein-dsp.wasm'
              }
            >
              {dspStatus.kind === 'blood-wasm'
                ? `BLOOD WASM · 48 kHz · ${Math.round(dspStatus.rawBytes / 1024)} KB`
                : dspStatus.kind === 'fallback'
                  ? 'FALLBACK JS · 48 kHz'
                  : 'BOOTING WASM…'}
            </span>
          </div>

          <nav className="preset-nav" aria-label="Synth Presets">
            {SYNTH_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`rack-btn ${presetId === p.id ? 'is-active' : ''}`}
                onClick={() => loadPreset(p.id)}
                data-testid={`preset-${p.id}`}
              >
                {p.label}
              </button>
            ))}
          </nav>

          <div className="header-controls">
            <button
              type="button"
              className={`rack-btn ${audioLive ? 'is-live' : 'is-arm'}`}
              onClick={() => void handleToggleAudio()}
              data-testid="audio-toggle-btn"
            >
              {audioLive ? '🔊 AUDIO LIVE' : '🔇 PLAY AUDIO'}
            </button>
            <button
              type="button"
              className={`rack-btn ${loomed ? 'is-active' : ''}`}
              onClick={toggleTidyLoom}
              title="Bundle Verlet cables into a tidy studio loom (Shift+W)"
              data-testid="tidy-loom-btn"
            >
              {loomed ? 'LOOSEN CABLES' : 'TIDY LOOM'}
            </button>
            <button
              type="button"
              className={`rack-btn ${bloodBackdrop ? 'is-active' : ''}`}
              onClick={() => setBloodBackdrop((b) => !b)}
              data-testid="backdrop-toggle-btn"
            >
              {bloodBackdrop ? 'BLOOD FLUID' : 'CLEAN RACK'}
            </button>
          </div>
        </header>
      )}

      {!isCinematic && (
        <div className="rack-subbar">
          <span className="subbar-tagline">{activePreset.tagline}</span>
          <span className="subbar-stats" data-testid="patch-stats">
            {cables.length} PATCH CABLES · DRAG JACK→JACK TO PATCH · CLICK CABLE TO UNPLUG · SHIFT+DRAG CINCH
          </span>
        </div>
      )}

      <main
        className="rack-stage"
        ref={stageRef}
        onPointerDown={onStagePointerDown}
        onPointerMove={onStagePointerMove}
        onPointerUp={onStagePointerUp}
      >
        <div
          className="rack-chassis"
          ref={rackRef}
          style={{
            width: RACK_BASE_W,
            height: RACK_BASE_H,
            transform: isCinematic
              ? `perspective(1900px) rotateX(5.2deg) rotateY(-2.8deg) translateY(-12px) scale(${(rackScale * 0.985).toFixed(4)})`
              : `scale(${rackScale})`,
          }}
        >
          <div className="rack-rail rail-top" />
          <div className="rack-rail rail-mid" />
          <div className="rack-rail rail-bot" />

          {/* Draggable Eurorack Modules (Anodized Obsidian Aluminum + Smoked Glass) */}
          {modules.map((mod) => (
            <article
              key={mod.id}
              className="eurorack-mod"
              style={{
                left: mod.x,
                top: mod.y,
                width: mod.width,
                height: mod.height,
                '--mod-accent': mod.accent,
              } as CSSProperties}
              data-testid={`module-${mod.id}`}
            >
              <span className="mod-accent-bar" aria-hidden="true" />
              <header className="mod-head" onPointerDown={(e) => startModuleDrag(e, mod)}>
                <span className="screw" aria-hidden="true" />
                <div className="mod-titles">
                  <span className="mod-name">{mod.title}</span>
                  <span className="mod-sub">{mod.subtitle}</span>
                </div>
                <span className="mod-hp">{mod.hp}HP</span>
                <span className="screw" aria-hidden="true" />
              </header>

              <div className="mod-content">{renderModuleBody(mod)}</div>

              <div className={`mod-jacks ${mod.jacks.length >= 5 ? 'is-dense' : ''}`}>
                <span className="screw screw-bot-l" aria-hidden="true" />
                {mod.jacks.map((j) => {
                  const key = jackKey(mod.id, j.id)
                  const isConnected = connectedJacks.has(key)
                  return (
                    <div key={j.id} className="jack-slot">
                      <span className="jack-lbl">{j.label}</span>
                      <button
                        type="button"
                        ref={(el) => {
                          if (el) jackElMap.current.set(key, el)
                          else jackElMap.current.delete(key)
                        }}
                        className={`jack-socket is-${j.dir} is-${j.kind} ${isConnected ? 'is-patched' : ''}`}
                        data-jack-mod={mod.id}
                        data-jack-id={j.id}
                        data-jack-dir={j.dir}
                        title={
                          j.dir === 'in' && isConnected
                            ? `${mod.title} ${j.label} (click to unplug, drag to patch)`
                            : `${mod.title} ${j.label} (${j.dir.toUpperCase()} ${j.kind.toUpperCase()})`
                        }
                        onPointerDown={(e) => startJackDrag(e, mod.id, j.id, j.dir, j.kind)}
                        onClick={(e) => clickJack(e, mod.id, j.id, j.dir)}
                      >
                        <span className="jack-hole" />
                      </button>
                    </div>
                  )
                })}
                <span className="screw screw-bot-r" aria-hidden="true" />
              </div>
            </article>
          ))}

          {/* Physical Braided Woven Verlet Patch Cables + Machined-Brass Loom Collar */}
          <svg className="cables-svg" width={RACK_BASE_W} height={RACK_BASE_H} viewBox={`0 0 ${RACK_BASE_W} ${RACK_BASE_H}`}>
            <defs>
              <filter id="cable-shadow-blur" x="-15%" y="-15%" width="130%" height="145%">
                <feGaussianBlur stdDeviation="2.6" />
              </filter>
              <filter id="cable-glow-blur" x="-15%" y="-15%" width="130%" height="145%">
                <feGaussianBlur stdDeviation="2.1" />
              </filter>
              <linearGradient id="brass-collar-grad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#62431c" />
                <stop offset="22%" stopColor="#d9a85d" />
                <stop offset="48%" stopColor="#fff0cb" />
                <stop offset="74%" stopColor="#b9833a" />
                <stop offset="100%" stopColor="#4c3313" />
              </linearGradient>
              <linearGradient id="brass-lip-grad" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#fce4ae" />
                <stop offset="50%" stopColor="#9c6f2f" />
                <stop offset="100%" stopColor="#3c260d" />
              </linearGradient>
              <radialGradient id="plug-metal-grad" cx="35%" cy="30%" r="70%">
                <stop offset="0%" stopColor="#eef2f7" />
                <stop offset="45%" stopColor="#858c99" />
                <stop offset="100%" stopColor="#262932" />
              </radialGradient>
            </defs>

            {cables.map((c) => {
              const isHov = hoveredCableId === c.id
              return (
                <g
                  key={c.id}
                  className={`cable-group ${isHov ? 'is-hover' : ''}`}
                  onMouseEnter={() => setHoveredCableId(c.id)}
                  onMouseLeave={() => setHoveredCableId(null)}
                  onClick={(e) => {
                    e.stopPropagation()
                    unplugCable(c.id)
                  }}
                  data-testid={`cable-${c.id}`}
                >
                  <path
                    ref={(el) => {
                      if (el) cableHitMap.current.set(c.id, el)
                      else cableHitMap.current.delete(c.id)
                    }}
                    className="cable-hit"
                  />
                  {/* Deep grounded cast shadow onto anodized faceplates */}
                  <path
                    ref={(el) => {
                      if (el) cableShadowMap.current.set(c.id, el)
                      else cableShadowMap.current.delete(c.id)
                    }}
                    className="cable-shadow"
                    transform="translate(5 11)"
                    filter="url(#cable-shadow-blur)"
                  />
                  {/* Restrained physical ambient glow */}
                  <path
                    ref={(el) => {
                      if (el) cableGlowMap.current.set(c.id, el)
                      else cableGlowMap.current.delete(c.id)
                    }}
                    className="cable-glow"
                    stroke={c.color}
                    filter="url(#cable-glow-blur)"
                  />
                  {/* Rich braided outer jacket */}
                  <path
                    ref={(el) => {
                      if (el) cablePathMap.current.set(c.id, el)
                      else cablePathMap.current.delete(c.id)
                    }}
                    className="cable-core"
                    stroke={isHov ? '#fff6e4' : c.color}
                  />
                  {/* Dual-pass tactile diamond paracord weave */}
                  <path
                    ref={(el) => {
                      if (el) cableWeaveDarkMap.current.set(c.id, el)
                      else cableWeaveDarkMap.current.delete(c.id)
                    }}
                    className="cable-weave-dark"
                  />
                  <path
                    ref={(el) => {
                      if (el) cableWeaveMap.current.set(c.id, el)
                      else cableWeaveMap.current.delete(c.id)
                    }}
                    className="cable-weave"
                  />
                  {/* Crisp glossy specular top ridge */}
                  <path
                    ref={(el) => {
                      if (el) cableSpecMap.current.set(c.id, el)
                      else cableSpecMap.current.delete(c.id)
                    }}
                    className="cable-spec"
                    transform="translate(-0.6 -1.0)"
                  />
                  {/* 3.5mm Machined Metallic Plug Ferrules */}
                  <circle
                    ref={(el) => {
                      if (el) cablePlugAMap.current.set(c.id, el)
                      else cablePlugAMap.current.delete(c.id)
                    }}
                    r="5.6"
                    fill="url(#plug-metal-grad)"
                    stroke={c.color}
                    strokeWidth="2.0"
                  />
                  <circle
                    ref={(el) => {
                      if (el) cablePlugBMap.current.set(c.id, el)
                      else cablePlugBMap.current.delete(c.id)
                    }}
                    r="5.6"
                    fill="url(#plug-metal-grad)"
                    stroke={c.color}
                    strokeWidth="2.0"
                  />
                </g>
              )
            })}

            {/* Sculpted Machined-Brass Tidy Loom Cable-Tie Collar */}
            <g ref={loomCollarRef} className="brass-loom-collar" style={{ opacity: 0 }}>
              <rect
                x="-9"
                y="-19"
                width="18"
                height="38"
                rx="4"
                fill="rgba(0,0,0,0.72)"
                transform="translate(4 8)"
                filter="url(#cable-shadow-blur)"
              />
              {/* Outer chamfered brass strap gripping the bundle */}
              <rect
                x="-8.5"
                y="-19"
                width="17"
                height="38"
                rx="3.5"
                fill="url(#brass-collar-grad)"
                stroke="#fff0cc"
                strokeOpacity="0.62"
                strokeWidth="0.9"
              />
              {/* Top & bottom clamping lips */}
              <rect x="-10" y="-19.5" width="20" height="5" rx="2" fill="url(#brass-lip-grad)" stroke="#2b1b08" strokeWidth="0.7" />
              <rect x="-10" y="14.5" width="20" height="5" rx="2" fill="url(#brass-lip-grad)" stroke="#2b1b08" strokeWidth="0.7" />
              {/* Precision machined grip grooves & hex clamping stud */}
              <line x1="-6" y1="-8" x2="6" y2="-8" stroke="#3a250c" strokeWidth="1.1" strokeOpacity="0.72" />
              <line x1="-6" y1="8" x2="6" y2="8" stroke="#3a250c" strokeWidth="1.1" strokeOpacity="0.72" />
              <circle cx="0" cy="0" r="3.1" fill="#17110a" stroke="#ffe5ad" strokeWidth="1.0" />
              <circle cx="0" cy="0" r="1.2" fill="#d9a659" />
            </g>

            {draftPatch && (
              <path
                d={`M ${draftPatch.startX} ${draftPatch.startY} Q ${(draftPatch.startX + draftPatch.curX) * 0.5} ${
                  Math.max(draftPatch.startY, draftPatch.curY) + 58
                }, ${draftPatch.curX} ${draftPatch.curY}`}
                className="cable-draft"
                stroke={CABLE_COLORS[draftPatch.kind]}
              />
            )}

            {cinchLine && (
              <line
                x1={cinchLine.x0}
                y1={cinchLine.y0}
                x2={cinchLine.x1}
                y2={cinchLine.y1}
                className="cinch-lasso"
              />
            )}
          </svg>
        </div>
      </main>

      {!isCinematic && (
        <SequencerBar
          steps={steps}
          activeStep={activeStep}
          seqPlaying={seqPlaying}
          bpm={bpm}
          activeMidi={activeMidi}
          onToggleSeq={() => setSeqPlaying((v) => !v)}
          onBpmChange={setBpm}
          onToggleStep={(idx) =>
            setSteps((prev) => prev.map((s, i) => (i === idx ? { ...s, active: !s.active } : s)))
          }
          onStepPitchShift={(idx, delta) =>
            setSteps((prev) =>
              prev.map((s, i) =>
                i === idx ? { ...s, active: true, midi: Math.max(24, Math.min(60, s.midi + delta)) } : s,
              ),
            )
          }
          onKeyDownNote={(midi) => {
            engineRef.current?.noteOnMidi(midi, true)
            setActiveMidi(midi)
            pulseStampRef.current = performance.now()
          }}
          onKeyUpNote={(midi) => {
            engineRef.current?.noteOff()
            setActiveMidi((cur) => (cur === midi ? null : cur))
          }}
        />
      )}
    </div>
  )
}
