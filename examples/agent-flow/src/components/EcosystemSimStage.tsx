// Mode II: Leica-meets-3Blue1Brown Smoked-Glass Ecosystem Simulation Zone.
// Frosted golden Simulation Zone feedback-loop node graph with beveled acrylic nodes,
// metallic pin sockets, luminous braided cables, and inline sliders driving the live 60fps
// bioluminescent topographic ecosystem canvas right below.

import React, { useEffect, useRef, useState } from 'react'
import { BLACKBOARD_PALETTE, PAPER_PALETTE, type Palette, type StudioTheme } from '../model/agentFlowModel.ts'
import {
  EcosystemWorld,
  renderEcosystemCanvas,
  type EcosystemParams,
  type EcosystemStats,
} from '../sim/ecosystemSim.ts'

export interface EcosystemSimStageProps {
  readonly params: EcosystemParams
  readonly theme: StudioTheme
  readonly running: boolean
  readonly resetNonce: number
  readonly reseedNonce: number
  readonly cinematic: boolean
  readonly onParamsChange: (patch: Partial<EcosystemParams>) => void
}

interface InlineSliderProps {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly label: string
  readonly formatted: string
  readonly value: number
  readonly min: number
  readonly max: number
  readonly step: number
  readonly accent: string
  readonly pal: Palette
  readonly dark: boolean
  readonly testId: string
  readonly onChange: (v: number) => void
}

function InlineSvgSlider({
  x,
  y,
  w,
  label,
  formatted,
  value,
  min,
  max,
  step,
  accent,
  pal,
  dark,
  testId,
  onChange,
}: InlineSliderProps): React.JSX.Element {
  const trackRef = useRef<SVGRectElement | null>(null)
  const frac = Math.max(0, Math.min(1, (value - min) / Math.max(1e-6, max - min)))
  const knobX = x + frac * w

  const updateFromClientX = (clientX: number) => {
    const el = trackRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    if (rect.width <= 1) return
    const f = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    const raw = min + f * (max - min)
    const snapped = Math.round(raw / step) * step
    onChange(Number(Math.max(min, Math.min(max, snapped)).toFixed(4)))
  }

  return (
    <g>
      <text x={x} y={y - 7} fill={pal.muted} fontFamily="var(--font-serif)" fontStyle="italic" fontSize={11}>
        {label}
      </text>
      <text
        x={x + w}
        y={y - 7}
        textAnchor="end"
        fill={accent}
        fontFamily="var(--font-mono)"
        fontWeight={600}
        fontSize={10.5}
        data-testid={`${testId}-val`}
      >
        {formatted}
      </text>
      {/* Recessed metallic slider groove */}
      <rect x={x} y={y + 0.5} width={w} height={5} rx={2.5} fill={dark ? '#080B14' : '#E3DFD5'} stroke={pal.border} strokeWidth={0.7} />
      <rect x={x} y={y + 1} width={Math.max(3, frac * w)} height={4} rx={2} fill={accent} />
      {/* Machined knob with specular dot */}
      <circle cx={knobX} cy={y + 3} r={6} fill={dark ? '#141B2E' : '#FFFFFF'} stroke={accent} strokeWidth={2} />
      <circle cx={knobX - 1.4} cy={y + 1.6} r={1.3} fill="#FFFFFF" opacity={0.75} />
      <rect
        ref={trackRef}
        data-testid={testId}
        x={x - 6}
        y={y - 10}
        width={w + 12}
        height={24}
        fill="transparent"
        style={{ cursor: 'ew-resize' }}
        onPointerDown={(ev) => {
          ev.stopPropagation()
          ev.currentTarget.setPointerCapture(ev.pointerId)
          updateFromClientX(ev.clientX)
        }}
        onPointerMove={(ev) => {
          if (ev.buttons !== 1) return
          ev.stopPropagation()
          updateFromClientX(ev.clientX)
        }}
      />
    </g>
  )
}

function GlassNodeFrame({
  w,
  h,
  accent,
  dark,
}: {
  w: number
  h: number
  accent: string
  dark: boolean
}): React.JSX.Element {
  return (
    <g>
      {dark && (
        <rect x={4} y={6} width={w - 8} height={h - 4} rx={14} fill={accent} opacity={0.14} filter="url(#eco-bloom)" />
      )}
      <rect width={w} height={h} rx={14} fill="url(#eco-glass-body)" stroke="url(#eco-bevel-rim)" strokeWidth={1.85} />
      <rect x={3} y={3} width={w - 6} height={h - 6} rx={11.5} fill="url(#eco-glass-sheen)" stroke={accent} strokeWidth={1.2} strokeOpacity={dark ? 0.68 : 0.5} />
      <line x1={16} y1={1.1} x2={w - 16} y2={1.1} stroke="#FFFFFF" strokeOpacity={dark ? 0.42 : 0.9} strokeWidth={1.2} strokeLinecap="round" />
    </g>
  )
}

function MetalPort({ cx, cy, color, dark }: { cx: number; cy: number; color: string; dark: boolean }): React.JSX.Element {
  return (
    <g transform={`translate(${cx}, ${cy})`}>
      <circle r={5.4} fill={dark ? '#0A0D16' : '#E2E6EE'} stroke="url(#eco-metal-ring)" strokeWidth={1.25} />
      <circle r={2.6} fill={color} />
      <circle cx={-0.9} cy={-0.9} r={0.85} fill="#FFFFFF" opacity={0.78} />
    </g>
  )
}

export function EcosystemSimStage({
  params,
  theme,
  running,
  resetNonce,
  reseedNonce,
  cinematic,
  onParamsChange,
}: EcosystemSimStageProps): React.JSX.Element {
  const dark = theme === 'blackboard'
  const pal = dark ? BLACKBOARD_PALETTE : PAPER_PALETTE
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const worldRef = useRef<EcosystemWorld>(new EcosystemWorld(0x51a7f319))
  const paramsRef = useRef(params)
  paramsRef.current = params
  const runningRef = useRef(running)
  runningRef.current = running
  const themeRef = useRef(theme)
  themeRef.current = theme

  const [stats, setStats] = useState<EcosystemStats>(() => worldRef.current.stats())
  const [loopPhase, setLoopPhase] = useState<number>(0)

  useEffect(() => {
    if (resetNonce === 0) return
    worldRef.current.reset(0x51a7f319 + resetNonce * 131, false)
    setStats(worldRef.current.stats())
  }, [resetNonce])

  useEffect(() => {
    if (reseedNonce === 0) return
    worldRef.current.reset(0x7f13a9 + reseedNonce * 997, true)
    setStats(worldRef.current.stats())
  }, [reseedNonce])

  useEffect(() => {
    let rafId = 0
    let lastMs = performance.now()
    let frame = 0

    const tick = (now: number) => {
      const dt = Math.min(0.04, Math.max(0.008, (now - lastMs) / 1000))
      lastMs = now

      if (runningRef.current) {
        worldRef.current.step(dt, paramsRef.current)
        setLoopPhase((now * 0.00055) % 1)
      }

      const canvas = canvasRef.current
      if (canvas) {
        const rect = canvas.getBoundingClientRect()
        const dpr = Math.min(2, window.devicePixelRatio || 1)
        const targetW = Math.max(1, Math.round(rect.width * dpr))
        const targetH = Math.max(1, Math.round(rect.height * dpr))
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW
          canvas.height = targetH
        }
        const ctx = canvas.getContext('2d')
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
          renderEcosystemCanvas(ctx, worldRef.current, paramsRef.current, themeRef.current, rect.width, rect.height)
        }
      }

      frame += 1
      if (frame % 6 === 0) {
        setStats(worldRef.current.stats())
      }

      rafId = requestAnimationFrame(tick)
    }

    rafId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafId)
  }, [])

  const handleCanvasClick = (ev: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = ev.currentTarget.getBoundingClientRect()
    const nx = (ev.clientX - rect.left) / Math.max(1, rect.width)
    const ny = (ev.clientY - rect.top) / Math.max(1, rect.height)
    worldRef.current.plantBurst(nx, ny)
    setStats(worldRef.current.stats())
  }

  // Spacious horizontal cadence across 1500x324 viewBox (~52px breathing braided wire gaps between EVERY node!)
  const terrain = { x: 24, y: 102, w: 146, h: 112 }
  const zone = { x: 218, y: 20, w: 1258, h: 284 }
  const simIn = { x: 240, y: 108, w: 124, h: 100 }
  const seedNode = { x: 416, y: 102, w: 152, h: 112 }
  const floraNode = { x: 620, y: 102, w: 152, h: 112 }
  const forageNode = { x: 824, y: 102, w: 152, h: 112 }
  const energyNode = { x: 1028, y: 102, w: 152, h: 112 }
  const simOut = { x: 1232, y: 108, w: 146, h: 100 }
  const zoneRight = simOut.x + simOut.w + 24
  const zoneW = zoneRight - zone.x

  const chainEdges: readonly { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number; readonly color: string }[] = [
    { x0: terrain.x + terrain.w, y0: terrain.y + terrain.h * 0.5, x1: simIn.x, y1: simIn.y + simIn.h * 0.5, color: pal.blue },
    { x0: simIn.x + simIn.w, y0: simIn.y + simIn.h * 0.5, x1: seedNode.x, y1: seedNode.y + seedNode.h * 0.5, color: pal.teal },
    { x0: seedNode.x + seedNode.w, y0: seedNode.y + seedNode.h * 0.5, x1: floraNode.x, y1: floraNode.y + floraNode.h * 0.5, color: pal.emerald },
    { x0: floraNode.x + floraNode.w, y0: floraNode.y + floraNode.h * 0.5, x1: forageNode.x, y1: forageNode.y + forageNode.h * 0.5, color: pal.gold },
    { x0: forageNode.x + forageNode.w, y0: forageNode.y + forageNode.h * 0.5, x1: energyNode.x, y1: energyNode.y + energyNode.h * 0.5, color: pal.violet },
    { x0: energyNode.x + energyNode.w, y0: energyNode.y + energyNode.h * 0.5, x1: simOut.x, y1: simOut.y + simOut.h * 0.5, color: pal.gold },
  ]

  const loopPath = `M ${simOut.x + simOut.w * 0.5} ${simOut.y + simOut.h} C ${simOut.x + simOut.w * 0.5} 280, ${simIn.x + simIn.w * 0.5} 280, ${simIn.x + simIn.w * 0.5} ${simIn.y + simIn.h}`

  return (
    <div className={`eco-layout ${cinematic ? 'cinematic' : ''}`}>
      {/* TOP PANE: Tactile Smoked-Glass Simulation Zone Feedback-Loop Node Graph */}
      <div className="eco-graph-pane">
        <svg className="stage-svg" viewBox="0 0 1428 324" preserveAspectRatio="xMidYMid meet">
          <defs>
            <radialGradient id="eco-bg-vignette" cx="44%" cy="38%" r="72%">
              <stop offset="0%" stopColor={dark ? '#172136' : '#FFFFFF'} />
              <stop offset="60%" stopColor={dark ? '#0B0F1A' : '#FAF8F3'} />
              <stop offset="100%" stopColor={dark ? '#05070E' : '#ECE7DC'} />
            </radialGradient>
            <linearGradient id="eco-keylight" x1="8%" y1="0%" x2="90%" y2="100%">
              <stop offset="0%" stopColor="#B8D4FF" stopOpacity={dark ? 0.08 : 0.25} />
              <stop offset="50%" stopColor="#58C4DD" stopOpacity={dark ? 0.02 : 0} />
              <stop offset="100%" stopColor="#000000" stopOpacity={dark ? 0.24 : 0.04} />
            </linearGradient>
            <linearGradient id="eco-glass-sheen" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity={dark ? 0.14 : 0.45} />
              <stop offset="38%" stopColor="#FFFFFF" stopOpacity={dark ? 0.035 : 0.1} />
              <stop offset="52%" stopColor="#FFFFFF" stopOpacity={0} />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity={0} />
            </linearGradient>
            <linearGradient id="eco-glass-body" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={dark ? '#232C44' : '#FFFFFF'} stopOpacity={0.95} />
              <stop offset="50%" stopColor={dark ? '#141A2B' : '#F8F6F0'} stopOpacity={0.97} />
              <stop offset="100%" stopColor={dark ? '#0C101C' : '#EDE9DF'} stopOpacity={0.99} />
            </linearGradient>
            <linearGradient id="eco-zone-glass" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={dark ? '#1E2235' : '#FAF6EB'} stopOpacity={dark ? 0.54 : 0.72} />
              <stop offset="100%" stopColor={dark ? '#0F1322' : '#EFE9DA'} stopOpacity={dark ? 0.7 : 0.8} />
            </linearGradient>
            <linearGradient id="eco-bevel-rim" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity={dark ? 0.38 : 0.85} />
              <stop offset="45%" stopColor="#94A3B8" stopOpacity={dark ? 0.16 : 0.25} />
              <stop offset="100%" stopColor="#0F172A" stopOpacity={dark ? 0.48 : 0.18} />
            </linearGradient>
            <linearGradient id="eco-metal-ring" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#E2E8F0" />
              <stop offset="50%" stopColor="#64748B" />
              <stop offset="100%" stopColor="#CBD5E1" />
            </linearGradient>
            <pattern id="eco-dots" width="24" height="24" patternUnits="userSpaceOnUse">
              <circle cx="12" cy="12" r="0.95" fill={pal.dot} />
            </pattern>
            <filter id="eco-glow" filterUnits="userSpaceOnUse" x="-100" y="-100" width="1600" height="520">
              <feGaussianBlur stdDeviation="3.2" result="b" />
              <feMerge>
                <feMergeNode in="b" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <filter id="eco-bloom" filterUnits="userSpaceOnUse" x="-100" y="-100" width="1600" height="520">
              <feGaussianBlur stdDeviation="6.5" />
            </filter>
            <filter id="eco-shadow" filterUnits="userSpaceOnUse" x="-100" y="-100" width="1600" height="520">
              <feDropShadow dx="0" dy="8" stdDeviation="7" floodColor="#000000" floodOpacity={dark ? 0.56 : 0.12} />
            </filter>
            <marker id="eco-arr-gold" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.2" markerHeight="5.2" orient="auto">
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill={pal.gold} />
            </marker>
          </defs>

          <rect width="1428" height="324" fill="url(#eco-bg-vignette)" />
          <rect width="1428" height="324" fill="url(#eco-keylight)" />
          <rect width="1428" height="324" fill="url(#eco-dots)" />

          {/* Luminous Frosted-Glass Simulation Zone Boundary Frame */}
          <g filter="url(#eco-shadow)">
            <rect
              x={zone.x}
              y={zone.y}
              width={zoneW}
              height={zone.h}
              rx={20}
              fill="url(#eco-zone-glass)"
              stroke="url(#eco-bevel-rim)"
              strokeWidth={1.6}
            />
            <rect
              x={zone.x + 1.5}
              y={zone.y + 1.5}
              width={zoneW - 3}
              height={zone.h - 3}
              rx={18.5}
              fill="none"
              stroke={pal.gold}
              strokeWidth={1.45}
              strokeOpacity={dark ? 0.72 : 0.65}
              strokeDasharray="8 5"
            />
            <line
              x1={zone.x + 28}
              y1={zone.y + 1}
              x2={zone.x + zoneW - 28}
              y2={zone.y + 1}
              stroke="#FFFFFF"
              strokeOpacity={dark ? 0.28 : 0.78}
              strokeWidth={1.15}
            />
          </g>
          <text x={zone.x + 20} y={zone.y + 25} fill={pal.gold} fontFamily="var(--font-serif)" fontWeight={600} fontSize={14.5}>
            Simulation Zone
          </text>
          <text x={zone.x + 134} y={zone.y + 25} fill={pal.muted} fontFamily="var(--font-serif)" fontStyle="italic" fontSize={12}>
            · temporal state loop S(t) ↦ S(t + Δt)
          </text>
          <text x={zone.x + zoneW - 20} y={zone.y + 25} textAnchor="end" fill={pal.muted} fontFamily="var(--font-mono)" fontSize={10.5}>
            Δt = 16 ms · {running ? 'running 60 fps' : 'paused'}
          </text>

          {/* Multi-Pass Braided Chain Wires + Travelling State Flashes */}
          {chainEdges.map((e, i) => {
            const d = `M ${e.x0} ${e.y0} L ${e.x1} ${e.y1}`
            const segPhase = ((loopPhase * 1.4 - i * 0.14) % 1 + 1) % 1
            return (
              <g key={i}>
                <path d={d} fill="none" stroke={e.color} strokeWidth={7} strokeLinecap="round" opacity={dark ? 0.2 : 0.12} filter="url(#eco-bloom)" />
                <path d={d} fill="none" stroke={e.color} strokeWidth={3} strokeLinecap="round" opacity={0.9} />
                <path d={d} fill="none" stroke="#FFFFFF" strokeWidth={1.1} strokeDasharray="2 3" opacity={0.45} />
                {running && (
                  <>
                    <path
                      d={d}
                      fill="none"
                      stroke={pal.gold}
                      strokeWidth={5.2}
                      strokeLinecap="round"
                      pathLength={1}
                      strokeDasharray="0.34 0.66"
                      strokeDashoffset={1 - segPhase}
                      opacity={0.85}
                      filter="url(#eco-glow)"
                    />
                    <path
                      d={d}
                      fill="none"
                      stroke="#FFFFFF"
                      strokeWidth={1.7}
                      strokeLinecap="round"
                      pathLength={1}
                      strokeDasharray="0.2 0.8"
                      strokeDashoffset={1 - segPhase}
                      opacity={0.92}
                    />
                  </>
                )}
              </g>
            )
          })}

          {/* Luminous Golden Feedback Return Loop: Simulation Output(t+1) ↺ Simulation Input(t) */}
          <path d={loopPath} fill="none" stroke={pal.gold} strokeWidth={7} opacity={dark ? 0.18 : 0.1} filter="url(#eco-bloom)" />
          <path
            d={loopPath}
            fill="none"
            stroke={pal.gold}
            strokeWidth={2.4}
            strokeDasharray="6 4.5"
            opacity={0.86}
            markerEnd="url(#eco-arr-gold)"
          />
          {running && (
            <>
              <path
                d={loopPath}
                fill="none"
                stroke={pal.gold}
                strokeWidth={5.5}
                strokeLinecap="round"
                pathLength={1}
                strokeDasharray="0.14 0.86"
                strokeDashoffset={1 - loopPhase}
                opacity={0.95}
                filter="url(#eco-glow)"
              />
              <path
                d={loopPath}
                fill="none"
                stroke="#FFFFFF"
                strokeWidth={1.8}
                strokeLinecap="round"
                pathLength={1}
                strokeDasharray="0.08 0.92"
                strokeDashoffset={1 - loopPhase}
                opacity={0.95}
              />
            </>
          )}
          <g transform={`translate(${(simIn.x + simOut.x + simOut.w) * 0.5}, 268)`}>
            <rect
              x={-98}
              y={-10.5}
              width={196}
              height={21}
              rx={7}
              fill={pal.bg}
              fillOpacity={0.94}
              stroke={pal.gold}
              strokeOpacity={0.34}
              strokeWidth={0.9}
            />
            <text y={3.6} textAnchor="middle" fill={pal.gold} fontFamily="var(--font-mono)" fontSize={10}>
              state feedback S(t + 1) ↺
            </text>
          </g>

          {/* 1. Terrain Height */}
          <g transform={`translate(${terrain.x}, ${terrain.y})`} filter="url(#eco-shadow)">
            <GlassNodeFrame w={terrain.w} h={terrain.h} accent={pal.blue} dark={dark} />
            <MetalPort cx={terrain.w} cy={terrain.h * 0.5} color={pal.blue} dark={dark} />
            <text x={12} y={24} fill={pal.ink} fontFamily="var(--font-serif)" fontWeight={600} fontSize={14}>
              Terrain Height
            </text>
            <text x={12} y={40} fill={pal.muted} fontFamily="var(--font-mono)" fontSize={9.2}>
              elevation · moisture
            </text>
            <InlineSvgSlider
              x={12}
              y={78}
              w={122}
              label="Ridge Scale"
              formatted={`${params.terrainScale.toFixed(2)}×`}
              value={params.terrainScale}
              min={0.5}
              max={2.0}
              step={0.05}
              accent={pal.blue}
              pal={pal}
              dark={dark}
              testId="slider-terrain"
              onChange={(v) => onParamsChange({ terrainScale: v })}
            />
          </g>

          {/* 2. Simulation Input (t) */}
          <g transform={`translate(${simIn.x}, ${simIn.y})`} filter="url(#eco-shadow)">
            <GlassNodeFrame w={simIn.w} h={simIn.h} accent={pal.gold} dark={dark} />
            <MetalPort cx={0} cy={simIn.h * 0.5} color={pal.blue} dark={dark} />
            <MetalPort cx={simIn.w} cy={simIn.h * 0.5} color={pal.teal} dark={dark} />
            <MetalPort cx={simIn.w * 0.5} cy={simIn.h} color={pal.gold} dark={dark} />
            <text x={12} y={26} fill={pal.ink} fontFamily="var(--font-serif)" fontWeight={600} fontSize={13.5}>
              Sim Input (t)
            </text>
            <text x={12} y={48} fill={pal.gold} fontFamily="var(--font-mono)" fontSize={10.5}>
              t = {stats.tick}
            </text>
            <text x={12} y={66} fill={pal.muted} fontFamily="var(--font-mono)" fontSize={9.2}>
              {stats.floraCount} flora
            </text>
            <text x={12} y={82} fill={pal.muted} fontFamily="var(--font-mono)" fontSize={9.2}>
              {stats.creatureCount} agents
            </text>
          </g>

          {/* 3. Seed Scatter */}
          <g transform={`translate(${seedNode.x}, ${seedNode.y})`} filter="url(#eco-shadow)">
            <GlassNodeFrame w={seedNode.w} h={seedNode.h} accent={pal.teal} dark={dark} />
            <MetalPort cx={0} cy={seedNode.h * 0.5} color={pal.teal} dark={dark} />
            <MetalPort cx={seedNode.w} cy={seedNode.h * 0.5} color={pal.emerald} dark={dark} />
            <text x={12} y={24} fill={pal.ink} fontFamily="var(--font-serif)" fontWeight={600} fontSize={14}>
              Seed Scatter
            </text>
            <text x={12} y={40} fill={pal.muted} fontFamily="var(--font-mono)" fontSize={9.2}>
              {stats.seedEvents} wind casts
            </text>
            <InlineSvgSlider
              x={12}
              y={78}
              w={128}
              label="Seed Radius"
              formatted={`${Math.round(params.seedRadius)} px`}
              value={params.seedRadius}
              min={24}
              max={120}
              step={4}
              accent={pal.teal}
              pal={pal}
              dark={dark}
              testId="slider-seed-radius"
              onChange={(v) => onParamsChange({ seedRadius: v })}
            />
          </g>

          {/* 4. Flora Growth */}
          <g transform={`translate(${floraNode.x}, ${floraNode.y})`} filter="url(#eco-shadow)">
            <GlassNodeFrame w={floraNode.w} h={floraNode.h} accent={pal.emerald} dark={dark} />
            <MetalPort cx={0} cy={floraNode.h * 0.5} color={pal.emerald} dark={dark} />
            <MetalPort cx={floraNode.w} cy={floraNode.h * 0.5} color={pal.gold} dark={dark} />
            <text x={12} y={24} fill={pal.ink} fontFamily="var(--font-serif)" fontWeight={600} fontSize={14}>
              Flora Growth
            </text>
            <text x={12} y={40} fill={pal.emerald} fontFamily="var(--font-mono)" fontSize={9.2}>
              {stats.floraCount} active blooms
            </text>
            <InlineSvgSlider
              x={12}
              y={78}
              w={128}
              label="Growth Rate"
              formatted={`${params.growthRate.toFixed(2)}×`}
              value={params.growthRate}
              min={0.3}
              max={2.2}
              step={0.05}
              accent={pal.emerald}
              pal={pal}
              dark={dark}
              testId="slider-growth-rate"
              onChange={(v) => onParamsChange({ growthRate: v })}
            />
          </g>

          {/* 5. Creature Forage */}
          <g transform={`translate(${forageNode.x}, ${forageNode.y})`} filter="url(#eco-shadow)">
            <GlassNodeFrame w={forageNode.w} h={forageNode.h} accent={pal.gold} dark={dark} />
            <MetalPort cx={0} cy={forageNode.h * 0.5} color={pal.gold} dark={dark} />
            <MetalPort cx={forageNode.w} cy={forageNode.h * 0.5} color={pal.violet} dark={dark} />
            <text x={12} y={24} fill={pal.ink} fontFamily="var(--font-serif)" fontWeight={600} fontSize={14}>
              Creature Forage
            </text>
            <text x={12} y={40} fill={pal.gold} fontFamily="var(--font-mono)" fontSize={9.2}>
              {stats.creatureCount} grazing agents
            </text>
            <InlineSvgSlider
              x={12}
              y={78}
              w={128}
              label="Creature Speed"
              formatted={`${Math.round(params.creatureSpeed)} u/s`}
              value={params.creatureSpeed}
              min={22}
              max={110}
              step={2}
              accent={pal.gold}
              pal={pal}
              dark={dark}
              testId="slider-creature-speed"
              onChange={(v) => onParamsChange({ creatureSpeed: v })}
            />
          </g>

          {/* 6. Energy & Mitosis */}
          <g transform={`translate(${energyNode.x}, ${energyNode.y})`} filter="url(#eco-shadow)">
            <GlassNodeFrame w={energyNode.w} h={energyNode.h} accent={pal.violet} dark={dark} />
            <MetalPort cx={0} cy={energyNode.h * 0.5} color={pal.violet} dark={dark} />
            <MetalPort cx={energyNode.w} cy={energyNode.h * 0.5} color={pal.gold} dark={dark} />
            <text x={12} y={24} fill={pal.ink} fontFamily="var(--font-serif)" fontWeight={600} fontSize={14}>
              Energy &amp; Mitosis
            </text>
            <text x={12} y={40} fill={pal.violet} fontFamily="var(--font-mono)" fontSize={9.2}>
              {stats.births} births · Ē={stats.avgEnergy.toFixed(2)}
            </text>
            <InlineSvgSlider
              x={12}
              y={78}
              w={128}
              label="Metabolism"
              formatted={`${params.metabolism.toFixed(2)}×`}
              value={params.metabolism}
              min={0.3}
              max={1.8}
              step={0.05}
              accent={pal.violet}
              pal={pal}
              dark={dark}
              testId="slider-metabolism"
              onChange={(v) => onParamsChange({ metabolism: v })}
            />
          </g>

          {/* 7. Simulation Output (t+1) ↺ */}
          <g transform={`translate(${simOut.x}, ${simOut.y})`} filter="url(#eco-shadow)">
            <GlassNodeFrame w={simOut.w} h={simOut.h} accent={pal.gold} dark={dark} />
            <MetalPort cx={0} cy={simOut.h * 0.5} color={pal.gold} dark={dark} />
            <MetalPort cx={simOut.w * 0.5} cy={simOut.h} color={pal.gold} dark={dark} />
            <text x={12} y={26} fill={pal.ink} fontFamily="var(--font-serif)" fontWeight={600} fontSize={13.5}>
              Sim Output (t+1) ↺
            </text>
            <text x={12} y={48} fill={pal.gold} fontFamily="var(--font-mono)" fontSize={10.5}>
              next = t + 1
            </text>
            <text x={12} y={68} fill={pal.emerald} fontFamily="var(--font-mono)" fontSize={9.2}>
              biomass synced
            </text>
            <text x={12} y={84} fill={pal.muted} fontFamily="var(--font-mono)" fontSize={9.2}>
              commit → world
            </text>
          </g>
        </svg>
      </div>

      {/* BOTTOM PANE: Live 60fps Bioluminescent Topographic Ecosystem Viewport */}
      <div className="eco-world-pane">
        <canvas
          ref={canvasRef}
          className="eco-canvas"
          data-testid="ecosystem-canvas"
          onClick={handleCanvasClick}
        />
        {!cinematic && (
          <>
            <div className="eco-telemetry" data-testid="eco-telemetry">
              <span className="t-muted">Tick</span>
              <span>{stats.tick}</span>
              <span className="t-muted">·</span>
              <span className="t-flora">Flora {stats.floraCount}</span>
              <span className="t-muted">·</span>
              <span className="t-creature">Creatures {stats.creatureCount}</span>
              <span className="t-muted">·</span>
              <span>Seeds {stats.seedEvents}</span>
              <span className="t-muted">·</span>
              <span>Births {stats.births}</span>
            </div>
            <div className="eco-hint">Click anywhere on terrain to scatter a live seed burst</div>
          </>
        )}
      </div>
    </div>
  )
}
