import { useEffect, useRef, useState } from 'react'

interface VectorscopeProps {
  readonly rgba: Uint8ClampedArray<ArrayBuffer>
  readonly width: number
  readonly height: number
}

// Rec.709 75% saturation chromaticity targets in (Cb, Cr) normalized to [-0.5, 0.5]
const TARGETS: ReadonlyArray<{
  readonly label: string
  readonly cb: number
  readonly cr: number
  readonly color: string
}> = [
  { label: 'R', cb: -0.127, cr: 0.375, color: '#f87171' },
  { label: 'Mg', cb: 0.248, cr: 0.305, color: '#e879f9' },
  { label: 'B', cb: 0.375, cr: -0.07, color: '#60a5fa' },
  { label: 'Cy', cb: 0.127, cr: -0.375, color: '#38bdf8' },
  { label: 'G', cb: -0.248, cr: -0.305, color: '#34d399' },
  { label: 'Yl', cb: -0.375, cr: 0.07, color: '#fbbf24' },
]

export function Vectorscope({ rgba, width, height }: VectorscopeProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [box, setBox] = useState<{ readonly w: number; readonly h: number }>({ w: 220, h: 120 })

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const sync = () => {
      const r = el.getBoundingClientRect()
      const nw = Math.max(80, Math.round(r.width))
      const nh = Math.max(80, Math.round(r.height))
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
    const cw = Math.round(box.w * dpr)
    const ch = Math.round(box.h * dpr)
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw
      canvas.height = ch
    }
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = '#05070b'
    ctx.fillRect(0, 0, cw, ch)

    const cx = cw * 0.5
    const cy = ch * 0.5
    const radius = Math.min(cw, ch) * 0.41

    // Subtle radial phosphor dial glow
    const dial = ctx.createRadialGradient(cx, cy, 2, cx, cy, radius * 1.18)
    dial.addColorStop(0, 'rgba(34, 48, 66, 0.28)')
    dial.addColorStop(1, 'rgba(5, 7, 11, 0)')
    ctx.fillStyle = dial
    ctx.fillRect(0, 0, cw, ch)

    // Concentric graticule rings (33%, 66%, 100%)
    ctx.lineWidth = Math.max(1, dpr * 0.85)
    for (const frac of [0.33, 0.66, 1.0]) {
      ctx.strokeStyle = frac === 1.0 ? 'rgba(255, 255, 255, 0.16)' : 'rgba(255, 255, 255, 0.075)'
      ctx.beginPath()
      ctx.arc(cx, cy, radius * frac, 0, Math.PI * 2)
      ctx.stroke()
    }

    // Crosshair axes
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.065)'
    ctx.beginPath()
    ctx.moveTo(cx - radius, cy)
    ctx.lineTo(cx + radius, cy)
    ctx.moveTo(cx, cy - radius)
    ctx.lineTo(cx, cy + radius)
    ctx.stroke()

    // Classic Skin-Tone I-Line (~123 deg in Cb/Cr space)
    const iAng = (-123 * Math.PI) / 180
    ctx.strokeStyle = 'rgba(240, 178, 84, 0.42)'
    ctx.setLineDash([4 * dpr, 3 * dpr])
    ctx.beginPath()
    ctx.moveTo(cx, cy)
    ctx.lineTo(cx + Math.cos(iAng) * radius, cy + Math.sin(iAng) * radius)
    ctx.stroke()
    ctx.setLineDash([])

    // Rec.709 target boxes & crisp labels
    const fontSize = Math.max(9, Math.round(9.5 * dpr))
    ctx.font = `500 ${fontSize}px "IBM Plex Mono", monospace`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const boxHalf = 3.5 * dpr
    for (const t of TARGETS) {
      const tx = cx + t.cb * 2.0 * radius
      const ty = cy - t.cr * 2.0 * radius
      ctx.strokeStyle = `${t.color}77`
      ctx.strokeRect(tx - boxHalf, ty - boxHalf, boxHalf * 2, boxHalf * 2)
      ctx.fillStyle = `${t.color}dd`
      const lx = cx + t.cb * 2.34 * radius
      const ly = cy - t.cr * 2.34 * radius
      ctx.fillText(t.label, lx, ly)
    }

    // Live Cb/Cr chromaticity phosphor scatter cloud from graded frame
    const img = ctx.getImageData(0, 0, cw, ch)
    const out = img.data
    const step = 2
    for (let y = 0; y < height; y += step) {
      const rowOff = y * width * 4
      for (let x = 0; x < width; x += step) {
        const off = rowOff + x * 4
        const r = (rgba[off] ?? 0) / 255
        const g = (rgba[off + 1] ?? 0) / 255
        const b = (rgba[off + 2] ?? 0) / 255
        const cb = -0.1146 * r - 0.3854 * g + 0.5 * b
        const cr = 0.5 * r - 0.4542 * g - 0.0458 * b
        const px = Math.round(cx + cb * 2.04 * radius)
        const py = Math.round(cy - cr * 2.04 * radius)
        if (px < 1 || px >= cw - 1 || py < 1 || py >= ch - 1) continue
        const pr = Math.round(70 + r * 185)
        const pg = Math.round(90 + g * 165)
        const pb = Math.round(80 + b * 175)
        // Plot a crisp 2x2 DPR phosphor dot so scatter stays luminous at 2x Retina
        for (let oy = 0; oy < 2; oy += 1) {
          for (let ox = 0; ox < 2; ox += 1) {
            const pIdx = ((py + oy) * cw + (px + ox)) * 4
            out[pIdx] = Math.min(255, (out[pIdx] ?? 0) + Math.round(pr * 0.14))
            out[pIdx + 1] = Math.min(255, (out[pIdx + 1] ?? 0) + Math.round(pg * 0.14))
            out[pIdx + 2] = Math.min(255, (out[pIdx + 2] ?? 0) + Math.round(pb * 0.14))
            out[pIdx + 3] = 255
          }
        }
      }
    }
    ctx.putImageData(img, 0, 0)
    ctx.restore()
  }, [rgba, width, height, box])

  return (
    <div className="scope-card">
      <div className="section-header">
        <span>Vectorscope · Rec.709</span>
        <span style={{ color: '#f0b254' }}>I-Line</span>
      </div>
      <div ref={wrapRef} className="scope-canvas-wrap">
        <canvas ref={canvasRef} className="scope-canvas" data-testid="vectorscope-canvas" />
      </div>
    </div>
  )
}
