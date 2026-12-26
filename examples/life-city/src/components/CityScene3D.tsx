import { useEffect, useRef, useState } from 'react'
import {
  Gl3dEngine,
  Vein3dWasm,
  createBox,
  createCylinder,
  createLines,
  createPlane,
  createSphere,
  createTorus,
  createTube,
  mat4ComposeTRS,
  mat4Invert,
  mat4LookAt,
  mat4Mul,
  mat4Perspective,
  mergeGeometries,
  rayBox,
  rayFromNdc,
  rayPlaneY,
  transformGeometry,
  v3Lerp,
  type CameraFrame,
  type GeometryData,
  type Mat4,
  type MeshHandle,
  type PbrMaterial,
  type TextureHandle,
  type Vec3,
} from '../../../../js/gl3d/dist/index.js'
import {
  BUILDING_SPECS,
  EDGE_COLORS,
  GRID_MAX,
  GRID_MIN,
  TILE_WORLD_SIZE,
  gridToWorld,
  isBoulevardTile,
  type BuildingKind,
  type BuildingNode,
  type CameraMode,
  type CityEdge,
  type CityState,
  type EdgeKind,
} from '../sim/cityGraphSim.ts'

interface CityScene3DProps {
  readonly city: CityState
  readonly cameraMode: CameraMode
  readonly activeTool: BuildingKind | 'inspect'
  readonly visibleEdgeKinds: Readonly<Record<EdgeKind, boolean>>
  readonly cinematic: boolean
  readonly onPlaceBuilding: (kind: BuildingKind, gx: number, gz: number) => void
  readonly onToggleNode: (nodeId: number) => void
  readonly onHoverInfo: (info: string | null) => void
  readonly onWasmReady?: (ready: boolean) => void
}

function manimSmooth(t: number): number {
  const x = Math.max(0, Math.min(1, t))
  const s = 1 / (1 + Math.exp(-10 * (x - 0.5)))
  const s0 = 1 / (1 + Math.exp(5))
  const s1 = 1 / (1 + Math.exp(-5))
  return (s - s0) / (s1 - s0)
}

/** Convert `#RRGGBB` hex string to linear-space `[r, g, b]` Vec3 for `@vein/gl3d` PBR shading. */
function hexToLinear(hex: string): Vec3 {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex
  const n = Number.parseInt(clean, 16)
  const sr = ((n >> 16) & 0xff) / 255
  const sg = ((n >> 8) & 0xff) / 255
  const sb = (n & 0xff) / 255
  return [Math.pow(sr, 2.2), Math.pow(sg, 2.2), Math.pow(sb, 2.2)]
}

function scaleColor(c: Vec3, s: number): Vec3 {
  return [c[0] * s, c[1] * s, c[2] * s]
}

/** Generate the 12 wireframe edge segments of a box centered at `(cx, cy, cz)`. */
function boxEdgeSegments(w: number, h: number, d: number, cx = 0, cy = 0, cz = 0): [Vec3, Vec3][] {
  const hx = w * 0.5
  const hy = h * 0.5
  const hz = d * 0.5
  const p000: Vec3 = [cx - hx, cy - hy, cz - hz]
  const p100: Vec3 = [cx + hx, cy - hy, cz - hz]
  const p101: Vec3 = [cx + hx, cy - hy, cz + hz]
  const p001: Vec3 = [cx - hx, cy - hy, cz + hz]
  const p010: Vec3 = [cx - hx, cy + hy, cz - hz]
  const p110: Vec3 = [cx + hx, cy + hy, cz - hz]
  const p111: Vec3 = [cx + hx, cy + hy, cz + hz]
  const p011: Vec3 = [cx - hx, cy + hy, cz + hz]
  return [
    [p000, p100], [p100, p101], [p101, p001], [p001, p000],
    [p010, p110], [p110, p111], [p111, p011], [p011, p010],
    [p000, p010], [p100, p110], [p101, p111], [p001, p011],
  ]
}

/** Generate crisp wireframe segments of a 4-sided pyramid canopy centered at `(0, baseY, 0)`. */
function pyramidEdgeSegments(radius: number, height: number, baseY: number): [Vec3, Vec3][] {
  const c0: Vec3 = [-radius, baseY, -radius]
  const c1: Vec3 = [radius, baseY, -radius]
  const c2: Vec3 = [radius, baseY, radius]
  const c3: Vec3 = [-radius, baseY, radius]
  const apex: Vec3 = [0, baseY + height, 0]
  return [
    [c0, c1], [c1, c2], [c2, c3], [c3, c0],
    [c0, apex], [c1, apex], [c2, apex], [c3, apex],
  ]
}

/** Generate faceted crystal geodesic wireframe around a sphere/octahedron canopy. */
function crystalEdgeSegments(cx: number, cy: number, cz: number, r: number): [Vec3, Vec3][] {
  const top: Vec3 = [cx, cy + r, cz]
  const bot: Vec3 = [cx, cy - r, cz]
  const ring: Vec3[] = []
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2
    ring.push([cx + Math.cos(a) * r, cy, cz + Math.sin(a) * r])
  }
  const segs: [Vec3, Vec3][] = []
  for (let i = 0; i < 6; i++) {
    const p0 = ring[i]
    const p1 = ring[(i + 1) % 6]
    if (!p0 || !p1) continue
    segs.push([p0, p1], [p0, top], [p0, bot])
  }
  return segs
}

/** High-resolution velvety satin obsidian blueprint stage texture. */
function createObsidianBlueprintCanvas(): HTMLCanvasElement {
  const size = 2048
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const baseGrad = ctx.createLinearGradient(0, 0, size, size)
    baseGrad.addColorStop(0, '#090E18')
    baseGrad.addColorStop(0.44, '#0F1726')
    baseGrad.addColorStop(0.68, '#0B111D')
    baseGrad.addColorStop(1, '#070B12')
    ctx.fillStyle = baseGrad
    ctx.fillRect(0, 0, size, size)

    const keyPool = ctx.createRadialGradient(
      size * 0.44,
      size * 0.44,
      size * 0.02,
      size * 0.48,
      size * 0.48,
      size * 0.54,
    )
    keyPool.addColorStop(0, 'rgba(98, 174, 218, 0.16)')
    keyPool.addColorStop(0.55, 'rgba(64, 112, 158, 0.06)')
    keyPool.addColorStop(1, 'rgba(10, 14, 22, 0.0)')
    ctx.fillStyle = keyPool
    ctx.fillRect(0, 0, size, size)

    const cells = GRID_MAX - GRID_MIN + 1
    const step = size / cells
    const aveIdx = 5
    const aveStart = aveIdx * step

    // Recessed satin obsidian boulevards
    ctx.fillStyle = 'rgba(24, 35, 56, 0.68)'
    ctx.fillRect(aveStart, 0, step, size)
    ctx.fillRect(0, aveStart, size, step)

    // Etched golden & sapphire boulevard circuit traces
    ctx.strokeStyle = 'rgba(245, 186, 102, 0.58)'
    ctx.lineWidth = 2.6
    ctx.beginPath()
    ctx.moveTo(aveStart + step * 0.5, 0)
    ctx.lineTo(aveStart + step * 0.5, size)
    ctx.moveTo(0, aveStart + step * 0.5)
    ctx.lineTo(size, aveStart + step * 0.5)
    ctx.stroke()

    ctx.strokeStyle = 'rgba(88, 196, 221, 0.38)'
    ctx.lineWidth = 1.6
    for (const off of [step * 0.22, step * 0.78]) {
      ctx.beginPath()
      ctx.moveTo(aveStart + off, 0)
      ctx.lineTo(aveStart + off, size)
      ctx.moveTo(0, aveStart + off)
      ctx.lineTo(size, aveStart + off)
      ctx.stroke()
    }

    // Refined architectural central plaza medallion at (0, 0)
    const cx = aveStart + step * 0.5
    const cy = aveStart + step * 0.5
    ctx.strokeStyle = 'rgba(248, 200, 96, 0.72)'
    ctx.lineWidth = 2.6
    ctx.beginPath()
    ctx.arc(cx, cy, step * 0.36, 0, Math.PI * 2)
    ctx.stroke()
    ctx.strokeStyle = 'rgba(88, 196, 221, 0.48)'
    ctx.lineWidth = 1.6
    ctx.beginPath()
    ctx.arc(cx, cy, step * 0.22, 0, Math.PI * 2)
    ctx.stroke()
    ctx.fillStyle = 'rgba(248, 200, 96, 0.78)'
    ctx.beginPath()
    ctx.arc(cx, cy, 7.5, 0, Math.PI * 2)
    ctx.fill()

    // Crisp parcel hairline grid
    ctx.strokeStyle = 'rgba(116, 178, 218, 0.14)'
    ctx.lineWidth = 1.2
    for (let i = 0; i <= cells; i++) {
      const p = i * step
      ctx.beginPath()
      ctx.moveTo(p, 0)
      ctx.lineTo(p, size)
      ctx.moveTo(0, p)
      ctx.lineTo(size, p)
      ctx.stroke()
    }

    // Precision Manim dotted grid across the entire satin obsidian slab
    ctx.fillStyle = 'rgba(210, 228, 252, 0.58)'
    const dotStep = step / 4
    for (let y = dotStep * 0.5; y < size; y += dotStep) {
      for (let x = dotStep * 0.5; x < size; x += dotStep) {
        ctx.beginPath()
        ctx.arc(x, y, 2.05, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }
  return canvas
}

/** Wide receding studio outer floor texture with subtle micro-dots and radial obsidian vignette. */
function createOuterStudioDotCanvas(): HTMLCanvasElement {
  const size = 1024
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.fillStyle = '#04070E'
    ctx.fillRect(0, 0, size, size)
    ctx.fillStyle = 'rgba(116, 152, 198, 0.16)'
    const step = 12
    for (let y = 6; y < size; y += step) {
      for (let x = 6; x < size; x += step) {
        ctx.beginPath()
        ctx.arc(x, y, 0.72, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    const vig = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.16, size * 0.5, size * 0.5, size * 0.5)
    vig.addColorStop(0, 'rgba(3, 5, 11, 0.0)')
    vig.addColorStop(0.65, 'rgba(3, 5, 11, 0.55)')
    vig.addColorStop(1, 'rgba(2, 4, 9, 1.0)')
    ctx.fillStyle = vig
    ctx.fillRect(0, 0, size, size)
  }
  return canvas
}

/** Glossy smoked-obsidian architectural glass curtain-wall texture with diagonal softbox sheen & mullions. */
function createCurtainWallCanvas(): HTMLCanvasElement {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const g = ctx.createLinearGradient(0, 0, size, size)
    g.addColorStop(0, '#3D5476')
    g.addColorStop(0.45, '#213048')
    g.addColorStop(1, '#141D2E')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, size, size)

    const sheen = ctx.createLinearGradient(0, 0, size * 0.9, size * 0.75)
    sheen.addColorStop(0.2, 'rgba(195, 236, 255, 0.0)')
    sheen.addColorStop(0.38, 'rgba(210, 242, 255, 0.38)')
    sheen.addColorStop(0.48, 'rgba(255, 240, 212, 0.18)')
    sheen.addColorStop(0.62, 'rgba(195, 236, 255, 0.0)')
    ctx.fillStyle = sheen
    ctx.fillRect(0, 0, size, size)

    const topRim = ctx.createLinearGradient(0, 0, 0, 24)
    topRim.addColorStop(0, 'rgba(220, 244, 255, 0.45)')
    topRim.addColorStop(1, 'rgba(220, 244, 255, 0.0)')
    ctx.fillStyle = topRim
    ctx.fillRect(0, 0, size, 24)

    ctx.strokeStyle = 'rgba(182, 224, 252, 0.44)'
    ctx.lineWidth = 2.2
    for (let x = 0; x <= size; x += 64) {
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, size)
      ctx.stroke()
    }
    ctx.strokeStyle = 'rgba(182, 224, 252, 0.30)'
    ctx.lineWidth = 1.5
    for (let y = 0; y <= size; y += 32) {
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(size, y)
      ctx.stroke()
    }
  }
  return canvas
}

/** Soft radial glow texture for ground contact pools & under-slab crimson-gold volumetric aura. */
function createRadialGlowCanvas(): HTMLCanvasElement {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const g = ctx.createRadialGradient(size * 0.5, size * 0.5, 0, size * 0.5, size * 0.5, size * 0.5)
    g.addColorStop(0, 'rgba(255, 255, 255, 1.0)')
    g.addColorStop(0.28, 'rgba(255, 255, 255, 0.52)')
    g.addColorStop(0.66, 'rgba(255, 255, 255, 0.14)')
    g.addColorStop(1, 'rgba(255, 255, 255, 0.0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, size, size)
  }
  return canvas
}

/** Crisp etched Vein node socket baseplate texture (rounded-square frame + inner ring + corner micro-pins). */
function createNodeSocketCanvas(hexColor: string): HTMLCanvasElement {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.clearRect(0, 0, size, size)
    ctx.strokeStyle = hexColor
    ctx.shadowColor = hexColor
    ctx.shadowBlur = 14

    const pad = 20
    const r = 28
    const w = size - pad * 2
    ctx.lineWidth = 4.6
    ctx.beginPath()
    ctx.roundRect(pad, pad, w, w, r)
    ctx.stroke()

    ctx.lineWidth = 2.2
    ctx.globalAlpha = 0.72
    ctx.beginPath()
    ctx.arc(size * 0.5, size * 0.5, size * 0.31, 0, Math.PI * 2)
    ctx.stroke()

    ctx.globalAlpha = 0.96
    for (const [cx, cy] of [
      [pad + 10, pad + 10],
      [size - pad - 10, pad + 10],
      [pad + 10, size - pad - 10],
      [size - pad - 10, size - pad - 10],
    ] as const) {
      ctx.beginPath()
      ctx.arc(cx, cy, 4, 0, Math.PI * 2)
      ctx.fillStyle = hexColor
      ctx.fill()
    }
  }
  return canvas
}

function edgeArchHeight(kind: EdgeKind, blueprintBlend: number): number {
  const base =
    kind === 'power'
      ? 5.6
      : kind === 'water'
        ? 3.8
        : kind === 'goods'
          ? 2.5
          : 0.72
  return base * (1 - blueprintBlend * 0.88) + 0.22
}

function evalQuadBezier(a: Vec3, ctrl: Vec3, b: Vec3, t: number): Vec3 {
  const u = 1 - t
  return [
    u * u * a[0] + 2 * u * t * ctrl[0] + t * t * b[0],
    u * u * a[1] + 2 * u * t * ctrl[1] + t * t * b[1],
    u * u * a[2] + 2 * u * t * ctrl[2] + t * t * b[2],
  ]
}

interface BuildingPart {
  readonly mesh: MeshHandle
  readonly role: 'opaque' | 'interior' | 'beacon' | 'glass' | 'bevel' | 'reflection'
  readonly baseColor: Vec3
  readonly emissiveColor?: Vec3
  readonly opacity?: number
  readonly doubleSided?: boolean
}

interface BuildingVisual {
  readonly nodeId: number
  readonly kind: BuildingKind
  readonly wx: number
  readonly wz: number
  readonly hitHeight: number
  readonly accentLinear: Vec3
  readonly bornWallMs: number
  readonly builtWithWasm: boolean
  readonly parts: readonly BuildingPart[]
}

interface EdgeVisual {
  readonly edge: CityEdge
  readonly a: Vec3
  readonly b: Vec3
  readonly ctrl: Vec3
  readonly coreMesh: MeshHandle
  readonly haloMesh: MeshHandle
  readonly colorLinear: Vec3
  readonly bornWallMs: number
}

/** Build a merged geometry collection of smoked-glass architectural meshes for one building node (minimal draw calls). */
function buildSmokedGlassBuilding(
  engine: Gl3dEngine,
  node: BuildingNode,
  bornWallMs: number,
  wasm: Vein3dWasm | null,
): BuildingVisual {
  const wp = gridToWorld(node.gx, node.gz)
  const spec = BUILDING_SPECS[node.kind]
  const accentLinear = hexToLinear(spec.colorHex)

  const opaqueGeos: GeometryData[] = []
  const interiorGeos: GeometryData[] = []
  const beaconGeos: GeometryData[] = []
  const glassGeos: GeometryData[] = []
  const reflectionGeos: GeometryData[] = []
  const bevelSegs: [Vec3, Vec3][] = []

  const addGeo = (list: GeometryData[], geo: GeometryData, pos: Vec3, rot: Vec3 = [0, 0, 0]) => {
    list.push(transformGeometry(geo, mat4ComposeTRS(pos, rot, [1, 1, 1])))
  }

  // Ground architectural plinth + glowing bevel
  addGeo(opaqueGeos, createBox(2.12, 0.16, 2.12), [0, 0.46, 0])
  bevelSegs.push(...boxEdgeSegments(2.14, 0.17, 2.14, 0, 0.46, 0))

  // Luminous golden vertical drop-via pin + contact dot (concept_04 signature!)
  addGeo(beaconGeos, createCylinder(0.032, 0.032, 0.55, 8), [0, 0.26, 0])
  addGeo(beaconGeos, createSphere(0.1, 8, 6), [0, 0.06, 0])

  let interiorColor = hexToLinear('#FFBE64')
  let glassColor = hexToLinear('#9CBCE0')
  let glassOpacity = 0.48
  let hitHeight = 3.2

  if (node.kind === 'home') {
    const h = 2.4 + node.heightTier * 1.15
    const baseY = 0.55
    hitHeight = baseY + h + 0.3
    addGeo(glassGeos, createBox(1.78, h, 1.78), [0, baseY + h * 0.5, 0])
    bevelSegs.push(...boxEdgeSegments(1.79, h + 0.01, 1.79, 0, baseY + h * 0.5, 0))
    addGeo(reflectionGeos, createBox(1.64, h, 1.64), [0, baseY + h * 0.5, 0])

    for (const [mx, mz] of [
      [-0.87, -0.87],
      [0.87, -0.87],
      [-0.87, 0.87],
      [0.87, 0.87],
    ] as const) {
      addGeo(opaqueGeos, createBox(0.065, h, 0.065), [mx, baseY + h * 0.5, mz])
    }

    const floors = Math.max(4, Math.floor(h / 0.64))
    for (let f = 0; f < floors; f++) {
      const fy = baseY + 0.34 + f * ((h - 0.52) / Math.max(1, floors - 1))
      addGeo(interiorGeos, createBox(1.48, 0.075, 1.48), [0, fy, 0])
    }
    addGeo(opaqueGeos, createBox(0.9, h - 0.18, 0.9), [0, baseY + h * 0.5, 0])

    // Recessed dark rooftop parapet + glowing sapphire perimeter frame
    addGeo(opaqueGeos, createBox(1.52, 0.22, 1.52), [0, baseY + h + 0.11, 0])
    bevelSegs.push(...boxEdgeSegments(1.56, 0.24, 1.56, 0, baseY + h + 0.11, 0))
    addGeo(beaconGeos, createBox(0.46, 0.06, 0.46), [0, baseY + h + 0.25, 0])
  } else if (node.kind === 'solar') {
    hitHeight = 3.4
    interiorColor = hexToLinear('#2A64B8')
    for (const zOff of [-0.55, 0.55]) {
      addGeo(interiorGeos, createBox(1.9, 0.09, 0.8), [0, 1.05, zOff], [0.36, 0, 0])
      bevelSegs.push(...boxEdgeSegments(1.92, 0.1, 0.82, 0, 1.05, zOff))
    }
    addGeo(opaqueGeos, createCylinder(0.06, 0.1, 2.35, 10), [0, 1.65, 0])
    addGeo(beaconGeos, createSphere(0.32, 10, 8), [0, 3.05, 0])
    addGeo(beaconGeos, createTorus(0.56, 0.026, 8, 28), [0, 3.05, 0], [0.22, 0, 0.25])
    addGeo(reflectionGeos, createBox(1.7, 1.8, 1.7), [0, 1.0, 0])
  } else if (node.kind === 'water') {
    hitHeight = 3.8
    glassColor = hexToLinear('#5CC8EC')
    glassOpacity = 0.38
    interiorColor = hexToLinear('#1A82AC')
    const makeCyl = (rt: number, rb: number, h: number, segs: number, capped: boolean): GeometryData =>
      wasm ? wasm.meshCylinder(rt, rb, h, segs, capped) : createCylinder(rt, rb, h, segs, !capped)
    for (const [sx, sz] of [
      [-0.56, -0.56],
      [0.56, -0.56],
      [-0.56, 0.56],
      [0.56, 0.56],
    ] as const) {
      addGeo(opaqueGeos, makeCyl(0.055, 0.08, 2.05, 8, true), [sx, 1.48, sz])
    }
    addGeo(glassGeos, makeCyl(0.96, 0.92, 1.48, 24, false), [0, 2.95, 0])
    for (let r = 0; r < 6; r++) {
      const ang = (r / 6) * Math.PI * 2
      addGeo(opaqueGeos, createBox(0.045, 1.52, 0.045), [Math.cos(ang) * 0.96, 2.95, Math.sin(ang) * 0.96])
    }
    addGeo(interiorGeos, makeCyl(0.76, 0.74, 0.92, 20, true), [0, 2.75, 0])
    for (const [ry, rad] of [
      [2.22, 0.95],
      [3.22, 0.88],
      [3.68, 0.98],
    ] as const) {
      addGeo(beaconGeos, createTorus(rad, 0.028, 8, 28), [0, ry, 0])
    }
    addGeo(reflectionGeos, makeCyl(0.85, 0.85, 2.8, 16, true), [0, 1.6, 0])
  } else if (node.kind === 'farm') {
    hitHeight = 2.0
    interiorColor = hexToLinear('#47C478')
    glassColor = hexToLinear('#72DC96')
    glassOpacity = 0.42
    for (const zOff of [-0.45, 0, 0.45]) {
      addGeo(interiorGeos, createBox(1.5, 0.12, 0.24), [0, 0.66, zOff])
    }
    addGeo(glassGeos, createSphere(1.02, 18, 12), [0, 0.62, 0])
    bevelSegs.push(...crystalEdgeSegments(0, 0.62, 0, 1.04))
    addGeo(reflectionGeos, createCylinder(0.95, 0.95, 1.2, 16), [0, 0.7, 0])
  } else if (node.kind === 'factory') {
    const h = 2.4
    hitHeight = 4.3
    interiorColor = hexToLinear('#A26DF8')
    addGeo(glassGeos, createBox(2.02, h, 1.84), [0, 0.55 + h * 0.5, 0])
    bevelSegs.push(...boxEdgeSegments(2.04, h + 0.01, 1.86, 0, 0.55 + h * 0.5, 0))
    addGeo(reflectionGeos, createBox(1.88, h, 1.72), [0, 0.55 + h * 0.5, 0])

    for (const yOff of [0.95, 1.62, 2.28]) {
      addGeo(interiorGeos, createBox(1.68, 0.08, 1.48), [0, yOff, 0])
    }
    addGeo(opaqueGeos, createBox(0.95, h - 0.22, 0.88), [0, 0.55 + h * 0.5, 0])
    for (const xOff of [-0.55, 0.55]) {
      addGeo(opaqueGeos, createCylinder(0.14, 0.2, 1.42, 10), [xOff, 3.55, -0.35])
      addGeo(beaconGeos, createTorus(0.16, 0.028, 8, 18), [xOff, 4.26, -0.35])
    }
  } else if (node.kind === 'market') {
    const h = 1.68
    hitHeight = 2.95
    interiorColor = hexToLinear('#F5BE58')
    addGeo(glassGeos, createBox(1.92, h, 1.92), [0, 0.55 + h * 0.5, 0])
    bevelSegs.push(...boxEdgeSegments(1.94, h + 0.01, 1.94, 0, 0.55 + h * 0.5, 0))
    bevelSegs.push(...pyramidEdgeSegments(0.97, 0.68, 0.55 + h))
    addGeo(reflectionGeos, createBox(1.78, h, 1.78), [0, 0.55 + h * 0.5, 0])

    for (const [yOff, sz] of [
      [0.92, 1.48],
      [1.45, 1.2],
      [1.92, 0.88],
    ] as const) {
      addGeo(interiorGeos, createBox(sz, 0.085, sz), [0, yOff, 0])
    }
    addGeo(opaqueGeos, createBox(0.58, 1.38, 0.58), [0, 1.25, 0])
    addGeo(beaconGeos, createSphere(0.12, 8, 6), [0, 0.55 + h + 0.68, 0])
  } else if (node.kind === 'clinic') {
    const h = 3.25
    hitHeight = 4.15
    interiorColor = hexToLinear('#58C4DD')
    addGeo(glassGeos, createBox(1.86, h, 1.86), [0, 0.55 + h * 0.5, 0])
    bevelSegs.push(...boxEdgeSegments(1.88, h + 0.01, 1.88, 0, 0.55 + h * 0.5, 0))
    addGeo(reflectionGeos, createBox(1.72, h, 1.72), [0, 0.55 + h * 0.5, 0])

    for (let f = 0; f < 4; f++) {
      addGeo(interiorGeos, createBox(1.5, 0.085, 1.5), [0, 0.95 + f * 0.75, 0])
    }
    addGeo(opaqueGeos, createBox(0.84, h - 0.2, 0.84), [0, 0.55 + h * 0.5, 0])
    addGeo(beaconGeos, createBox(1.05, 0.18, 0.26), [0, 3.96, 0])
    addGeo(beaconGeos, createBox(0.26, 0.18, 1.05), [0, 3.96, 0])
  } else {
    // Smoked-emerald crystal botanical pavilion + sapphire ring fountain
    hitHeight = 2.0
    interiorColor = hexToLinear('#34C476')
    glassColor = hexToLinear('#4CE090')
    glassOpacity = 0.36
    addGeo(opaqueGeos, createBox(1.94, 0.14, 1.94), [0, 0.6, 0])
    addGeo(beaconGeos, createTorus(0.36, 0.05, 8, 22), [0, 0.74, 0])
    for (const [tx, tz, rad] of [
      [-0.6, -0.56, 0.44],
      [0.62, -0.5, 0.36],
      [-0.5, 0.6, 0.4],
    ] as const) {
      const cy = 1.22 + rad * 0.55
      addGeo(opaqueGeos, createCylinder(0.035, 0.05, 0.45, 6), [tx, 0.85, tz])
      addGeo(interiorGeos, createSphere(rad * 0.62, 6, 4), [tx, cy, tz])
      addGeo(glassGeos, createSphere(rad, 6, 4), [tx, cy, tz])
      bevelSegs.push(...crystalEdgeSegments(tx, cy, tz, rad))
    }
    addGeo(reflectionGeos, createBox(1.8, 1.2, 1.8), [0, 0.8, 0])
  }

  const parts: BuildingPart[] = []
  if (opaqueGeos.length > 0) {
    parts.push({
      mesh: engine.createMesh(mergeGeometries(opaqueGeos)),
      role: 'opaque',
      baseColor: hexToLinear('#172033'),
    })
  }
  if (interiorGeos.length > 0) {
    parts.push({
      mesh: engine.createMesh(mergeGeometries(interiorGeos)),
      role: 'interior',
      baseColor: interiorColor,
      emissiveColor: interiorColor,
    })
  }
  if (beaconGeos.length > 0) {
    parts.push({
      mesh: engine.createMesh(mergeGeometries(beaconGeos)),
      role: 'beacon',
      baseColor: accentLinear,
      emissiveColor: accentLinear,
    })
  }
  if (glassGeos.length > 0) {
    parts.push({
      mesh: engine.createMesh(mergeGeometries(glassGeos)),
      role: 'glass',
      baseColor: glassColor,
      opacity: glassOpacity,
      doubleSided: true,
    })
  }
  if (bevelSegs.length > 0) {
    parts.push({
      mesh: engine.createMesh(createLines(bevelSegs)),
      role: 'bevel',
      baseColor: accentLinear,
    })
  }
  if (reflectionGeos.length > 0) {
    parts.push({
      mesh: engine.createMesh(mergeGeometries(reflectionGeos)),
      role: 'reflection',
      baseColor: accentLinear,
    })
  }

  return {
    nodeId: node.id,
    kind: node.kind,
    wx: wp.x,
    wz: wp.z,
    hitHeight,
    accentLinear,
    bornWallMs,
    builtWithWasm: wasm !== null,
    parts,
  }
}

export function CityScene3D({
  city,
  cameraMode,
  activeTool,
  visibleEdgeKinds,
  cinematic,
  onPlaceBuilding,
  onToggleNode,
  onHoverInfo,
  onWasmReady,
}: CityScene3DProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [wasmReady, setWasmReady] = useState<boolean>(false)
  const cityRef = useRef<CityState>(city)
  const modeRef = useRef<CameraMode>(cameraMode)
  const toolRef = useRef<BuildingKind | 'inspect'>(activeTool)
  const edgeVisRef = useRef<Readonly<Record<EdgeKind, boolean>>>(visibleEdgeKinds)
  const cinematicRef = useRef<boolean>(cinematic)
  const callbacksRef = useRef({ onPlaceBuilding, onToggleNode, onHoverInfo, onWasmReady })

  cityRef.current = city
  toolRef.current = activeTool
  edgeVisRef.current = visibleEdgeKinds
  cinematicRef.current = cinematic
  callbacksRef.current = { onPlaceBuilding, onToggleNode, onHoverInfo, onWasmReady }

  const camStateRef = useRef<{
    eye: Vec3
    target: Vec3
    fovDeg: number
    fromEye: Vec3
    fromTarget: Vec3
    fromFov: number
    startMs: number
    durationMs: number
    invVp: Mat4
  }>({
    eye: [31, 22, 33],
    target: [0, 0.2, 0.8],
    fovDeg: 34,
    fromEye: [31, 22, 33],
    fromTarget: [0, 0.2, 0.8],
    fromFov: 34,
    startMs: 0,
    durationMs: 1,
    invVp: new Float32Array(16),
  })

  const orbitRef = useRef<{ azimuth: number; elevation: number; distance: number }>({
    azimuth: Math.PI * 0.24,
    elevation: 0.48,
    distance: 46,
  })

  const hoverTileRef = useRef<{ visible: boolean; wx: number; wz: number; color: Vec3 }>({
    visible: false,
    wx: 0,
    wz: 0,
    color: hexToLinear('#58C4DD'),
  })

  const gpuRef = useRef<{
    engine: Gl3dEngine | null
    wasm: Vein3dWasm | null
    slabPlinthMesh: MeshHandle | null
    slabUsesWasm: boolean
    citizenMesh: MeshHandle | null
    pulseMesh: MeshHandle | null
    buildings: Map<number, BuildingVisual>
    edges: EdgeVisual[]
  }>({
    engine: null,
    wasm: null,
    slabPlinthMesh: null,
    slabUsesWasm: false,
    citizenMesh: null,
    pulseMesh: null,
    buildings: new Map(),
    edges: [],
  })

  useEffect(() => {
    if (modeRef.current !== cameraMode) {
      const cs = camStateRef.current
      cs.fromEye = cs.eye
      cs.fromTarget = cs.target
      cs.fromFov = cs.fovDeg
      cs.startMs = performance.now()
      cs.durationMs = 1050
    }
    modeRef.current = cameraMode
  }, [cameraMode])

  // Boot raw WebGL2 `@vein/gl3d` engine once (ZERO Three.js!).
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const engine = new Gl3dEngine(canvas, {
      antialias: true,
      maxDpr: 2,
      bloom: {
        enabled: true,
        threshold: 0.78,
        strength: 0.28,
        radius: 1.25,
      },
      lighting: {
        background: hexToLinear('#060B15'),
        backgroundTop: hexToLinear('#020409'),
        exposure: 1.08,
        fogDensity: 0.0068,
        fogColor: hexToLinear('#04070F'),
        keyDir: [0.55, 0.82, 0.36],
        keyColor: hexToLinear('#FFEAD0'),
        keyIntensity: 1.15,
        rimDir: [-0.62, 0.45, -0.58],
        rimColor: hexToLinear('#58C4DD'),
        rimIntensity: 0.88,
        ambientSky: hexToLinear('#5AA6D8'),
        ambientGround: hexToLinear('#0B111E'),
        ambientIntensity: 0.38,
        softboxIntensity: 0.72,
      },
    })

    // Bake procedural canvas textures
    const groundTex = engine.createTextureFromCanvas(createObsidianBlueprintCanvas(), { wrap: 'clamp' })
    const outerDotTex = engine.createTextureFromCanvas(createOuterStudioDotCanvas(), { wrap: 'clamp' })
    const curtainTex = engine.createTextureFromCanvas(createCurtainWallCanvas(), { wrap: 'repeat' })
    const glowTex = engine.createTextureFromCanvas(createRadialGlowCanvas(), { wrap: 'clamp' })
    const socketTexByKind = new Map<BuildingKind, TextureHandle>()
    for (const k of Object.keys(BUILDING_SPECS) as BuildingKind[]) {
      socketTexByKind.set(k, engine.createTextureFromCanvas(createNodeSocketCanvas(BUILDING_SPECS[k].colorHex)))
    }

    const boardSpan = (GRID_MAX - GRID_MIN + 1) * TILE_WORLD_SIZE
    const slabH = 1.05
    const slabW = boardSpan + 0.65

    // Static stage meshes
    const topGlassMesh = engine.createMesh(createPlane(boardSpan, boardSpan, 1, 1, 'xz'))
    const studioFloorMesh = engine.createMesh(createPlane(boardSpan * 12, boardSpan * 12, 1, 1, 'xz'))
    const underPoolMesh = engine.createMesh(createPlane(boardSpan * 1.18, boardSpan * 1.18, 1, 1, 'xz'))
    const rimPoolMesh = engine.createMesh(createPlane(boardSpan * 1.38, boardSpan * 1.38, 1, 1, 'xz'))

    // Thick beveled translucent glass perimeter walls ONLY (zero reflective top glare!)
    const wallGeos: GeometryData[] = [
      transformGeometry(createPlane(slabW, slabH, 1, 1, 'xy'), mat4ComposeTRS([0, -slabH * 0.5, slabW * 0.5])),
      transformGeometry(
        createPlane(slabW, slabH, 1, 1, 'xy'),
        mat4ComposeTRS([0, -slabH * 0.5, -slabW * 0.5], [0, Math.PI, 0]),
      ),
      transformGeometry(
        createPlane(slabW, slabH, 1, 1, 'xy'),
        mat4ComposeTRS([slabW * 0.5, -slabH * 0.5, 0], [0, Math.PI * 0.5, 0]),
      ),
      transformGeometry(
        createPlane(slabW, slabH, 1, 1, 'xy'),
        mat4ComposeTRS([-slabW * 0.5, -slabH * 0.5, 0], [0, -Math.PI * 0.5, 0]),
      ),
    ]
    const slabWallsMesh = engine.createMesh(mergeGeometries(wallGeos))
    const slabEdgesMesh = engine.createMesh(createLines(boxEdgeSegments(slabW, slabH, slabW, 0, -slabH * 0.5, 0)))

    // Merged boulevard anodized light bollards + golden pinpoint bulbs + soft ground halos (3 draw calls total!)
    const bollardGeos: GeometryData[] = []
    const bulbGeos: GeometryData[] = []
    const haloGeos: GeometryData[] = []
    for (let i = GRID_MIN; i <= GRID_MAX; i++) {
      if (i === 0) continue
      const coord = i * TILE_WORLD_SIZE
      const offsets: readonly (readonly [number, number])[] = [
        [-1.38, coord],
        [1.38, coord],
        [coord, -1.38],
        [coord, 1.38],
      ]
      for (const [lx, lz] of offsets) {
        bollardGeos.push(transformGeometry(createCylinder(0.036, 0.048, 1.18, 8), mat4ComposeTRS([lx, 0.59, lz])))
        bulbGeos.push(transformGeometry(createSphere(0.075, 8, 6), mat4ComposeTRS([lx, 1.22, lz])))
        haloGeos.push(transformGeometry(createPlane(0.62, 0.62, 1, 1, 'xz'), mat4ComposeTRS([lx, 0.03, lz])))
      }
    }
    const bollardsMesh = engine.createMesh(mergeGeometries(bollardGeos))
    const bulbsMesh = engine.createMesh(mergeGeometries(bulbGeos))
    const lampHalosMesh = engine.createMesh(mergeGeometries(haloGeos))

    // Shared building socket & floor pool planes + placement hover ring
    const socketPlaneMesh = engine.createMesh(createPlane(2.88, 2.88, 1, 1, 'xz'))
    const poolPlaneMesh = engine.createMesh(createPlane(3.5, 3.5, 1, 1, 'xz'))
    const hoverRingMesh = engine.createMesh(createTorus(1.28, 0.08, 8, 32))

    // Instanced luminous light-packet sparks for 68 citizens + up to 256 edge ShowPassingFlash pulses!
    const fallbackCitizenMesh = engine.createMesh(createSphere(0.095, 8, 6))
    const fallbackPulseMesh = engine.createMesh(createSphere(0.082, 8, 6))
    const citizenMats = new Float32Array(96 * 16)
    const citizenCols = new Float32Array(96 * 4)
    const pulseMats = new Float32Array(256 * 16)
    const pulseCols = new Float32Array(256 * 4)

    gpuRef.current = {
      engine,
      wasm: null,
      slabPlinthMesh: slabWallsMesh,
      slabUsesWasm: false,
      citizenMesh: fallbackCitizenMesh,
      pulseMesh: fallbackPulseMesh,
      buildings: new Map(),
      edges: [],
    }

    // Load pure-Blood `vein-3d.wasm` asynchronously and seamlessly promote slab, water tower, spark spheres & fiber arcs
    let disposed = false
    Vein3dWasm.fromUrl('./vein-3d.wasm')
      .then((wasm) => {
        if (disposed) {
          wasm.dispose()
          return
        }
        const gpu = gpuRef.current
        if (!gpu.engine) {
          wasm.dispose()
          return
        }
        gpu.wasm = wasm

        const nextSlab = gpu.engine.createMesh(wasm.meshBeveledSlab(slabW, slabH, slabW, 0.14))
        gpu.slabPlinthMesh?.dispose()
        gpu.slabPlinthMesh = nextSlab
        gpu.slabUsesWasm = true

        const nextCit = gpu.engine.createMesh(wasm.meshSphere(0.095, 8, 8))
        gpu.citizenMesh?.dispose()
        gpu.citizenMesh = nextCit

        const nextPulse = gpu.engine.createMesh(wasm.meshSphere(0.082, 8, 8))
        gpu.pulseMesh?.dispose()
        gpu.pulseMesh = nextPulse

        setWasmReady(true)
        callbacksRef.current.onWasmReady?.(true)
      })
      .catch(() => {
        // Fallback procedural meshes already active; keep zero-flicker rendering.
      })

    // Pointer interaction (orbit drag in 3D, wheel zoom, ray-based building click/place)
    let dragging = false
    let movedPx = 0
    let lastX = 0
    let lastY = 0

    const raycastEvent = (
      clientX: number,
      clientY: number,
    ): { readonly gx: number; readonly gz: number; readonly hitNodeId: number | null } | null => {
      const rect = canvas.getBoundingClientRect()
      const ndcX = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1
      const ndcY = -(((clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1)
      const ray = rayFromNdc(ndcX, ndcY, camStateRef.current.invVp)

      // Test ray against building AABBs first
      let bestDist = Number.POSITIVE_INFINITY
      let hitNodeId: number | null = null
      for (const bv of gpuRef.current.buildings.values()) {
        const d = rayBox(
          ray,
          [bv.wx - 1.1, 0, bv.wz - 1.1],
          [bv.wx + 1.1, bv.hitHeight, bv.wz + 1.1],
        )
        if (d !== null && d < bestDist) {
          bestDist = d
          hitNodeId = bv.nodeId
        }
      }

      const gPt = rayPlaneY(ray, 0)
      if (!gPt) return hitNodeId !== null ? { gx: 0, gz: 0, hitNodeId } : null
      return {
        gx: Math.round(gPt[0] / TILE_WORLD_SIZE),
        gz: Math.round(gPt[2] / TILE_WORLD_SIZE),
        hitNodeId,
      }
    }

    const onPointerDown = (e: PointerEvent) => {
      dragging = true
      movedPx = 0
      lastX = e.clientX
      lastY = e.clientY
    }

    const onPointerMove = (e: PointerEvent) => {
      if (dragging && modeRef.current === 'city3d') {
        const dx = e.clientX - lastX
        const dy = e.clientY - lastY
        movedPx += Math.hypot(dx, dy)
        lastX = e.clientX
        lastY = e.clientY
        orbitRef.current.azimuth -= dx * 0.006
        orbitRef.current.elevation = Math.max(0.22, Math.min(1.36, orbitRef.current.elevation + dy * 0.005))
        return
      }
      if (cinematicRef.current || modeRef.current === 'street') {
        hoverTileRef.current.visible = false
        return
      }
      const hit = raycastEvent(e.clientX, e.clientY)
      if (!hit) {
        hoverTileRef.current.visible = false
        callbacksRef.current.onHoverInfo(null)
        return
      }
      if (hit.hitNodeId !== null) {
        const node = cityRef.current.nodes.find((n) => n.id === hit.hitNodeId)
        if (node) {
          const sp = BUILDING_SPECS[node.kind]
          const stateStr = node.offline ? 'OFFLINE' : node.powered ? 'ONLINE' : 'BROWNOUT'
          const hint =
            node.kind === 'solar' || node.kind === 'water'
              ? ' · click to toggle maintenance'
              : ''
          callbacksRef.current.onHoverInfo(`${sp.label} #${node.id} · ${stateStr}${hint}`)
          hoverTileRef.current.visible = false
          return
        }
      }
      const tool = toolRef.current
      if (
        tool !== 'inspect' &&
        hit.gx >= GRID_MIN &&
        hit.gx <= GRID_MAX &&
        hit.gz >= GRID_MIN &&
        hit.gz <= GRID_MAX &&
        !isBoulevardTile(hit.gx, hit.gz) &&
        !cityRef.current.nodes.some((n) => n.gx === hit.gx && n.gz === hit.gz)
      ) {
        const wp = gridToWorld(hit.gx, hit.gz)
        hoverTileRef.current = {
          visible: true,
          wx: wp.x,
          wz: wp.z,
          color: hexToLinear(BUILDING_SPECS[tool].colorHex),
        }
        callbacksRef.current.onHoverInfo(
          `Place ${BUILDING_SPECS[tool].label} (${BUILDING_SPECS[tool].buildCost} cr) at (${hit.gx}, ${hit.gz})`,
        )
      } else {
        hoverTileRef.current.visible = false
        callbacksRef.current.onHoverInfo(null)
      }
    }

    const onPointerUp = (e: PointerEvent) => {
      const wasClick = dragging && movedPx < 6
      dragging = false
      if (!wasClick || cinematicRef.current) return
      const hit = raycastEvent(e.clientX, e.clientY)
      if (!hit) return
      if (hit.hitNodeId !== null) {
        const node = cityRef.current.nodes.find((n) => n.id === hit.hitNodeId)
        if (node && (node.kind === 'solar' || node.kind === 'water')) {
          callbacksRef.current.onToggleNode(node.id)
          return
        }
      }
      const tool = toolRef.current
      if (tool !== 'inspect') {
        callbacksRef.current.onPlaceBuilding(tool, hit.gx, hit.gz)
      }
    }

    const onWheel = (e: WheelEvent) => {
      if (modeRef.current !== 'city3d') return
      e.preventDefault()
      orbitRef.current.distance = Math.max(20, Math.min(72, orbitRef.current.distance * (e.deltaY > 0 ? 1.07 : 0.93)))
    }

    canvas.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    canvas.addEventListener('wheel', onWheel, { passive: false })

    // Reusable matrices & constant linear colors
    const identityMat = mat4ComposeTRS([0, 0, 0])
    const wasmSlabMat4 = mat4ComposeTRS([0, -slabH * 0.5 - 0.04, 0])
    const studioFloorMat4 = mat4ComposeTRS([0, -1.85, 0])
    const underPoolMat4 = mat4ComposeTRS([0, -1.78, 0])
    const rimPoolMat4 = mat4ComposeTRS([0, -1.81, 0])
    const tmpModel = new Float32Array(16)
    const tmpRefl = new Float32Array(16)
    const tmpSocket = new Float32Array(16)
    const tmpPool = new Float32Array(16)
    const tmpInst = new Float32Array(16)
    const viewMat = new Float32Array(16)
    const projMat = new Float32Array(16)
    const vpMat = new Float32Array(16)

    const colCrimson = hexToLinear('#D44B3E')
    const colRimBlue = hexToLinear('#2C7CA6')
    const colSlabRim = hexToLinear('#8EDDF8')
    const colBollard = hexToLinear('#1C2538')
    const colGoldLamp = hexToLinear('#FFD47C')
    const colGoldHalo = hexToLinear('#F0AC5F')
    const colCoral = hexToLinear('#FC6255')
    const colGlassEmissive = hexToLinear('#182B46')
    const colGoodsSpark = hexToLinear('#95F7B8')
    const colCommuteSpark = hexToLinear('#E8D0FF')
    const colWhite: Vec3 = [1, 1, 1]

    const startWall = performance.now()
    let rafId = 0

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate)
      engine.resize()
      const st = cityRef.current
      const elapsedS = (now - startWall) * 0.001
      const activeMode = modeRef.current

      // Dynamic Day / Sunset / Night studio lighting driven by integer timeOfDayTicks
      const tod = st.metrics.timeOfDayTicks / 240
      let nightFactor = 0.88
      if (tod < 0.4) {
        nightFactor = 0.42
        engine.setLighting({
          background: hexToLinear('#14243D'),
          backgroundTop: hexToLinear('#07101E'),
          keyColor: hexToLinear('#FFF4E2'),
          keyIntensity: 1.65,
          ambientIntensity: 0.96,
          fogDensity: activeMode === 'blueprint' ? 0.0016 : activeMode === 'street' ? 0.01 : 0.0046,
        })
      } else if (tod < 0.56) {
        const k = (tod - 0.4) / 0.16
        nightFactor = 0.42 + k * 0.44
        engine.setLighting({
          background: hexToLinear('#1B162B'),
          backgroundTop: hexToLinear('#060812'),
          keyColor: hexToLinear('#FFBA80'),
          keyIntensity: 1.45 - k * 0.2,
          ambientIntensity: 0.85,
          fogDensity: activeMode === 'blueprint' ? 0.0016 : activeMode === 'street' ? 0.01 : 0.0046,
        })
      } else {
        nightFactor = 0.9
        engine.setLighting({
          background: hexToLinear('#060B15'),
          backgroundTop: hexToLinear('#020409'),
          keyColor: hexToLinear('#E6F0FF'),
          keyIntensity: 1.12,
          ambientIntensity: 0.36,
          fogColor: hexToLinear('#04070F'),
          fogDensity: activeMode === 'blueprint' ? 0.0012 : activeMode === 'street' ? 0.0085 : 0.0068,
        })
      }

      // Camera target & smooth eased transitions across 2D Blueprint / 3D City / Street Explorer
      let desiredEye: Vec3
      let desiredTarget: Vec3
      let desiredFov = 34

      if (activeMode === 'blueprint') {
        desiredEye = [0, 56, 0.04]
        desiredTarget = [0, 0, 0.3]
        desiredFov = 38
      } else if (activeMode === 'city3d') {
        if (cinematicRef.current) {
          const az = 0.62 + Math.sin(elapsedS * 0.28) * 0.24
          const dist = 46.5 + Math.cos(elapsedS * 0.32) * 2.2
          const elev = 0.46 + Math.sin(elapsedS * 0.22) * 0.03
          desiredEye = [
            Math.sin(az) * Math.cos(elev) * dist,
            Math.sin(elev) * dist,
            Math.cos(az) * Math.cos(elev) * dist,
          ]
          desiredTarget = [0, 0.4, 0.6]
          desiredFov = 34
        } else {
          const { azimuth, elevation, distance } = orbitRef.current
          const cosE = Math.cos(elevation)
          desiredEye = [
            Math.sin(azimuth) * cosE * distance,
            Math.sin(elevation) * distance,
            Math.cos(azimuth) * cosE * distance,
          ]
          desiredTarget = [0, 0.8, 0.4]
          desiredFov = 35
        }
      } else {
        const loopT = (elapsedS * 0.22) % (Math.PI * 2)
        const zGlide = Math.cos(loopT) * 14.0
        const xSway = Math.sin(loopT * 2) * 0.16
        const forwardSign = -Math.sin(loopT) >= 0 ? 1 : -1
        desiredEye = [xSway, 2.5 + Math.sin(elapsedS * 1.2) * 0.06, zGlide]
        desiredTarget = [Math.sin(loopT) * 0.55, 3.25, zGlide + forwardSign * 11.5]
        desiredFov = 48
      }

      const cs = camStateRef.current
      const rawT = Math.min(1, (now - cs.startMs) / Math.max(1, cs.durationMs))
      if (rawT < 1) {
        const e = manimSmooth(rawT)
        cs.eye = v3Lerp(cs.fromEye, desiredEye, e)
        cs.target = v3Lerp(cs.fromTarget, desiredTarget, e)
        cs.fovDeg = cs.fromFov + (desiredFov - cs.fromFov) * e
      } else {
        cs.eye = desiredEye
        cs.target = desiredTarget
        cs.fovDeg = desiredFov
      }

      const aspect = engine.width / Math.max(1, engine.height)
      mat4LookAt(cs.eye, cs.target, [0, 1, 0], viewMat)
      mat4Perspective((cs.fovDeg * Math.PI) / 180, aspect, 0.2, 280, projMat)
      mat4Mul(projMat, viewMat, vpMat)
      mat4Invert(vpMat, cs.invVp)

      const frame: CameraFrame = { view: viewMat, proj: projMat, eye: cs.eye }
      engine.beginFrame(frame)

      // 1. Opaque outer studio floor + under-slab crimson/sapphire volumetric aura
      engine.drawMesh(studioFloorMesh, studioFloorMat4, {
        color: [0.04, 0.06, 0.1],
        colorMap: outerDotTex,
        roughness: 1.0,
        metallic: 0.0,
      })
      engine.drawMesh(underPoolMesh, underPoolMat4, {
        color: colCrimson,
        colorMap: glowTex,
        emissive: colCrimson,
        emissiveMap: glowTex,
        emissiveIntensity: 0.62,
        opacity: 0.42,
        blend: 'additive',
        depthWrite: false,
      })
      engine.drawMesh(rimPoolMesh, rimPoolMat4, {
        color: colRimBlue,
        colorMap: glowTex,
        emissive: colRimBlue,
        emissiveMap: glowTex,
        emissiveIntensity: 0.35,
        opacity: 0.2,
        blend: 'additive',
        depthWrite: false,
      })

      // 2. Shimmering colored downward building reflections inside the translucent obsidian glass table!
      if (activeMode !== 'blueprint') {
        for (const bv of gpuRef.current.buildings.values()) {
          const node = st.nodes.find((n) => n.id === bv.nodeId)
          if (!node) continue
          const ageMs = now - bv.bornWallMs
          const birthS = ageMs < 480 ? Math.max(0.05, manimSmooth(ageMs / 480)) : 1
          mat4ComposeTRS([bv.wx, -0.05, bv.wz], [0, 0, 0], [birthS, -birthS * 0.52, birthS], tmpRefl)
          for (const part of bv.parts) {
            if (part.role !== 'reflection') continue
            engine.drawMesh(part.mesh, tmpRefl, {
              color: part.baseColor,
              emissive: part.baseColor,
              emissiveIntensity: 0.48,
              opacity: 0.16,
              blend: 'additive',
              depthWrite: false,
              doubleSided: true,
            })
          }
        }
      }

      // 3. Velvety satin-matte obsidian blueprint glass table top + Blood WASM beveled obsidian slab plinth
      engine.drawMesh(topGlassMesh, identityMat, {
        color: [0.76, 0.82, 0.9],
        colorMap: groundTex,
        roughness: 0.8,
        metallic: 0.12,
        opacity: 0.88,
        blend: 'alpha',
        depthWrite: true,
      })
      const activeSlabMesh = gpuRef.current.slabPlinthMesh
      if (activeSlabMesh) {
        engine.drawMesh(activeSlabMesh, gpuRef.current.slabUsesWasm ? wasmSlabMat4 : identityMat, {
          color: hexToLinear(gpuRef.current.slabUsesWasm ? '#0E192B' : '#192B45'),
          roughness: gpuRef.current.slabUsesWasm ? 0.24 : 0.14,
          metallic: 0.25,
          clearcoat: gpuRef.current.slabUsesWasm ? 0.65 : 1.0,
          fresnelColor: colSlabRim,
          fresnelPower: 2.6,
          fresnelIntensity: 0.55,
          opacity: gpuRef.current.slabUsesWasm ? 0.44 : 0.48,
          blend: 'alpha',
          doubleSided: !gpuRef.current.slabUsesWasm,
          depthWrite: false,
        })
      }
      engine.drawMesh(slabEdgesMesh, identityMat, {
        color: colSlabRim,
        emissiveIntensity: 1.15,
        opacity: 0.72,
        blend: 'alpha',
      })

      // 4. Boulevard anodized bollards, golden lantern tips, and floor contact halos
      engine.drawMesh(bollardsMesh, identityMat, {
        color: colBollard,
        metallic: 0.85,
        roughness: 0.25,
      })
      engine.drawMesh(bulbsMesh, identityMat, {
        color: colGoldLamp,
        emissive: colGoldLamp,
        emissiveIntensity: 1.4,
        roughness: 0.2,
      })
      engine.drawMesh(lampHalosMesh, identityMat, {
        color: colGoldHalo,
        colorMap: glowTex,
        emissive: colGoldHalo,
        emissiveMap: glowTex,
        emissiveIntensity: 0.6,
        opacity: 0.26,
        blend: 'additive',
        depthWrite: false,
      })

      // Placement hover preview ring
      const ht = hoverTileRef.current
      if (ht.visible) {
        mat4ComposeTRS([ht.wx, 0.1, ht.wz], [0, 0, 0], [1, 1, 1], tmpModel)
        engine.drawMesh(hoverRingMesh, tmpModel, {
          color: ht.color,
          emissive: ht.color,
          emissiveIntensity: 1.3,
          opacity: 0.85,
          blend: 'alpha',
          depthWrite: false,
        })
      }

      // 5. Building bases (etched Vein node sockets + ground glow pools) & opaque/interior/beacon cores
      for (const bv of gpuRef.current.buildings.values()) {
        const node = st.nodes.find((n) => n.id === bv.nodeId)
        if (!node) continue
        const ageMs = now - bv.bornWallMs
        const birthS = ageMs < 480 ? Math.max(0.05, manimSmooth(ageMs / 480)) : 1
        const yScale = activeMode === 'blueprint' ? 0.28 * birthS : birthS
        const isOnline = !node.offline && node.powered
        const glowMul = isOnline ? 0.88 + nightFactor * 0.45 : 0.06
        const socketTex = socketTexByKind.get(bv.kind) ?? null

        mat4ComposeTRS([bv.wx, 0.03, bv.wz], [0, 0, 0], [birthS, 1, birthS], tmpSocket)
        engine.drawMesh(socketPlaneMesh, tmpSocket, {
          color: colWhite,
          colorMap: socketTex,
          emissive: colWhite,
          emissiveMap: socketTex,
          emissiveIntensity: isOnline ? 1.15 : 0.35,
          opacity: activeMode === 'blueprint' ? 0.96 : isOnline ? 0.88 : 0.32,
          blend: 'additive',
          depthWrite: false,
        })

        mat4ComposeTRS([bv.wx, 0.02, bv.wz], [0, 0, 0], [birthS, 1, birthS], tmpPool)
        engine.drawMesh(poolPlaneMesh, tmpPool, {
          color: bv.accentLinear,
          colorMap: glowTex,
          emissive: bv.accentLinear,
          emissiveMap: glowTex,
          emissiveIntensity: 0.75,
          opacity: isOnline ? (activeMode === 'blueprint' ? 0.28 : 0.22) : 0.06,
          blend: 'additive',
          depthWrite: false,
        })

        mat4ComposeTRS([bv.wx, 0, bv.wz], [0, 0, 0], [birthS, yScale, birthS], tmpModel)
        for (const part of bv.parts) {
          if (part.role === 'opaque') {
            engine.drawMesh(part.mesh, tmpModel, {
              color: part.baseColor,
              metallic: 0.72,
              roughness: 0.32,
            })
          } else if (part.role === 'interior') {
            engine.drawMesh(part.mesh, tmpModel, {
              color: part.baseColor,
              emissive: part.emissiveColor ?? part.baseColor,
              emissiveIntensity: glowMul,
              roughness: 0.28,
            })
          } else if (part.role === 'beacon') {
            const bCol = isOnline ? part.baseColor : colCoral
            const bInt = isOnline ? 1.15 + nightFactor * 0.35 : 0.75 + 0.6 * Math.sin(elapsedS * 6.5)
            engine.drawMesh(part.mesh, tmpModel, {
              color: bCol,
              emissive: bCol,
              emissiveIntensity: bInt,
              roughness: 0.2,
            })
          }
        }
      }

      // 6. Translucent smoked-obsidian curtain-wall glass shells & razor-sharp glowing hairline bevel rims
      for (const bv of gpuRef.current.buildings.values()) {
        const node = st.nodes.find((n) => n.id === bv.nodeId)
        if (!node) continue
        const ageMs = now - bv.bornWallMs
        const birthS = ageMs < 480 ? Math.max(0.05, manimSmooth(ageMs / 480)) : 1
        const yScale = activeMode === 'blueprint' ? 0.28 * birthS : birthS
        const isOnline = !node.offline && node.powered
        mat4ComposeTRS([bv.wx, 0, bv.wz], [0, 0, 0], [birthS, yScale, birthS], tmpModel)

        for (const part of bv.parts) {
          if (part.role === 'glass') {
            const mat: PbrMaterial = {
              color: part.baseColor,
              colorMap: curtainTex,
              emissive: colGlassEmissive,
              emissiveIntensity: 0.55,
              roughness: 0.12,
              metallic: 0.16,
              clearcoat: 0.9,
              clearcoatRoughness: 0.1,
              fresnelColor: isOnline ? bv.accentLinear : colCoral,
              fresnelPower: 2.6,
              fresnelIntensity: 0.72,
              opacity: part.opacity ?? 0.48,
              blend: 'alpha',
              doubleSided: part.doubleSided ?? true,
              depthWrite: false,
            }
            engine.drawMesh(part.mesh, tmpModel, mat)
          } else if (part.role === 'bevel') {
            engine.drawMesh(part.mesh, tmpModel, {
              color: isOnline ? bv.accentLinear : colCoral,
              emissiveIntensity: isOnline ? 1.25 : 0.65,
              opacity: isOnline ? (activeMode === 'blueprint' ? 0.96 : 0.92) : 0.35,
              blend: 'alpha',
            })
          }
        }
      }

      // 7. Filigree translucent 3D light-fiber utility arcs + instanced ShowPassingFlash sparks!
      const vis = edgeVisRef.current
      const edgeVisuals = gpuRef.current.edges
      let pulseIdx = 0
      const edgeById = new Map<string, EdgeVisual>()

      for (let i = 0; i < edgeVisuals.length; i++) {
        const ev = edgeVisuals[i]
        if (!ev) continue
        edgeById.set(ev.edge.id, ev)
        if (!vis[ev.edge.kind]) continue

        const newlyBorn = now - ev.bornWallMs < 1500
        const col = ev.edge.active ? ev.colorLinear : colCoral
        engine.drawMesh(ev.coreMesh, identityMat, {
          color: col,
          emissive: col,
          emissiveIntensity: ev.edge.active ? (newlyBorn ? 1.45 : 1.05) : 0.4,
          opacity: !ev.edge.active ? 0.16 : activeMode === 'blueprint' ? 0.85 : newlyBorn ? 0.96 : 0.68,
          blend: 'alpha',
          depthWrite: false,
        })
        if (ev.edge.active) {
          engine.drawMesh(ev.haloMesh, identityMat, {
            color: col,
            emissive: col,
            emissiveIntensity: 0.95,
            opacity: activeMode === 'blueprint' ? 0.16 : newlyBorn ? 0.28 : 0.13,
            blend: 'additive',
            depthWrite: false,
          })
          if (pulseIdx < 256) {
            const speed = ev.edge.kind === 'power' ? 0.48 : ev.edge.kind === 'water' ? 0.38 : 0.3
            const t = (elapsedS * speed + i * 0.173) % 1
            const pt = evalQuadBezier(ev.a, ev.ctrl, ev.b, t)
            const pScale = newlyBorn ? 1.55 : activeMode === 'blueprint' ? 1.1 : 1.05
            mat4ComposeTRS(pt, [0, 0, 0], [pScale, pScale, pScale], tmpInst)
            pulseMats.set(tmpInst, pulseIdx * 16)
            const pc = newlyBorn ? colWhite : scaleColor(ev.colorLinear, 1.45)
            pulseCols[pulseIdx * 4] = pc[0]
            pulseCols[pulseIdx * 4 + 1] = pc[1]
            pulseCols[pulseIdx * 4 + 2] = pc[2]
            pulseCols[pulseIdx * 4 + 3] = 1
            pulseIdx += 1
          }
        }
      }

      const activePulseMesh = gpuRef.current.pulseMesh
      if (pulseIdx > 0 && activePulseMesh) {
        activePulseMesh.setInstances(pulseMats, pulseCols, pulseIdx)
        engine.drawMesh(activePulseMesh, identityMat, {
          color: colWhite,
          emissive: colWhite,
          emissiveIntensity: 1.6,
          opacity: 0.98,
          blend: 'additive',
          depthWrite: false,
        })
      }

      // 8. Instanced 68 autonomous luminous citizen sparks commuting cleanly along graph edges
      let citIdx = 0
      for (const agent of st.citizens) {
        if (citIdx >= 96) break
        const eId = agent.routeEdgeIds[agent.legIndex]
        const ev = eId ? edgeById.get(eId) : undefined
        if (!ev) continue
        const t = agent.phasePermille / 1000
        const rawPt = evalQuadBezier(ev.a, ev.ctrl, ev.b, t)
        const pt: Vec3 = [rawPt[0], activeMode !== 'blueprint' ? Math.min(rawPt[1], 0.36) : 0.52, rawPt[2]]
        mat4ComposeTRS(pt, [0, 0, 0], [1, activeMode === 'blueprint' ? 0.85 : 1.25, 1], tmpInst)
        citizenMats.set(tmpInst, citIdx * 16)
        const cc = agent.roleTone === 'goods' ? colGoodsSpark : colCommuteSpark
        citizenCols[citIdx * 4] = cc[0]
        citizenCols[citIdx * 4 + 1] = cc[1]
        citizenCols[citIdx * 4 + 2] = cc[2]
        citizenCols[citIdx * 4 + 3] = 1
        citIdx += 1
      }

      const activeCitMesh = gpuRef.current.citizenMesh
      if (citIdx > 0 && activeCitMesh) {
        activeCitMesh.setInstances(citizenMats, citizenCols, citIdx)
        engine.drawMesh(activeCitMesh, identityMat, {
          color: colWhite,
          emissive: colWhite,
          emissiveIntensity: 1.5,
          opacity: 0.96,
          blend: 'additive',
          depthWrite: false,
        })
      }

      engine.endFrame()
    }

    rafId = requestAnimationFrame(animate)

    return () => {
      disposed = true
      cancelAnimationFrame(rafId)
      canvas.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      canvas.removeEventListener('wheel', onWheel)
      gpuRef.current.wasm?.dispose()
      gpuRef.current = {
        engine: null,
        wasm: null,
        slabPlinthMesh: null,
        slabUsesWasm: false,
        citizenMesh: null,
        pulseMesh: null,
        buildings: new Map(),
        edges: [],
      }
      engine.dispose()
    }
  }, [])

  // Sync building GPU meshes & Blood WASM 3D optical-fiber tubes whenever topology, view, or vein-3d.wasm loads.
  useEffect(() => {
    const gpu = gpuRef.current
    const engine = gpu.engine
    if (!engine) return
    const wasm = gpu.wasm

    const now = performance.now()
    const nextIds = new Set(city.nodes.map((n) => n.id))

    for (const [id, bv] of gpu.buildings) {
      if (!nextIds.has(id) || (wasm !== null && bv.kind === 'water' && !bv.builtWithWasm)) {
        for (const p of bv.parts) p.mesh.dispose()
        gpu.buildings.delete(id)
      }
    }

    for (const node of city.nodes) {
      if (gpu.buildings.has(node.id)) continue
      gpu.buildings.set(node.id, buildSmokedGlassBuilding(engine, node, node.bornTick === 0 ? 0 : now, wasm))
    }

    // Rebuild 3D optical-fiber tubes cleanly using Blood WASM `meshTube` (with zero-flicker fallback)
    for (const ev of gpu.edges) {
      ev.coreMesh.dispose()
      ev.haloMesh.dispose()
    }
    const nextEdges: EdgeVisual[] = []
    const nodeMap = new Map<number, BuildingNode>()
    for (const n of city.nodes) nodeMap.set(n.id, n)

    const blueprintBlend = cameraMode === 'blueprint' ? 1 : 0
    for (const edge of city.edges) {
      const aNode = nodeMap.get(edge.fromId)
      const bNode = nodeMap.get(edge.toId)
      if (!aNode || !bNode) continue
      const pa = gridToWorld(aNode.gx, aNode.gz)
      const pb = gridToWorld(bNode.gx, bNode.gz)

      const yStart = edge.kind === 'commute' ? 0.34 : 1.05
      const a: Vec3 = [pa.x, yStart, pa.z]
      const b: Vec3 = [pb.x, yStart, pb.z]
      const span = Math.hypot(pb.x - pa.x, pb.z - pa.z)
      const archY = edgeArchHeight(edge.kind, blueprintBlend) + Math.min(2.8, span * 0.14)
      const ctrl: Vec3 = [(pa.x + pb.x) * 0.5, archY, (pa.z + pb.z) * 0.5]

      const segs = 18
      const pts: Vec3[] = []
      for (let s = 0; s <= segs; s++) {
        pts.push(evalQuadBezier(a, ctrl, b, s / segs))
      }
      const coreRadius = edge.kind === 'power' ? 0.022 : edge.kind === 'water' ? 0.018 : 0.015
      const haloRadius = coreRadius * 2.2
      const coreGeo = wasm ? wasm.meshTube(pts, coreRadius, 6, false) : createTube(pts, coreRadius, 6, segs, false)
      const haloGeo = wasm ? wasm.meshTube(pts, haloRadius, 6, false) : createTube(pts, haloRadius, 6, segs, false)
      const coreMesh = engine.createMesh(coreGeo)
      const haloMesh = engine.createMesh(haloGeo)

      nextEdges.push({
        edge,
        a,
        b,
        ctrl,
        coreMesh,
        haloMesh,
        colorLinear: hexToLinear(EDGE_COLORS[edge.kind]),
        bornWallMs: edge.bornTick === city.tickSeq && city.tickSeq > 0 ? now : 0,
      })
    }
    gpu.edges = nextEdges
  }, [city.nodes, city.edges, cameraMode, wasmReady])

  return (
    <canvas
      ref={canvasRef}
      className="city-canvas-host"
      data-camera-mode={cameraMode}
      data-wasm3d={wasmReady ? 'ready' : 'loading'}
    />
  )
}
