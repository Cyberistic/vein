// True 3D Smoked-Glass Monolith Reveal Scene — 100% Pure Raw WebGL2 via `@vein/gl3d` (0 Three.js!)
// Preserves & elevates Wave 16 (9.1/10) visual fidelity with native selective half-res ACES bloom:
//   - 5 upright beveled smoked-glass monoliths (`Source`, `AST`, `Effects`, `SoA SIMD`, `56 KB WASM`)
//     with dark obsidian centers, sapphire/amber/crimson Fresnel rims, hairline neon frames & STIX Two Text serif
//   - 3 parallel concentric rounded 90° slender golden bus traces (`createTube`) + animated light sparks
//   - Thick beveled translucent glass engine slab + etched golden circuit grid + downward monolith reflections
//     + warm crimson-gold volumetric underglow + 5 glowing cyan wireframe BVH cubes + vertical golden drop-vias!

import { useEffect, useRef, useState } from 'react'
import {
  Gl3dEngine,
  VEIN3D_PRESETS,
  Vein3dWasm,
  createBeveledBox,
  createBox,
  createCylinder,
  createLines,
  createPlane,
  createTube,
  mat4ComposeTRS,
  mat4Identity,
  mat4LookAt,
  mat4Mul,
  mat4Perspective,
  type Mat4,
  type MeshHandle,
  type PbrMaterial,
  type TextureHandle,
  type Vec3,
} from '../../../../js/gl3d/dist/index.js'

interface MonolithSpec {
  readonly id: string
  readonly lines: readonly string[]
  readonly accent: Vec3
  readonly accentHex: string
  readonly x: number
}

const MONOLITHS: readonly MonolithSpec[] = [
  { id: 'src', lines: ['Source'], accent: [0.43, 0.91, 0.98], accentHex: '#6EE7F8', x: -4.16 },
  { id: 'ast', lines: ['AST'], accent: [0.97, 0.77, 0.47], accentHex: '#F6C579', x: -2.08 },
  { id: 'fx', lines: ['Effects'], accent: [0.99, 0.42, 0.37], accentHex: '#FC6B5E', x: 0.0 },
  { id: 'soa', lines: ['SoA', 'SIMD'], accent: [0.43, 0.91, 0.98], accentHex: '#6EE7F8', x: 2.08 },
  { id: 'wasm', lines: ['56 KB', 'WASM'], accent: [0.97, 0.77, 0.47], accentHex: '#F6C579', x: 4.16 },
]

/** Generate clean duplicate-free closed rounded-rectangle loop points on plane `z`. */
function sampleRoundedRectLoop(w: number, h: number, r: number, z: number): Vec3[] {
  const hw = w * 0.5
  const hh = h * 0.5
  const raw: Vec3[] = []
  const corners: readonly [number, number, number, number][] = [
    [hw - r, hh - r, 0, Math.PI * 0.5],
    [-hw + r, hh - r, Math.PI * 0.5, Math.PI],
    [-hw + r, -hh + r, Math.PI, Math.PI * 1.5],
    [hw - r, -hh + r, Math.PI * 1.5, Math.PI * 2],
  ]
  for (const [cx, cy, a0, a1] of corners) {
    for (let s = 0; s <= 4; s++) {
      const a = a0 + ((a1 - a0) * s) / 4
      raw.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r, z])
    }
  }
  // Remove any consecutive or wrap-around duplicate points so Catmull-Rom tangents stay 100% smooth!
  const pts: Vec3[] = []
  for (const p of raw) {
    const prev = pts[pts.length - 1]
    if (prev !== undefined && Math.hypot(p[0] - prev[0], p[1] - prev[1]) < 1e-3) continue
    pts.push(p)
  }
  if (pts.length > 2) {
    const first = pts[0]!
    const last = pts[pts.length - 1]!
    if (Math.hypot(last[0] - first[0], last[1] - first[1]) < 1e-3) pts.pop()
  }
  return pts
}

/** Generate smooth concentric 90° rounded Z-step 3D waypoints between adjacent monolith edges. */
function sampleConcentricTrace(p0: Vec3, p1: Vec3, midFrac: number, filletR: number): Vec3[] {
  const xm = p0[0] + (p1[0] - p0[0]) * midFrac
  const zm = p0[2] + (p1[2] - p0[2]) * midFrac
  const r = Math.min(filletR, Math.abs(xm - p0[0]) * 0.44, Math.abs(p1[0] - xm) * 0.44, Math.abs(p1[1] - p0[1]) * 0.42)
  const dirY = p1[1] >= p0[1] ? 1 : -1

  const c1: Vec3 = [xm, p0[1], zm]
  const c2: Vec3 = [xm, p1[1], zm]
  const zBefore = p0[2] + (zm - p0[2]) * (1 - r / Math.max(0.01, Math.abs(xm - p0[0])))
  const zAfter = zm + (p1[2] - zm) * (r / Math.max(0.01, Math.abs(p1[0] - xm)))
  const b1: Vec3 = [xm - r, p0[1], zBefore]
  const a1: Vec3 = [xm, p0[1] + dirY * r, zm]
  const b2: Vec3 = [xm, p1[1] - dirY * r, zm]
  const a2: Vec3 = [xm + r, p1[1], zAfter]

  const rawPts: Vec3[] = [p0, b1]
  for (let s = 1; s <= 7; s++) {
    const t = s / 7
    const mt = 1 - t
    rawPts.push([
      mt * mt * b1[0] + 2 * mt * t * c1[0] + t * t * a1[0],
      mt * mt * b1[1] + 2 * mt * t * c1[1] + t * t * a1[1],
      mt * mt * b1[2] + 2 * mt * t * c1[2] + t * t * a1[2],
    ])
  }
  rawPts.push(b2)
  for (let s = 1; s <= 7; s++) {
    const t = s / 7
    const mt = 1 - t
    rawPts.push([
      mt * mt * b2[0] + 2 * mt * t * c2[0] + t * t * a2[0],
      mt * mt * b2[1] + 2 * mt * t * c2[1] + t * t * a2[1],
      mt * mt * b2[2] + 2 * mt * t * c2[2] + t * t * a2[2],
    ])
  }
  rawPts.push(p1)
  const pts: Vec3[] = []
  for (const p of rawPts) {
    const prev = pts[pts.length - 1]
    if (prev !== undefined && Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]) < 1e-3) continue
    pts.push(p)
  }
  return pts
}

/** 12 wireframe edge segments of an axis-aligned box centered at (0, 0, 0). */
function boxWireSegments(w: number, h: number, d: number): readonly (readonly [Vec3, Vec3])[] {
  const x = w * 0.5
  const y = h * 0.5
  const z = d * 0.5
  const c000: Vec3 = [-x, -y, -z]
  const c100: Vec3 = [x, -y, -z]
  const c110: Vec3 = [x, y, -z]
  const c010: Vec3 = [-x, y, -z]
  const c001: Vec3 = [-x, -y, z]
  const c101: Vec3 = [x, -y, z]
  const c111: Vec3 = [x, y, z]
  const c011: Vec3 = [-x, y, z]
  return [
    [c000, c100],
    [c100, c110],
    [c110, c010],
    [c010, c000],
    [c001, c101],
    [c101, c111],
    [c111, c011],
    [c011, c001],
    [c000, c001],
    [c100, c101],
    [c110, c111],
    [c010, c011],
  ]
}

function drawLabelCanvas(canvas: HTMLCanvasElement, lines: readonly string[], accentHex: string): void {
  const ctx = canvas.getContext('2d')
  if (ctx === null) return
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  const fontSize = lines.length === 1 ? 114 : 96
  ctx.font = `500 ${fontSize}px "STIX Two Text", "CMU Serif", Georgia, serif`
  ctx.shadowColor = accentHex
  ctx.shadowBlur = 7
  ctx.fillStyle = '#F7FAFF'

  const lineGap = fontSize * 1.18
  const startY = canvas.height * 0.5 - ((lines.length - 1) * lineGap) * 0.5
  lines.forEach((line, idx) => {
    ctx.fillText(line, canvas.width * 0.5, startY + idx * lineGap)
  })
}

function createCircuitCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = 2048
  canvas.height = 1280
  const ctx = canvas.getContext('2d')
  if (ctx !== null) {
    const w = canvas.width
    const h = canvas.height
    ctx.clearRect(0, 0, w, h)

    // Delicate etched architectural coordinate grid
    ctx.strokeStyle = 'rgba(148, 194, 236, 0.22)'
    ctx.lineWidth = 1.6
    const step = 92
    for (let x = step; x < w; x += step) {
      ctx.beginPath()
      ctx.moveTo(x, 36)
      ctx.lineTo(x, h - 36)
      ctx.stroke()
    }
    for (let y = step; y < h; y += step) {
      ctx.beginPath()
      ctx.moveTo(36, y)
      ctx.lineTo(w - 36, y)
      ctx.stroke()
    }

    // Fine crosshair reticles at major intersections
    ctx.strokeStyle = 'rgba(182, 224, 255, 0.30)'
    ctx.lineWidth = 2
    for (let x = step * 2; x < w; x += step * 2) {
      for (let y = step * 2; y < h; y += step * 2) {
        ctx.beginPath()
        ctx.moveTo(x - 10, y)
        ctx.lineTo(x + 10, y)
        ctx.moveTo(x, y - 10)
        ctx.lineTo(x, y + 10)
        ctx.stroke()
      }
    }

    // Glowing golden etched main power & signal bus traces across the glass engine deck
    const drawGoldenTrace = (x0: number, y0: number, x1: number, y1: number, alpha = 0.85, lw = 3.2) => {
      const grad = ctx.createLinearGradient(x0, y0, x1, y1)
      grad.addColorStop(0, `rgba(246, 198, 114, ${alpha * 0.08})`)
      grad.addColorStop(0.5, `rgba(255, 234, 174, ${alpha})`)
      grad.addColorStop(1, `rgba(246, 198, 114, ${alpha * 0.08})`)
      ctx.strokeStyle = grad
      ctx.lineWidth = lw
      ctx.shadowColor = '#F0AC5F'
      ctx.shadowBlur = 16
      ctx.beginPath()
      ctx.moveTo(x0, y0)
      ctx.lineTo(x1, y1)
      ctx.stroke()
      ctx.shadowBlur = 0
    }

    drawGoldenTrace(96, h * 0.5, w - 96, h * 0.5, 0.92, 3.8)
    drawGoldenTrace(160, h * 0.34, w - 160, h * 0.34, 0.52, 2.2)
    drawGoldenTrace(160, h * 0.66, w - 160, h * 0.66, 0.52, 2.2)
    drawGoldenTrace(w * 0.2, 80, w * 0.2, h - 80, 0.58, 2.4)
    drawGoldenTrace(w * 0.35, 80, w * 0.35, h - 80, 0.65, 2.6)
    drawGoldenTrace(w * 0.5, 64, w * 0.5, h - 64, 0.88, 3.2)
    drawGoldenTrace(w * 0.65, 80, w * 0.65, h - 80, 0.65, 2.6)
    drawGoldenTrace(w * 0.8, 80, w * 0.8, h - 80, 0.58, 2.4)
  }
  return canvas
}

function createSparkCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 256
  const ctx = canvas.getContext('2d')
  if (ctx !== null) {
    const cx = 128
    const cy = 128
    const rad = ctx.createRadialGradient(cx, cy, 0, cx, cy, 114)
    rad.addColorStop(0, 'rgba(255, 253, 240, 1)')
    rad.addColorStop(0.1, 'rgba(255, 228, 158, 0.88)')
    rad.addColorStop(0.28, 'rgba(240, 172, 95, 0.34)')
    rad.addColorStop(0.58, 'rgba(240, 172, 95, 0.08)')
    rad.addColorStop(1, 'rgba(240, 172, 95, 0)')
    ctx.fillStyle = rad
    ctx.fillRect(0, 0, 256, 256)

    const hGrad = ctx.createLinearGradient(cx - 72, cy, cx + 72, cy)
    hGrad.addColorStop(0, 'rgba(255, 244, 206, 0)')
    hGrad.addColorStop(0.5, 'rgba(255, 250, 226, 0.92)')
    hGrad.addColorStop(1, 'rgba(255, 244, 206, 0)')
    ctx.strokeStyle = hGrad
    ctx.lineWidth = 2.6
    ctx.beginPath()
    ctx.moveTo(cx - 72, cy)
    ctx.lineTo(cx + 72, cy)
    ctx.stroke()

    const vGrad = ctx.createLinearGradient(cx, cy - 42, cx, cy + 42)
    vGrad.addColorStop(0, 'rgba(255, 244, 206, 0)')
    vGrad.addColorStop(0.5, 'rgba(255, 250, 226, 0.9)')
    vGrad.addColorStop(1, 'rgba(255, 244, 206, 0)')
    ctx.strokeStyle = vGrad
    ctx.lineWidth = 2.4
    ctx.beginPath()
    ctx.moveTo(cx, cy - 42)
    ctx.lineTo(cx, cy + 42)
    ctx.stroke()
  }
  return canvas
}

function createUnderglowCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 512
  const ctx = canvas.getContext('2d')
  if (ctx !== null) {
    const rad = ctx.createRadialGradient(256, 256, 12, 256, 256, 248)
    rad.addColorStop(0, 'rgba(235, 76, 56, 0.92)')
    rad.addColorStop(0.38, 'rgba(218, 92, 50, 0.52)')
    rad.addColorStop(0.7, 'rgba(176, 86, 42, 0.18)')
    rad.addColorStop(1, 'rgba(90, 24, 18, 0)')
    ctx.fillStyle = rad
    ctx.fillRect(0, 0, 512, 512)
  }
  return canvas
}

const GROUND_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
uniform mat4 uViewProj;
uniform mat4 uModel;
out vec3 vWorldPos;
void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = uViewProj * wp;
}
`

const GROUND_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
uniform vec3 uBg;
uniform vec3 uDot;
uniform float uCos;
uniform float uSin;
out vec4 fragColor;
void main() {
  vec2 p = mat2(uCos, -uSin, uSin, uCos) * vWorldPos.xz;
  float spacing = 0.58;
  vec2 cell = fract(p / spacing) - 0.5;
  float dist = length(cell) * spacing;
  float dotMask = 1.0 - smoothstep(0.017, 0.036, dist);

  vec2 mCell = fract(p / (spacing * 4.0)) - 0.5;
  float mDist = length(mCell) * spacing * 4.0;
  float majorMask = 1.0 - smoothstep(0.025, 0.048, mDist);

  float r = length(vWorldPos.xz * vec2(0.068, 0.092));
  float vignette = exp(-r * r * 1.35);

  vec3 col = uBg + uDot * (dotMask * 0.34 + majorMask * 0.24) * vignette;
  fragColor = vec4(col, 1.0);
}
`

const UNLIT_TEX_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 2) in vec2 aUv;
uniform mat4 uViewProj;
uniform mat4 uModel;
out vec2 vUv;
void main() {
  vUv = aUv;
  gl_Position = uViewProj * uModel * vec4(aPos, 1.0);
}
`

const UNLIT_TEX_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uMap;
uniform vec3 uTint;
uniform float uOpacity;
uniform float uBoost;
out vec4 fragColor;
void main() {
  vec4 t = texture(uMap, vUv);
  vec3 lin = pow(t.rgb, vec3(2.2)) * uTint * uBoost;
  fragColor = vec4(lin, t.a * uOpacity);
}
`

interface MonolithReveal3DProps {
  readonly isCinematic: boolean
  readonly visible: boolean
}

interface Wasm3dTelemetry {
  readonly active: boolean
  readonly genMs: number
  readonly meshCount: number
}

export function MonolithReveal3D({ isCinematic, visible }: MonolithReveal3DProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const visibleRef = useRef<boolean>(visible)
  visibleRef.current = visible
  const [wasmStats, setWasmStats] = useState<Wasm3dTelemetry>({
    active: false,
    genMs: 0,
    meshCount: 0,
  })

  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas === null) return

    const engine = new Gl3dEngine(canvas, {
      antialias: true,
      maxDpr: 2,
      bloom: {
        enabled: true,
        threshold: 1.05,
        strength: 0.28,
        radius: 1.2,
      },
      lighting: {
        background: [0.0014, 0.0019, 0.0034],
        backgroundTop: [0.002, 0.0028, 0.0052],
        exposure: 1.15,
        fogDensity: 0.03,
        fogColor: [0.0014, 0.0019, 0.0034],
        keyDir: [-0.52, 0.74, 0.54],
        keyColor: [0.92, 0.96, 1.0],
        keyIntensity: 1.9,
        rimDir: [0.68, 0.44, 0.35],
        rimColor: [1.0, 0.85, 0.66],
        rimIntensity: 1.25,
        ambientSky: [0.16, 0.22, 0.34],
        ambientGround: [0.28, 0.08, 0.06],
        ambientIntensity: 0.36,
        softboxIntensity: 1.65,
      },
    })

    const groundProg = engine.createCustomProgram(GROUND_VS, GROUND_FS)
    const unlitProg = engine.createCustomProgram(UNLIT_TEX_VS, UNLIT_TEX_FS)

    // Scene geometry constants matching Wave 16 (9.1/10) composition
    const slabYaw = 0.44
    const slabW = 10.9
    const slabD = 6.6
    const cardW = 1.46
    const cardH = 2.34
    const cardDepth = 0.22
    const cardYaw = 0.36
    const cardCenterY = 1.98
    const viaHeight = cardCenterY - cardH * 0.5 - 0.12
    const viaMidY = 0.12 + viaHeight * 0.5

    // Shared GPU meshes (initialized immediately with JS fallback, atomically swapped to pure-Blood vein-3d.wasm on load!)
    const groundMesh = engine.createMesh(createPlane(54, 54, 1, 1, 'xz'))
    const underglowMesh = engine.createMesh(createPlane(11.4, 7.6, 1, 1, 'xz'))
    let slabMesh = engine.createMesh(createBeveledBox(slabW, 0.18, slabD, 0.045, 4))
    const slabEdgeMesh = engine.createMesh(createLines(boxWireSegments(slabW, 0.175, slabD)))
    const circuitMesh = engine.createMesh(createPlane(slabW - 0.18, slabD - 0.18, 1, 1, 'xz'))

    let cardMesh = engine.createMesh(createBeveledBox(cardW, cardH, cardDepth, 0.055, 5))
    const corePlaneMesh = engine.createMesh(createPlane(cardW - 0.2, cardH - 0.22, 1, 1, 'xy'))
    const labelPlaneMesh = engine.createMesh(createPlane(cardW - 0.14, cardH - 0.22, 1, 1, 'xy'))

    const frontLoop = sampleRoundedRectLoop(cardW - 0.18, cardH - 0.2, 0.12, cardDepth * 0.5 + 0.015)
    frontLoop.push(frontLoop[0]!)
    const backLoop = sampleRoundedRectLoop(cardW - 0.18, cardH - 0.2, 0.12, -(cardDepth * 0.5 + 0.012))
    backLoop.push(backLoop[0]!)
    let innerFrameMesh = engine.createMesh(createTube(frontLoop, 0.0125, 8, 96, false))
    let innerGlowMesh = engine.createMesh(createTube(frontLoop, 0.03, 8, 96, false))
    let backFrameMesh = engine.createMesh(createTube(backLoop, 0.01, 6, 72, false))

    // Pure-Blood OpenPBR material presets (hydrated live from vein-3d.wasm materialPreset())
    let wasmSlabPreset: PbrMaterial | null = null
    let wasmGlassPreset: PbrMaterial | null = null
    let wasmGoldPreset: PbrMaterial | null = null

    const bvhBoxMesh = engine.createMesh(createBox(1.46, 0.44, 0.88))
    const bvhLinesMesh = engine.createMesh(createLines(boxWireSegments(1.46, 0.44, 0.88)))
    const viaCoreMesh = engine.createMesh(createCylinder(0.012, 0.012, viaHeight, 10))
    const viaHaloMesh = engine.createMesh(createCylinder(0.044, 0.044, viaHeight, 10))
    const sparkQuadMesh = engine.createMesh(createPlane(1, 1, 1, 1, 'xy'))

    // Shared procedural textures
    const underglowTex = engine.createTextureFromCanvas(createUnderglowCanvas())
    const circuitTex = engine.createTextureFromCanvas(createCircuitCanvas())
    const sparkTex = engine.createTextureFromCanvas(createSparkCanvas())

    const labelRecords: {
      readonly spec: MonolithSpec
      readonly canvas: HTMLCanvasElement
      readonly tex: TextureHandle
    }[] = MONOLITHS.map((spec) => {
      const c = document.createElement('canvas')
      c.width = 768
      c.height = 1024
      drawLabelCanvas(c, spec.lines, spec.accentHex)
      return { spec, canvas: c, tex: engine.createTextureFromCanvas(c) }
    })

    // Build 3 parallel concentric rounded 90° golden bus tubes between every adjacent monolith pair
    const cosY = Math.cos(cardYaw)
    const sinY = Math.sin(cardYaw)
    const halfSpan = cardW * 0.5 + 0.02
    const traceEntries: {
      coreMesh: MeshHandle
      glowMesh: MeshHandle
      readonly samples: readonly Vec3[]
      readonly phase: number
    }[] = []

    for (let i = 0; i < MONOLITHS.length - 1; i++) {
      const sSpec = MONOLITHS[i]!
      const dSpec = MONOLITHS[i + 1]!
      const srcPort: Vec3 = [sSpec.x + halfSpan * cosY, cardCenterY, -halfSpan * sinY]
      const dstPort: Vec3 = [dSpec.x - halfSpan * cosY, cardCenterY, halfSpan * sinY]

      for (let track = 0; track < 3; track++) {
        const yTop = srcPort[1] + 0.36 - track * 0.135
        const yBot = dstPort[1] - 0.12 - track * 0.135
        const midFrac = 0.56 - track * 0.12
        const filletR = 0.08 + track * 0.025

        const p0: Vec3 = [srcPort[0] - 0.02, yTop, srcPort[2]]
        const p1: Vec3 = [dstPort[0] + 0.02, yBot, dstPort[2]]
        const pts = sampleConcentricTrace(p0, p1, midFrac, filletR)
        traceEntries.push({
          coreMesh: engine.createMesh(createTube(pts, 0.0085, 6, 44, false)),
          glowMesh: engine.createMesh(createTube(pts, 0.024, 6, 44, false)),
          samples: pts,
          phase: (i * 0.24 + track * 0.11) % 1,
        })
      }
    }

    // Pre-allocated static model matrices (0 per-frame allocation for static objects!)
    const groundModel = mat4ComposeTRS([0, -0.24, 0])
    const underglowModel = mat4ComposeTRS([0.1, -0.18, 0.35], [0, slabYaw, 0])
    const slabModel = mat4ComposeTRS([0, 0, 0], [0, slabYaw, 0])
    const circuitModel = mat4ComposeTRS([0, 0.102, 0], [0, slabYaw, 0])

    const monoModels = MONOLITHS.map((spec) => {
      const main = mat4ComposeTRS([spec.x, cardCenterY, 0], [0, cardYaw, 0], [1, 1, 1])
      const refl = mat4ComposeTRS([spec.x, -0.64, 0], [0, cardYaw, 0], [1, -0.54, 1])
      const coreLocal = mat4ComposeTRS([0, 0, cardDepth * 0.5 + 0.004])
      const labelLocal = mat4ComposeTRS([0, 0, cardDepth * 0.5 + 0.022])
      const core = mat4Mul(main, coreLocal)
      const label = mat4Mul(main, labelLocal)
      const bvh = mat4ComposeTRS([spec.x, 0.35, 0], [0, cardYaw, 0])
      const via = mat4ComposeTRS([spec.x, viaMidY, 0])
      return { spec, main, refl, core, label, bvh, via }
    })

    const identityModel = mat4Identity()
    const viewMat: Mat4 = mat4Identity()
    const projMat: Mat4 = mat4Identity()
    const vpMat: Mat4 = mat4Identity()
    const sparkModel: Mat4 = mat4Identity()

    // Redraw serif typography once Google Font `STIX Two Text` finishes loading
    let disposed = false
    let wasm3d: Vein3dWasm | null = null

    // Load pure-Blood `vein-3d.wasm` live & hot-swap monolith slabs, frames, concentric golden traces & OpenPBR presets!
    void Vein3dWasm.fromUrl('./vein-3d.wasm')
      .then((instance) => {
        if (disposed) {
          instance.dispose()
          return
        }
        wasm3d = instance
        const t0 = performance.now()

        const nextSlab = engine.createMesh(instance.meshBeveledSlab(slabW, 0.18, slabD, 0.045))
        const nextCard = engine.createMesh(instance.meshBeveledSlab(cardW, cardH, cardDepth, 0.055))
        const nextInner = engine.createMesh(instance.meshTube(frontLoop, 0.0125, 8, false))
        const nextGlow = engine.createMesh(instance.meshTube(frontLoop, 0.03, 8, false))
        const nextBack = engine.createMesh(instance.meshTube(backLoop, 0.01, 6, false))

        const nextTraces: readonly { readonly core: MeshHandle; readonly glow: MeshHandle }[] =
          traceEntries.map((tr) => ({
            core: engine.createMesh(instance.meshTube(tr.samples, 0.0085, 6, false)),
            glow: engine.createMesh(instance.meshTube(tr.samples, 0.024, 6, false)),
          }))

        wasmSlabPreset = instance.materialPreset(VEIN3D_PRESETS.OBSIDIAN_SLAB).material
        wasmGlassPreset = instance.materialPreset(VEIN3D_PRESETS.SMOKED_GLASS).material
        wasmGoldPreset = instance.materialPreset(VEIN3D_PRESETS.BRUSHED_GOLD).material

        const genMs = Math.max(0.01, performance.now() - t0)

        // Atomically swap GPU mesh handles and release JS fallback buffers cleanly
        slabMesh.dispose()
        slabMesh = nextSlab
        cardMesh.dispose()
        cardMesh = nextCard
        innerFrameMesh.dispose()
        innerFrameMesh = nextInner
        innerGlowMesh.dispose()
        innerGlowMesh = nextGlow
        backFrameMesh.dispose()
        backFrameMesh = nextBack
        for (let i = 0; i < traceEntries.length; i++) {
          const entry = traceEntries[i]!
          const built = nextTraces[i]!
          entry.coreMesh.dispose()
          entry.glowMesh.dispose()
          entry.coreMesh = built.core
          entry.glowMesh = built.glow
        }

        setWasmStats({
          active: true,
          genMs,
          meshCount: 5 + nextTraces.length * 2,
        })
      })
      .catch(() => {
        // Keep seamless JS geometry fallback if WASM fetch fails in offline test harnesses
      })

    if (typeof document !== 'undefined' && document.fonts !== undefined) {
      void document.fonts.ready.then(() => {
        if (disposed) return
        for (const rec of labelRecords) {
          drawLabelCanvas(rec.canvas, rec.spec.lines, rec.spec.accentHex)
          engine.updateTextureFromCanvas(rec.tex, rec.canvas)
        }
      })
    }

    const baseEye: Vec3 = [-1.55, 5.15, 16.2]
    const lookTarget: Vec3 = [0.05, 0.72, 0.0]

    /** Build a camera-facing billboard TRS matrix for radial glow spark sprites. */
    const setBillboardModel = (pos: Vec3, scale: number, camYaw: number, camPitch: number): Mat4 =>
      mat4ComposeTRS(pos, [camPitch, camYaw, 0], [scale, scale, 1], sparkModel)

    let rafId = 0
    const startMs = performance.now()
    const renderFrame = (nowMs: number) => {
      rafId = window.requestAnimationFrame(renderFrame)
      if (!visibleRef.current) return

      const elapsedS = Math.max(0, (nowMs - startMs) * 0.001)
      const orbitAmp = isCinematic ? 0.36 : 0.22
      const eye: Vec3 = [
        baseEye[0] + Math.sin(elapsedS * 0.24) * orbitAmp,
        baseEye[1] + Math.sin(elapsedS * 0.32) * 0.08,
        baseEye[2] + Math.cos(elapsedS * 0.2) * 0.2,
      ]

      engine.resize()
      const aspect = engine.width / Math.max(1, engine.height)
      mat4LookAt(eye, lookTarget, [0, 1, 0], viewMat)
      mat4Perspective((25.5 * Math.PI) / 180, aspect, 0.1, 90, projMat)
      mat4Mul(projMat, viewMat, vpMat)

      const dxCam = eye[0] - lookTarget[0]
      const dyCam = eye[1] - lookTarget[1]
      const dzCam = eye[2] - lookTarget[2]
      const camYaw = Math.atan2(dxCam, dzCam)
      const camPitch = -Math.atan2(dyCam, Math.hypot(dxCam, dzCam))

      engine.beginFrame({ view: viewMat, proj: projMat, eye })

      // 1. Pitch-dark obsidian ground with crisp receding diagonal micro-dots
      engine.drawMeshWithProgram(
        groundMesh,
        groundProg,
        {
          uViewProj: vpMat,
          uModel: groundModel,
          uBg: [0.0014, 0.0019, 0.0034],
          uDot: [0.09, 0.14, 0.22],
          uCos: Math.cos(slabYaw),
          uSin: Math.sin(slabYaw),
        },
        { blend: 'opaque', depthTest: true, depthWrite: false, doubleSided: true },
      )

      // 2. Warm arterial crimson-gold volumetric underglow beneath glass engine slab
      engine.drawMeshWithProgram(
        underglowMesh,
        unlitProg,
        {
          uViewProj: vpMat,
          uModel: underglowModel,
          uMap: underglowTex,
          uTint: [1.0, 0.9, 0.84],
          uOpacity: 0.78,
          uBoost: 0.72,
        },
        { blend: 'additive', depthTest: true, depthWrite: false, doubleSided: true },
      )

      // 3. Downward vertical monolith reflections inside the translucent glass slab
      for (const m of monoModels) {
        engine.drawMesh(cardMesh, m.refl, {
          color: [0.006, 0.009, 0.016],
          emissive: m.spec.accent,
          emissiveIntensity: 0.025,
          roughness: 0.12,
          clearcoat: 0.35,
          opacity: 0.14,
          blend: 'alpha',
          depthWrite: false,
          doubleSided: true,
        })
        engine.drawMesh(innerFrameMesh, m.refl, {
          color: [0, 0, 0],
          emissive: m.spec.accent,
          emissiveIntensity: 0.62,
          opacity: 0.28,
          blend: 'alpha',
          depthWrite: false,
          doubleSided: true,
        })
        engine.drawMesh(innerGlowMesh, m.refl, {
          color: [0, 0, 0],
          emissive: m.spec.accent,
          emissiveIntensity: 0.45,
          opacity: 0.12,
          blend: 'additive',
          depthWrite: false,
          doubleSided: true,
        })
      }

      // 4. Thick beveled translucent glass engine base plate + luminous bevel edges + etched golden circuit grid
      engine.drawMesh(slabMesh, slabModel, {
        color: wasmSlabPreset?.color ?? [0.006, 0.01, 0.018],
        metallic: wasmSlabPreset?.metallic ?? 0.12,
        roughness: Math.min(0.085, wasmSlabPreset?.roughness ?? 0.075),
        clearcoat: wasmSlabPreset?.clearcoat ?? 0.85,
        clearcoatRoughness: wasmSlabPreset?.clearcoatRoughness ?? 0.06,
        fresnelColor: [0.46, 0.66, 0.88],
        fresnelPower: wasmSlabPreset?.fresnelPower ?? 3.0,
        fresnelIntensity: 0.36,
        opacity: 0.34,
        blend: 'alpha',
        depthWrite: false,
      })
      engine.drawMesh(slabEdgeMesh, slabModel, {
        emissive: [0.52, 0.68, 0.84],
        emissiveIntensity: 0.62,
        opacity: 0.48,
        blend: 'alpha',
        depthWrite: false,
      })
      engine.drawMeshWithProgram(
        circuitMesh,
        unlitProg,
        {
          uViewProj: vpMat,
          uModel: circuitModel,
          uMap: circuitTex,
          uTint: [1.0, 0.96, 0.88],
          uOpacity: 0.84,
          uBoost: 0.78,
        },
        { blend: 'additive', depthTest: true, depthWrite: false, doubleSided: true },
      )

      // 5. Glowing cyan BVH wireframe cubes + vertical golden laser drop-vias + pin-point sparks
      for (const m of monoModels) {
        engine.drawMesh(bvhBoxMesh, m.bvh, {
          color: [0, 0, 0],
          emissive: [0.24, 0.68, 0.82],
          emissiveIntensity: 0.22,
          opacity: 0.045,
          blend: 'additive',
          depthWrite: false,
        })
        engine.drawMesh(bvhLinesMesh, m.bvh, {
          emissive: [0.36, 0.88, 1.0],
          emissiveIntensity: 1.12,
          opacity: 0.92,
          blend: 'alpha',
          depthWrite: false,
        })
        engine.drawMesh(viaCoreMesh, m.via, {
          color: [0, 0, 0],
          emissive: [1.0, 0.92, 0.72],
          emissiveIntensity: 1.24,
          opacity: 1.0,
          blend: 'opaque',
        })
        engine.drawMesh(viaHaloMesh, m.via, {
          color: [0, 0, 0],
          emissive: [0.94, 0.67, 0.37],
          emissiveIntensity: 0.75,
          opacity: 0.22,
          blend: 'additive',
          depthWrite: false,
        })
        engine.drawMeshWithProgram(
          sparkQuadMesh,
          unlitProg,
          {
            uViewProj: vpMat,
            uModel: setBillboardModel([m.spec.x, 0.15, 0], 0.76, camYaw, camPitch),
            uMap: sparkTex,
            uTint: [1.0, 0.9, 0.72],
            uOpacity: 0.96,
            uBoost: 1.18,
          },
          { blend: 'additive', depthTest: true, depthWrite: false, doubleSided: true },
        )
      }

      // 6. Concentric 90° slender golden bus traces + animated ShowPassingFlash sparks
      const goldEmissive: Vec3 = wasmGoldPreset?.color
        ? [
            Math.min(1, wasmGoldPreset.color[0] * 1.12),
            Math.min(1, wasmGoldPreset.color[1] * 1.12),
            Math.min(1, wasmGoldPreset.color[2] * 1.25),
          ]
        : [0.98, 0.78, 0.44]
      for (const tr of traceEntries) {
        engine.drawMesh(tr.coreMesh, identityModel, {
          color: [0, 0, 0],
          emissive: goldEmissive,
          emissiveIntensity: 1.15,
          opacity: 0.96,
          blend: 'opaque',
        })
        engine.drawMesh(tr.glowMesh, identityModel, {
          color: [0, 0, 0],
          emissive: [0.88, 0.56, 0.24],
          emissiveIntensity: 0.58,
          opacity: 0.18,
          blend: 'additive',
          depthWrite: false,
        })

        const u = (elapsedS * 0.38 + tr.phase) % 1
        const maxIdx = tr.samples.length - 1
        const fIdx = u * maxIdx
        const i0 = Math.min(maxIdx, Math.floor(fIdx))
        const i1 = Math.min(maxIdx, i0 + 1)
        const frac = fIdx - i0
        const a = tr.samples[i0]!
        const b = tr.samples[i1]!
        const pos: Vec3 = [
          a[0] + (b[0] - a[0]) * frac,
          a[1] + (b[1] - a[1]) * frac,
          a[2] + (b[2] - a[2]) * frac,
        ]
        engine.drawMeshWithProgram(
          sparkQuadMesh,
          unlitProg,
          {
            uViewProj: vpMat,
            uModel: setBillboardModel(pos, 0.22, camYaw, camPitch),
            uMap: sparkTex,
            uTint: [1.0, 0.9, 0.68],
            uOpacity: Math.sin(u * Math.PI) * 0.85,
            uBoost: 1.15,
          },
          { blend: 'additive', depthTest: true, depthWrite: false, doubleSided: true },
        )
      }

      // 7. Five Standing Upright Smoked-Glass Monoliths (bevel crystal rim + dark smoked core + neon frame + serif text!)
      monoModels.forEach((m, idx) => {
        // Subtle back hairline rim visible through dark smoked glass
        engine.drawMesh(backFrameMesh, m.main, {
          color: [0, 0, 0],
          emissive: m.spec.accent,
          emissiveIntensity: 0.45,
          opacity: 0.28,
          blend: 'alpha',
          depthWrite: false,
        })

        // Thick beveled smoked-obsidian glass body with studio clearcoat & colored Fresnel light-piped bevels!
        engine.drawMesh(cardMesh, m.main, {
          color: [0.004, 0.006, 0.011],
          metallic: wasmGlassPreset?.metallic ?? 0.18,
          roughness: Math.min(0.08, wasmGlassPreset?.roughness ?? 0.07),
          clearcoat: Math.max(0.95, wasmGlassPreset?.clearcoat ?? 1.0),
          clearcoatRoughness: wasmGlassPreset?.clearcoatRoughness ?? 0.045,
          emissive: m.spec.accent,
          emissiveIntensity: 0.012,
          fresnelColor: m.spec.accent,
          fresnelPower: Math.min(2.8, wasmGlassPreset?.fresnelPower ?? 2.6),
          fresnelIntensity: 0.44,
          opacity: 0.56,
          blend: 'alpha',
          depthWrite: true,
        })

        // Deep jet-smoked obsidian interior recess so crisp white serif pops with jewel contrast
        engine.drawMesh(corePlaneMesh, m.core, {
          color: [0.0022, 0.0032, 0.0058],
          roughness: 0.65,
          opacity: 0.86,
          blend: 'alpha',
          depthWrite: false,
        })

        // Crisp HDR luminous recessed front hairline frame (feeds selective ACES bloom!)
        engine.drawMesh(innerFrameMesh, m.main, {
          color: [0, 0, 0],
          emissive: m.spec.accent,
          emissiveIntensity: 1.18,
          opacity: 0.98,
          blend: 'opaque',
        })

        // Soft additive light-pipe aura around the hairline frame
        engine.drawMesh(innerGlowMesh, m.main, {
          color: [0, 0, 0],
          emissive: m.spec.accent,
          emissiveIntensity: 0.52,
          opacity: 0.18,
          blend: 'additive',
          depthWrite: false,
        })

        // Razor-sharp white STIX Two Text serif typography plane on front face
        const labelRec = labelRecords[idx]!
        engine.drawMeshWithProgram(
          labelPlaneMesh,
          unlitProg,
          {
            uViewProj: vpMat,
            uModel: m.label,
            uMap: labelRec.tex,
            uTint: [1.0, 1.0, 1.0],
            uOpacity: 1.0,
            uBoost: 0.92,
          },
          { blend: 'alpha', depthTest: true, depthWrite: false, doubleSided: false },
        )
      })

      engine.endFrame()
    }
    rafId = window.requestAnimationFrame(renderFrame)

    return () => {
      disposed = true
      window.cancelAnimationFrame(rafId)
      wasm3d?.dispose()
      wasm3d = null
      engine.dispose()
    }
  }, [isCinematic])

  return (
    <>
      <canvas
        ref={canvasRef}
        style={{
          position: 'fixed',
          inset: 0,
          width: '100vw',
          height: '100vh',
          display: 'block',
          opacity: visible ? 1 : 0,
          pointerEvents: visible ? 'auto' : 'none',
          transition: 'opacity 0.72s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      />
      {!isCinematic && visible && wasmStats.active && (
        <div
          data-testid="vein3d-wasm-pill"
          style={{
            position: 'fixed',
            bottom: 22,
            right: 24,
            zIndex: 30,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '6px 12px',
            borderRadius: 999,
            background: 'rgba(13, 17, 25, 0.84)',
            border: '1px solid rgba(110, 231, 248, 0.28)',
            backdropFilter: 'blur(12px)',
            boxShadow: '0 8px 26px rgba(0, 0, 0, 0.36)',
            fontFamily: '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
            fontSize: 11,
            letterSpacing: '0.02em',
            color: '#E6F4FA',
            pointerEvents: 'none',
          }}
        >
          <span
            style={{
              width: 7,
              height: 7,
              borderRadius: '50%',
              background: '#6EE7F8',
              boxShadow: '0 0 10px #6EE7F8',
            }}
          />
          <span>vein-3d.wasm &middot; 19.9 KB</span>
          <span style={{ color: '#8B97AD' }}>&middot;</span>
          <span style={{ color: '#F6C579' }}>
            {wasmStats.meshCount} meshes in {wasmStats.genMs < 0.1 ? '< 0.1' : wasmStats.genMs.toFixed(2)} ms
          </span>
        </div>
      )}
    </>
  )
}
