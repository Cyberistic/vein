import { useEffect, useRef } from 'react'
import {
  type ShaderNode,
  getColorParam,
  getNumParam,
  hexToRgbTuple,
} from '../graph/types'

interface NodePreviewCanvasProps {
  readonly node: ShaderNode
}

const W = 120
const H = 44

function fract(x: number): number {
  return x - Math.floor(x)
}

function hash2(x: number, y: number): number {
  return fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453123)
}

function valueNoise2(x: number, y: number): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = x - ix
  const fy = y - iy
  const ux = fx * fx * (3 - 2 * fx)
  const uy = fy * fy * (3 - 2 * fy)
  const a = hash2(ix, iy)
  const b = hash2(ix + 1, iy)
  const c = hash2(ix, iy + 1)
  const d = hash2(ix + 1, iy + 1)
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy
}

function fbm2(x: number, y: number, octaves: number, gain: number): number {
  let sum = 0
  let amp = 0.5
  let norm = 0
  let px = x
  let py = y
  const oct = Math.max(1, Math.min(6, Math.round(octaves)))
  for (let i = 0; i < oct; i++) {
    sum += amp * valueNoise2(px, py)
    norm += amp
    px = px * 2.04 + 13.1
    py = py * 2.04 + 7.7
    amp *= gain
  }
  return sum / Math.max(norm, 0.001)
}

function voronoi2(x: number, y: number, jitter: number): [number, number] {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = x - ix
  const fy = y - iy
  let d1 = 8
  let d2 = 8
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const rx = hash2(ix + i, iy + j)
      const ry = hash2(ix + i + 19.3, iy + j + 47.1)
      const ox = 0.5 + 0.45 * jitter * (rx * 2 - 1)
      const oy = 0.5 + 0.45 * jitter * (ry * 2 - 1)
      const dx = i + ox - fx
      const dy = j + oy - fy
      const d = dx * dx + dy * dy
      if (d < d1) {
        d2 = d1
        d1 = d
      } else if (d < d2) {
        d2 = d
      }
    }
  }
  const f1 = Math.sqrt(d1)
  return [Math.min(1, f1), Math.min(1, Math.sqrt(d2) - f1)]
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

export function NodePreviewCanvas({ node }: NodePreviewCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const img = ctx.createImageData(W, H)
    const data = img.data

    for (let py = 0; py < H; py++) {
      const v = py / (H - 1)
      for (let px = 0; px < W; px++) {
        const u = px / (W - 1)
        let r = 0
        let g = 0
        let b = 0

        if (node.kind === 'SimplexNoise3D') {
          const sc = getNumParam(node, 'scale', 3.6) * 0.9
          const val = valueNoise2(u * sc * 2.2, v * sc * 0.9)
          r = mix(0.06, 0.95, val)
          g = mix(0.02, 0.88, val * val)
          b = mix(0.03, 0.82, val * val)
        } else if (node.kind === 'Voronoi') {
          const sc = getNumParam(node, 'scale', 4.0) * 0.8
          const jit = getNumParam(node, 'jitter', 0.92)
          const [cell, edge] = voronoi2(u * sc * 2.4, v * sc * 1.0, jit)
          const seam = 1 - clamp01(edge / 0.14)
          r = clamp01(cell * 0.35 + seam * 0.96)
          g = clamp01(cell * 0.08 + seam * 0.34)
          b = clamp01(cell * 0.1 + seam * 0.16)
        } else if (node.kind === 'FBM') {
          const sc = getNumParam(node, 'scale', 2.8)
          const oct = getNumParam(node, 'octaves', 4)
          const gain = getNumParam(node, 'gain', 0.52)
          const val = fbm2(u * sc * 2.4, v * sc * 1.0, oct, gain)
          r = mix(0.11, 0.94, val)
          g = mix(0.01, 0.16, val * val)
          b = mix(0.03, 0.24, val)
        } else if (node.kind === 'WaveBands') {
          const freq = getNumParam(node, 'freq', 7.0)
          const warp = getNumParam(node, 'warp', 0.9)
          const w = (valueNoise2(u * 4.5, v * 2.2) * 2 - 1) * warp
          const val = 0.5 + 0.5 * Math.sin((u * 1.8 + v * 0.65 + w * 0.3) * freq)
          r = mix(0.05, 0.88, val)
          g = mix(0.08, 0.92, val)
          b = mix(0.12, 0.96, val)
        } else if (node.kind === 'Checker') {
          const sc = getNumParam(node, 'scale', 6.0)
          const sh = getNumParam(node, 'sharpness', 0.92)
          const p = Math.sin(u * sc * Math.PI * 2.2) * Math.sin(v * sc * Math.PI)
          const w = mix(0.45, 0.03, sh)
          const t = clamp01((p + w) / (2 * w))
          const val = t * t * (3 - 2 * t)
          r = mix(0.08, 0.94, val)
          g = mix(0.07, 0.91, val)
          b = mix(0.09, 0.86, val)
        } else if (node.kind === 'ColorRamp') {
          const [rA, gA, bA] = hexToRgbTuple(getColorParam(node, 'colorA', '#1e0308'))
          const [rB, gB, bB] = hexToRgbTuple(getColorParam(node, 'colorB', '#dc1f3a'))
          const [rC, gC, bC] = hexToRgbTuple(getColorParam(node, 'colorC', '#f75c40'))
          const mid = getNumParam(node, 'mid', 0.5)
          if (u < mid) {
            const k = u / Math.max(mid, 0.001)
            r = mix(rA, rB, k)
            g = mix(gA, gB, k)
            b = mix(bA, bB, k)
          } else {
            const k = (u - mid) / Math.max(1 - mid, 0.001)
            r = mix(rB, rC, k)
            g = mix(gB, gC, k)
            b = mix(bB, bC, k)
          }
        } else if (node.kind === 'BeerLambertBlood') {
          const thick = getNumParam(node, 'thickness', 2.3)
          const scat = getNumParam(node, 'scatter', 0.9)
          const depth = (0.1 + u * 1.45) * thick
          const tr = Math.exp(-depth * 0.38)
          const tg = Math.exp(-depth * 4.8)
          const tb = Math.exp(-depth * 5.9)
          const rim = Math.pow(1 - v, 2.2) * scat * 0.45
          r = clamp01(tr * 0.95 + rim * 0.9)
          g = clamp01(tg * 0.45 + rim * 0.14)
          b = clamp01(tb * 0.45 + rim * 0.12)
        } else if (node.kind === 'Iridescence') {
          const str = getNumParam(node, 'strength', 0.9)
          const film = getNumParam(node, 'filmThickness', 2.6)
          const phase = (u * 1.5 + v * 0.35) * film * Math.PI
          r = clamp01((0.5 + 0.5 * Math.cos(phase)) * str)
          g = clamp01((0.5 + 0.5 * Math.cos(phase + 2.094)) * str)
          b = clamp01((0.5 + 0.5 * Math.cos(phase + 4.188)) * str)
        }

        const idx = (py * W + px) * 4
        data[idx] = Math.round(clamp01(r) * 255)
        data[idx + 1] = Math.round(clamp01(g) * 255)
        data[idx + 2] = Math.round(clamp01(b) * 255)
        data[idx + 3] = 255
      }
    }

    ctx.putImageData(img, 0, 0)
  }, [node.kind, node.params])

  return (
    <div className="node-preview-wrap">
      <canvas ref={canvasRef} width={W} height={H} className="node-preview-canvas" />
    </div>
  )
}
