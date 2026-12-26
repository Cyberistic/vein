import { useEffect, useRef } from 'react'
import {
  clamp01,
  evalChecker,
  evalCircleMask,
  evalStripeMask,
  fbm2D,
  fract,
  mapUv,
  type ShaderNodeKind,
  type ShaderParams,
  type ViewportMode,
} from '../model/shaderGraph.ts'

interface NodePreviewCanvasProps {
  readonly kind: ShaderNodeKind
  readonly params: ShaderParams
  readonly mode: ViewportMode
}

const PREVIEW_SIZE = 96

function srgbByte(linear: number): number {
  const c = Math.pow(clamp01(linear), 1 / 2.2)
  return Math.max(0, Math.min(255, Math.round(c * 255)))
}

function evalSurfaceAlbedo(
  u: number,
  v: number,
  params: ShaderParams,
  mode: ViewportMode,
): readonly [number, number, number] {
  const [mu, mv] = mapUv(u, v, params)
  if (mode === 'checker') {
    const chk = evalChecker(mu, mv, params.checkerScale)
    const noi = fbm2D(mu * params.noiseScale, mv * params.noiseScale)
    const vein = 1 - Math.abs(noi * 2 - 1)
    // Smoked obsidian calibration tiles -> deep viscous arterial blood & venous oxblood
    const darkR = 0.022 + 0.01 * noi
    const darkG = 0.005 + 0.003 * noi
    const darkB = 0.008 + 0.004 * noi
    const lightR = 0.22 - 0.04 * noi
    const lightG = 0.035 - 0.01 * noi
    const lightB = 0.048 - 0.01 * noi
    const cr = darkR + (lightR - darkR) * chk
    const cg = darkG + (lightG - darkG) * chk
    const cb = darkB + (lightB - darkB) * chk
    const bloodR = 0.06 + 0.44 * noi + 0.28 * Math.pow(vein, 3)
    const bloodG = 0.002 + 0.006 * noi + 0.014 * Math.pow(vein, 3)
    const bloodB = 0.004 + 0.010 * noi + 0.020 * Math.pow(vein, 3)
    const f = params.mixFactor
    return [cr * (1 - f) + bloodR * f, cg * (1 - f) + bloodG * f, cb * (1 - f) + bloodB * f]
  }

  // Rich linear billiard lacquer sphere preview (deep ruby band + crisp warm ivory patch)
  const stripe = evalStripeMask(mv, params.stripeWidth)
  const circle = evalCircleMask(fract(mu), mv, params.circleRadius)
  const baseR = 0.86 * (1 - stripe) + 0.68 * stripe
  const baseG = 0.82 * (1 - stripe) + 0.03 * stripe
  const baseB = 0.72 * (1 - stripe) + 0.06 * stripe
  const patchMix = circle * params.mixFactor
  return [
    baseR * (1 - patchMix) + 0.92 * patchMix,
    baseG * (1 - patchMix) + 0.9 * patchMix,
    baseB * (1 - patchMix) + 0.84 * patchMix,
  ]
}

export function NodePreviewCanvas({ kind, params, mode }: NodePreviewCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const img = ctx.createImageData(PREVIEW_SIZE, PREVIEW_SIZE)
    const data = img.data

    const isSphereSwatch = kind === 'bsdf' || kind === 'output'

    for (let py = 0; py < PREVIEW_SIZE; py++) {
      const v = 1 - (py + 0.5) / PREVIEW_SIZE
      for (let px = 0; px < PREVIEW_SIZE; px++) {
        const u = (px + 0.5) / PREVIEW_SIZE
        const idx = (py * PREVIEW_SIZE + px) * 4

        let r = 0
        let g = 0
        let b = 0

        if (kind === 'texcoord') {
          r = u
          g = v
          b = 0.08
        } else if (kind === 'mapping') {
          const [mu, mv] = mapUv(u, v, params)
          r = fract(mu)
          g = fract(mv)
          b = 0.14
        } else if (kind === 'stripe') {
          const [, mv] = mapUv(u, v, params)
          const m = evalStripeMask(mv, params.stripeWidth)
          r = m
          g = m
          b = m
        } else if (kind === 'circle') {
          const [mu, mv] = mapUv(u, v, params)
          const m = evalCircleMask(fract(mu), mv, params.circleRadius)
          r = m
          g = m
          b = m
        } else if (kind === 'checker') {
          const [mu, mv] = mapUv(u, v, params)
          const c = evalChecker(mu, mv, params.checkerScale)
          r = 0.08 + 0.85 * c
          g = 0.09 + 0.85 * c
          b = 0.12 + 0.83 * c
        } else if (kind === 'noise') {
          const [mu, mv] = mapUv(u, v, params)
          const n = fbm2D(mu * params.noiseScale, mv * params.noiseScale)
          r = n
          g = n
          b = n
        } else if (kind === 'bump') {
          const eps = 0.015
          const [mu, mv] = mapUv(u, v, params)
          const sampleH = (su: number, sv: number): number => {
            const n = fbm2D(su * params.noiseScale, sv * params.noiseScale)
            if (mode === 'checker') {
              const ch = evalChecker(su, sv, params.checkerScale)
              return n * 0.72 + ch * 0.28
            }
            return n
          }
          const hL = sampleH(mu - eps, mv)
          const hR = sampleH(mu + eps, mv)
          const hD = sampleH(mu, mv - eps)
          const hU = sampleH(mu, mv + eps)
          const s = params.bumpStrength * 5.2
          let nx = (hL - hR) * s
          let ny = (hD - hU) * s
          let nz = 1.0
          const invLen = 1 / Math.hypot(nx, ny, nz)
          nx *= invLen
          ny *= invLen
          nz *= invLen
          r = 0.5 + 0.5 * nx
          g = 0.5 + 0.5 * ny
          b = 0.5 + 0.5 * nz
        } else if (kind === 'colorizer') {
          const [mu, mv] = mapUv(u, v, params)
          if (mode === 'checker') {
            const chk = evalChecker(mu, mv, params.checkerScale)
            r = chk > 0.5 ? 0.36 : 0.03
            g = chk > 0.5 ? 0.015 : 0.004
            b = chk > 0.5 ? 0.028 : 0.007
          } else {
            const stripe = evalStripeMask(mv, params.stripeWidth)
            r = 0.86 * (1 - stripe) + 0.68 * stripe
            g = 0.82 * (1 - stripe) + 0.03 * stripe
            b = 0.72 * (1 - stripe) + 0.06 * stripe
          }
        } else if (kind === 'mix') {
          const [ar, ag, ab] = evalSurfaceAlbedo(u, v, params, mode)
          r = ar
          g = ag
          b = ab
        } else if (isSphereSwatch) {
          // Real 2D raytraced sphere preview swatch!
          const sx = (u - 0.5) * 2.28
          const sy = (v - 0.5) * 2.28
          const rr = sx * sx + sy * sy
          if (rr > 1) {
            // Subtle dark studio vignette backdrop
            const bgGrad = 0.03 + 0.025 * (1 - clamp01(rr * 0.4))
            r = bgGrad * 0.8
            g = bgGrad * 0.95
            b = bgGrad * 1.2
          } else {
            const sz = Math.sqrt(Math.max(0, 1 - rr))
            const su = 0.5 + Math.atan2(sx, sz) / (2 * Math.PI)
            const sv = 0.5 + Math.asin(Math.max(-1, Math.min(1, sy))) / Math.PI
            const [ar, ag, ab] = evalSurfaceAlbedo(su, sv, params, mode)

            // Bump perturbation
            const eps = 0.015
            const [mu, mv] = mapUv(su, sv, params)
            const h0 = fbm2D(mu * params.noiseScale, mv * params.noiseScale)
            const hx = fbm2D((mu + eps) * params.noiseScale, mv * params.noiseScale)
            const hy = fbm2D(mu * params.noiseScale, (mv + eps) * params.noiseScale)
            const bs = params.bumpStrength * (mode === 'checker' ? 2.4 : 0.9)
            let nx = sx + (h0 - hx) * bs
            let ny = sy + (h0 - hy) * bs
            let nz = sz
            const invN = 1 / Math.hypot(nx, ny, nz)
            nx *= invN
            ny *= invN
            nz *= invN

            // Key studio softbox + rim light
            const lx = -0.45
            const ly = 0.65
            const lz = 0.61
            const ndl = Math.max(0, nx * lx + ny * ly + nz * lz)
            const hx1 = lx
            const hy1 = ly
            const hz1 = lz + 1
            const hInv = 1 / Math.hypot(hx1, hy1, hz1)
            const ndh = Math.max(0, nx * hx1 * hInv + ny * hy1 * hInv + nz * hz1 * hInv)

            const shininess = 8 + Math.pow(1 - params.roughness, 2) * 180
            const spec = Math.pow(ndh, shininess) * (0.35 + params.metallic * 0.7)
            const coatSpec = Math.pow(ndh, 160) * params.clearcoat * 1.15
            const f0 = Math.pow((params.ior - 1) / (params.ior + 1), 2)
            const fresnel = f0 + (1 - f0) * Math.pow(1 - Math.max(0, nz), 5)
            const rim = fresnel * (kind === 'output' ? 0.55 : 0.35)

            const diffScale = (1 - params.metallic * 0.78) * (0.16 + 0.86 * ndl)
            const specTintR = 1 * (1 - params.metallic) + ar * params.metallic
            const specTintG = 1 * (1 - params.metallic) + ag * params.metallic
            const specTintB = 1 * (1 - params.metallic) + ab * params.metallic

            r = ar * diffScale + spec * specTintR + coatSpec + rim * 1.05
            g = ag * diffScale + spec * specTintG + coatSpec + rim * 0.16
            b = ab * diffScale + spec * specTintB + coatSpec + rim * 0.22
          }
        }

        if (kind === 'texcoord' || kind === 'mapping' || kind === 'bump') {
          data[idx] = Math.round(clamp01(r) * 255)
          data[idx + 1] = Math.round(clamp01(g) * 255)
          data[idx + 2] = Math.round(clamp01(b) * 255)
        } else {
          data[idx] = srgbByte(r)
          data[idx + 1] = srgbByte(g)
          data[idx + 2] = srgbByte(b)
        }
        data[idx + 3] = 255
      }
    }

    ctx.putImageData(img, 0, 0)
  }, [kind, params, mode])

  return (
    <canvas
      ref={canvasRef}
      width={PREVIEW_SIZE}
      height={PREVIEW_SIZE}
      className="node-preview-canvas"
      data-testid={`preview-${kind}`}
    />
  )
}
