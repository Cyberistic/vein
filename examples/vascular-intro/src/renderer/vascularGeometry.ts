// Procedural 3D vascular geometry builders on pure @vein/gl3d GeometryData (zero external 3D libs):
// - Catmull-Rom 3D splines with twist-free Bishop parallel-transport frames
// - Organically fused multi-lobe oxblood somas wrapped in 3 asymmetric tapered arterial bands
// - 4-level recursive branching dendritic capillary trees with flared root collars & silky tip fade
// - Clear wet-glass hyperbolic catenary mucus surface-tension webs & round-bottomed droplets
// Vertex layout (8 floats/vert): [px, py, pz, nx, ny, nz, thickness, ao]

import {
  v3Add,
  v3Cross,
  v3Dot,
  v3Len,
  v3Lerp,
  v3Norm,
  v3Scale,
  v3Sub,
  vec3,
  type GeometryData,
  type Vec3,
} from '../../../../js/gl3d/dist/index.js'

function prng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

export interface RawGeom {
  readonly verts: number[]
  readonly idx: number[]
}

export function createRawGeom(): RawGeom {
  return { verts: [], idx: [] }
}

export function finalizeRawGeom(raw: RawGeom): GeometryData {
  return {
    vertices: new Float32Array(raw.verts),
    indices: new Uint32Array(raw.idx),
    mode: 'triangles',
  }
}

function pushVert(
  raw: RawGeom,
  p: Vec3,
  n: Vec3,
  thickness: number,
  ao: number,
): void {
  raw.verts.push(p[0], p[1], p[2], n[0], n[1], n[2], thickness, ao)
}

/** Rotate a 3D vector by Euler XYZ angles (matches standard right-handed rotation). */
function rotateEulerXYZ(v: Vec3, rx: number, ry: number, rz: number): Vec3 {
  let [x, y, z] = v
  const cx = Math.cos(rx), sx = Math.sin(rx)
  const y1 = y * cx - z * sx
  const z1 = y * sx + z * cx
  y = y1; z = z1
  const cy = Math.cos(ry), sy = Math.sin(ry)
  const x2 = x * cy + z * sy
  const z2 = -x * sy + z * cy
  x = x2; z = z2
  const cz = Math.cos(rz), sz = Math.sin(rz)
  return [x * cz - y * sz, x * sz + y * cz, z]
}

/** Smooth uniform Catmull-Rom 3D spline with point + tangent evaluation. */
export interface Spline3D {
  readonly pts: readonly Vec3[]
  pointAt(u: number): Vec3
  tangentAt(u: number): Vec3
}

function evalCatmullSegment(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, t: number): Vec3 {
  const t2 = t * t
  const t3 = t2 * t
  return [
    0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
    0.5 * ((2 * p1[2]) + (-p0[2] + p2[2]) * t + (2 * p0[2] - 5 * p1[2] + 4 * p2[2] - p3[2]) * t2 + (-p0[2] + 3 * p1[2] - 3 * p2[2] + p3[2]) * t3),
  ]
}

export function createSpline3D(points: readonly Vec3[]): Spline3D {
  const n = points.length
  const get = (i: number): Vec3 => points[Math.max(0, Math.min(n - 1, i))]!
  const pointAt = (uRaw: number): Vec3 => {
    if (n <= 1) return points[0] ?? [0, 0, 0]
    const u = Math.max(0, Math.min(1, uRaw))
    const segF = u * (n - 1)
    const seg = Math.min(n - 2, Math.floor(segF))
    const t = segF - seg
    return evalCatmullSegment(get(seg - 1), get(seg), get(seg + 1), get(seg + 2), t)
  }
  const tangentAt = (uRaw: number): Vec3 => {
    const eps = 1e-3
    const a = pointAt(Math.max(0, uRaw - eps))
    const b = pointAt(Math.min(1, uRaw + eps))
    return v3Norm(v3Sub(b, a))
  }
  return { pts: points, pointAt, tangentAt }
}

/**
 * Append a smoothly tapered, twist-free Bishop parallel-transported 3D organic tube into `raw`.
 * Encodes `thickness` into uv.x and `ao` into uv.y for zero-overhead custom GLSL shading.
 */
export function appendTaperedTube(
  raw: RawGeom,
  curve: Spline3D,
  tubularSegs: number,
  radialSegs: number,
  radiusAt: (u: number, angle: number) => number,
  aoAt: (u: number) => number = () => 1.0,
): void {
  const baseVertex = raw.verts.length / 8

  // Compute twist-free Bishop parallel-transport frames along the spline
  const centers: Vec3[] = []
  const tangents: Vec3[] = []
  for (let i = 0; i <= tubularSegs; i++) {
    const u = i / tubularSegs
    centers.push(curve.pointAt(u))
    tangents.push(curve.tangentAt(u))
  }

  let T0 = tangents[0]!
  const ref: Vec3 = Math.abs(T0[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0]
  let N = v3Norm(v3Cross(ref, T0))
  let B = v3Norm(v3Cross(T0, N))

  for (let i = 0; i <= tubularSegs; i++) {
    const u = i / tubularSegs
    const pt = centers[i]!
    const T = tangents[i]!
    if (i > 0) {
      // Parallel-transport N onto plane perpendicular to T
      const proj = v3Sub(N, v3Scale(T, v3Dot(N, T)))
      if (v3Len(proj) > 1e-5) {
        N = v3Norm(proj)
      }
      B = v3Norm(v3Cross(T, N))
    }
    const aoVal = aoAt(u)

    for (let j = 0; j <= radialSegs; j++) {
      const v = j / radialSegs
      const angle = v * Math.PI * 2
      const cosA = Math.cos(angle)
      const sinA = Math.sin(angle)

      const dir = v3Norm([
        cosA * N[0] + sinA * B[0],
        cosA * N[1] + sinA * B[1],
        cosA * N[2] + sinA * B[2],
      ])
      const r = Math.max(0.0022, radiusAt(u, angle))
      pushVert(raw, v3Add(pt, v3Scale(dir, r)), dir, r, aoVal)
    }
  }

  const ringStride = radialSegs + 1
  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = baseVertex + i * ringStride + j
      const b = baseVertex + (i + 1) * ringStride + j
      const c = baseVertex + (i + 1) * ringStride + (j + 1)
      const d = baseVertex + i * ringStride + (j + 1)
      // Outward CCW winding: (d - a) x (b - a) aligns with +dir normal
      raw.idx.push(a, d, b, b, d, c)
    }
  }
}

/**
 * Build an organically fused arterial soma hub: a dark, bumpily-lobed glossy oxblood soma
 * sculpted with multi-octave biological folds & crevice AO, wrapped snugly by 3 asymmetric
 * smoothly tapered embedded arterial bands (zero uniform yarn-pretzels!).
 */
export function buildKnottedHubGeometry(radius: number, seed: number): GeometryData {
  const rand = prng(seed)
  const raw = createRawGeom()

  // 1. Sculpted dark-oxblood fleshy soma with deep multi-lobe organic folds & crevice AO
  const segW = 36
  const segH = 28
  const baseV = raw.verts.length / 8
  const somaR = radius * 0.82
  const positions: Vec3[] = []
  const somaAo: number[] = []
  const accumN: [number, number, number][] = []

  for (let y = 0; y <= segH; y++) {
    const phi = (y / segH) * Math.PI
    const sp = Math.sin(phi)
    const cp = Math.cos(phi)
    for (let x = 0; x <= segW; x++) {
      const theta = (x / segW) * Math.PI * 2
      const nx = sp * Math.cos(theta)
      const ny = cp
      const nz = sp * Math.sin(theta)
      const lobe1 = Math.sin(nx * 3.8 + seed * 0.7) * Math.cos(ny * 4.1 - seed * 0.4) * 0.16
      const lobe2 = Math.sin(ny * 6.4 + nz * 5.2 + seed) * 0.09
      const ridge = Math.abs(Math.sin(nx * 5.5 - nz * 4.8 + seed * 0.3)) * -0.11
      const disp = lobe1 + lobe2 + ridge
      const rr = somaR * (1 + disp)
      positions.push([nx * rr, ny * rr, nz * rr])
      somaAo.push(Math.max(0.28, Math.min(1.0, 0.74 + disp * 2.1)))
      accumN.push([0, 0, 0])
    }
  }

  const stride = segW + 1
  const somaIdx: number[] = []
  for (let y = 0; y < segH; y++) {
    for (let x = 0; x < segW; x++) {
      const a = y * stride + x
      const b = a + 1
      const c = (y + 1) * stride + x
      const d = c + 1
      // Outward CCW winding on sphere
      const tris: readonly [number, number, number][] = [
        [a, b, c],
        [b, d, c],
      ]
      for (const [i0, i1, i2] of tris) {
        const p0 = positions[i0]!
        const p1 = positions[i1]!
        const p2 = positions[i2]!
        const fn = v3Cross(v3Sub(p1, p0), v3Sub(p2, p0))
        for (const k of [i0, i1, i2]) {
          accumN[k]![0] += fn[0]
          accumN[k]![1] += fn[1]
          accumN[k]![2] += fn[2]
        }
        somaIdx.push(baseV + i0, baseV + i1, baseV + i2)
      }
    }
  }

  for (let i = 0; i < positions.length; i++) {
    const p = positions[i]!
    const nRaw = accumN[i]!
    const n = v3Len(nRaw) > 1e-6 ? v3Norm(nRaw) : v3Norm(p)
    pushVert(raw, p, n, radius * 0.145, somaAo[i]!)
  }
  for (const idx of somaIdx) raw.idx.push(idx)

  // 2. Three asymmetric, smoothly tapered organic arterial bands partially embedded into the soma
  const bandCount = 3
  for (let k = 0; k < bandCount; k++) {
    const tiltX = (rand() - 0.5) * Math.PI * 1.15
    const tiltY = (rand() - 0.5) * Math.PI * 1.15
    const tiltZ = (k / bandCount) * Math.PI * 2 + (rand() - 0.5) * 0.6
    const pts: Vec3[] = []
    const samples = 24
    const arcSpan = Math.PI * (1.35 + rand() * 0.45)
    const baseR = radius * (0.64 + k * 0.05)
    for (let s = 0; s <= samples; s++) {
      const t = s / samples
      const a = (t - 0.5) * arcSpan
      const sink = Math.sin(t * Math.PI)
      const rMod = baseR * (0.62 + 0.44 * sink + 0.09 * Math.cos(a * 3 + k))
      const px = rMod * Math.cos(a)
      const py = rMod * Math.sin(a)
      const pz = radius * (0.28 + 0.18 * Math.sin(a * 2 + k * 1.3)) * sink
      pts.push(rotateEulerXYZ([px, py, pz], tiltX, tiltY, tiltZ))
    }
    const curve = createSpline3D(pts)
    const maxTubeR = radius * (0.18 + (k === 0 ? 0.05 : rand() * 0.04))
    appendTaperedTube(
      raw,
      curve,
      34,
      12,
      (u, ang) => {
        const taper = Math.pow(Math.sin(u * Math.PI), 0.65)
        const swell = 0.85 + 0.20 * Math.sin(u * Math.PI * 3 + k) + 0.07 * Math.cos(ang * 2)
        return Math.max(0.012, maxTubeR * taper * swell)
      },
      (u) => 0.52 + 0.48 * Math.sin(u * Math.PI),
    )
  }

  return finalizeRawGeom(raw)
}

/**
 * Recursively generate a 4-level branching dendritic capillary tree radiating outward from a hub.
 */
export function buildDendriticTreeGeometry(
  hubRadius: number,
  anglesRad: readonly number[],
  maxLength: number,
  seed: number,
): GeometryData {
  const rand = prng(seed)
  const raw = createRawGeom()

  const growBranch = (
    origin: Vec3,
    dirIn: Vec3,
    length: number,
    rStart: number,
    depth: number,
  ): void => {
    const segPts: Vec3[] = [origin]
    let cur = origin
    let d = v3Norm(dirIn)
    const steps = depth === 0 ? 5 : 4
    const stepLen = length / steps
    const curlSign = rand() > 0.5 ? 1 : -1

    for (let s = 1; s <= steps; s++) {
      const turn = (rand() - 0.46) * 0.34 + curlSign * 0.09
      const cosT = Math.cos(turn)
      const sinT = Math.sin(turn)
      d = v3Norm([
        d[0] * cosT - d[1] * sinT,
        d[0] * sinT + d[1] * cosT,
        d[2] + (rand() - 0.5) * 0.16,
      ])
      cur = v3Add(cur, v3Scale(d, stepLen))
      segPts.push(cur)
    }

    const curve = createSpline3D(segPts)
    const rEnd = depth >= 3 ? 0.0052 : Math.max(0.006, rStart * 0.46)
    const tubSegs = depth === 0 ? 16 : depth === 1 ? 11 : 8
    const radSegs = depth === 0 ? 9 : 7
    appendTaperedTube(
      raw,
      curve,
      tubSegs,
      radSegs,
      (u) => {
        const base = rStart * Math.pow(1 - u, 0.82) + rEnd * u
        const flare =
          depth === 0 && u < 0.30
            ? 1 + Math.pow((0.30 - u) / 0.30, 2) * 1.75
            : u < 0.16
              ? 1 + (0.16 - u) * 1.15
              : 1
        return base * flare
      },
      (u) => {
        const depthDim = 1.0 - depth * 0.18
        const tipFade = depth >= 2 ? 1.0 - u * 0.65 : 1.0 - u * 0.22
        return Math.max(0.16, depthDim * tipFade)
      },
    )

    if (depth >= 3) return

    for (let c = 0; c < 2; c++) {
      const tAttach = depth === 0 ? 0.38 + c * 0.34 : 0.46 + c * 0.40
      const startPt = curve.pointAt(Math.min(0.95, tAttach))
      const tan = curve.tangentAt(Math.min(0.95, tAttach))
      const spread = (c % 2 === 0 ? 1 : -1) * (0.36 + rand() * 0.46)
      const cosS = Math.cos(spread)
      const sinS = Math.sin(spread)
      const childDir = v3Norm([
        tan[0] * cosS - tan[1] * sinS,
        tan[0] * sinS + tan[1] * cosS,
        tan[2] + (rand() - 0.5) * 0.26,
      ])
      growBranch(
        startPt,
        childDir,
        length * (0.58 + rand() * 0.22),
        rStart * (0.50 + rand() * 0.12),
        depth + 1,
      )
    }
  }

  for (let i = 0; i < anglesRad.length; i++) {
    const a = anglesRad[i]! + (rand() - 0.5) * 0.22
    const dir = v3Norm([Math.cos(a), Math.sin(a), (rand() - 0.5) * 0.35])
    const origin = v3Scale(dir, hubRadius * 0.62)
    const len = maxLength * (0.64 + rand() * 0.48)
    const r0 = hubRadius * (0.098 + rand() * 0.036)
    growBranch(origin, dir, len, r0, 0)
  }

  return finalizeRawGeom(raw)
}

/** Build a curved 3D hero artery geometry between two dynamic hub positions with organic collar flare. */
export function buildArteryGeometry(
  curve: Spline3D,
  baseRadius: number,
  stretchRatio: number,
  crystallize: number,
): GeometryData {
  const raw = createRawGeom()
  const waistThin = Math.max(0.46, Math.min(1.16, 1 / Math.pow(Math.max(0.7, stretchRatio), 0.65)))
  const goo = 1 - crystallize
  const rScale = 0.36 + 0.64 * goo

  appendTaperedTube(
    raw,
    curve,
    52,
    16,
    (u, ang) => {
      const mid = Math.sin(u * Math.PI)
      const endFlare = (Math.exp(-u * 5.2) + Math.exp(-(1 - u) * 5.2)) * 1.15
      const rib = (0.075 * Math.sin(u * Math.PI * 9) + 0.05 * Math.cos(ang * 3 + u * 11)) * goo
      const profile = (1.0 - 0.18 * mid + endFlare) * waistThin + rib
      return baseRadius * profile * rScale
    },
    (u) => 0.26 + 0.74 * Math.pow(Math.sin(u * Math.PI), 0.45),
  )

  return finalizeRawGeom(raw)
}

/** Append a clear wet-glass catenary mucus strand with hyperbolic meniscus fillets into `raw`. */
export function appendMucusStrand(
  raw: RawGeom,
  pA: Vec3,
  pB: Vec3,
  sag: number,
  baseR: number,
  bowX = 0,
): void {
  const mid = v3Add(v3Lerp(pA, pB, 0.5), vec3(bowX, -sag, 0.03))
  const c1 = v3Add(v3Lerp(pA, mid, 0.5), vec3(bowX * 0.45, -sag * 0.28, 0))
  const c2 = v3Add(v3Lerp(mid, pB, 0.5), vec3(bowX * 0.45, -sag * 0.28, 0))
  const curve = createSpline3D([pA, c1, mid, c2, pB])

  appendTaperedTube(
    raw,
    curve,
    22,
    9,
    (u) => {
      const flare = (Math.exp(-u * 8.2) + Math.exp(-(1 - u) * 8.2)) * 4.8
      return baseR * (0.26 + flare)
    },
  )
}

/** Append an organic round-bottomed glossy hanging liquid teardrop droplet into `raw`. */
export function appendHangingDroplet(raw: RawGeom, anchor: Vec3, dropLen: number, dropR: number): void {
  const p0 = anchor
  const p1 = v3Add(anchor, vec3(0, -dropLen * 0.56, 0))
  const p2 = v3Add(anchor, vec3(0, -dropLen, 0))
  const curve = createSpline3D([p0, p1, p2])
  appendTaperedTube(
    raw,
    curve,
    18,
    10,
    (u) => {
      if (u < 0.58) {
        const flare = Math.exp(-u * 8.5) * 1.45
        return dropR * (0.14 + flare)
      }
      const t = (u - 0.58) / 0.42
      const s = 2 * t - 1
      const sphere = Math.sqrt(Math.max(0.0, 1 - s * s))
      const shoulder = t < 0.35 ? 0.55 + (t / 0.35) * 0.45 : 1.0
      return Math.max(0.0018, dropR * sphere * shoulder * 0.92)
    },
  )
}
