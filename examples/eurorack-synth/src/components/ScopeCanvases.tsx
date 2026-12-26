import { useEffect, useRef, type MutableRefObject } from 'react'
import type { SynthTelemetry } from '../synth/types'

interface ScopeProps {
  readonly telemetryRef: MutableRefObject<SynthTelemetry>
  readonly connected: boolean
}

function drawOledGlassSheen(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const sheen = ctx.createLinearGradient(0, 0, w * 0.72, h * 0.85)
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.075)')
  sheen.addColorStop(0.28, 'rgba(255, 255, 255, 0.022)')
  sheen.addColorStop(0.32, 'rgba(255, 255, 255, 0.0)')
  sheen.addColorStop(1, 'rgba(0, 0, 0, 0.16)')
  ctx.fillStyle = sheen
  ctx.fillRect(0, 0, w, h)
}

export function OscilloscopeScreen({ telemetryRef, connected }: ScopeProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let rafId = 0
    const draw = (): void => {
      rafId = requestAnimationFrame(draw)
      const w = canvas.width
      const h = canvas.height
      const scope = telemetryRef.current.scope

      // Pitch-black recessed OLED glass well
      const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 8, w * 0.5, h * 0.5, w * 0.7)
      bg.addColorStop(0, '#0e070a')
      bg.addColorStop(1, '#040406')
      ctx.fillStyle = bg
      ctx.fillRect(0, 0, w, h)

      // Precision instrument graticule
      ctx.strokeStyle = 'rgba(240, 172, 95, 0.10)'
      ctx.lineWidth = 1
      for (let gx = 1; gx < 8; gx += 1) {
        const x = Math.round((gx / 8) * w) + 0.5
        ctx.beginPath()
        ctx.moveTo(x, 0)
        ctx.lineTo(x, h)
        ctx.stroke()
      }
      for (let gy = 1; gy < 4; gy += 1) {
        const y = Math.round((gy / 4) * h) + 0.5
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(w, y)
        ctx.stroke()
      }
      ctx.strokeStyle = 'rgba(236, 239, 244, 0.16)'
      ctx.beginPath()
      ctx.moveTo(0, h * 0.5 + 0.5)
      ctx.lineTo(w, h * 0.5 + 0.5)
      ctx.stroke()

      if (!connected) {
        ctx.fillStyle = 'rgba(236, 239, 244, 0.38)'
        ctx.font = '10px "IBM Plex Mono", monospace'
        ctx.fillText('NO TAP PATCHED', 10, h * 0.5 - 6)
        drawOledGlassSheen(ctx, w, h)
        return
      }

      // Rising zero-crossing trigger search for rock-steady scope lock
      let trig = 0
      for (let i = 1; i < 64; i += 1) {
        if ((scope[i - 1] ?? 0) <= 0 && (scope[i] ?? 0) > 0) {
          trig = i
          break
        }
      }

      const drawLen = 64
      const amp = h * 0.39

      // Subtle under-wave phosphor wash
      ctx.beginPath()
      for (let i = 0; i < drawLen; i += 1) {
        const x = (i / (drawLen - 1)) * w
        const y = h * 0.5 - (scope[trig + i] ?? 0) * amp
        if (i === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      const wavePath = new Path2D()
      for (let i = 0; i < drawLen; i += 1) {
        const x = (i / (drawLen - 1)) * w
        const y = h * 0.5 - (scope[trig + i] ?? 0) * amp
        if (i === 0) wavePath.moveTo(x, y)
        else wavePath.lineTo(x, y)
      }

      // Pass 1: Wide arterial crimson phosphor bloom
      ctx.strokeStyle = 'rgba(220, 31, 58, 0.36)'
      ctx.lineWidth = 8.5
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.stroke(wavePath)

      // Pass 2: Warm golden-amber halo
      ctx.strokeStyle = 'rgba(240, 172, 95, 0.72)'
      ctx.lineWidth = 3.4
      ctx.stroke(wavePath)

      // Pass 3: Razor-sharp incandescent ivory beam core
      ctx.strokeStyle = '#fff6e4'
      ctx.lineWidth = 1.55
      ctx.stroke(wavePath)

      // Telemetry corner readouts
      const peak = Math.max(telemetryRef.current.rms.masterL, telemetryRef.current.rms.masterR)
      ctx.fillStyle = 'rgba(236, 239, 244, 0.68)'
      ctx.font = '9px "IBM Plex Mono", monospace'
      ctx.fillText(`RMS ${(peak * 100).toFixed(0)}%`, 7, 13)
      ctx.fillStyle = '#f0ac5f'
      ctx.fillText('TRIG ▲ 48k', w - 66, 13)

      drawOledGlassSheen(ctx, w, h)
    }

    rafId = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(rafId)
  }, [telemetryRef, connected])

  return <canvas ref={canvasRef} width={250} height={134} className="crt-screen" data-testid="oscilloscope-canvas" />
}

export function SpectrumScreen({ telemetryRef, connected }: ScopeProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const peaksRef = useRef<Float32Array>(new Float32Array(32))

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let rafId = 0
    const draw = (): void => {
      rafId = requestAnimationFrame(draw)
      const w = canvas.width
      const h = canvas.height
      const bins = telemetryRef.current.spectrum
      const peaks = peaksRef.current

      const bg = ctx.createRadialGradient(w * 0.5, h * 0.65, 10, w * 0.5, h * 0.5, w * 0.72)
      bg.addColorStop(0, '#10080b')
      bg.addColorStop(1, '#040406')
      ctx.fillStyle = bg
      ctx.fillRect(0, 0, w, h)

      // Calibrated dB graticule
      ctx.strokeStyle = 'rgba(240, 172, 95, 0.10)'
      ctx.lineWidth = 1
      for (let g = 1; g < 4; g += 1) {
        const y = Math.round((g / 4) * h) + 0.5
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(w, y)
        ctx.stroke()
      }

      if (!connected) {
        ctx.fillStyle = 'rgba(236, 239, 244, 0.38)'
        ctx.font = '10px "IBM Plex Mono", monospace'
        ctx.fillText('NO TAP PATCHED', 10, h * 0.5 - 6)
        drawOledGlassSheen(ctx, w, h)
        return
      }

      const count = 32
      const pad = 7
      const barSpan = (w - pad * 2) / count
      const barW = Math.max(3.5, barSpan - 2.2)
      const baseLine = h - 16
      const maxBarH = h - 26

      for (let i = 0; i < count; i += 1) {
        const v = Math.max(0.03, Math.min(1, bins[i] ?? 0))
        peaks[i] = Math.max(v, peaks[i]! * 0.962)
        const bh = v * maxBarH
        const x = pad + i * barSpan
        const y = baseLine - bh

        // Ambient warm crimson-amber glow behind active bar
        ctx.fillStyle = 'rgba(240, 172, 95, 0.12)'
        ctx.fillRect(x - 1, y - 2, barW + 2, bh + 2)

        const grad = ctx.createLinearGradient(x, baseLine, x, y)
        grad.addColorStop(0, '#4a0918')
        grad.addColorStop(0.45, '#dc1f3a')
        grad.addColorStop(0.82, '#f0ac5f')
        grad.addColorStop(1, '#ffe4a8')
        ctx.fillStyle = grad
        ctx.fillRect(x, y, barW, bh)

        // Subtle LED micro-segmentation
        ctx.fillStyle = 'rgba(5, 4, 6, 0.32)'
        for (let sy = baseLine - 4; sy > y; sy -= 4) {
          ctx.fillRect(x, sy, barW, 1)
        }

        // Floating ivory peak-hold LED cap
        const py = baseLine - peaks[i]! * maxBarH
        ctx.fillStyle = '#fff6e4'
        ctx.fillRect(x, py - 2.5, barW, 2)
      }

      ctx.fillStyle = 'rgba(236, 239, 244, 0.54)'
      ctx.font = '8.5px "IBM Plex Mono", monospace'
      ctx.fillText('60Hz', 7, h - 4)
      ctx.fillText('500Hz', w * 0.33, h - 4)
      ctx.fillText('2kHz', w * 0.62, h - 4)
      ctx.fillText('12kHz', w - 36, h - 4)

      drawOledGlassSheen(ctx, w, h)
    }

    rafId = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(rafId)
  }, [telemetryRef, connected])

  return <canvas ref={canvasRef} width={250} height={134} className="crt-screen" data-testid="spectrum-canvas" />
}

export function StereoVuMeter({ telemetryRef }: { readonly telemetryRef: MutableRefObject<SynthTelemetry> }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let rafId = 0
    const draw = (): void => {
      rafId = requestAnimationFrame(draw)
      const w = canvas.width
      const h = canvas.height
      const { masterL, masterR } = telemetryRef.current.rms

      ctx.fillStyle = '#050407'
      ctx.fillRect(0, 0, w, h)

      const segs = 16
      const drawBar = (x: number, level: number): void => {
        const lit = Math.round(Math.min(1, level * 1.48) * segs)
        const sh = (h - 14) / segs
        for (let i = 0; i < segs; i += 1) {
          const y = h - 7 - (i + 1) * sh
          const active = i < lit
          if (i >= 14) ctx.fillStyle = active ? '#fff6e4' : 'rgba(255, 246, 228, 0.08)'
          else if (i >= 10) ctx.fillStyle = active ? '#f0ac5f' : 'rgba(240, 172, 95, 0.11)'
          else ctx.fillStyle = active ? '#dc1f3a' : 'rgba(220, 31, 58, 0.12)'
          ctx.fillRect(x, y, 17, Math.max(2, sh - 2))
        }
      }

      drawBar(9, masterL)
      drawBar(32, masterR)
      drawOledGlassSheen(ctx, w, h)
    }

    rafId = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(rafId)
  }, [telemetryRef])

  return <canvas ref={canvasRef} width={58} height={124} className="vu-canvas" />
}
