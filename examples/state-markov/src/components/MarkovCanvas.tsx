import { useEffect, useRef } from 'react'
import type { MarkovStateDef } from '../model/markovPresets.ts'
import type { MarkovSolution } from '../wasm/markovWasm.ts'

export type VisualStyle = 'blackboard' | 'paper'

export interface NodePos {
  readonly x: number
  readonly y: number
}

export const JEWEL_PALETTE: readonly string[] = [
  '#58C4DD', // Sapphire Cyan
  '#F0AC5F', // Champagne Gold
  '#34D399', // Luminous Emerald
  '#FC6255', // Arterial Coral
  '#A78BFA', // Electric Violet
]

export const JEWEL_PALETTE_PAPER: readonly string[] = [
  '#147A96',
  '#B66A12',
  '#1E8255',
  '#C43B32',
  '#6D44B8',
]

const SUBSCRIPT_DIGITS = ['₀', '₁', '₂', '₃', '₄', '₅', '₆', '₇', '₈', '₉']

export function mathStateSymbol(idx: number): string {
  return `S${SUBSCRIPT_DIGITS[idx] ?? String(idx)}`
}

function hexToRgb(hex: string): readonly [number, number, number] {
  const clean = hex.replace('#', '')
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ]
}

function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex)
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`
}

/** Pre-bake soft radial glow sprite stamps so 2,200 additive particles gleam smoothly at 60fps. */
function buildGlowSprites(palette: readonly string[], isPaper: boolean): HTMLCanvasElement[] {
  return palette.map((hex) => {
    const sz = 24
    const c = document.createElement('canvas')
    c.width = sz
    c.height = sz
    const gctx = c.getContext('2d')
    if (gctx !== null) {
      const [r, g, b] = hexToRgb(hex)
      const grad = gctx.createRadialGradient(sz / 2, sz / 2, 0.5, sz / 2, sz / 2, sz / 2)
      if (isPaper) {
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.95)`)
        grad.addColorStop(0.42, `rgba(${r}, ${g}, ${b}, 0.42)`)
        grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`)
      } else {
        grad.addColorStop(0, `rgba(255, 252, 240, 0.98)`)
        grad.addColorStop(0.24, `rgba(${r}, ${g}, ${b}, 0.92)`)
        grad.addColorStop(0.58, `rgba(${r}, ${g}, ${b}, 0.28)`)
        grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`)
      }
      gctx.fillStyle = grad
      gctx.fillRect(0, 0, sz, sz)
    }
    return c
  })
}

/** Intersect ray from card center `(cx, cy)` along `(dx, dy)` with rounded card outer bounds `(hw, hh)`. */
function cardAnchorPoint(
  cx: number,
  cy: number,
  hw: number,
  hh: number,
  dx: number,
  dy: number,
  pad: number,
): readonly [number, number] {
  const ax = Math.abs(dx)
  const ay = Math.abs(dy)
  if (ax < 1e-6 && ay < 1e-6) return [cx + hw + pad, cy]
  const tx = ax > 1e-6 ? (hw + pad) / ax : Infinity
  const ty = ay > 1e-6 ? (hh + pad) / ay : Infinity
  const t = Math.min(tx, ty)
  return [cx + dx * t, cy + dy * t]
}

interface MarkovCanvasProps {
  readonly states: readonly MarkovStateDef[]
  readonly positions: readonly NodePos[]
  readonly matrix: Float64Array
  readonly solution: MarkovSolution | null
  readonly visualStyle: VisualStyle
  readonly selectedState: number
  readonly selectedEdge: readonly [number, number] | null
  readonly particleCount: number
  readonly cinematic: boolean
  readonly presetTitle: string
  readonly onSelectState: (index: number) => void
  readonly onSelectEdge: (row: number, col: number) => void
  readonly onMoveNode: (index: number, nx: number, ny: number) => void
}

interface ActiveEdgeGeom {
  readonly row: number
  readonly col: number
  readonly prob: number
  readonly flux: number
  readonly selfLoop: boolean
  readonly x0: number
  readonly y0: number
  readonly cx: number
  readonly cy: number
  readonly x1: number
  readonly y1: number
  readonly loopX: number
  readonly loopY: number
  readonly loopR: number
  readonly labelX: number
  readonly labelY: number
  readonly color: string
  readonly colorIdx: number
}

function quadPoint(
  t: number,
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
): readonly [number, number] {
  const mt = 1 - t
  return [
    mt * mt * x0 + 2 * mt * t * cx + t * t * x1,
    mt * mt * y0 + 2 * mt * t * cy + t * t * y1,
  ]
}

function quadTangent(
  t: number,
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
): readonly [number, number] {
  const dx = 2 * (1 - t) * (cx - x0) + 2 * t * (x1 - cx)
  const dy = 2 * (1 - t) * (cy - y0) + 2 * t * (y1 - cy)
  const len = Math.hypot(dx, dy) || 1
  return [dx / len, dy / len]
}

export function MarkovCanvas(props: MarkovCanvasProps) {
  const { states, positions, onSelectState, onSelectEdge, onMoveNode } = props

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const propsRef = useRef(props)
  propsRef.current = props

  const dragRef = useRef<{ idx: number; offsetX: number; offsetY: number } | null>(null)
  const edgeGeomsRef = useRef<ActiveEdgeGeom[]>([])
  const cardDimsRef = useRef<{ w: number; h: number }>({ w: 176, h: 102 })
  const smoothPiRef = useRef<Float64Array>(new Float64Array(16))

  const particleRef = useRef<{
    count: number
    edgeIdx: Int32Array
    t: Float32Array
    speed: Float32Array
    size: Float32Array
    jitter: Float32Array
  } | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas === null) return
    const ctx = canvas.getContext('2d')
    if (ctx === null) return

    const darkSprites = buildGlowSprites(JEWEL_PALETTE, false)
    const paperSprites = buildGlowSprites(JEWEL_PALETTE_PAPER, true)

    let rafId = 0
    let lastTime = performance.now()
    let rng = 0x51a7_c0de >>> 0
    const nextRand = (): number => {
      rng ^= rng << 13
      rng ^= rng >>> 17
      rng ^= rng << 5
      return ((rng >>> 0) % 100_000) / 100_000
    }

    const ensureParticles = (count: number) => {
      if (particleRef.current !== null && particleRef.current.count === count) {
        return particleRef.current
      }
      const edgeIdx = new Int32Array(count)
      const t = new Float32Array(count)
      const speed = new Float32Array(count)
      const size = new Float32Array(count)
      const jitter = new Float32Array(count)
      for (let i = 0; i < count; i++) {
        edgeIdx[i] = -1
        t[i] = nextRand()
        speed[i] = 0.19 + nextRand() * 0.28
        size[i] = 2.6 + nextRand() * 3.4
        jitter[i] = (nextRand() - 0.5) * 6.5
      }
      particleRef.current = { count, edgeIdx, t, speed, size, jitter }
      return particleRef.current
    }

    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = Math.max(1, Math.floor(rect.width * dpr))
      const h = Math.max(1, Math.floor(rect.height * dpr))
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(canvas)

    const cdf = new Float64Array(64)

    const pickEdgeByFlux = (edgeCount: number): number => {
      if (edgeCount <= 0) return -1
      const total = cdf[edgeCount - 1] ?? 0
      if (total <= 1e-9) return Math.floor(nextRand() * edgeCount)
      const r = nextRand() * total
      let lo = 0
      let hi = edgeCount - 1
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if ((cdf[mid] ?? 0) < r) lo = mid + 1
        else hi = mid
      }
      return lo
    }

    const renderFrame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000))
      lastTime = now
      const p = propsRef.current
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const W = canvas.width / dpr
      const H = canvas.height / dpr
      const isPaper = p.visualStyle === 'paper'
      const jewels = isPaper ? JEWEL_PALETTE_PAPER : JEWEL_PALETTE
      const sprites = isPaper ? paperSprites : darkSprites
      const bgHex = isPaper ? '#F8F5EE' : '#080B11'
      const inkHex = isPaper ? '#171C24' : '#EFF3F8'
      const mutedInk = isPaper ? 'rgba(23, 28, 36, 0.58)' : 'rgba(153, 168, 188, 0.85)'
      const subtleInk = isPaper ? 'rgba(23, 28, 36, 0.42)' : 'rgba(100, 116, 139, 0.88)'
      const n = p.states.length

      // Responsive card dimensions scaled gently to viewport
      const cardW = Math.round(Math.max(178, Math.min(194, W * 0.152)))
      const cardH = Math.round(cardW * 0.55)
      cardDimsRef.current = { w: cardW, h: cardH }
      const hw = cardW * 0.5
      const hh = cardH * 0.5

      ctx.save()
      ctx.scale(dpr, dpr)

      // 1. Atmospheric Obsidian Micro-Dot Blackboard + Volumetric Studio Glows
      ctx.fillStyle = bgHex
      ctx.fillRect(0, 0, W, H)

      if (!isPaper) {
        const aura1 = ctx.createRadialGradient(W * 0.46, H * 0.44, 20, W * 0.46, H * 0.44, Math.max(W, H) * 0.52)
        aura1.addColorStop(0, 'rgba(88, 196, 221, 0.11)')
        aura1.addColorStop(0.5, 'rgba(167, 139, 250, 0.04)')
        aura1.addColorStop(1, 'rgba(8, 11, 17, 0)')
        ctx.fillStyle = aura1
        ctx.fillRect(0, 0, W, H)

        const aura2 = ctx.createRadialGradient(W * 0.8, H * 0.68, 10, W * 0.8, H * 0.68, Math.max(W, H) * 0.36)
        aura2.addColorStop(0, 'rgba(52, 211, 153, 0.085)')
        aura2.addColorStop(1, 'rgba(8, 11, 17, 0)')
        ctx.fillStyle = aura2
        ctx.fillRect(0, 0, W, H)
      }

      // Precision dual-scale micro-dot grid (24px minor / 96px major)
      const dotStep = 24
      const minorColor = isPaper ? 'rgba(23, 28, 36, 0.12)' : 'rgba(138, 168, 206, 0.14)'
      const majorColor = isPaper ? 'rgba(20, 122, 150, 0.28)' : 'rgba(88, 196, 221, 0.32)'
      for (let gy = 12; gy < H; gy += dotStep) {
        const isMajorY = Math.round((gy - 12) / dotStep) % 4 === 0
        for (let gx = 12; gx < W; gx += dotStep) {
          const isMajor = isMajorY && Math.round((gx - 12) / dotStep) % 4 === 0
          ctx.fillStyle = isMajor ? majorColor : minorColor
          ctx.beginPath()
          ctx.arc(gx, gy, isMajor ? 1.5 : 0.85, 0, Math.PI * 2)
          ctx.fill()
        }
      }

      if (!isPaper) {
        const vig = ctx.createRadialGradient(W * 0.5, H * 0.48, Math.min(W, H) * 0.3, W * 0.5, H * 0.48, Math.max(W, H) * 0.72)
        vig.addColorStop(0, 'rgba(2, 4, 9, 0)')
        vig.addColorStop(1, 'rgba(2, 4, 9, 0.58)')
        ctx.fillStyle = vig
        ctx.fillRect(0, 0, W, H)
      }

      // Smoothly interpolate exact stationary distribution pi_i for silky animations
      const smoothPi = smoothPiRef.current
      const timeS = now * 0.001
      const padTop = p.cinematic ? 156 : 94
      const padBot = p.cinematic ? 156 : 102
      const padX = Math.max(hw + 52, W * 0.085)
      const usableW = Math.max(100, W - padX * 2)
      const usableH = Math.max(100, H - padTop - padBot)

      const screenPos: { x: number; y: number }[] = []
      let cxAll = 0
      let cyAll = 0
      for (let i = 0; i < n; i++) {
        const np = p.positions[i] ?? { x: 0.5, y: 0.5 }
        const sx = padX + ((np.x - 0.12) / 0.76) * usableW
        const sy = padTop + ((np.y - 0.18) / 0.64) * usableH
        screenPos.push({
          x: Math.max(hw + 46, Math.min(W - hw - 46, sx)),
          y: Math.max(padTop + hh * 0.55, Math.min(H - padBot - hh * 0.55, sy)),
        })
        cxAll += screenPos[i]!.x
        cyAll += screenPos[i]!.y
        const targetPi = p.solution?.stationary[i] ?? 1 / Math.max(1, n)
        const prevPi = smoothPi[i] ?? targetPi
        smoothPi[i] = prevPi === 0 ? targetPi : prevPi + (targetPi - prevPi) * Math.min(1, dt * 8)
      }
      cxAll /= Math.max(1, n)
      cyAll /= Math.max(1, n)

      // 2. Curved Bezier & Self-Loop Geometries anchored cleanly on monolith card borders
      const edges: ActiveEdgeGeom[] = []
      let fluxAcc = 0
      for (let r = 0; r < n; r++) {
        const pi = p.solution?.stationary[r] ?? 1 / Math.max(1, n)
        const src = screenPos[r] ?? { x: W * 0.5, y: H * 0.5 }
        const colorIdx = r % jewels.length
        const color = jewels[colorIdx] ?? '#58C4DD'
        for (let c = 0; c < n; c++) {
          const prob = p.matrix[r * n + c] ?? 0
          if (prob <= 0.004) continue
          const flux = Math.max(0.0005, pi * prob)
          if (r === c) {
            const ox = src.x - cxAll
            const oy = src.y - cyAll
            const olen = Math.hypot(ox, oy) || 1
            const nx = ox / olen
            const ny = oy / olen
            const [ax, ay] = cardAnchorPoint(src.x, src.y, hw, hh, nx, ny, 1)
            const loopR = 16 + prob * 10
            const loopX = ax + nx * (loopR * 0.66)
            const loopY = ay + ny * (loopR * 0.66)
            edges.push({
              row: r,
              col: c,
              prob,
              flux,
              selfLoop: true,
              x0: ax,
              y0: ay,
              cx: loopX,
              cy: loopY,
              x1: ax,
              y1: ay,
              loopX,
              loopY,
              loopR,
              labelX: loopX + nx * (loopR + 10),
              labelY: loopY + ny * (loopR + 10),
              color,
              colorIdx,
            })
          } else {
            const dst = screenPos[c] ?? { x: W * 0.5, y: H * 0.5 }
            const dx = dst.x - src.x
            const dy = dst.y - src.y
            const dist = Math.hypot(dx, dy) || 1
            const ux = dx / dist
            const uy = dy / dist
            const px = -uy
            const py = ux
            const hasReverse = (p.matrix[c * n + r] ?? 0) > 0.004
            const curveSign = hasReverse ? 1 : r < c ? 0.5 : -0.5
            const bend = Math.min(82, Math.max(30, dist * 0.21)) * curveSign
            const mx = (src.x + dst.x) * 0.5 + px * bend
            const my = (src.y + dst.y) * 0.5 + py * bend

            const [x0, y0] = cardAnchorPoint(src.x, src.y, hw, hh, mx - src.x, my - src.y, 4)
            const [x1, y1] = cardAnchorPoint(dst.x, dst.y, hw, hh, mx - dst.x, my - dst.y, 8)
            const [lx, ly] = quadPoint(0.48, x0, y0, mx, my, x1, y1)

            edges.push({
              row: r,
              col: c,
              prob,
              flux,
              selfLoop: false,
              x0,
              y0,
              cx: mx,
              cy: my,
              x1,
              y1,
              loopX: 0,
              loopY: 0,
              loopR: 0,
              labelX: lx,
              labelY: ly,
              color,
              colorIdx,
            })
          }
          fluxAcc += flux
          cdf[edges.length - 1] = fluxAcc
        }
      }
      edgeGeomsRef.current = edges

      // 3. Layered Luminous Weighted Probability Arcs + Crisp Directional Arrowheads
      for (let i = 0; i < edges.length; i++) {
        const e = edges[i]
        if (e === undefined) continue
        const isSel =
          (p.selectedEdge !== null && p.selectedEdge[0] === e.row && p.selectedEdge[1] === e.col) ||
          (p.selectedEdge === null && p.selectedState === e.row && !p.cinematic)

        const fluxStrength = Math.min(1, e.flux * 4.8)
        const baseAlpha = isSel
          ? 0.88
          : isPaper
            ? 0.22 + fluxStrength * 0.5
            : 0.2 + fluxStrength * 0.56
        const strokeWidth = (isSel ? 2.2 : 1.15) + fluxStrength * 3.2

        ctx.save()
        // Outer luminous bloom halo on dark obsidian
        if (!isPaper && (isSel || e.flux > 0.04)) {
          ctx.strokeStyle = hexToRgba(e.color, isSel ? 0.24 : 0.1 + fluxStrength * 0.14)
          ctx.lineWidth = strokeWidth * 3.4
          ctx.lineCap = 'round'
          ctx.beginPath()
          if (e.selfLoop) ctx.arc(e.loopX, e.loopY, e.loopR, 0, Math.PI * 2)
          else {
            ctx.moveTo(e.x0, e.y0)
            ctx.quadraticCurveTo(e.cx, e.cy, e.x1, e.y1)
          }
          ctx.stroke()
        }

        // Core weighted probability filament
        ctx.strokeStyle = hexToRgba(e.color, baseAlpha)
        ctx.lineWidth = strokeWidth
        ctx.lineCap = 'round'
        ctx.beginPath()
        if (e.selfLoop) ctx.arc(e.loopX, e.loopY, e.loopR, 0, Math.PI * 2)
        else {
          ctx.moveTo(e.x0, e.y0)
          ctx.quadraticCurveTo(e.cx, e.cy, e.x1, e.y1)
        }
        ctx.stroke()

        // Crisp directional arrowhead + arrival socket ring
        if (!e.selfLoop) {
          const [tx, ty] = quadTangent(0.98, e.x0, e.y0, e.cx, e.cy, e.x1, e.y1)
          const headLen = 8 + Math.min(3.5, strokeWidth * 0.65)
          ctx.fillStyle = hexToRgba(e.color, Math.min(1, baseAlpha + 0.16))
          ctx.beginPath()
          ctx.moveTo(e.x1 + tx * 2.5, e.y1 + ty * 2.5)
          ctx.lineTo(e.x1 - tx * headLen + ty * (headLen * 0.44), e.y1 - ty * headLen - tx * (headLen * 0.44))
          ctx.lineTo(e.x1 - tx * headLen - ty * (headLen * 0.44), e.y1 - ty * headLen + tx * (headLen * 0.44))
          ctx.closePath()
          ctx.fill()
        }
        ctx.restore()
      }

      // 4. Stream 2,200 Additive Luminous Probability Particles along Exact Blood WASM Stationary Flux!
      const pt = ensureParticles(p.particleCount)
      const edgeCount = edges.length
      if (edgeCount > 0) {
        ctx.save()
        if (!isPaper) {
          ctx.globalCompositeOperation = 'lighter'
        }
        for (let i = 0; i < pt.count; i++) {
          let ei = pt.edgeIdx[i] ?? -1
          let tVal = pt.t[i] ?? 0
          if (ei < 0 || ei >= edgeCount) {
            ei = pickEdgeByFlux(edgeCount)
            pt.edgeIdx[i] = ei
          }
          const e = edges[ei]
          if (e === undefined) continue

          const vel = (pt.speed[i] ?? 0.28) * (0.74 + Math.min(1.5, e.prob * 1.35))
          tVal += dt * vel
          if (tVal >= 1.0) {
            tVal -= 1.0
            ei = pickEdgeByFlux(edgeCount)
            pt.edgeIdx[i] = ei
          }
          pt.t[i] = tVal

          const curEdge = edges[ei]
          if (curEdge === undefined) continue
          const jit = pt.jitter[i] ?? 0
          const sz = pt.size[i] ?? 3.6

          let px = 0
          let py = 0
          let tx = 1
          let ty = 0
          if (curEdge.selfLoop) {
            const ang = tVal * Math.PI * 2
            const rJit = curEdge.loopR + jit * 0.42
            px = curEdge.loopX + Math.cos(ang) * rJit
            py = curEdge.loopY + Math.sin(ang) * rJit
            tx = -Math.sin(ang)
            ty = Math.cos(ang)
          } else {
            const [bx, by] = quadPoint(tVal, curEdge.x0, curEdge.y0, curEdge.cx, curEdge.cy, curEdge.x1, curEdge.y1)
            const [ttx, tty] = quadTangent(tVal, curEdge.x0, curEdge.y0, curEdge.cx, curEdge.cy, curEdge.x1, curEdge.y1)
            const spread = Math.sin(tVal * Math.PI) * jit
            px = bx - tty * spread
            py = by + ttx * spread
            tx = ttx
            ty = tty
          }

          const fade = Math.sin(tVal * Math.PI)
          const alpha = isPaper ? 0.28 + fade * 0.54 : 0.22 + fade * 0.64

          // Subtle luminous directional comet wake on the brightest ~25% of particles
          if (!isPaper && (i & 3) === 0 && fade > 0.2) {
            ctx.strokeStyle = hexToRgba(curEdge.color, alpha * 0.48)
            ctx.lineWidth = 1.25
            ctx.beginPath()
            ctx.moveTo(px - tx * 7.5, py - ty * 7.5)
            ctx.lineTo(px, py)
            ctx.stroke()
          }

          const sprite = sprites[curEdge.colorIdx]
          if (sprite !== undefined) {
            const drawSz = sz * (0.78 + fade * 0.65)
            ctx.globalAlpha = alpha
            ctx.drawImage(sprite, px - drawSz, py - drawSz, drawSz * 2, drawSz * 2)
          }
        }
        ctx.restore()
      }

      // 5. Smoked-Glass Equilibrium Monolith State Cards (Circular pi_i Ring + Exact vs Empirical Bars)
      for (let i = 0; i < n; i++) {
        const st = p.states[i]
        const pos = screenPos[i]
        if (st === undefined || pos === undefined) continue
        const pi = smoothPi[i] ?? p.solution?.stationary[i] ?? 1 / Math.max(1, n)
        const emp = p.solution?.empirical[i] ?? pi
        const isSel = i === p.selectedState && !p.cinematic
        const accent = jewels[i % jewels.length] ?? '#58C4DD'
        const x = pos.x - hw
        const y = pos.y - hh
        const rad = 14

        ctx.save()

        // Atmospheric colored optical floor glow proportional to stationary mass pi_i
        if (!isPaper) {
          const glowR = cardW * (0.64 + pi * 0.55)
          const halo = ctx.createRadialGradient(pos.x, pos.y + 4, 14, pos.x, pos.y + 4, glowR)
          halo.addColorStop(0, hexToRgba(accent, isSel ? 0.24 : 0.11 + pi * 0.22))
          halo.addColorStop(1, hexToRgba(accent, 0))
          ctx.fillStyle = halo
          ctx.beginPath()
          ctx.arc(pos.x, pos.y + 4, glowR, 0, Math.PI * 2)
          ctx.fill()
        }

        // Card drop shadow + multi-stop smoked-glass body
        ctx.shadowColor = isPaper ? 'rgba(16, 24, 40, 0.11)' : 'rgba(0, 0, 0, 0.62)'
        ctx.shadowBlur = isPaper ? 18 : 26
        ctx.shadowOffsetY = 10

        const bodyGrad = ctx.createLinearGradient(x, y, x + cardW, y + cardH)
        if (isPaper) {
          bodyGrad.addColorStop(0, 'rgba(255, 255, 255, 0.97)')
          bodyGrad.addColorStop(1, 'rgba(246, 243, 236, 0.96)')
        } else {
          bodyGrad.addColorStop(0, 'rgba(20, 28, 43, 0.93)')
          bodyGrad.addColorStop(1, 'rgba(10, 14, 22, 0.96)')
        }
        ctx.fillStyle = bodyGrad
        ctx.beginPath()
        ctx.roundRect(x, y, cardW, cardH, rad)
        ctx.fill()

        ctx.shadowColor = 'transparent'
        ctx.shadowBlur = 0
        ctx.shadowOffsetY = 0

        // Diagonal optical glass sheen
        const sheen = ctx.createLinearGradient(x, y, x + cardW * 0.72, y + cardH)
        sheen.addColorStop(0, isPaper ? 'rgba(255,255,255,0.45)' : 'rgba(218, 240, 255, 0.085)')
        sheen.addColorStop(0.38, isPaper ? 'rgba(255,255,255,0.05)' : 'rgba(184, 228, 255, 0.015)')
        sheen.addColorStop(1, 'rgba(0,0,0,0)')
        ctx.fillStyle = sheen
        ctx.beginPath()
        ctx.roundRect(x + 1, y + 1, cardW - 2, cardH - 2, rad - 1)
        ctx.fill()

        // Colored hairline outer border
        ctx.strokeStyle = isSel ? accent : hexToRgba(accent, isPaper ? 0.55 : 0.62)
        ctx.lineWidth = isSel ? 1.9 : 1.25
        ctx.beginPath()
        ctx.roundRect(x, y, cardW, cardH, rad)
        ctx.stroke()

        // Inner top specular bevel rim + colored top catchlight
        const bevelGrad = ctx.createLinearGradient(x, y, x, y + cardH)
        bevelGrad.addColorStop(0, isPaper ? 'rgba(255,255,255,0.9)' : 'rgba(220, 242, 255, 0.25)')
        bevelGrad.addColorStop(0.35, 'rgba(220, 242, 255, 0.03)')
        bevelGrad.addColorStop(1, 'rgba(0, 0, 0, 0.16)')
        ctx.strokeStyle = bevelGrad
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.roundRect(x + 1.2, y + 1.2, cardW - 2.4, cardH - 2.4, rad - 1.2)
        ctx.stroke()

        ctx.strokeStyle = hexToRgba(accent, isPaper ? 0.48 : 0.85)
        ctx.lineWidth = 1.8
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(x + 20, y + 0.8)
        ctx.lineTo(x + cardW - 20, y + 0.8)
        ctx.stroke()

        // --- LEFT BAY: Luminous Circular Equilibrium Progress Ring (pi_i + Monte Carlo dashed ring) ---
        const ringCx = x + 36
        const ringCy = pos.y + 1
        const ringR = Math.min(24, hh - 18)
        const pulse = 1 + Math.sin(timeS * 2.4 + i * 1.3) * 0.025

        // Recessed circular dark optical well
        ctx.fillStyle = isPaper ? 'rgba(20, 28, 42, 0.05)' : 'rgba(4, 7, 12, 0.72)'
        ctx.beginPath()
        ctx.arc(ringCx, ringCy, ringR + 5, 0, Math.PI * 2)
        ctx.fill()

        // Outer dashed Monte Carlo empirical ring (pi_hat_i)
        ctx.strokeStyle = isPaper ? 'rgba(23, 28, 36, 0.26)' : 'rgba(226, 236, 248, 0.26)'
        ctx.lineWidth = 1.15
        ctx.setLineDash([2.8, 3.2])
        ctx.beginPath()
        ctx.arc(ringCx, ringCy, ringR + 4, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * Math.min(1, emp))
        ctx.stroke()
        ctx.setLineDash([])

        // Base ring track
        ctx.strokeStyle = isPaper ? 'rgba(23, 28, 36, 0.1)' : 'rgba(226, 236, 248, 0.1)'
        ctx.lineWidth = 3.2
        ctx.beginPath()
        ctx.arc(ringCx, ringCy, ringR, 0, Math.PI * 2)
        ctx.stroke()

        // Luminous exact Blood WASM pi_i progress arc
        const arcEnd = -Math.PI * 0.5 + Math.PI * 2 * Math.min(1, pi)
        if (!isPaper) {
          ctx.strokeStyle = hexToRgba(accent, 0.34)
          ctx.lineWidth = 6.5
          ctx.lineCap = 'round'
          ctx.beginPath()
          ctx.arc(ringCx, ringCy, ringR, -Math.PI * 0.5, arcEnd)
          ctx.stroke()
        }
        ctx.strokeStyle = accent
        ctx.lineWidth = 3.3
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.arc(ringCx, ringCy, ringR, -Math.PI * 0.5, arcEnd)
        ctx.stroke()

        // Bright ring tip bead
        const tipX = ringCx + Math.cos(arcEnd) * ringR
        const tipY = ringCy + Math.sin(arcEnd) * ringR
        ctx.fillStyle = isPaper ? accent : '#FFFDF5'
        ctx.beginPath()
        ctx.arc(tipX, tipY, 2.4 * pulse, 0, Math.PI * 2)
        ctx.fill()

        // Centered exact pi_i percentage inside ring
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillStyle = inkHex
        ctx.font = '600 10.5px "IBM Plex Mono", monospace'
        ctx.fillText(`${(pi * 100).toFixed(1)}%`, ringCx, ringCy - 1)
        ctx.fillStyle = accent
        ctx.font = 'italic 600 9.5px "STIX Two Text", Georgia, serif'
        ctx.fillText(`π${SUBSCRIPT_DIGITS[i] ?? i}`, ringCx, ringCy + 10.5)

        // --- RIGHT BAY: Editorial Label, Role & Live Exact-vs-Empirical Convergence Bar ---
        const rx = x + 70
        const rw = cardW - 82

        ctx.textAlign = 'left'
        ctx.textBaseline = 'alphabetic'
        ctx.fillStyle = accent
        ctx.font = 'italic 600 12px "STIX Two Text", Georgia, serif'
        ctx.fillText(mathStateSymbol(i), rx, y + 25)

        ctx.fillStyle = inkHex
        ctx.font = '600 12.5px "STIX Two Text", Georgia, serif'
        ctx.fillText(st.label, rx + 20, y + 25)

        ctx.fillStyle = mutedInk
        ctx.font = 'italic 400 10.5px "STIX Two Text", Georgia, serif'
        ctx.fillText(st.role, rx, y + 41)

        // Recessed mini equilibrium comparison bar (Exact Blood WASM pi vs 20k MC pi_hat)
        const wellY = y + 51
        const wellH = 38
        ctx.fillStyle = isPaper ? 'rgba(20, 28, 42, 0.045)' : 'rgba(4, 7, 12, 0.68)'
        ctx.strokeStyle = isPaper ? 'rgba(20, 28, 42, 0.08)' : 'rgba(148, 178, 214, 0.14)'
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.roundRect(rx, wellY, rw, wellH, 6)
        ctx.fill()
        ctx.stroke()

        const barX = rx + 7
        const barW = rw - 14
        const barY = wellY + 12
        const barScale = 1.95
        ctx.fillStyle = isPaper ? 'rgba(23, 28, 36, 0.09)' : 'rgba(226, 236, 248, 0.09)'
        ctx.beginPath()
        ctx.roundRect(barX, barY, barW, 5.5, 2.75)
        ctx.fill()

        const piBarW = Math.max(3, Math.min(barW, pi * barScale * barW))
        ctx.fillStyle = accent
        ctx.beginPath()
        ctx.roundRect(barX, barY, piBarW, 5.5, 2.75)
        ctx.fill()

        // Crisp vertical empirical Monte Carlo marker tick (pi_hat)
        const empTickX = barX + Math.min(barW - 1, emp * barScale * barW)
        ctx.fillStyle = isPaper ? '#171C24' : '#F8D064'
        ctx.fillRect(empTickX - 1, barY - 2, 2, 9.5)

        ctx.font = '500 8.4px "IBM Plex Mono", monospace'
        ctx.fillStyle = subtleInk
        ctx.fillText(`π̂ ${(emp * 100).toFixed(1)}%`, barX, wellY + 31)
        const deltaPct = Math.abs(pi - emp) * 100
        ctx.textAlign = 'right'
        ctx.fillStyle = deltaPct < 1.2 ? (isPaper ? '#1E8255' : '#34D399') : mutedInk
        ctx.fillText(`Δ${deltaPct.toFixed(1)}%`, barX + barW, wellY + 31)

        ctx.restore()
      }

      // 6. Crisp Beveled Smoked-Glass Edge Probability Pills (drawn above cards for zero occlusion)
      ctx.font = '500 10px "IBM Plex Mono", monospace'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      for (let i = 0; i < edges.length; i++) {
        const e = edges[i]
        if (e === undefined) continue
        const isSel = p.selectedEdge !== null && p.selectedEdge[0] === e.row && p.selectedEdge[1] === e.col
        if (!isSel && e.prob < 0.14 && e.row !== p.selectedState) continue
        const txt = e.prob.toFixed(2)
        const tw = 38
        const th = 19
        ctx.save()
        ctx.fillStyle = isSel ? e.color : isPaper ? '#FAF8F3' : 'rgba(9, 13, 21, 0.94)'
        ctx.strokeStyle = isSel ? e.color : hexToRgba(e.color, isPaper ? 0.5 : 0.56)
        ctx.lineWidth = isSel ? 1.4 : 1.0
        ctx.beginPath()
        ctx.roundRect(e.labelX - tw * 0.5, e.labelY - th * 0.5, tw, th, 9.5)
        ctx.fill()
        ctx.stroke()
        ctx.fillStyle = isSel ? (isPaper ? '#FAF8F3' : '#080B11') : inkHex
        ctx.fillText(txt, e.labelX, e.labelY + 0.5)
        ctx.restore()
      }

      // 7. Frameless ?cinematic=1 Editorial Equation Banner + Equilibrium Convergence Ribbon
      if (p.cinematic) {
        ctx.save()
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillStyle = inkHex
        ctx.font = 'italic 500 22px "STIX Two Text", Georgia, serif'
        ctx.fillText('π P = π   ·   Φᵢⱼ = πᵢ · Pᵢⱼ', W * 0.5, 36)

        ctx.fillStyle = mutedInk
        ctx.font = '500 11px "IBM Plex Mono", monospace'
        const solText =
          p.solution !== null
            ? `${p.presetTitle} · BLOOD WASM ${p.solution.solveMs.toFixed(2)} ms · ‖πP−π‖₁ = ${p.solution.l1Residual.toExponential(1)} · ${p.particleCount.toLocaleString()} PARTICLES · 20,000 MC STEPS`
            : `${p.presetTitle} · BLOOD WASM MARKOV EQUILIBRIUM`
        ctx.fillText(solText, W * 0.5, 62)

        // Bottom whisper-quiet smoked-glass equilibrium summary ribbon
        const stripW = Math.min(W - 64, 1220)
        const stripH = 52
        const stripX = (W - stripW) * 0.5
        const stripY = H - stripH - 20
        ctx.fillStyle = isPaper ? 'rgba(255,255,255,0.9)' : 'rgba(12, 17, 27, 0.86)'
        ctx.strokeStyle = isPaper ? 'rgba(23, 28, 36, 0.14)' : 'rgba(156, 188, 224, 0.22)'
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.roundRect(stripX, stripY, stripW, stripH, 13)
        ctx.fill()
        ctx.stroke()

        const colStep = stripW / Math.max(1, n)
        for (let i = 0; i < n; i++) {
          const st = p.states[i]
          if (st === undefined) continue
          const cellLeft = stripX + colStep * i + 16
          const cellRight = stripX + colStep * (i + 1) - 16
          const bw = cellRight - cellLeft
          const pi = p.solution?.stationary[i] ?? 0
          const emp = p.solution?.empirical[i] ?? 0
          const accent = jewels[i % jewels.length] ?? '#58C4DD'

          ctx.fillStyle = accent
          ctx.beginPath()
          ctx.arc(cellLeft + 4, stripY + 18, 3.6, 0, Math.PI * 2)
          ctx.fill()

          ctx.textAlign = 'left'
          ctx.fillStyle = inkHex
          ctx.font = '600 11.5px "STIX Two Text", Georgia, serif'
          ctx.fillText(`${mathStateSymbol(i)} ${st.label}`, cellLeft + 13, stripY + 18)

          ctx.textAlign = 'right'
          ctx.fillStyle = accent
          ctx.font = '600 10px "IBM Plex Mono", monospace'
          ctx.fillText(`${(pi * 100).toFixed(1)}%`, cellRight - 52, stripY + 18)
          ctx.fillStyle = mutedInk
          ctx.font = '400 9.5px "IBM Plex Mono", monospace'
          ctx.fillText(`π̂ ${(emp * 100).toFixed(1)}%`, cellRight, stripY + 18)

          ctx.fillStyle = isPaper ? 'rgba(23,28,36,0.09)' : 'rgba(226,236,248,0.09)'
          ctx.beginPath()
          ctx.roundRect(cellLeft, stripY + 34, bw, 5, 2.5)
          ctx.fill()
          ctx.fillStyle = accent
          ctx.beginPath()
          ctx.roundRect(cellLeft, stripY + 34, Math.max(3, Math.min(bw, pi * 1.9 * bw)), 5, 2.5)
          ctx.fill()
          ctx.fillStyle = isPaper ? '#171C24' : '#F8D064'
          ctx.fillRect(cellLeft + Math.min(bw - 1, emp * 1.9 * bw) - 1, stripY + 32, 2, 9)
        }
        ctx.restore()
      } else {
        ctx.fillStyle = mutedInk
        ctx.font = 'italic 400 12px "STIX Two Text", Georgia, serif'
        ctx.textAlign = 'left'
        ctx.fillText(
          'Drag smoked-glass monoliths · Click transition pills to tune Pᵢⱼ · Gold ticks show 20,000-step Blood WASM Monte Carlo π̂',
          22,
          H - 18,
        )
      }

      ctx.restore()
      rafId = window.requestAnimationFrame(renderFrame)
    }

    rafId = window.requestAnimationFrame(renderFrame)
    return () => {
      window.cancelAnimationFrame(rafId)
      ro.disconnect()
    }
  }, [])

  const getLocalCoords = (e: React.PointerEvent<HTMLCanvasElement>): { x: number; y: number; w: number; h: number } => {
    const rect = e.currentTarget.getBoundingClientRect()
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      w: Math.max(1, rect.width),
      h: Math.max(1, rect.height),
    }
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { x, y, w, h } = getLocalCoords(e)
    const { w: cardW, h: cardH } = cardDimsRef.current
    const hw = cardW * 0.5
    const hh = cardH * 0.5
    const padTop = propsRef.current.cinematic ? 156 : 94
    const padBot = propsRef.current.cinematic ? 156 : 102
    const padX = Math.max(hw + 52, w * 0.085)
    const usableW = Math.max(100, w - padX * 2)
    const usableH = Math.max(100, h - padTop - padBot)

    for (const eg of edgeGeomsRef.current) {
      if (Math.abs(x - eg.labelX) <= 22 && Math.abs(y - eg.labelY) <= 13) {
        onSelectState(eg.row)
        onSelectEdge(eg.row, eg.col)
        return
      }
    }
    for (let i = states.length - 1; i >= 0; i--) {
      const pos = positions[i]
      if (pos === undefined) continue
      const sx = Math.max(hw + 46, Math.min(w - hw - 46, padX + ((pos.x - 0.12) / 0.76) * usableW))
      const sy = Math.max(padTop + hh * 0.55, Math.min(h - padBot - hh * 0.55, padTop + ((pos.y - 0.18) / 0.64) * usableH))
      if (Math.abs(x - sx) <= hw + 4 && Math.abs(y - sy) <= hh + 4) {
        onSelectState(i)
        dragRef.current = { idx: i, offsetX: sx - x, offsetY: sy - y }
        e.currentTarget.setPointerCapture(e.pointerId)
        return
      }
    }
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current === null) return
    const { x, y, w, h } = getLocalCoords(e)
    const { w: cardW } = cardDimsRef.current
    const padTop = propsRef.current.cinematic ? 156 : 94
    const padBot = propsRef.current.cinematic ? 156 : 102
    const padX = Math.max(cardW * 0.5 + 52, w * 0.085)
    const usableW = Math.max(100, w - padX * 2)
    const usableH = Math.max(100, h - padTop - padBot)
    const nx = Math.max(0.12, Math.min(0.88, 0.12 + ((x + dragRef.current.offsetX - padX) / usableW) * 0.76))
    const ny = Math.max(0.18, Math.min(0.82, 0.18 + ((y + dragRef.current.offsetY - padTop) / usableH) * 0.64))
    onMoveNode(dragRef.current.idx, nx, ny)
  }

  const handlePointerUp = () => {
    dragRef.current = null
  }

  return (
    <canvas
      ref={canvasRef}
      className="flow-canvas"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    />
  )
}
