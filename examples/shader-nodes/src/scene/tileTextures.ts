import type { Gl3dEngine, TextureHandle } from '../../../../js/gl3d/dist/index.js'
import { clamp01, fbm2D, mapUv, type ShaderParams } from '../model/shaderGraph.ts'

export interface TileTextureBundle {
  readonly uvCanvas: HTMLCanvasElement
  readonly stripeCanvas: HTMLCanvasElement
  readonly normalCanvas: HTMLCanvasElement
  readonly filmCanvas: HTMLCanvasElement
  readonly uvTex: TextureHandle
  readonly stripeTex: TextureHandle
  readonly normalTex: TextureHandle
  readonly filmTex: TextureHandle
  update(params: ShaderParams): void
  dispose(): void
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

/** Paint vivid UV Coord diagonal magenta -> sapphire -> cyan -> lime-yellow studio gradient. */
function drawUvCoord(canvas: HTMLCanvasElement, params: ShaderParams): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const w = canvas.width
  const h = canvas.height
  const img = ctx.createImageData(w, h)
  const d = img.data

  for (let py = 0; py < h; py += 1) {
    const v = 1 - py / (h - 1)
    for (let px = 0; px < w; px += 1) {
      const u = px / (w - 1)
      const [mu, mv] = mapUv(u, v, params)
      const cu = clamp01(mu)
      const cv = clamp01(mv)
      const r = clamp01(
        0.92 * Math.pow(1 - cu, 1.05) * (0.35 + 0.65 * cv) +
          0.78 * Math.pow(cu, 1.35) * Math.pow(cv, 1.25),
      )
      const g = clamp01(0.94 * Math.pow(cu, 0.85) * (0.48 + 0.52 * cv) + 0.14 * (1 - cu) * (1 - cv))
      const b = clamp01(
        0.96 * Math.pow(1 - cv, 0.8) * (0.55 + 0.45 * (1 - cu)) +
          0.86 * Math.pow(1 - cu, 1.0) * cv +
          0.52 * cu * (1 - cv),
      )
      const idx = (py * w + px) * 4
      d[idx] = Math.round(r * 255)
      d[idx + 1] = Math.round(g * 255)
      d[idx + 2] = Math.round(b * 255)
      d[idx + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
}

/** Paint razor-sharp high-contrast B&W Stripe Mask driven by stripeWidth & mapScale. */
function drawStripeMask(canvas: HTMLCanvasElement, params: ShaderParams): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const w = canvas.width
  const h = canvas.height
  ctx.fillStyle = '#07080a'
  ctx.fillRect(0, 0, w, h)

  const count = Math.max(6, Math.round(12 * params.mapScale))
  const period = w / count
  const duty = clamp01(0.28 + params.stripeWidth * 0.5)
  const barW = period * duty

  ctx.save()
  ctx.translate(w / 2, h / 2)
  ctx.rotate(params.mapRotation * 0.35)
  ctx.translate(-w / 2, -h / 2)
  ctx.fillStyle = '#ebedf0'
  for (let i = -2; i < count + 3; i += 1) {
    ctx.fillRect(i * period, -h * 0.25, barW, h * 1.5)
  }
  ctx.restore()
}

/** Paint tactile periwinkle-violet-blue tangent-space fBM Normal Map. */
function drawNormalMap(canvas: HTMLCanvasElement, params: ShaderParams): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const w = canvas.width
  const h = canvas.height
  const img = ctx.createImageData(w, h)
  const d = img.data
  const eps = 0.013
  const scale = params.noiseScale * 1.25
  const strength = 3.8 + params.bumpStrength * 8.2

  for (let py = 0; py < h; py += 1) {
    const v = py / h
    for (let px = 0; px < w; px += 1) {
      const u = px / w
      const [mu, mv] = mapUv(u, v, params)
      const hL = fbm2D((mu - eps) * scale, mv * scale)
      const hR = fbm2D((mu + eps) * scale, mv * scale)
      const hD = fbm2D(mu * scale, (mv - eps) * scale)
      const hU = fbm2D(mu * scale, (mv + eps) * scale)
      let nx = (hL - hR) * strength
      let ny = (hD - hU) * strength
      let nz = 1.0
      const inv = 1 / Math.hypot(nx, ny, nz)
      nx *= inv
      ny *= inv
      nz *= inv

      const idx = (py * w + px) * 4
      d[idx] = Math.round(clamp01(0.46 + 0.44 * nx) * 255)
      d[idx + 1] = Math.round(clamp01(0.42 + 0.42 * ny) * 255)
      d[idx + 2] = Math.round(clamp01(0.84 + 0.16 * nz) * 255)
      d[idx + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
}

/** Paint rich atmospheric teal-and-amber miniature cinema interior for Film Grade tile. */
function drawFilmGrade(canvas: HTMLCanvasElement, params: ShaderParams): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const w = canvas.width
  const h = canvas.height
  const warmth = 0.6 + params.mixFactor * 0.55

  const wallGrad = ctx.createLinearGradient(0, 0, w, h)
  wallGrad.addColorStop(0, '#07141a')
  wallGrad.addColorStop(0.38, '#102b36')
  wallGrad.addColorStop(0.72, '#0c2732')
  wallGrad.addColorStop(1, '#040c11')
  ctx.fillStyle = wallGrad
  ctx.fillRect(0, 0, w, h)

  ctx.fillStyle = 'rgba(4, 14, 19, 0.58)'
  ctx.fillRect(0, h * 0.56, w, h * 0.44)
  ctx.strokeStyle = 'rgba(42, 110, 126, 0.25)'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(0, h * 0.56)
  ctx.lineTo(w, h * 0.56)
  ctx.stroke()

  // Tall atmospheric teal moonlit doorway/window alcove on right-center
  const winX = w * 0.44
  const winY = h * 0.08
  const winW = w * 0.36
  const winH = h * 0.54
  const winGrad = ctx.createLinearGradient(winX, winY, winX + winW, winY + winH)
  winGrad.addColorStop(0, '#164d5c')
  winGrad.addColorStop(0.5, '#2b7a8c')
  winGrad.addColorStop(1, '#0d313d')
  ctx.fillStyle = winGrad
  ctx.fillRect(winX, winY, winW, winH)

  const mist = ctx.createRadialGradient(
    winX + winW * 0.45,
    winY + winH * 0.42,
    6,
    winX + winW * 0.45,
    winY + winH * 0.42,
    winW * 0.72,
  )
  mist.addColorStop(0, 'rgba(130, 218, 224, 0.48)')
  mist.addColorStop(0.5, 'rgba(46, 138, 152, 0.22)')
  mist.addColorStop(1, 'rgba(8, 28, 36, 0)')
  ctx.fillStyle = mist
  ctx.fillRect(winX - 24, winY - 12, winW + 48, winH + 36)

  ctx.strokeStyle = 'rgba(6, 16, 22, 0.88)'
  ctx.lineWidth = 4
  ctx.strokeRect(winX, winY, winW, winH)
  ctx.lineWidth = 2.5
  ctx.beginPath()
  ctx.moveTo(winX + winW * 0.5, winY)
  ctx.lineTo(winX + winW * 0.5, winY + winH)
  ctx.moveTo(winX, winY + winH * 0.46)
  ctx.lineTo(winX + winW, winY + winH * 0.46)
  ctx.stroke()

  // Draped dark velvet side curtains framing window
  ctx.fillStyle = 'rgba(5, 16, 22, 0.72)'
  ctx.beginPath()
  ctx.moveTo(winX - 4, winY - 6)
  ctx.lineTo(winX + 22, winY - 6)
  ctx.quadraticCurveTo(winX + 12, winY + winH * 0.5, winX + 26, winY + winH + 6)
  ctx.lineTo(winX - 4, winY + winH + 6)
  ctx.closePath()
  ctx.fill()
  ctx.beginPath()
  ctx.moveTo(winX + winW + 4, winY - 6)
  ctx.lineTo(winX + winW - 22, winY - 6)
  ctx.quadraticCurveTo(winX + winW - 10, winY + winH * 0.5, winX + winW - 24, winY + winH + 6)
  ctx.lineTo(winX + winW + 4, winY + winH + 6)
  ctx.closePath()
  ctx.fill()

  // Warm volumetric tungsten glow from table lamp on left-mid
  const lampX = w * 0.26
  const lampY = h * 0.42
  const wideSpill = ctx.createRadialGradient(lampX, lampY + 6, 8, lampX + 18, lampY + 12, w * 0.58)
  wideSpill.addColorStop(0, `rgba(255, 226, 152, ${Math.min(0.95, 0.82 * warmth).toFixed(2)})`)
  wideSpill.addColorStop(0.24, `rgba(244, 154, 52, ${(0.56 * warmth).toFixed(2)})`)
  wideSpill.addColorStop(0.55, `rgba(170, 74, 18, ${(0.22 * warmth).toFixed(2)})`)
  wideSpill.addColorStop(1, 'rgba(8, 22, 28, 0)')
  ctx.fillStyle = wideSpill
  ctx.fillRect(0, 0, w, h)

  const cone = ctx.createLinearGradient(lampX, lampY + 6, lampX, h * 0.84)
  cone.addColorStop(0, `rgba(255, 228, 162, ${(0.72 * warmth).toFixed(2)})`)
  cone.addColorStop(0.45, `rgba(232, 138, 44, ${(0.34 * warmth).toFixed(2)})`)
  cone.addColorStop(1, 'rgba(180, 78, 16, 0)')
  ctx.fillStyle = cone
  ctx.beginPath()
  ctx.moveTo(lampX - 24, lampY + 10)
  ctx.lineTo(lampX + 24, lampY + 10)
  ctx.lineTo(lampX + 78, h * 0.86)
  ctx.lineTo(lampX - 68, h * 0.86)
  ctx.closePath()
  ctx.fill()

  // Vintage pleated glowing lampshade
  const shadeGrad = ctx.createLinearGradient(lampX - 24, lampY - 22, lampX + 24, lampY + 12)
  shadeGrad.addColorStop(0, '#c87222')
  shadeGrad.addColorStop(0.32, '#ffd98a')
  shadeGrad.addColorStop(0.62, '#fff0c4')
  shadeGrad.addColorStop(1, '#b8621c')
  ctx.fillStyle = shadeGrad
  ctx.beginPath()
  ctx.moveTo(lampX - 18, lampY - 22)
  ctx.lineTo(lampX + 18, lampY - 22)
  ctx.lineTo(lampX + 29, lampY + 12)
  ctx.lineTo(lampX - 29, lampY + 12)
  ctx.closePath()
  ctx.fill()

  ctx.strokeStyle = 'rgba(130, 56, 10, 0.28)'
  ctx.lineWidth = 1
  for (let p = -14; p <= 14; p += 5.6) {
    ctx.beginPath()
    ctx.moveTo(lampX + p, lampY - 21)
    ctx.lineTo(lampX + p * 1.5, lampY + 11)
    ctx.stroke()
  }

  ctx.fillStyle = '#1b1109'
  ctx.fillRect(lampX - 3.5, lampY + 12, 7, 46)
  ctx.beginPath()
  ctx.ellipse(lampX, lampY + 59, 20, 5.5, 0, 0, Math.PI * 2)
  ctx.fill()

  // Foreground dark polished mahogany table & warm bounce pool
  const tableGrad = ctx.createLinearGradient(0, h * 0.68, w, h)
  tableGrad.addColorStop(0, '#101012')
  tableGrad.addColorStop(0.4, '#1b1512')
  tableGrad.addColorStop(1, '#060a0e')
  ctx.fillStyle = tableGrad
  ctx.fillRect(0, h * 0.68, w, h * 0.32)

  const tableBounce = ctx.createRadialGradient(
    lampX + 10,
    h * 0.75,
    4,
    lampX + 22,
    h * 0.78,
    w * 0.38,
  )
  tableBounce.addColorStop(0, `rgba(255, 198, 104, ${(0.52 * warmth).toFixed(2)})`)
  tableBounce.addColorStop(0.5, `rgba(188, 94, 28, ${(0.18 * warmth).toFixed(2)})`)
  tableBounce.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = tableBounce
  ctx.fillRect(0, h * 0.68, w, h * 0.32)

  const coolBounce = ctx.createRadialGradient(w * 0.62, h * 0.76, 4, w * 0.62, h * 0.78, w * 0.3)
  coolBounce.addColorStop(0, 'rgba(72, 168, 182, 0.30)')
  coolBounce.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = coolBounce
  ctx.fillRect(0, h * 0.68, w, h * 0.32)

  const bokehPts: readonly [number, number, number, string][] = [
    [w * 0.54, h * 0.48, 14, 'rgba(255, 204, 118, 0.35)'],
    [w * 0.68, h * 0.44, 10, 'rgba(255, 192, 108, 0.28)'],
    [w * 0.76, h * 0.54, 18, 'rgba(92, 196, 206, 0.22)'],
  ]
  for (const [bx, by, br, col] of bokehPts) {
    const bg = ctx.createRadialGradient(bx, by, 1, bx, by, br)
    bg.addColorStop(0, col)
    bg.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = bg
    ctx.beginPath()
    ctx.arc(bx, by, br, 0, Math.PI * 2)
    ctx.fill()
  }

  const vig = ctx.createRadialGradient(w * 0.44, h * 0.46, w * 0.16, w * 0.5, h * 0.5, w * 0.68)
  vig.addColorStop(0, 'rgba(0,0,0,0)')
  vig.addColorStop(0.7, 'rgba(2, 5, 8, 0.34)')
  vig.addColorStop(1, 'rgba(1, 3, 5, 0.84)')
  ctx.fillStyle = vig
  ctx.fillRect(0, 0, w, h)
}

export function createTileTextureBundle(
  engine: Gl3dEngine,
  initialParams: ShaderParams,
): TileTextureBundle {
  const uvCanvas = makeCanvas(256, 256)
  const stripeCanvas = makeCanvas(256, 256)
  const normalCanvas = makeCanvas(256, 256)
  const filmCanvas = makeCanvas(384, 288)

  drawUvCoord(uvCanvas, initialParams)
  drawStripeMask(stripeCanvas, initialParams)
  drawNormalMap(normalCanvas, initialParams)
  drawFilmGrade(filmCanvas, initialParams)

  const uvTex = engine.createTextureFromCanvas(uvCanvas)
  const stripeTex = engine.createTextureFromCanvas(stripeCanvas)
  const normalTex = engine.createTextureFromCanvas(normalCanvas)
  const filmTex = engine.createTextureFromCanvas(filmCanvas)

  return {
    uvCanvas,
    stripeCanvas,
    normalCanvas,
    filmCanvas,
    uvTex,
    stripeTex,
    normalTex,
    filmTex,
    update(params: ShaderParams) {
      drawUvCoord(uvCanvas, params)
      drawStripeMask(stripeCanvas, params)
      drawNormalMap(normalCanvas, params)
      drawFilmGrade(filmCanvas, params)
      engine.updateTextureFromCanvas(uvTex, uvCanvas)
      engine.updateTextureFromCanvas(stripeTex, stripeCanvas)
      engine.updateTextureFromCanvas(normalTex, normalCanvas)
      engine.updateTextureFromCanvas(filmTex, filmCanvas)
    },
    dispose() {
      engine.disposeTexture(uvTex)
      engine.disposeTexture(stripeTex)
      engine.disposeTexture(normalTex)
      engine.disposeTexture(filmTex)
    },
  }
}

/** Crisp etched translucent white label texture for the top bezel of each smoked-glass tile. */
export function createBezelLabelTexture(engine: Gl3dEngine, title: string): TextureHandle {
  const c = makeCanvas(512, 96)
  const ctx = c.getContext('2d')
  if (ctx) {
    ctx.clearRect(0, 0, c.width, c.height)
    ctx.font = '500 44px "STIX Two Text", Georgia, serif'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = 'rgba(246, 247, 250, 0.96)'
    ctx.shadowColor = 'rgba(0, 0, 0, 0.62)'
    ctx.shadowBlur = 4
    ctx.fillText(title, 20, 50)
  }
  return engine.createTextureFromCanvas(c)
}

/** Soft radial contact shadow decal texture. */
export function createRadialShadowTexture(
  engine: Gl3dEngine,
  innerAlpha: number,
  midAlpha: number,
): TextureHandle {
  const size = 256
  const c = makeCanvas(size, size)
  const ctx = c.getContext('2d')
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
    g.addColorStop(0, `rgba(0, 0, 0, ${innerAlpha.toFixed(2)})`)
    g.addColorStop(0.45, `rgba(0, 0, 0, ${midAlpha.toFixed(2)})`)
    g.addColorStop(1, 'rgba(0, 0, 0, 0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, size, size)
  }
  return engine.createTextureFromCanvas(c)
}

/** Focused crescent caustic pool decal cast onto the satin floor beneath a refractive glass marble. */
export function createCausticCrescentTexture(
  engine: Gl3dEngine,
  r: number,
  g: number,
  b: number,
): TextureHandle {
  const size = 256
  const c = makeCanvas(size, size)
  const ctx = c.getContext('2d')
  if (ctx) {
    ctx.clearRect(0, 0, size, size)
    const g1 = ctx.createRadialGradient(
      size * 0.5,
      size * 0.54,
      4,
      size * 0.5,
      size * 0.52,
      size * 0.44,
    )
    g1.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.58)`)
    g1.addColorStop(0.45, `rgba(${r}, ${g}, ${b}, 0.22)`)
    g1.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`)
    ctx.fillStyle = g1
    ctx.fillRect(0, 0, size, size)

    const g2 = ctx.createRadialGradient(
      size * 0.46,
      size * 0.58,
      2,
      size * 0.46,
      size * 0.58,
      size * 0.2,
    )
    g2.addColorStop(
      0,
      `rgba(${Math.min(255, r + 90)}, ${Math.min(255, g + 90)}, ${Math.min(255, b + 90)}, 0.74)`,
    )
    g2.addColorStop(0.55, `rgba(${r}, ${g}, ${b}, 0.28)`)
    g2.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`)
    ctx.fillStyle = g2
    ctx.fillRect(0, 0, size, size)
  }
  return engine.createTextureFromCanvas(c)
}
