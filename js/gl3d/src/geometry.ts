import {
  normalMatrix3,
  v3Add,
  v3Cross,
  v3Dot,
  v3Norm,
  v3Scale,
  v3Sub,
  type Mat4,
  type Vec3,
} from './math.ts'

/** Interleaved vertex layout: [px, py, pz, nx, ny, nz, u, v] (8 floats per vertex). */
export interface GeometryData {
  readonly vertices: Float32Array
  readonly indices: Uint32Array
  readonly mode?: 'triangles' | 'lines'
}

export interface WrlMaterial {
  readonly name: string
  readonly color: Vec3
  readonly specular: Vec3
  readonly emissive: Vec3
  readonly shininess: number
  readonly opacity: number
  readonly metallic: number
  readonly roughness: number
}

export interface WrlPart {
  readonly name: string
  readonly material: WrlMaterial
  readonly geometry: GeometryData
}

function pushVert(buf: number[], p: Vec3, n: Vec3, u: number, v: number): number {
  const idx = buf.length / 8
  buf.push(p[0], p[1], p[2], n[0], n[1], n[2], u, v)
  return idx
}

export function createBox(w = 1, h = 1, d = 1): GeometryData {
  const hx = w * 0.5, hy = h * 0.5, hz = d * 0.5
  const verts: number[] = []
  const idx: number[] = []
  const faces: readonly { n: Vec3; u: Vec3; v: Vec3; c: Vec3 }[] = [
    { n: [0, 0, 1], u: [hx, 0, 0], v: [0, hy, 0], c: [0, 0, hz] },
    { n: [0, 0, -1], u: [-hx, 0, 0], v: [0, hy, 0], c: [0, 0, -hz] },
    { n: [1, 0, 0], u: [0, 0, -hz], v: [0, hy, 0], c: [hx, 0, 0] },
    { n: [-1, 0, 0], u: [0, 0, hz], v: [0, hy, 0], c: [-hx, 0, 0] },
    { n: [0, 1, 0], u: [hx, 0, 0], v: [0, 0, -hz], c: [0, hy, 0] },
    { n: [0, -1, 0], u: [hx, 0, 0], v: [0, 0, hz], c: [0, -hy, 0] },
  ]
  for (const f of faces) {
    const base = verts.length / 8
    const corners: readonly [number, number, number, number][] = [
      [-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1],
    ]
    for (const [su, sv, tu, tv] of corners) {
      const p: Vec3 = [
        f.c[0] + f.u[0] * su + f.v[0] * sv,
        f.c[1] + f.u[1] * su + f.v[1] * sv,
        f.c[2] + f.u[2] * su + f.v[2] * sv,
      ]
      pushVert(verts, p, f.n, tu, tv)
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  return { vertices: new Float32Array(verts), indices: new Uint32Array(idx) }
}

/** Smoothly chamfered box (rounded bevels along all 12 edges & 8 corners). */
export function createBeveledBox(w = 1, h = 1, d = 1, bevel = 0.08, segments = 3): GeometryData {
  const b = Math.max(0.001, Math.min(bevel, w * 0.45, h * 0.45, d * 0.45))
  const ix = w * 0.5 - b, iy = h * 0.5 - b, iz = d * 0.5 - b
  const seg = Math.max(1, Math.min(6, segments))
  const nGrid = seg * 2 + 2
  const verts: number[] = []
  const idx: number[] = []

  // Subdivided 6-face grid projected cleanly onto the exact rounded-box SDF surface
  const faces: readonly { ax: Vec3; ay: Vec3; az: Vec3 }[] = [
    { ax: [1, 0, 0], ay: [0, 1, 0], az: [0, 0, 1] },
    { ax: [-1, 0, 0], ay: [0, 1, 0], az: [0, 0, -1] },
    { ax: [0, 0, -1], ay: [0, 1, 0], az: [1, 0, 0] },
    { ax: [0, 0, 1], ay: [0, 1, 0], az: [-1, 0, 0] },
    { ax: [1, 0, 0], ay: [0, 0, -1], az: [0, 1, 0] },
    { ax: [1, 0, 0], ay: [0, 0, 1], az: [0, -1, 0] },
  ]

  for (const f of faces) {
    const base = verts.length / 8
    for (let j = 0; j < nGrid; j += 1) {
      const v = j / (nGrid - 1)
      const sy = v * 2 - 1
      for (let i = 0; i < nGrid; i += 1) {
        const u = i / (nGrid - 1)
        const sx = u * 2 - 1
        // Raw point on outer cube
        const cx = (f.ax[0] * sx + f.ay[0] * sy + f.az[0]) * (w * 0.5)
        const cy = (f.ax[1] * sx + f.ay[1] * sy + f.az[1]) * (h * 0.5)
        const cz = (f.ax[2] * sx + f.ay[2] * sy + f.az[2]) * (d * 0.5)
        // Clamp to inner box core, then offset along normalized direction by bevel radius b
        const qx = Math.max(-ix, Math.min(ix, cx))
        const qy = Math.max(-iy, Math.min(iy, cy))
        const qz = Math.max(-iz, Math.min(iz, cz))
        const n = v3Norm([cx - qx, cy - qy, cz - qz])
        const p: Vec3 = [qx + n[0] * b, qy + n[1] * b, qz + n[2] * b]
        pushVert(verts, p, n, u, v)
      }
    }
    for (let j = 0; j < nGrid - 1; j += 1) {
      for (let i = 0; i < nGrid - 1; i += 1) {
        const a = base + j * nGrid + i
        const bb = a + 1
        const c = a + nGrid
        const dd = c + 1
        idx.push(a, bb, dd, a, dd, c)
      }
    }
  }
  return { vertices: new Float32Array(verts), indices: new Uint32Array(idx) }
}

export function createSphere(radius = 0.5, widthSegs = 32, heightSegs = 20): GeometryData {
  const verts: number[] = []
  const idx: number[] = []
  for (let y = 0; y <= heightSegs; y += 1) {
    const v = y / heightSegs
    const phi = v * Math.PI
    const sp = Math.sin(phi), cp = Math.cos(phi)
    for (let x = 0; x <= widthSegs; x += 1) {
      const u = x / widthSegs
      const theta = u * Math.PI * 2
      const nx = -Math.cos(theta) * sp
      const ny = cp
      const nz = Math.sin(theta) * sp
      pushVert(verts, [nx * radius, ny * radius, nz * radius], [nx, ny, nz], u, 1 - v)
    }
  }
  const stride = widthSegs + 1
  for (let y = 0; y < heightSegs; y += 1) {
    for (let x = 0; x < widthSegs; x += 1) {
      const a = y * stride + x
      const b = a + stride
      idx.push(a, b, a + 1, b, b + 1, a + 1)
    }
  }
  return { vertices: new Float32Array(verts), indices: new Uint32Array(idx) }
}

export function createCylinder(
  radiusTop = 0.5,
  radiusBottom = 0.5,
  height = 1,
  radialSegs = 24,
  openEnded = false,
): GeometryData {
  const verts: number[] = []
  const idx: number[] = []
  const hy = height * 0.5
  const slope = (radiusBottom - radiusTop) / Math.max(1e-5, height)

  for (let y = 0; y <= 1; y += 1) {
    const py = y === 0 ? -hy : hy
    const r = y === 0 ? radiusBottom : radiusTop
    for (let i = 0; i <= radialSegs; i += 1) {
      const u = i / radialSegs
      const a = u * Math.PI * 2
      const ca = Math.cos(a), sa = Math.sin(a)
      const n = v3Norm([ca, slope, sa])
      pushVert(verts, [ca * r, py, sa * r], n, u, y)
    }
  }
  const stride = radialSegs + 1
  for (let i = 0; i < radialSegs; i += 1) {
    idx.push(i, i + stride, i + 1, i + 1, i + stride, i + stride + 1)
  }

  if (!openEnded) {
    const addCap = (py: number, r: number, ny: number): void => {
      if (r <= 1e-6) return
      const center = pushVert(verts, [0, py, 0], [0, ny, 0], 0.5, 0.5)
      for (let i = 0; i <= radialSegs; i += 1) {
        const a = (i / radialSegs) * Math.PI * 2
        const ca = Math.cos(a), sa = Math.sin(a)
        pushVert(verts, [ca * r, py, sa * r], [0, ny, 0], ca * 0.5 + 0.5, sa * 0.5 + 0.5)
      }
      for (let i = 0; i < radialSegs; i += 1) {
        if (ny > 0) idx.push(center, center + 1 + i + 1, center + 1 + i)
        else idx.push(center, center + 1 + i, center + 1 + i + 1)
      }
    }
    addCap(hy, radiusTop, 1)
    addCap(-hy, radiusBottom, -1)
  }
  return { vertices: new Float32Array(verts), indices: new Uint32Array(idx) }
}

export function createTorus(radius = 0.5, tube = 0.14, radialSegs = 16, tubularSegs = 36): GeometryData {
  const verts: number[] = []
  const idx: number[] = []
  for (let j = 0; j <= radialSegs; j += 1) {
    const v = j / radialSegs
    const phi = v * Math.PI * 2
    const cp = Math.cos(phi), sp = Math.sin(phi)
    for (let i = 0; i <= tubularSegs; i += 1) {
      const u = i / tubularSegs
      const theta = u * Math.PI * 2
      const ct = Math.cos(theta), st = Math.sin(theta)
      const r = radius + tube * cp
      const p: Vec3 = [r * ct, tube * sp, r * st]
      const n = v3Norm([cp * ct, sp, cp * st])
      pushVert(verts, p, n, u, v)
    }
  }
  const stride = tubularSegs + 1
  for (let j = 0; j < radialSegs; j += 1) {
    for (let i = 0; i < tubularSegs; i += 1) {
      const a = j * stride + i
      const b = a + stride
      idx.push(a, b, a + 1, a + 1, b, b + 1)
    }
  }
  return { vertices: new Float32Array(verts), indices: new Uint32Array(idx) }
}

export function createPlane(
  w = 1,
  h = 1,
  segsX = 1,
  segsY = 1,
  orientation: 'xz' | 'xy' = 'xz',
): GeometryData {
  const verts: number[] = []
  const idx: number[] = []
  for (let j = 0; j <= segsY; j += 1) {
    const v = j / segsY
    for (let i = 0; i <= segsX; i += 1) {
      const u = i / segsX
      const x = (u - 0.5) * w
      const y = (v - 0.5) * h
      if (orientation === 'xz') pushVert(verts, [x, 0, -y], [0, 1, 0], u, v)
      else pushVert(verts, [x, y, 0], [0, 0, 1], u, v)
    }
  }
  const stride = segsX + 1
  for (let j = 0; j < segsY; j += 1) {
    for (let i = 0; i < segsX; i += 1) {
      const a = j * stride + i
      const b = a + stride
      idx.push(a, a + 1, b, a + 1, b + 1, b)
    }
  }
  return { vertices: new Float32Array(verts), indices: new Uint32Array(idx) }
}

function catmullRom(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, t: number): Vec3 {
  const t2 = t * t, t3 = t2 * t
  const eval1 = (a: number, b: number, c: number, d: number): number =>
    0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3)
  return [
    eval1(p0[0], p1[0], p2[0], p3[0]),
    eval1(p0[1], p1[1], p2[1], p3[1]),
    eval1(p0[2], p1[2], p2[2], p3[2]),
  ]
}

/** Twist-free parallel-transport Catmull-Rom 3D tube with optional variable radius. */
export function createTube(
  points: readonly Vec3[],
  radii: number | readonly number[] = 0.04,
  radialSegs = 12,
  tubularSegs = 32,
  closed = false,
): GeometryData {
  if (points.length < 2) return { vertices: new Float32Array(0), indices: new Uint32Array(0) }
  const samples: Vec3[] = []
  const sampleR: number[] = []
  const count = points.length

  for (let s = 0; s <= tubularSegs; s += 1) {
    const u = s / tubularSegs
    const scaled = u * (closed ? count : count - 1)
    const seg = Math.min(closed ? count - 1 : count - 2, Math.floor(scaled))
    const t = scaled - seg
    const at = (i: number): Vec3 =>
      closed ? points[((i % count) + count) % count]! : points[Math.max(0, Math.min(count - 1, i))]!
    samples.push(catmullRom(at(seg - 1), at(seg), at(seg + 1), at(seg + 2), t))
    if (typeof radii === 'number') {
      sampleR.push(radii)
    } else {
      const r0 = radii[Math.min(radii.length - 1, seg)] ?? 0.04
      const r1 = radii[Math.min(radii.length - 1, seg + 1)] ?? r0
      sampleR.push(r0 + (r1 - r0) * t)
    }
  }

  const tangents: Vec3[] = samples.map((pt, i) => {
    const prev = samples[Math.max(0, i - 1)]!
    const next = samples[Math.min(samples.length - 1, i + 1)]!
    return v3Norm(v3Sub(next, prev))
  })

  // Parallel-transport (Bishop) frames to avoid Frenet flips
  let normal: Vec3 = Math.abs(tangents[0]![1]) < 0.9
    ? v3Norm(v3Cross(tangents[0]!, [0, 1, 0]))
    : v3Norm(v3Cross(tangents[0]!, [1, 0, 0]))
  const verts: number[] = []
  const idx: number[] = []

  for (let i = 0; i < samples.length; i += 1) {
    const t = tangents[i]!
    if (i > 0) {
      // Project previous normal orthogonal to new tangent, with safe fallback on collinear flip
      const proj = v3Sub(normal, v3Scale(t, v3Dot(normal, t)))
      if (v3Dot(proj, proj) > 1e-8) {
        normal = v3Norm(proj)
      } else {
        normal = Math.abs(t[1]) < 0.9
          ? v3Norm(v3Cross(t, [0, 1, 0]))
          : v3Norm(v3Cross(t, [1, 0, 0]))
      }
    }
    const binormal = v3Norm(v3Cross(t, normal))
    const center = samples[i]!
    const r = sampleR[i]!
    const u = i / tubularSegs

    for (let j = 0; j <= radialSegs; j += 1) {
      const v = j / radialSegs
      const a = v * Math.PI * 2
      const ca = Math.cos(a), sa = Math.sin(a)
      const n = v3Norm(v3Add(v3Scale(normal, ca), v3Scale(binormal, sa)))
      pushVert(verts, v3Add(center, v3Scale(n, r)), n, u, v)
    }
  }

  const stride = radialSegs + 1
  for (let i = 0; i < tubularSegs; i += 1) {
    for (let j = 0; j < radialSegs; j += 1) {
      const a = i * stride + j
      const b = a + stride
      idx.push(a, a + 1, b, b, a + 1, b + 1)
    }
  }
  return { vertices: new Float32Array(verts), indices: new Uint32Array(idx) }
}

/** Crisp GL_LINES geometry from pairs of 3D endpoints. */
export function createLines(segments: readonly (readonly [Vec3, Vec3])[]): GeometryData {
  const verts = new Float32Array(segments.length * 2 * 8)
  const idx = new Uint32Array(segments.length * 2)
  for (let i = 0; i < segments.length; i += 1) {
    const [a, b] = segments[i]!
    const v0 = i * 2
    const o0 = v0 * 8
    verts[o0] = a[0]; verts[o0 + 1] = a[1]; verts[o0 + 2] = a[2]
    verts[o0 + 4] = 1; verts[o0 + 6] = 0
    const o1 = (v0 + 1) * 8
    verts[o1] = b[0]; verts[o1 + 1] = b[1]; verts[o1 + 2] = b[2]
    verts[o1 + 4] = 1; verts[o1 + 6] = 1
    idx[v0] = v0
    idx[v0 + 1] = v0 + 1
  }
  return { vertices: verts, indices: idx, mode: 'lines' }
}

export function transformGeometry(geo: GeometryData, mat: Mat4): GeometryData {
  const out = new Float32Array(geo.vertices.length)
  const nMat = normalMatrix3(mat)
  const count = geo.vertices.length / 8
  for (let i = 0; i < count; i += 1) {
    const o = i * 8
    const px = geo.vertices[o]!, py = geo.vertices[o + 1]!, pz = geo.vertices[o + 2]!
    const nx = geo.vertices[o + 3]!, ny = geo.vertices[o + 4]!, nz = geo.vertices[o + 5]!
    out[o] = mat[0]! * px + mat[4]! * py + mat[8]! * pz + mat[12]!
    out[o + 1] = mat[1]! * px + mat[5]! * py + mat[9]! * pz + mat[13]!
    out[o + 2] = mat[2]! * px + mat[6]! * py + mat[10]! * pz + mat[14]!
    const rnx = nMat[0]! * nx + nMat[3]! * ny + nMat[6]! * nz
    const rny = nMat[1]! * nx + nMat[4]! * ny + nMat[7]! * nz
    const rnz = nMat[2]! * nx + nMat[5]! * ny + nMat[8]! * nz
    const nl = Math.hypot(rnx, rny, rnz) || 1
    out[o + 3] = rnx / nl
    out[o + 4] = rny / nl
    out[o + 5] = rnz / nl
    out[o + 6] = geo.vertices[o + 6]!
    out[o + 7] = geo.vertices[o + 7]!
  }
  return geo.mode !== undefined
    ? { vertices: out, indices: new Uint32Array(geo.indices), mode: geo.mode }
    : { vertices: out, indices: new Uint32Array(geo.indices) }
}

export function mergeGeometries(list: readonly GeometryData[]): GeometryData {
  let totalVerts = 0
  let totalIdx = 0
  for (const g of list) {
    totalVerts += g.vertices.length
    totalIdx += g.indices.length
  }
  const vertices = new Float32Array(totalVerts)
  const indices = new Uint32Array(totalIdx)
  let vOff = 0
  let iOff = 0
  for (const g of list) {
    vertices.set(g.vertices, vOff)
    const base = vOff / 8
    for (let i = 0; i < g.indices.length; i += 1) {
      indices[iOff + i] = g.indices[i]! + base
    }
    vOff += g.vertices.length
    iOff += g.indices.length
  }
  const firstMode = list[0]?.mode
  return firstMode !== undefined ? { vertices, indices, mode: firstMode } : { vertices, indices }
}

function parseMaterialBody(name: string, body: string): WrlMaterial {
  const readVec3 = (key: string, fallback: Vec3): Vec3 => {
    const m = new RegExp(`${key}\\s+([+-]?\\d*\\.?\\d+(?:e[+-]?\\d+)?)\\s+([+-]?\\d*\\.?\\d+(?:e[+-]?\\d+)?)\\s+([+-]?\\d*\\.?\\d+(?:e[+-]?\\d+)?)`, 'i').exec(body)
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : fallback
  }
  const readNum = (key: string, fallback: number): number => {
    const m = new RegExp(`${key}\\s+([+-]?\\d*\\.?\\d+(?:e[+-]?\\d+)?)`, 'i').exec(body)
    return m ? Number(m[1]) : fallback
  }
  const color = readVec3('diffuseColor', [0.7, 0.7, 0.7])
  const specular = readVec3('specularColor', [0.2, 0.2, 0.2])
  const emissive = readVec3('emissiveColor', [0, 0, 0])
  const shininess = readNum('shininess', 0.3)
  const transparency = readNum('transparency', 0)
  const isMetal = /PIN|MET|GOLD|TIN|COPPER|SHIELD|STEEL|ALUM/i.test(name) || shininess >= 0.55
  return {
    name,
    color,
    specular,
    emissive,
    shininess,
    opacity: Math.max(0.05, 1 - transparency),
    metallic: isMetal ? 0.86 : 0.08,
    roughness: Math.max(0.14, Math.min(0.88, 1 - shininess * 0.75)),
  }
}

function readBalancedBlock(src: string, openBraceIdx: number): [string, number] {
  let depth = 1
  let i = openBraceIdx + 1
  while (i < src.length && depth > 0) {
    const ch = src.charCodeAt(i)
    if (ch === 123) depth += 1 // '{'
    else if (ch === 125) depth -= 1 // '}'
    i += 1
  }
  return [src.slice(openBraceIdx + 1, i - 1), i]
}

function parseNumberList(raw: string): number[] {
  const out: number[] = []
  const re = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g
  let m: RegExpExecArray | null
  while ((m = re.exec(raw)) !== null) out.push(Number(m[0]))
  return out
}

/**
 * Clean VRML 2.0 (.wrl) parser supporting KiCad 8.x `DEF`/`USE` Materials & `IndexedFaceSet`.
 * Groups shapes by material name for minimal GPU draw calls.
 */
export function parseWrlGeometry(wrlText: string, scale = 1): readonly WrlPart[] {
  // Strip '#' comments cleanly
  const clean = wrlText.replace(/#[^\n]*/g, '')
  const materials = new Map<string, WrlMaterial>()
  const buckets = new Map<string, { mat: WrlMaterial; verts: number[]; idx: number[] }>()

  const getBucket = (mat: WrlMaterial) => {
    let b = buckets.get(mat.name)
    if (!b) {
      b = { mat, verts: [], idx: [] }
      buckets.set(mat.name, b)
    }
    return b
  }

  // Pass 1: collect all `DEF <name> Material { ... }`
  const defRe = /DEF\s+([^\s{}]+)\s+Material\s*\{/g
  let dm: RegExpExecArray | null
  while ((dm = defRe.exec(clean)) !== null) {
    const matName = dm[1]!
    const [body] = readBalancedBlock(clean, dm.index + dm[0].length - 1)
    materials.set(matName, parseMaterialBody(matName, body))
  }

  // Pass 2: parse every `Shape { ... }` containing `IndexedFaceSet`
  const shapeRe = /Shape\s*\{/g
  let sm: RegExpExecArray | null
  let inlineCounter = 0
  while ((sm = shapeRe.exec(clean)) !== null) {
    const [shapeBody, endPos] = readBalancedBlock(clean, sm.index + sm[0].length - 1)
    shapeRe.lastIndex = endPos

    const ifsMatch = /IndexedFaceSet\s*\{/.exec(shapeBody)
    if (!ifsMatch) continue
    const [ifsBody] = readBalancedBlock(shapeBody, ifsMatch.index + ifsMatch[0].length - 1)

    const pointMatch = /point\s*\[([^\]]*)\]/.exec(ifsBody)
    const indexMatch = /coordIndex\s*\[([^\]]*)\]/.exec(ifsBody)
    if (!pointMatch || !indexMatch) continue

    const coords = parseNumberList(pointMatch[1]!)
    const rawIdx = parseNumberList(indexMatch[1]!)
    const numPts = Math.floor(coords.length / 3)
    if (numPts < 3) continue

    // Match material via `USE <name>` or inline `Material { ... }`
    let mat: WrlMaterial | undefined
    const useMatch = /material\s+USE\s+([^\s{}]+)/.exec(shapeBody)
    if (useMatch) mat = materials.get(useMatch[1]!)
    if (!mat) {
      const inlineMat = /Material\s*\{/.exec(shapeBody)
      if (inlineMat) {
        const [mb] = readBalancedBlock(shapeBody, inlineMat.index + inlineMat[0].length - 1)
        mat = parseMaterialBody(`wrl_mat_${inlineCounter++}`, mb)
      }
    }
    if (!mat) {
      mat = {
        name: 'default',
        color: [0.7, 0.72, 0.75],
        specular: [0.25, 0.25, 0.25],
        emissive: [0, 0, 0],
        shininess: 0.3,
        opacity: 1,
        metallic: 0.2,
        roughness: 0.55,
      }
    }

    // Accumulate area-weighted smooth vertex normals per IndexedFaceSet
    const nxArr = new Float32Array(numPts)
    const nyArr = new Float32Array(numPts)
    const nzArr = new Float32Array(numPts)
    const tris: number[] = []
    let poly: number[] = []

    const flushPoly = (): void => {
      if (poly.length >= 3) {
        const i0 = poly[0]!
        for (let k = 1; k < poly.length - 1; k += 1) {
          const i1 = poly[k]!
          const i2 = poly[k + 1]!
          if (i0 < numPts && i1 < numPts && i2 < numPts) {
            tris.push(i0, i1, i2)
            const ax = coords[i0 * 3]!, ay = coords[i0 * 3 + 1]!, az = coords[i0 * 3 + 2]!
            const bx = coords[i1 * 3]! - ax, by = coords[i1 * 3 + 1]! - ay, bz = coords[i1 * 3 + 2]! - az
            const cx = coords[i2 * 3]! - ax, cy = coords[i2 * 3 + 1]! - ay, cz = coords[i2 * 3 + 2]! - az
            const fnx = by * cz - bz * cy
            const fny = bz * cx - bx * cz
            const fnz = bx * cy - by * cx
            nxArr[i0] = nxArr[i0]! + fnx; nyArr[i0] = nyArr[i0]! + fny; nzArr[i0] = nzArr[i0]! + fnz
            nxArr[i1] = nxArr[i1]! + fnx; nyArr[i1] = nyArr[i1]! + fny; nzArr[i1] = nzArr[i1]! + fnz
            nxArr[i2] = nxArr[i2]! + fnx; nyArr[i2] = nyArr[i2]! + fny; nzArr[i2] = nzArr[i2]! + fnz
          }
        }
      }
      poly = []
    }

    for (let i = 0; i < rawIdx.length; i += 1) {
      const v = rawIdx[i]!
      if (v < 0) flushPoly()
      else poly.push(v)
    }
    flushPoly()
    if (tris.length === 0) continue

    const bucket = getBucket(mat)
    const base = bucket.verts.length / 8
    for (let i = 0; i < numPts; i += 1) {
      const px = coords[i * 3]! * scale
      const py = coords[i * 3 + 1]! * scale
      const pz = coords[i * 3 + 2]! * scale
      const nx = nxArr[i]!, ny = nyArr[i]!, nz = nzArr[i]!
      const nl = Math.hypot(nx, ny, nz) || 1
      bucket.verts.push(px, py, pz, nx / nl, ny / nl, nz / nl, 0, 0)
    }
    for (let i = 0; i < tris.length; i += 1) {
      bucket.idx.push(base + tris[i]!)
    }
  }

  const parts: WrlPart[] = []
  for (const b of buckets.values()) {
    if (b.idx.length === 0) continue
    parts.push({
      name: b.mat.name,
      material: b.mat,
      geometry: { vertices: new Float32Array(b.verts), indices: new Uint32Array(b.idx) },
    })
  }
  return parts
}
