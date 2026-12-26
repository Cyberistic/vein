import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { RealLogicGate, RealMosfet } from './components/SiliconSymbols.tsx'
import {
  BADAPPLE_H,
  BADAPPLE_W,
  DOOM_H,
  DOOM_W,
  DoomCpuWasm,
  type DoomTelemetry,
  type FaultMode,
} from './wasm/doomCpuWasm.ts'

type ZoomDepth = 0 | 1 | 2 | 3

interface Camera {
  readonly cx: number
  readonly cy: number
  readonly spanW: number
}

const DEPTH_CAMS: Readonly<Record<ZoomDepth, Camera>> = {
  0: { cx: 640, cy: 356, spanW: 1280 }, // L0: Full Workstation (DOOM 320x200 CRT + Bad Apple CRT + VEIN-32 CPU/GPU)
  1: { cx: 526, cy: 332, spanW: 515 },  // L1: Inside VEIN-32 CPU/GPU Silicon Die
  2: { cx: 616, cy: 274, spanW: 320 },  // L2: Inside 8-Bit ALU -> Real IEEE Logic Gate Schematic (XOR/AND/OR/NAND/NOT)
  3: { cx: 660, cy: 248, spanW: 198 },  // L3: Inside NAND2 -> Real 4-Transistor Physical MOSFET Schematic (pMOS/nMOS)
}

function smooth(t: number): number {
  const c = Math.max(0, Math.min(1, t))
  return c * c * c * (c * (c * 6 - 15) + 10)
}

function interpCam(a: Camera, b: Camera, t: number): Camera {
  const s = smooth(t)
  const spanW = a.spanW * Math.pow(b.spanW / a.spanW, s)
  const panFrac = Math.abs(a.spanW - b.spanW) > 1 ? (a.spanW - spanW) / (a.spanW - b.spanW) : s
  return {
    cx: a.cx + (b.cx - a.cx) * panFrac,
    cy: a.cy + (b.cy - a.cy) * panFrac,
    spanW,
  }
}

function hex16(v: number): string {
  return '0x' + ((v >>> 0) & 0xffff).toString(16).toUpperCase().padStart(4, '0')
}

function bitLabel(code: number): { readonly text: string; readonly color: string } {
  if (code === 1) return { text: '1 · HIGH', color: '#38bdf8' }
  if (code === 0) return { text: '0 · LOW', color: '#64748b' }
  if (code === 2) return { text: 'Z · Hi-Z FLOAT', color: '#fbbf24' }
  return { text: 'X · CONTENTION', color: '#fb7185' }
}

export function App(): React.JSX.Element {
  const cinematic = useMemo(
    () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('cinematic') === '1',
    [],
  )

  const [depth, setDepth] = useState<ZoomDepth>(0)
  const [faultMode, setFaultMode] = useState<FaultMode>(0)
  const [autoPilot, setAutoPilot] = useState<boolean>(true)
  const [wasmReady, setWasmReady] = useState<boolean>(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [telem, setTelem] = useState<DoomTelemetry>({
    cycles: 0n,
    pc: 0x0100,
    aluGates: 0,
    regs: [0, 0, 0, 0, 0, 0, 0, 0],
    health: 100,
    ammo: 48,
    fireCd: 0,
    enemyHp: 100,
    faultMode: 0,
    cmosA: 0,
    cmosB: 1,
    cmosMid: 0,
    cmosY: 1,
    sawHiZ: false,
  })

  const [cam, setCam] = useState<Camera>(DEPTH_CAMS[0])
  const camRef = useRef<Camera>(DEPTH_CAMS[0])
  camRef.current = cam
  const tweenRef = useRef<{ from: Camera; to: Camera; startMs: number; durMs: number } | null>(null)
  const [pulsePhase, setPulsePhase] = useState<number>(0)

  const wasmRef = useRef<DoomCpuWasm | null>(null)
  const doomMainRef = useRef<HTMLCanvasElement | null>(null)
  const doomPipRef = useRef<HTMLCanvasElement | null>(null)
  const baMainRef = useRef<HTMLCanvasElement | null>(null)
  const baPipRef = useRef<HTMLCanvasElement | null>(null)
  const doomImgRef = useRef<ImageData | null>(null)
  const baImgRef = useRef<ImageData | null>(null)

  const faultRef = useRef<FaultMode>(faultMode)
  faultRef.current = faultMode
  const autoRef = useRef<boolean>(autoPilot)
  autoRef.current = autoPilot
  const keysRef = useRef<Set<string>>(new Set())

  const flyToDepth = useCallback((next: ZoomDepth, durMs = 780) => {
    setDepth(next)
    tweenRef.current = {
      from: { ...camRef.current },
      to: DEPTH_CAMS[next],
      startMs: performance.now(),
      durMs,
    }
  }, [])

  // Boot Pure-Blood freestanding `vein-cpu6502.wasm`
  useEffect(() => {
    let alive = true
    let owned: DoomCpuWasm | null = null
    DoomCpuWasm.load('./vein-cpu6502.wasm')
      .then((cpu) => {
        if (!alive) {
          cpu.dispose()
          return
        }
        owned = cpu
        wasmRef.current = cpu
        setWasmReady(true)
      })
      .catch((err: unknown) => {
        if (alive) setErrorMsg(err instanceof Error ? err.message : String(err))
      })
    return () => {
      alive = false
      owned?.dispose()
      wasmRef.current = null
    }
  }, [])

  // Keyboard controls: WASD + Space play DOOM live, 1-4 switch semantic zoom levels!
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      keysRef.current.add(e.code)
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        setAutoPilot(false)
      }
      if (e.key === '1') flyToDepth(0)
      else if (e.key === '2') flyToDepth(1)
      else if (e.key === '3') flyToDepth(2)
      else if (e.key === '4') flyToDepth(3)
      else if (e.key === 'Escape') flyToDepth(0)
    }
    const up = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code)
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [flyToDepth])

  // ?cinematic=1 10.8s Choreography:
  // 0.0-2.5s L0 Full Board (320x200 Textured DOOM E1M1 + Bad Apple!! Shadow-Art CRT)
  // -> 2.5-4.6s L1 Zoom inside VEIN-32 CPU/GPU Die
  // -> 4.6-6.7s L2 Zoom inside Real IEEE Logic Gates (XOR/AND/OR/NAND/NOT)
  // -> 6.7-9.5s L3 Zoom inside Real Physical CMOS MOSFETs -> 7.4s Cut M0 pMOS (glitches BOTH DOOM & Bad Apple!) -> 8.8s Restore
  // -> 9.5-10.8s Zoom back out to L0!
  useEffect(() => {
    if (!cinematic || !wasmReady) return
    let timers: number[] = []
    const schedule = () => {
      timers.forEach((t) => window.clearTimeout(t))
      timers = []
      setFaultMode(0)
      setAutoPilot(true)
      setDepth(0)
      tweenRef.current = null
      setCam(DEPTH_CAMS[0])

      timers.push(window.setTimeout(() => flyToDepth(1, 780), 2500))
      timers.push(window.setTimeout(() => flyToDepth(2, 760), 4600))
      timers.push(window.setTimeout(() => flyToDepth(3, 760), 6700))
      timers.push(window.setTimeout(() => setFaultMode(3), 7450))
      timers.push(window.setTimeout(() => setFaultMode(0), 8900))
      timers.push(window.setTimeout(() => flyToDepth(0, 820), 9450))
    }

    schedule()
    const win = window as unknown as { __VEIN_DOOM_READY?: boolean; __VEIN_DOOM_RESET?: () => void }
    win.__VEIN_DOOM_RESET = schedule
    win.__VEIN_DOOM_READY = true
    const loop = window.setInterval(schedule, 11800)
    return () => {
      timers.forEach((t) => window.clearTimeout(t))
      window.clearInterval(loop)
      delete win.__VEIN_DOOM_RESET
      win.__VEIN_DOOM_READY = false
    }
  }, [cinematic, wasmReady, flyToDepth])

  // Main 30Hz DOOM + Bad Apple Pure-Blood WASM Execution & 60fps UI Loop
  useEffect(() => {
    if (!wasmReady) return
    let rafId = 0
    let lastCpuMs = 0
    const startMs = performance.now()

    const tick = (now: number) => {
      const tw = tweenRef.current
      if (tw !== null) {
        const p = (now - tw.startMs) / tw.durMs
        if (p >= 1) {
          setCam(tw.to)
          tweenRef.current = null
        } else {
          setCam(interpCam(tw.from, tw.to, p))
        }
      }

      setPulsePhase(((now - startMs) * 0.0011) % 1)

      const cpu = wasmRef.current
      if (cpu !== null && now - lastCpuMs >= 32) {
        lastCpuMs = now
        const ks = keysRef.current
        let mask = 0
        if (ks.has('KeyW') || ks.has('ArrowUp')) mask |= 1
        if (ks.has('KeyS') || ks.has('ArrowDown')) mask |= 2
        if (ks.has('KeyA') || ks.has('ArrowLeft')) mask |= 4
        if (ks.has('KeyD') || ks.has('ArrowRight')) mask |= 8
        if (ks.has('Space')) mask |= 16
        if (autoRef.current) mask |= 32

        cpu.step(mask, faultRef.current)
        if (!doomImgRef.current) doomImgRef.current = new ImageData(DOOM_W, DOOM_H)
        if (!baImgRef.current) baImgRef.current = new ImageData(BADAPPLE_W, BADAPPLE_H)
        cpu.readVramInto(doomImgRef.current.data)
        cpu.readBadAppleInto(baImgRef.current.data)

        const blit = (el: HTMLCanvasElement | null, img: ImageData) => {
          if (!el) return
          const ctx = el.getContext('2d')
          if (!ctx) return
          ctx.imageSmoothingEnabled = false
          ctx.putImageData(img, 0, 0)
        }
        blit(doomMainRef.current, doomImgRef.current)
        blit(doomPipRef.current, doomImgRef.current)
        blit(baMainRef.current, baImgRef.current)
        blit(baPipRef.current, baImgRef.current)
        setTelem(cpu.readTelemetry())
      }

      rafId = requestAnimationFrame(tick)
    }

    rafId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafId)
  }, [wasmReady])

  const aspect = 16 / 9
  const vbW = cam.spanW
  const vbH = vbW / aspect
  const vbX = cam.cx - vbW * 0.5
  const vbY = cam.cy - vbH * 0.5

  const yInfo = bitLabel(telem.cmosY)
  const m0Cut = faultMode === 3
  const m0Conducts = !m0Cut && telem.cmosA === 0
  const m1Conducts = telem.cmosB === 0
  const m2Conducts = telem.cmosA === 1
  const m3Conducts = telem.cmosB === 1
  const isFaulted = faultMode !== 0
  const showPip = depth >= 1

  const gateBit = (i: number) => ((telem.aluGates >>> i) & 1) === 1
  const pulseOff = (shift: number) => 1 - ((pulsePhase + shift) % 1)

  return (
    <div className="doom-shell">
      <svg
        className="doom-svg"
        viewBox={`${vbX.toFixed(2)} ${vbY.toFixed(2)} ${vbW.toFixed(2)} ${vbH.toFixed(2)}`}
        preserveAspectRatio="xMidYMid slice"
      >
        <defs>
          <pattern id="doom-grid" width="32" height="32" patternUnits="userSpaceOnUse">
            <circle cx="16" cy="16" r="1.05" fill="rgba(148,163,184,0.22)" />
          </pattern>
          <linearGradient id="card-bg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#141b2d" />
            <stop offset="100%" stopColor="#0b101d" />
          </linearGradient>
          <linearGradient id="portal-bg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#101728" />
            <stop offset="100%" stopColor="#080c16" />
          </linearGradient>
          <filter id="neon-glow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="2.4" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        <rect x={-400} y={-400} width={2200} height={1600} fill="url(#doom-grid)" />

        {/* ===================== LEVEL 0: MACRO COMPUTER BUSES ===================== */}
        <g>
          {[
            { d: 'M 250 184 C 276 184, 276 184, 300 184', col: '#a78bfa', lbl: 'ROM BUS', lx: 275, ly: 173, sh: 0.0 },
            { d: 'M 300 416 C 276 416, 276 416, 250 416', col: isFaulted ? '#fbbf24' : '#e2e8f0', lbl: 'GPU B&W', lx: 275, ly: 405, sh: 0.35 },
            { d: 'M 752 248 C 782 248, 782 248, 812 248', col: isFaulted ? '#fbbf24' : '#f43f5e', lbl: 'VRAM 320×200', lx: 782, ly: 236, sh: 0.55 },
            { d: 'M 752 414 C 782 414, 782 414, 812 414', col: '#34d399', lbl: 'SYNC · 30Hz', lx: 782, ly: 402, sh: 0.8 },
          ].map((b) => (
            <g key={b.lbl}>
              <path d={b.d} fill="none" stroke={b.col} strokeWidth={3.2} strokeOpacity={0.34} />
              <path d={b.d} fill="none" stroke={b.col} strokeWidth={1.6} />
              <path
                d={b.d}
                fill="none"
                stroke="#ffffff"
                strokeWidth={2.8}
                strokeLinecap="round"
                pathLength={1}
                strokeDasharray="0.22 0.78"
                strokeDashoffset={pulseOff(b.sh)}
                filter="url(#neon-glow)"
              />
              <text x={b.lx} y={b.ly} textAnchor="middle" fill={b.col} fontFamily="var(--font-mono)" fontSize={8.0} fontWeight={600}>
                {b.lbl}
              </text>
            </g>
          ))}
        </g>

        {/* ===================== LEVEL 0: ROM CARTRIDGE BANK ===================== */}
        <g transform="translate(34, 118)">
          <rect width={216} height={140} rx={14} fill="url(#card-bg)" stroke="#a78bfa" strokeOpacity={0.62} strokeWidth={1.4} />
          <circle cx={16} cy={20} r={3.5} fill="#a78bfa" />
          <text x={28} y={24} fill="#f1f5f9" fontFamily="var(--font-serif)" fontSize={13.5} fontWeight={600}>ROM · DOOM + Bad Apple</text>
          <text x={16} y={46} fill="#c4b5fd" fontFamily="var(--font-mono)" fontSize={9.5}>PC {hex16(telem.pc)} · CYCLES {telem.cycles.toString()}</text>
          <text x={16} y={64} fill="#94a3b8" fontFamily="var(--font-mono)" fontSize={9.0}>0100  DDA_TEX  STARTAN3</text>
          <text x={16} y={80} fill="#38bdf8" fontFamily="var(--font-mono)" fontSize={9.0}>0104  ALU_ADD  R4, R5</text>
          <text x={16} y={96} fill="#fbbf24" fontFamily="var(--font-mono)" fontSize={9.0}>0108  CMOS_EVAL NAND2</text>
          <text x={16} y={112} fill="#e2e8f0" fontFamily="var(--font-mono)" fontSize={9.0}>010C  GPU_BLIT BAD_APPLE</text>
          <text x={16} y={128} fill="#64748b" fontFamily="var(--font-mono)" fontSize={8.2}>29.6 KB BR WASM · 0 JS</text>
        </g>

        {/* ===================== LEVEL 0: LIVE BAD APPLE!! GPU CRT NODE ===================== */}
        <g transform="translate(34, 286)">
          <rect
            width={216}
            height={252}
            rx={14}
            fill="url(#card-bg)"
            stroke={isFaulted ? '#fbbf24' : '#e2e8f0'}
            strokeOpacity={0.72}
            strokeWidth={1.5}
          />
          <circle cx={16} cy={20} r={3.5} fill={isFaulted ? '#fbbf24' : '#f8fafc'} />
          <text x={28} y={24} fill="#f8fafc" fontFamily="var(--font-serif)" fontSize={13.5} fontWeight={600}>Bad Apple!! · GPU</text>
          <foreignObject x={12} y={36} width={192} height={144}>
            <div className="pip-canvas-wrap" style={{ width: '100%', height: '100%' }}>
              <canvas ref={baMainRef} width={BADAPPLE_W} height={BADAPPLE_H} />
              <div className="crt-scanlines" />
            </div>
          </foreignObject>
          <text x={14} y={200} fill="#e2e8f0" fontFamily="var(--font-mono)" fontSize={9.2}>160×120 1-BIT SHADOW ART</text>
          <text x={14} y={218} fill={isFaulted ? '#fbbf24' : '#34d399'} fontFamily="var(--font-mono)" fontSize={8.8} fontWeight={600}>
            {isFaulted ? '⚠ CMOS Hi-Z TEAR' : '● LIVE VEIN-GPU SYNC'}
          </text>
          <text x={14} y={236} fill="#64748b" fontFamily="var(--font-mono)" fontSize={8.2}>PURE BLOOD RASTERIZER</text>
        </g>

        {/* ===================== LEVEL 0 -> LEVEL 1: VEIN-32 CPU / GPU PORTAL ===================== */}
        <g
          transform="translate(300, 118)"
          style={{ cursor: 'pointer' }}
          onDoubleClick={(e) => { e.stopPropagation(); flyToDepth(depth === 1 ? 0 : 1) }}
        >
          <rect
            width={452}
            height={420}
            rx={18}
            fill="url(#portal-bg)"
            stroke={isFaulted ? '#fbbf24' : depth === 1 ? '#38bdf8' : '#f43f5e'}
            strokeOpacity={0.88}
            strokeWidth={1.8}
          />
          <rect x={12} y={40} width={428} height={368} rx={12} fill="#070b14" stroke="#38bdf8" strokeOpacity={0.28} strokeDasharray="5 4" />
          <circle cx={22} cy={22} r={4} fill="#f43f5e" />
          <text x={34} y={26} fill="#f8fafc" fontFamily="var(--font-serif)" fontSize={15} fontWeight={600}>VEIN-32 CPU / GPU Die</text>
          <text x={200} y={25} fill="#94a3b8" fontFamily="var(--font-mono)" fontSize={9.2}>L1 PORTAL · SILICON</text>
          <g transform="translate(366, 10)" onClick={(e) => { e.stopPropagation(); flyToDepth(depth === 1 ? 0 : 1) }}>
            <rect width={74} height={22} rx={11} fill="rgba(56,189,248,0.14)" stroke="#38bdf8" strokeWidth={0.9} />
            <text x={37} y={14.5} textAnchor="middle" fill="#7dd3fc" fontFamily="var(--font-mono)" fontSize={9.2}>
              {depth === 1 ? 'L0 Out ↙' : 'Zoom L1 ↗'}
            </text>
          </g>

          {/* L1 Internal Silicon Buses */}
          {[
            { d: 'M 140 88 L 164 88', col: '#a78bfa', sh: 0.1 },
            { d: 'M 140 194 L 164 194', col: '#38bdf8', sh: 0.35 },
            { d: 'M 224 330 L 238 330', col: '#34d399', sh: 0.6 },
            { d: 'M 300 242 L 300 264', col: isFaulted ? '#fbbf24' : '#f43f5e', sh: 0.8 },
          ].map((w, i) => (
            <g key={i}>
              <path d={w.d} fill="none" stroke={w.col} strokeWidth={2.0} strokeOpacity={0.75} />
              <path
                d={w.d}
                fill="none"
                stroke="#ffffff"
                strokeWidth={2.2}
                pathLength={1}
                strokeDasharray="0.3 0.7"
                strokeDashoffset={pulseOff(w.sh)}
              />
            </g>
          ))}

          {/* L1 Sub-nodes */}
          <g transform="translate(20, 52)">
            <rect width={120} height={76} rx={9} fill="url(#card-bg)" stroke="#a78bfa" strokeOpacity={0.55} strokeWidth={1.1} />
            <text x={10} y={19} fill="#f1f5f9" fontFamily="var(--font-serif)" fontSize={11.5} fontWeight={600}>Program Counter</text>
            <text x={10} y={42} fill="#c4b5fd" fontFamily="var(--font-mono)" fontSize={14} fontWeight={600}>{hex16(telem.pc)}</text>
            <text x={10} y={62} fill="#94a3b8" fontFamily="var(--font-mono)" fontSize={8.5}>DOOM + BAD APPLE</text>
          </g>

          <g transform="translate(20, 158)">
            <rect width={120} height={76} rx={9} fill="url(#card-bg)" stroke="#38bdf8" strokeOpacity={0.55} strokeWidth={1.1} />
            <text x={10} y={19} fill="#f1f5f9" fontFamily="var(--font-serif)" fontSize={11.5} fontWeight={600}>Ray + GPU Unit</text>
            <text x={10} y={40} fill="#7dd3fc" fontFamily="var(--font-mono)" fontSize={9.6}>320×200 DDA TEX</text>
            <text x={10} y={56} fill="#34d399" fontFamily="var(--font-mono)" fontSize={8.6}>160×120 RLE SHADOW</text>
          </g>

          <g transform="translate(20, 264)">
            <rect width={204} height={132} rx={9} fill="url(#card-bg)" stroke="#34d399" strokeOpacity={0.52} strokeWidth={1.1} />
            <text x={10} y={19} fill="#f1f5f9" fontFamily="var(--font-serif)" fontSize={11.5} fontWeight={600}>Register File (R0–R7)</text>
            {[
              ['R0 PX', telem.regs[0] ?? 0],
              ['R1 PY', telem.regs[1] ?? 0],
              ['R2 YAW', telem.regs[2] ?? 0],
              ['R3 DIST', telem.regs[3] ?? 0],
              ['R4 WALL', telem.regs[4] ?? 0],
              ['R5 ALU', telem.regs[5] ?? 0],
            ].map(([lbl, val], ri) => (
              <g key={String(lbl)} transform={`translate(${10 + (ri % 2) * 96}, ${36 + Math.floor(ri / 2) * 30})`}>
                <rect width={88} height={22} rx={5} fill="#090e1a" stroke="#1e293b" strokeWidth={0.8} />
                <text x={6} y={14} fill="#94a3b8" fontFamily="var(--font-mono)" fontSize={7.8}>{lbl}</text>
                <text x={82} y={14} textAnchor="end" fill="#6ee7b7" fontFamily="var(--font-mono)" fontSize={8.2} fontWeight={600}>
                  {hex16(Number(val))}
                </text>
              </g>
            ))}
          </g>

          <g transform="translate(238, 264)">
            <rect width={194} height={132} rx={9} fill="url(#card-bg)" stroke="#f43f5e" strokeOpacity={0.55} strokeWidth={1.1} />
            <text x={10} y={19} fill="#f1f5f9" fontFamily="var(--font-serif)" fontSize={11.5} fontWeight={600}>Dual VRAM &amp; Bus</text>
            <text x={10} y={42} fill="#fda4af" fontFamily="var(--font-mono)" fontSize={9.0}>DOOM   320×200 RGBA</text>
            <text x={10} y={60} fill="#e2e8f0" fontFamily="var(--font-mono)" fontSize={9.0}>APPLE  160×120 1-BIT</text>
            <text x={10} y={78} fill="#7dd3fc" fontFamily="var(--font-mono)" fontSize={9.0}>CMOS Y {yInfo.text}</text>
            <text x={10} y={98} fill={isFaulted ? '#fbbf24' : '#34d399'} fontFamily="var(--font-mono)" fontSize={9.0} fontWeight={600}>
              {isFaulted ? '⚠ PHYSICAL MOSFET FAULT' : '● 2,998 GATES + CMOS OK'}
            </text>
            <text x={10} y={118} fill="#64748b" fontFamily="var(--font-mono)" fontSize={8.0}>CLICK GATE/MOSFET TO FAULT</text>
          </g>

          {/* ===================== LEVEL 1 -> LEVEL 2: REAL IEEE LOGIC GATE SCHEMATIC ===================== */}
          <g
            transform="translate(164, 52)"
            onDoubleClick={(e) => { e.stopPropagation(); flyToDepth(depth === 2 ? 1 : 2) }}
          >
            <rect
              width={268}
              height={190}
              rx={11}
              fill="#0b1120"
              stroke={isFaulted ? '#fbbf24' : depth === 2 ? '#fbbf24' : '#38bdf8'}
              strokeWidth={1.3}
            />
            <rect x={8} y={24} width={252} height={158} rx={7} fill="#060912" stroke="#38bdf8" strokeOpacity={0.28} strokeDasharray="3 2.5" />
            <text x={12} y={16.5} fill="#f8fafc" fontFamily="var(--font-serif)" fontSize={11} fontWeight={600}>
              IEEE Logic Gate ALU
            </text>
            <g transform="translate(202, 5)" onClick={(e) => { e.stopPropagation(); flyToDepth(depth === 2 ? 1 : 2) }}>
              <rect width={58} height={15} rx={7.5} fill="rgba(251,191,36,0.14)" stroke="#fbbf24" strokeWidth={0.7} />
              <text x={29} y={10.5} textAnchor="middle" fill="#fde68a" fontFamily="var(--font-mono)" fontSize={7.2}>
                {depth === 2 ? 'L1 ↙' : 'Gates L2 ↗'}
              </text>
            </g>

            {/* Real Inter-Gate Logic Wires (XOR -> OR -> NOT & AND -> CARRY OR) */}
            <path d="M 73 56 L 96 56" fill="none" stroke={gateBit(0) ? '#38bdf8' : '#334155'} strokeWidth={1.4} />
            <path d="M 73 142 L 104 142" fill="none" stroke={gateBit(8) ? '#a78bfa' : '#334155'} strokeWidth={1.4} />
            <path d="M 160 142 L 190 142" fill="none" stroke={faultMode === 2 ? '#fbbf24' : '#34d399'} strokeWidth={1.4} />
            <path d="M 176 115 L 176 126 L 194 126" fill="none" stroke={isFaulted ? '#fbbf24' : yInfo.color} strokeWidth={1.4} />

            {/* Authentic Curved IEEE Gate Symbols */}
            <RealLogicGate
              x={24}
              y={40}
              kind="XOR"
              label={`SUM 0x${(telem.aluGates & 0xff).toString(16).toUpperCase().padStart(2, '0')}`}
              outHigh={gateBit(0)}
            />
            <RealLogicGate
              x={24}
              y={126}
              kind="AND"
              label="CARRY GEN"
              outHigh={gateBit(8)}
            />
            <RealLogicGate
              x={112}
              y={126}
              kind="OR"
              label={faultMode === 2 ? 'SA0 FAULT' : 'CARRY OUT'}
              outHigh={gateBit(9)}
              faulted={faultMode === 2}
              onClick={(e) => { e.stopPropagation(); setFaultMode((f) => (f === 2 ? 0 : 2)) }}
            />
            <RealLogicGate
              x={198}
              y={126}
              kind="NOT"
              label={faultMode === 1 ? 'BIT3 SA1' : 'ALU OUT'}
              outHigh={!gateBit(1)}
              faulted={faultMode === 1}
              onClick={(e) => { e.stopPropagation(); setFaultMode((f) => (f === 1 ? 0 : 1)) }}
            />

            {/* ===================== LEVEL 2 -> LEVEL 3: REAL 4-TRANSISTOR PHYSICAL MOSFET NAND2 CELL ===================== */}
            <g
              transform="translate(98, 26)"
              onDoubleClick={(e) => { e.stopPropagation(); flyToDepth(depth === 3 ? 2 : 3) }}
            >
              <rect
                width={158}
                height={90}
                rx={6}
                fill="#070c18"
                stroke={m0Cut ? '#fbbf24' : '#f43f5e'}
                strokeWidth={m0Cut ? 1.1 : 0.85}
              />
              <text x={6} y={9.2} fill="#f8fafc" fontFamily="var(--font-mono)" fontSize={5.2} fontWeight={700}>
                NAND2 · 4 PHYSICAL MOSFETs
              </text>
              <g transform="translate(116, 2.2)" onClick={(e) => { e.stopPropagation(); flyToDepth(depth === 3 ? 2 : 3) }}>
                <rect width={36} height={9.2} rx={4.5} fill="rgba(244,63,94,0.18)" stroke="#f43f5e" strokeWidth={0.5} />
                <text x={18} y={6.6} textAnchor="middle" fill="#fda4af" fontFamily="var(--font-mono)" fontSize={4.6}>
                  {depth === 3 ? 'L2 ↙' : 'CMOS L3 ↗'}
                </text>
              </g>

              {/* Top VDD 1.8V Copper Rail */}
              <line x1={10} y1={14.5} x2={114} y2={14.5} stroke="#f43f5e" strokeWidth={1.25} />
              <text x={118} y={16.2} fill="#fda4af" fontFamily="var(--font-mono)" fontSize={4.5} fontWeight={600}>VDD 1.8V</text>

              {/* Pull-up parallel pMOS transistors M0 & M1 (Click M0 to physically laser-cut!) */}
              <RealMosfet
                x={16}
                y={15.0}
                kind="pMOS"
                name="M0 pMOS"
                gateLabel="A"
                gateVal={telem.cmosA}
                conducts={m0Conducts}
                cut={m0Cut}
                pulsePhase={pulsePhase}
                onClick={(e) => { e.stopPropagation(); setFaultMode((f) => (f === 3 ? 0 : 3)) }}
              />
              <RealMosfet
                x={68}
                y={15.0}
                kind="pMOS"
                name="M1 pMOS"
                gateLabel="B"
                gateVal={telem.cmosB}
                conducts={m1Conducts}
                pulsePhase={pulsePhase}
              />

              {/* Central Output Net Y connecting pull-up pMOS drains to pull-down nMOS stack */}
              <line x1={35.5} y1={35.0} x2={35.5} y2={38.0} stroke={yInfo.color} strokeWidth={1.1} />
              <line x1={87.5} y1={35.0} x2={87.5} y2={38.0} stroke={yInfo.color} strokeWidth={1.1} />
              <line x1={35.5} y1={38.0} x2={114} y2={38.0} stroke={yInfo.color} strokeWidth={1.45} />
              <circle cx={114} cy={38.0} r={2.3} fill={yInfo.color} />
              <text x={118} y={37.0} fill={yInfo.color} fontFamily="var(--font-mono)" fontSize={4.9} fontWeight={700}>
                OUT Y
              </text>
              <text x={118} y={43.0} fill={yInfo.color} fontFamily="var(--font-mono)" fontSize={4.0} fontWeight={600}>
                {yInfo.text}
              </text>

              {/* Pull-down series nMOS transistors M2 & M3 (zero overlap!) */}
              <line x1={61.5} y1={38.0} x2={61.5} y2={41.0} stroke={yInfo.color} strokeWidth={1.1} />
              <RealMosfet
                x={42}
                y={41.0}
                kind="nMOS"
                name="M2 nMOS"
                gateLabel="A"
                gateVal={telem.cmosA}
                conducts={m2Conducts}
                pulsePhase={pulsePhase}
              />
              <line x1={61.5} y1={61.0} x2={61.5} y2={65.0} stroke={m2Conducts && m3Conducts ? '#38bdf8' : '#475569'} strokeWidth={1.1} />
              <RealMosfet
                x={42}
                y={65.0}
                kind="nMOS"
                name="M3 nMOS"
                gateLabel="B"
                gateVal={telem.cmosB}
                conducts={m3Conducts}
                pulsePhase={pulsePhase}
              />

              {/* Bottom GND 0V Rail */}
              <line x1={10} y1={85.5} x2={114} y2={85.5} stroke="#64748b" strokeWidth={1.25} />
              <text x={118} y={86.8} fill="#94a3b8" fontFamily="var(--font-mono)" fontSize={4.5} fontWeight={600}>GND 0V</text>
            </g>
          </g>
        </g>

        {/* ===================== LEVEL 0: LIVE 320x200 REAL TEXTURED DOOM E1M1 CRT NODE ===================== */}
        <g transform="translate(812, 118)">
          <rect
            width={436}
            height={420}
            rx={18}
            fill="url(#card-bg)"
            stroke={isFaulted ? '#fbbf24' : '#f43f5e'}
            strokeOpacity={0.88}
            strokeWidth={1.8}
          />
          <circle cx={20} cy={22} r={4} fill={isFaulted ? '#fbbf24' : '#34d399'} />
          <text x={32} y={26} fill="#f8fafc" fontFamily="var(--font-serif)" fontSize={15} fontWeight={600}>
            DOOM E1M1 · 320×200 CRT
          </text>
          <text x={420} y={25} textAnchor="end" fill={isFaulted ? '#fbbf24' : '#fda4af'} fontFamily="var(--font-mono)" fontSize={9.5} fontWeight={600}>
            {isFaulted ? '⚠ SILICON GLITCH' : 'LIVE VRAM $8000'}
          </text>

          <foreignObject x={14} y={40} width={408} height={255}>
            <div className="pip-canvas-wrap" style={{ width: '100%', height: '100%' }}>
              <canvas ref={doomMainRef} width={DOOM_W} height={DOOM_H} />
              <div className="crt-scanlines" />
            </div>
          </foreignObject>

          <g transform="translate(14, 308)">
            <rect width={408} height={54} rx={10} fill="#090d17" stroke="rgba(244,63,94,0.35)" strokeWidth={1} />
            <text x={18} y={20} fill="#94a3b8" fontFamily="var(--font-mono)" fontSize={8.8}>HEALTH</text>
            <text x={18} y={41} fill="#34d399" fontFamily="var(--font-mono)" fontSize={18} fontWeight={700}>{telem.health}%</text>

            <text x={122} y={20} fill="#94a3b8" fontFamily="var(--font-mono)" fontSize={8.8}>SHELLS</text>
            <text x={122} y={41} fill="#fbbf24" fontFamily="var(--font-mono)" fontSize={18} fontWeight={700}>{telem.ammo}</text>

            <text x={228} y={20} fill="#94a3b8" fontFamily="var(--font-mono)" fontSize={8.8}>IMP TARGET</text>
            <text x={228} y={41} fill="#fb7185" fontFamily="var(--font-mono)" fontSize={18} fontWeight={700}>{telem.enemyHp}%</text>

            <text x={338} y={20} fill="#94a3b8" fontFamily="var(--font-mono)" fontSize={8.8}>RES</text>
            <text x={338} y={40} fill="#7dd3fc" fontFamily="var(--font-mono)" fontSize={13} fontWeight={700}>320×200</text>
          </g>

          <text x={18} y={384} fill="#7dd3fc" fontFamily="var(--font-mono)" fontSize={9.5}>
            CMOS Y = {yInfo.text} · STARTAN3 / COMPTALL / SLADWALL
          </text>
          <text x={18} y={402} fill="#64748b" fontFamily="var(--font-mono)" fontSize={8.8}>
            {autoPilot ? 'AUTO-PILOT ACTIVE · Press WASD + SPACE to play DOOM' : 'MANUAL CONTROL · WASD + SPACE'}
          </text>
        </g>
      </svg>

      {/* Top-Right Dual Live PiP CRTs (DOOM 320x200 + Bad Apple!!) whenever zoomed into L1/L2/L3 */}
      {showPip && (
        <aside className={`pip-stack ${isFaulted ? 'is-faulted' : ''}`}>
          <div className={`pip-crt ${isFaulted ? 'is-faulted' : ''}`}>
            <div className="pip-head">
              <span>DOOM E1M1 · 320×200</span>
              <span className="pip-status">{isFaulted ? '⚠ FAULT GLITCH' : '● LIVE'}</span>
            </div>
            <div className="pip-canvas-wrap" style={{ aspectRatio: '16 / 10' }}>
              <canvas ref={doomPipRef} width={DOOM_W} height={DOOM_H} />
              <div className="crt-scanlines" />
            </div>
            <div className="pip-foot">
              <span>PC {hex16(telem.pc)}</span>
              <span>Y: {yInfo.text}</span>
            </div>
          </div>

          <div className={`pip-crt pip-ba ${isFaulted ? 'is-faulted' : ''}`}>
            <div className="pip-head">
              <span>BAD APPLE!! · GPU</span>
              <span className="pip-status">{isFaulted ? '⚠ Hi-Z' : '● 1-BIT'}</span>
            </div>
            <div className="pip-canvas-wrap" style={{ aspectRatio: '4 / 3' }}>
              <canvas ref={baPipRef} width={BADAPPLE_W} height={BADAPPLE_H} />
              <div className="crt-scanlines" />
            </div>
          </div>
        </aside>
      )}

      {/* Interactive Header & Bottom Zoom/Fault Dock (hidden in ?cinematic=1) */}
      {!cinematic && (
        <>
          <header className="hud-top-left">
            <div className="hud-title-row">
              <h1>Vein Silicon · DOOM + Bad Apple!!</h1>
              <span className="hud-badge">vein-cpu6502.wasm · 29.6 KB br</span>
            </div>
            <div className="hud-sub">
              {errorMsg ?? 'L0 System → L1 CPU/GPU Die → L2 Real IEEE Logic Gates → L3 Physical CMOS MOSFETs · WASD + Space'}
            </div>
          </header>

          <nav className="doom-dock" aria-label="Zoom depth and fault controls">
            <button type="button" className={`dock-btn ${depth === 0 ? 'active' : ''}`} onClick={() => flyToDepth(0)}>
              L0 DOOM + Bad Apple
            </button>
            <button type="button" className={`dock-btn ${depth === 1 ? 'active' : ''}`} onClick={() => flyToDepth(1)}>
              L1 CPU/GPU Die
            </button>
            <button type="button" className={`dock-btn ${depth === 2 ? 'active' : ''}`} onClick={() => flyToDepth(2)}>
              L2 IEEE Gates
            </button>
            <button type="button" className={`dock-btn ${depth === 3 ? 'active' : ''}`} onClick={() => flyToDepth(3)}>
              L3 Physical MOSFETs
            </button>
            <span className="dock-sep" />
            <button
              type="button"
              className={`dock-btn ${faultMode === 1 ? 'fault-on' : ''}`}
              onClick={() => setFaultMode((f) => (f === 1 ? 0 : 1))}
            >
              {faultMode === 1 ? 'ALU SA1: ON' : 'Fault ALU'}
            </button>
            <button
              type="button"
              className={`dock-btn ${faultMode === 3 ? 'danger-on' : ''}`}
              onClick={() => setFaultMode((f) => (f === 3 ? 0 : 3))}
            >
              {faultMode === 3 ? 'M0 pMOS: CUT (Hi-Z)' : 'Cut M0 pMOS'}
            </button>
            <span className="dock-sep" />
            <button
              type="button"
              className={`dock-btn ${autoPilot ? 'active' : ''}`}
              onClick={() => setAutoPilot((a) => !a)}
            >
              {autoPilot ? 'Auto-Pilot: ON' : 'Manual WASD'}
            </button>
          </nav>
        </>
      )}
    </div>
  )
}
