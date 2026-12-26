import { useEffect, useRef, useState } from 'react'
import type { ParadeData } from '../engine/types'

interface RgbParadeScopeProps {
  readonly parade: ParadeData
}

export function RgbParadeScope({ parade }: RgbParadeScopeProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [box, setBox] = useState<{ readonly w: number; readonly h: number }>({ w: 320, h: 120 })

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const sync = () => {
      const r = el.getBoundingClientRect()
      const nw = Math.max(120, Math.round(r.width))
      const nh = Math.max(70, Math.round(r.height))
      setBox((prev) => (prev.w === nw && prev.h === nh ? prev : { w: nw, h: nh }))
    }
    sync()
    const ro = new ResizeObserver(sync)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const w = Math.round(box.w * dpr)
    const h = Math.round(box.h * dpr)
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    ctx.fillStyle = '#05070b'
    ctx.fillRect(0, 0, w, h)

    const padY = Math.round(8 * dpr)
    const plotLeft = Math.round(28 * dpr)
    const plotRight = Math.round(8 * dpr)
    const ireLevels = [0, 25, 50, 75, 100]
    const fontSize = Math.max(9, Math.round(9 * dpr))
    ctx.font = `500 ${fontSize}px "IBM Plex Mono", monospace`
    ctx.textBaseline = 'middle'

    for (const ire of ireLevels) {
      const y = Math.round(h - padY - (ire / 100) * (h - padY * 2))
      ctx.strokeStyle =
        ire === 0 || ire === 100 ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.065)'
      ctx.lineWidth = Math.max(1, dpr * 0.75)
      ctx.beginPath()
      ctx.moveTo(plotLeft - 2 * dpr, y + 0.5)
      ctx.lineTo(w - plotRight, y + 0.5)
      ctx.stroke()

      ctx.fillStyle = 'rgba(154, 163, 182, 0.62)'
      ctx.fillText(String(ire), Math.round(4 * dpr), y)
    }

    const plotW = w - plotLeft - plotRight
    const gap = Math.round(8 * dpr)
    const chW = (plotW - gap * 2) / 3
    const plotTop = padY
    const plotH = h - padY * 2

    const channels: ReadonlyArray<{
      readonly data: Uint16Array
      readonly rgb: readonly [number, number, number]
      readonly offsetX: number
    }> = [
      { data: parade.r, rgb: [248, 104, 104], offsetX: plotLeft },
      { data: parade.g, rgb: [52, 211, 153], offsetX: plotLeft + chW + gap },
      { data: parade.b, rgb: [96, 178, 255], offsetX: plotLeft + (chW + gap) * 2 },
    ]

    const { bins, columns } = parade
    const cellW = Math.max(1, chW / columns)
    const cellH = Math.max(1, plotH / bins)

    for (const ch of channels) {
      for (let b = 0; b < bins; b += 1) {
        const y = plotTop + plotH - ((b + 1) / bins) * plotH
        for (let c = 0; c < columns; c += 1) {
          const count = ch.data[b * columns + c] ?? 0
          if (count === 0) continue
          const intensity = Math.min(1, Math.log1p(count * 1.2) / 3.0)
          ctx.fillStyle = `rgba(${ch.rgb[0]}, ${ch.rgb[1]}, ${ch.rgb[2]}, ${(0.22 + intensity * 0.78).toFixed(3)})`
          ctx.fillRect(ch.offsetX + (c / columns) * chW, y, cellW + 0.5, cellH + 0.5)
        }
      }
    }
  }, [parade, box])

  return (
    <div className="scope-card">
      <div className="section-header">
        <span>RGB Parade · IRE</span>
        <span>
          <span style={{ color: '#f87171' }}>R {parade.peakR}</span>
          {' · '}
          <span style={{ color: '#34d399' }}>G {parade.peakG}</span>
          {' · '}
          <span style={{ color: '#60a5fa' }}>B {parade.peakB}</span>
        </span>
      </div>
      <div ref={wrapRef} className="scope-canvas-wrap">
        <canvas ref={canvasRef} className="scope-canvas" data-testid="parade-canvas" />
      </div>
    </div>
  )
}
