import type { FrameBuffer } from './types'

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1)
  return t * t * (3 - 2 * t)
}

function hash2(x: number, y: number): number {
  const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123
  return h - Math.floor(h)
}

// Generates a smooth, anti-aliased 16:9 HDR cinema test plate:
// - Golden-hour twilight canyon sky + warm sun disk + horizontal anamorphic streak
// - Continuous layered mesa/canyon silhouettes with warm atmospheric mist
// - Winding glowing turquoise-cyan canyon river reflecting the sunset sky
// - Soft editorial cinema portrait subject in golden key light + cool cyan rim fill
export function createCinemaTestPlate(width: number, height: number): FrameBuffer {
  const pixelCount = width * height
  const rgb = new Float32Array(pixelCount * 3)
  const key = new Float32Array(pixelCount)
  key.fill(1)

  const aspect = width / height
  const sunX = 0.67
  const sunY = 0.43
  const subjX = 0.31
  const subjHeadY = 0.47

  for (let py = 0; py < height; py++) {
    const v = py / (height - 1)
    for (let px = 0; px < width; px++) {
      const u = px / (width - 1)
      const idx = py * width + px
      const off = idx * 3

      // 1. Rich twilight-to-amber sunset sky
      const skyT = clamp(v / 0.57, 0, 1)
      let r = 0
      let g = 0
      let b = 0
      if (skyT < 0.5) {
        const k = skyT / 0.5
        r = 0.06 + (0.34 - 0.06) * k
        g = 0.11 + (0.20 - 0.11) * k
        b = 0.24 + (0.34 - 0.24) * k
      } else {
        const k = (skyT - 0.5) / 0.5
        r = 0.34 + (0.98 - 0.34) * k
        g = 0.20 + (0.58 - 0.20) * k
        b = 0.34 + (0.25 - 0.34) * k
      }

      // Wispy backlit sunset clouds
      const c1 = Math.sin(u * 11.5 + Math.cos(v * 20.0) * 0.65)
      const c2 = Math.sin(u * 25.0 - v * 12.0 + 1.2) * 0.45
      const cloudMask = smoothstep(0.12, 0.44, v) * (1 - smoothstep(0.45, 0.58, v))
      const cloudAmt = clamp((c1 + c2) * 0.38 + 0.28, 0, 1) * cloudMask * 0.28
      r += cloudAmt * 0.96
      g += cloudAmt * 0.52
      b += cloudAmt * 0.30

      // Setting sun disk + HDR golden bloom + subtle anamorphic blue-gold streak
      const sdx = (u - sunX) * aspect
      const sdy = v - sunY
      const sunDist = Math.hypot(sdx, sdy)
      const sunCore = Math.exp(-sunDist * sunDist * 280) * 1.2
      const sunHalo = Math.exp(-sunDist * 5.2) * 0.54
      const streak = Math.exp(-Math.abs(sdy) * 58) * Math.exp(-Math.abs(sdx) * 2.0) * 0.26
      r += sunCore * 1.25 + sunHalo * 1.05 + streak * 0.48
      g += sunCore * 1.06 + sunHalo * 0.66 + streak * 0.74
      b += sunCore * 0.72 + sunHalo * 0.28 + streak * 0.98

      // 2. Distant hazy mountain range
      const farY = 0.515 + 0.022 * Math.sin(u * 14.0 + 0.6) + 0.01 * Math.cos(u * 33.0)
      const farAlpha = smoothstep(farY - 0.008, farY + 0.008, v)
      if (farAlpha > 0.001) {
        const haze = smoothstep(farY, 0.64, v)
        const fr = 0.25 + haze * 0.10
        const fg = 0.14 + haze * 0.06
        const fb = 0.22 + haze * 0.07
        r = r * (1 - farAlpha) + fr * farAlpha
        g = g * (1 - farAlpha) + fg * farAlpha
        b = b * (1 - farAlpha) + fb * farAlpha
      }

      // 3. Winding canyon floor & glowing turquoise-cyan neon river reflection (continuous, zero hard edges!)
      const horizonY = 0.565
      const waterAlpha = smoothstep(horizonY - 0.006, horizonY + 0.006, v)
      if (waterAlpha > 0.001) {
        const wt = clamp((v - horizonY) / (1 - horizonY), 0, 1)
        const perspective = 0.18 + wt * 0.82
        // River snakes gently from sun reflection at horizon down toward bottom-right
        const riverCenter = 0.65 - 0.09 * Math.sin(wt * 2.4) + 0.06 * wt
        const riverHalfW = 0.06 + wt * 0.24
        const bankDist = Math.abs(u - riverCenter) / riverHalfW
        const riverMask = 1 - smoothstep(0.68, 1.08, bankDist)

        // Rippling water specular reflections
        const ripple =
          Math.sin(v * (95 + wt * 65) + Math.sin(u * 24 + wt * 6) * 1.4) * 0.5 + 0.5
        const shimmerX = Math.exp(-Math.pow((u - sunX) * (9.5 - wt * 4.5), 2))
        const shimmer = shimmerX * (0.32 + 0.68 * ripple)

        // Deep cyan-teal luminous water + sunset reflection
        const wr = 0.05 + shimmer * 0.94 + ripple * 0.03
        const wg = 0.36 + shimmer * 0.62 + ripple * 0.16 * perspective
        const wb = 0.52 + shimmer * 0.22 + ripple * 0.22 * perspective

        // Dark canyon floor banks with warm horizon bounce
        const br = 0.09 + (1 - wt) * 0.07
        const bg = 0.07 + (1 - wt) * 0.04
        const bb = 0.11 + (1 - wt) * 0.06

        const floorR = br * (1 - riverMask) + wr * riverMask
        const floorG = bg * (1 - riverMask) + wg * riverMask
        const floorB = bb * (1 - riverMask) + wb * riverMask

        r = r * (1 - waterAlpha) + floorR * waterAlpha
        g = g * (1 - waterAlpha) + floorG * waterAlpha
        b = b * (1 - waterAlpha) + floorB * waterAlpha
      }

      // 4. Smooth continuous foreground canyon cliffs framing left & right (never cutting a rectangle!)
      const leftCliffY =
        0.34 +
        0.38 * smoothstep(0.0, 0.58, u) +
        0.025 * Math.sin(u * 18.0) +
        0.012 * Math.cos(u * 41.0)
      const rightCliffY =
        0.38 +
        0.34 * smoothstep(1.0, 0.52, u) +
        0.022 * Math.sin(u * 16.0 + 1.1) +
        0.011 * Math.cos(u * 37.0)

      // Cliffs frame the sides smoothly and taper away toward the river channel
      const leftSideMask = 1 - smoothstep(0.30, 0.52, u)
      const rightSideMask = smoothstep(0.68, 0.90, u)
      const leftMask = smoothstep(leftCliffY - 0.008, leftCliffY + 0.008, v) * leftSideMask
      const rightMask = smoothstep(rightCliffY - 0.008, rightCliffY + 0.008, v) * rightSideMask
      const cliffAlpha = clamp(Math.max(leftMask, rightMask), 0, 1)

      if (cliffAlpha > 0.001) {
        const ridgeY = leftMask >= rightMask ? leftCliffY : rightCliffY
        const rim = Math.exp(-Math.max(0, v - ridgeY) * 42) * 0.42
        const depth = clamp((v - ridgeY) / 0.45, 0, 1)
        const cr = 0.10 - depth * 0.04 + rim * 1.18
        const cg = 0.075 - depth * 0.03 + rim * 0.62
        const cb = 0.105 - depth * 0.02 + rim * 0.25
        r = r * (1 - cliffAlpha) + cr * cliffAlpha
        g = g * (1 - cliffAlpha) + cg * cliffAlpha
        b = b * (1 - cliffAlpha) + cb * cliffAlpha
      }

      // 5. Smooth editorial cinema portrait subject (warm skin tones + sculpted rim light + cyan fill)
      const hx = (u - subjX) * aspect
      const hy = v - subjHeadY
      const headRad = Math.hypot(hx / 0.095, hy / 0.125)
      const headAlpha = 1 - smoothstep(0.91, 1.01, headRad)

      // Smooth tapered neck connecting head into sloping coat shoulders
      const neckHalfW = 0.024 + smoothstep(subjHeadY + 0.09, subjHeadY + 0.21, v) * 0.018
      const neckXAlpha = 1 - smoothstep(neckHalfW * 0.78, neckHalfW * 1.12, Math.abs(u - subjX))
      const neckYAlpha =
        smoothstep(subjHeadY + 0.08, subjHeadY + 0.11, v) *
        (1 - smoothstep(subjHeadY + 0.20, subjHeadY + 0.25, v))
      const neckAlpha = neckXAlpha * neckYAlpha

      // Natural curved cinema coat silhouette
      const shY = subjHeadY + 0.20 + Math.pow(Math.abs(u - subjX) / 0.21, 1.75) * 0.28
      const shoulderAlpha = smoothstep(shY - 0.012, shY + 0.012, v) * (1 - smoothstep(0.18, 0.27, Math.abs(u - subjX)))

      // Soft hair crown silhouette behind & above forehead
      const hairRad = Math.hypot((hx + 0.014) / 0.112, (hy + 0.024) / 0.132)
      const hairAlpha =
        (1 - smoothstep(0.90, 1.02, hairRad)) *
        smoothstep(0.05, -0.04, hy - hx * 0.35)

      if (hairAlpha > 0.001) {
        const hairRim = smoothstep(0.68, 0.96, hairRad) * clamp(hx * 6 + 0.3, 0, 1)
        const hr = 0.055 + hairRim * 0.44
        const hg = 0.045 + hairRim * 0.24
        const hb = 0.065 + hairRim * 0.12
        r = r * (1 - hairAlpha) + hr * hairAlpha
        g = g * (1 - hairAlpha) + hg * hairAlpha
        b = b * (1 - hairAlpha) + hb * hairAlpha
      }

      if (shoulderAlpha > 0.001) {
        const nx = clamp((u - subjX) / 0.20, -1, 1)
        const rimGlow = Math.exp(-Math.max(0, v - shY) * 28) * clamp(nx + 0.45, 0, 1)
        const cyanBounce = clamp(-nx * 0.75 + 0.2, 0, 1) * 0.16
        const sr = 0.075 + rimGlow * 0.76 + clamp(nx * 0.35, 0, 0.12)
        const sg = 0.08 + rimGlow * 0.45 + cyanBounce * 0.72
        const sb = 0.11 + rimGlow * 0.18 + cyanBounce * 0.98
        r = r * (1 - shoulderAlpha) + sr * shoulderAlpha
        g = g * (1 - shoulderAlpha) + sg * shoulderAlpha
        b = b * (1 - shoulderAlpha) + sb * shoulderAlpha
      }

      if (neckAlpha > 0.001) {
        const nx = clamp((u - subjX) / neckHalfW, -1, 1)
        const keyL = 0.42 + nx * 0.45
        const nr = 0.34 + keyL * 0.42
        const ng = 0.21 + keyL * 0.28
        const nb = 0.16 + keyL * 0.18
        r = r * (1 - neckAlpha) + nr * neckAlpha
        g = g * (1 - neckAlpha) + ng * neckAlpha
        b = b * (1 - neckAlpha) + nb * neckAlpha
      }

      if (headAlpha > 0.001) {
        const nx = clamp(hx / 0.095, -1, 1)
        const ny = clamp(hy / 0.125, -1, 1)
        const nz = Math.sqrt(Math.max(0.02, 1 - nx * nx - ny * ny))

        const keyDot = clamp(nx * 0.74 - ny * 0.22 + nz * 0.62, 0, 1)
        const fillDot = clamp(-nx * 0.76 + nz * 0.36, 0, 1)
        const rimSpec = Math.pow(clamp(1 - nz, 0, 1), 2.1) * clamp(nx + 0.32, 0, 1)

        const skinR = 0.25 + keyDot * 0.68 + fillDot * 0.07 + rimSpec * 0.52
        const skinG = 0.155 + keyDot * 0.45 + fillDot * 0.13 + rimSpec * 0.31
        const skinB = 0.115 + keyDot * 0.31 + fillDot * 0.17 + rimSpec * 0.13

        r = r * (1 - headAlpha) + skinR * headAlpha
        g = g * (1 - headAlpha) + skinG * headAlpha
        b = b * (1 - headAlpha) + skinB * headAlpha
      }

      // 6. Fine 35mm cinema grain
      const grain = (hash2(px * 0.73, py * 0.91) - 0.5) * 0.014
      rgb[off] = clamp(r + grain, 0, 1.5)
      rgb[off + 1] = clamp(g + grain, 0, 1.5)
      rgb[off + 2] = clamp(b + grain, 0, 1.5)
    }
  }

  return { width, height, rgb, key }
}

/**
 * Loads a real 35mm cinema still (`./cinema-plate.jpg`) and decodes sRGB pixels into a
 * high-dynamic-range linear float32 `FrameBuffer` for real-time node color grading.
 */
export async function loadCinemaImagePlate(
  url: string,
  width: number,
  height: number,
): Promise<FrameBuffer> {
  const img = new Image()
  img.crossOrigin = 'anonymous'
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve()
    img.onerror = () => reject(new Error(`vein: failed to load cinema plate ${url}`))
    img.src = url
  })

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    return createCinemaTestPlate(width, height)
  }

  // Cover-crop cleanly to exact 16:9 viewport
  const srcAspect = img.naturalWidth / Math.max(1, img.naturalHeight)
  const dstAspect = width / height
  let sx = 0
  let sy = 0
  let sw = img.naturalWidth
  let sh = img.naturalHeight
  if (srcAspect > dstAspect) {
    sw = img.naturalHeight * dstAspect
    sx = (img.naturalWidth - sw) * 0.5
  } else {
    sh = img.naturalWidth / dstAspect
    sy = (img.naturalHeight - sh) * 0.5
  }
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, width, height)

  const data = ctx.getImageData(0, 0, width, height).data
  const pixelCount = width * height
  const rgb = new Float32Array(pixelCount * 3)
  const key = new Float32Array(pixelCount)
  key.fill(1)

  for (let i = 0; i < pixelCount; i++) {
    const si = i * 4
    const di = i * 3
    // Decode sRGB to linear film light (with gentle specular headroom)
    const sr = (data[si] ?? 0) / 255
    const sg = (data[si + 1] ?? 0) / 255
    const sb = (data[si + 2] ?? 0) / 255
    rgb[di] = Math.pow(sr, 1.85) * 1.06
    rgb[di + 1] = Math.pow(sg, 1.85) * 1.06
    rgb[di + 2] = Math.pow(sb, 1.85) * 1.06
  }

  return { width, height, rgb, key }
}
