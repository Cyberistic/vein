import {
  createPlane,
  createSphere,
  createTorus,
  mat4ComposeTRS,
  mat4Identity,
  type CustomProgramHandle,
  type GeometryData,
  type Gl3dEngine,
  type Mat4,
  type MeshHandle,
  type PbrMaterial,
} from '../../../../js/gl3d/dist/index.js'
import type { PreviewShape } from '../graph/types'

/**
 * Evaluates outer shell radius at polar angle theta in [0, PI],
 * carving three crisp VFX lookdev calibration grooves into the outer wall.
 */
function outerShellRadius(theta: number): number {
  const base = 1.18
  const g1 = Math.exp(-Math.pow((theta - 0.95) / 0.055, 2)) * 0.048
  const g2 = Math.exp(-Math.pow((theta - 1.57) / 0.068, 2)) * 0.056
  const g3 = Math.exp(-Math.pow((theta - 2.15) / 0.055, 2)) * 0.048
  return base - g1 - g2 - g3
}

function sph(r: number, theta: number, phi: number): readonly [number, number, number] {
  const st = Math.sin(theta)
  return [r * st * Math.cos(phi), r * Math.cos(theta), r * st * Math.sin(phi)]
}

/** Compute area-weighted smooth vertex normals and pack interleaved `[px,py,pz, nx,ny,nz, u,v]`. */
function packWithSmoothNormals(
  positions: readonly number[],
  uvs: readonly number[],
  indices: readonly number[],
): GeometryData {
  const vCount = positions.length / 3
  const normals = new Float32Array(vCount * 3)

  for (let i = 0; i < indices.length; i += 3) {
    const ia = indices[i]! * 3
    const ib = indices[i + 1]! * 3
    const ic = indices[i + 2]! * 3
    const ax = positions[ia]!, ay = positions[ia + 1]!, az = positions[ia + 2]!
    const bx = positions[ib]!, by = positions[ib + 1]!, bz = positions[ib + 2]!
    const cx = positions[ic]!, cy = positions[ic + 1]!, cz = positions[ic + 2]!
    const e1x = bx - ax, e1y = by - ay, e1z = bz - az
    const e2x = cx - ax, e2y = cy - ay, e2z = cz - az
    const nx = e1y * e2z - e1z * e2y
    const ny = e1z * e2x - e1x * e2z
    const nz = e1x * e2y - e1y * e2x
    normals[ia] = normals[ia]! + nx
    normals[ia + 1] = normals[ia + 1]! + ny
    normals[ia + 2] = normals[ia + 2]! + nz
    normals[ib] = normals[ib]! + nx
    normals[ib + 1] = normals[ib + 1]! + ny
    normals[ib + 2] = normals[ib + 2]! + nz
    normals[ic] = normals[ic]! + nx
    normals[ic + 1] = normals[ic + 1]! + ny
    normals[ic + 2] = normals[ic + 2]! + nz
  }

  const vertices = new Float32Array(vCount * 8)
  for (let v = 0; v < vCount; v++) {
    const p3 = v * 3
    const u2 = v * 2
    const b8 = v * 8
    const nx = normals[p3]!
    const ny = normals[p3 + 1]!
    const nz = normals[p3 + 2]!
    const len = Math.hypot(nx, ny, nz) || 1
    vertices[b8] = positions[p3]!
    vertices[b8 + 1] = positions[p3 + 1]!
    vertices[b8 + 2] = positions[p3 + 2]!
    vertices[b8 + 3] = nx / len
    vertices[b8 + 4] = ny / len
    vertices[b8 + 5] = nz / len
    vertices[b8 + 6] = uvs[u2]!
    vertices[b8 + 7] = uvs[u2 + 1]!
  }

  return { vertices, indices: new Uint32Array(indices) }
}

/**
 * Watertight thick-walled cutaway spherical shell with recessed calibration grooves
 * and smooth beveled cutaway rims, constructed as a closed manifold GeometryData.
 */
function buildCutawayShellGeometry(): GeometryData {
  const segPhi = 96
  const segTheta = 64
  const phiStart = Math.PI * 0.44
  const phiEnd = Math.PI * 1.92
  const thetaMin = Math.PI * 0.14
  const thetaMax = Math.PI * 0.87
  const rInner = 0.93

  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  const addVert = (x: number, y: number, z: number, u: number, v: number): number => {
    const idx = positions.length / 3
    positions.push(x, y, z)
    uvs.push(u, v)
    return idx
  }

  const pushQuad = (a: number, b: number, c: number, d: number, flip: boolean): void => {
    if (flip) {
      indices.push(a, c, b, a, d, c)
    } else {
      indices.push(a, b, c, a, c, d)
    }
  }

  // 1. Outer sculpted surface
  const outerGrid: number[][] = []
  for (let j = 0; j <= segTheta; j++) {
    const row: number[] = []
    const v = j / segTheta
    const theta = thetaMin + (thetaMax - thetaMin) * v
    const r = outerShellRadius(theta)
    for (let i = 0; i <= segPhi; i++) {
      const u = i / segPhi
      const phi = phiStart + (phiEnd - phiStart) * u
      const [x, y, z] = sph(r, theta, phi)
      row.push(addVert(x, y, z, u, v))
    }
    outerGrid.push(row)
  }
  for (let j = 0; j < segTheta; j++) {
    const r0 = outerGrid[j]!
    const r1 = outerGrid[j + 1]!
    for (let i = 0; i < segPhi; i++) {
      pushQuad(r0[i]!, r0[i + 1]!, r1[i + 1]!, r1[i]!, true)
    }
  }

  // 2. Inner cavity surface (flipped winding)
  const innerGrid: number[][] = []
  for (let j = 0; j <= segTheta; j++) {
    const row: number[] = []
    const v = j / segTheta
    const theta = thetaMin + (thetaMax - thetaMin) * v
    for (let i = 0; i <= segPhi; i++) {
      const u = i / segPhi
      const phi = phiStart + (phiEnd - phiStart) * u
      const [x, y, z] = sph(rInner, theta, phi)
      row.push(addVert(x, y, z, u, v))
    }
    innerGrid.push(row)
  }
  for (let j = 0; j < segTheta; j++) {
    const r0 = innerGrid[j]!
    const r1 = innerGrid[j + 1]!
    for (let i = 0; i < segPhi; i++) {
      pushQuad(r0[i]!, r0[i + 1]!, r1[i + 1]!, r1[i]!, false)
    }
  }

  // Helper to build a beveled 4-step solid rim wall between outer and inner boundary curves
  const buildBeveledWall = (
    count: number,
    samplePoint: (k: number, t: number) => readonly [number, number, number, number, number],
    flip: boolean,
  ): void => {
    const wallSteps = 4
    const wall: number[][] = []
    for (let s = 0; s <= wallSteps; s++) {
      const t = s / wallSteps
      const row: number[] = []
      for (let k = 0; k <= count; k++) {
        const [x, y, z, u, v] = samplePoint(k, t)
        row.push(addVert(x, y, z, u, v))
      }
      wall.push(row)
    }
    for (let s = 0; s < wallSteps; s++) {
      const w0 = wall[s]!
      const w1 = wall[s + 1]!
      for (let k = 0; k < count; k++) {
        pushQuad(w0[k]!, w0[k + 1]!, w1[k + 1]!, w1[k]!, flip)
      }
    }
  }

  const bevelPush = 0.022
  buildBeveledWall(
    segTheta,
    (k, t) => {
      const v = k / segTheta
      const theta = thetaMin + (thetaMax - thetaMin) * v
      const rOut = outerShellRadius(theta)
      const r = rOut + (rInner - rOut) * t
      const phi = phiStart - Math.sin(t * Math.PI) * bevelPush
      const [x, y, z] = sph(r, theta, phi)
      return [x, y, z, t * 0.15, v]
    },
    false,
  )

  buildBeveledWall(
    segTheta,
    (k, t) => {
      const v = k / segTheta
      const theta = thetaMin + (thetaMax - thetaMin) * v
      const rOut = outerShellRadius(theta)
      const r = rOut + (rInner - rOut) * t
      const phi = phiEnd + Math.sin(t * Math.PI) * bevelPush
      const [x, y, z] = sph(r, theta, phi)
      return [x, y, z, 1 - t * 0.15, v]
    },
    true,
  )

  buildBeveledWall(
    segPhi,
    (k, t) => {
      const u = k / segPhi
      const phi = phiStart + (phiEnd - phiStart) * u
      const rOut = outerShellRadius(thetaMin)
      const r = rOut + (rInner - rOut) * t
      const theta = thetaMin - Math.sin(t * Math.PI) * bevelPush
      const [x, y, z] = sph(r, theta, phi)
      return [x, y, z, u, t * 0.12]
    },
    true,
  )

  buildBeveledWall(
    segPhi,
    (k, t) => {
      const u = k / segPhi
      const phi = phiStart + (phiEnd - phiStart) * u
      const rOut = outerShellRadius(thetaMax)
      const r = rOut + (rInner - rOut) * t
      const theta = thetaMax + Math.sin(t * Math.PI) * bevelPush
      const [x, y, z] = sph(r, theta, phi)
      return [x, y, z, u, 1 - t * 0.12]
    },
    false,
  )

  return packWithSmoothNormals(positions, uvs, indices)
}

/** High-resolution (p=2, q=3) trefoil torus knot for grazing-angle Fresnel & specular inspection. */
function buildTorusKnotGeometry(
  radius = 0.74,
  tube = 0.27,
  tubularSegs = 200,
  radialSegs = 40,
  p = 2,
  q = 3,
): GeometryData {
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  const evalKnot = (u: number): readonly [number, number, number] => {
    const cu = Math.cos(u)
    const su = Math.sin(u)
    const quOverP = (q / p) * u
    const cs = Math.cos(quOverP)
    return [
      radius * (2 + cs) * 0.5 * cu,
      radius * (2 + cs) * 0.5 * su,
      radius * Math.sin(quOverP) * 0.5,
    ]
  }

  const eps = 0.002
  for (let i = 0; i <= tubularSegs; i++) {
    const uFrac = i / tubularSegs
    const u = uFrac * p * Math.PI * 2
    const p1 = evalKnot(u)
    const p2 = evalKnot(u + eps)
    const tx = p2[0] - p1[0]
    const ty = p2[1] - p1[1]
    const tz = p2[2] - p1[2]
    const tLen = Math.hypot(tx, ty, tz) || 1
    const Tx = tx / tLen, Ty = ty / tLen, Tz = tz / tLen

    const nxRaw = p1[0] + p2[0]
    const nyRaw = p1[1] + p2[1]
    const nzRaw = p1[2] + p2[2]
    let bx = Ty * nzRaw - Tz * nyRaw
    let by = Tz * nxRaw - Tx * nzRaw
    let bz = Tx * nyRaw - Ty * nxRaw
    const bLen = Math.hypot(bx, by, bz) || 1
    bx /= bLen; by /= bLen; bz /= bLen
    const nx = by * Tz - bz * Ty
    const ny = bz * Tx - bx * Tz
    const nz = bx * Ty - by * Tx

    for (let j = 0; j <= radialSegs; j++) {
      const vFrac = j / radialSegs
      const v = vFrac * Math.PI * 2
      const cx = -tube * Math.cos(v)
      const cy = tube * Math.sin(v)
      positions.push(
        p1[0] + cx * nx + cy * bx,
        p1[1] + cx * ny + cy * by,
        p1[2] + cx * nz + cy * bz,
      )
      uvs.push(uFrac, vFrac)
    }
  }

  const stride = radialSegs + 1
  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j
      const b = (i + 1) * stride + j
      indices.push(a, b, a + 1, a + 1, b, b + 1)
    }
  }

  return packWithSmoothNormals(positions, uvs, indices)
}

/**
 * Subdivided rounded fluid slab ideal for inspecting vertex displacement,
 * Beer-Lambert thickness, and tilted specular reflections.
 */
function buildFluidSlabGeometry(): GeometryData {
  const hx = 1.075
  const hy = 0.21
  const hz = 1.075
  const bevel = 0.14
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  const addGridFace = (
    segU: number,
    segV: number,
    evalPt: (u: number, v: number) => readonly [number, number, number],
  ): void => {
    const base = positions.length / 3
    for (let j = 0; j <= segV; j++) {
      const v = j / segV
      for (let i = 0; i <= segU; i++) {
        const u = i / segU
        let [x, y, z] = evalPt(u, v)
        const cx = Math.max(-hx + bevel, Math.min(hx - bevel, x))
        const cy = Math.max(-hy + bevel, Math.min(hy - bevel, y))
        const cz = Math.max(-hz + bevel, Math.min(hz - bevel, z))
        const dx = x - cx
        const dy = y - cy
        const dz = z - cz
        const len = Math.hypot(dx, dy, dz)
        if (len > 1e-5) {
          const s = bevel / len
          x = cx + dx * s
          y = cy + dy * s
          z = cz + dz * s
        }
        positions.push(x, y, z)
        uvs.push(u, v)
      }
    }
    const stride = segU + 1
    for (let j = 0; j < segV; j++) {
      for (let i = 0; i < segU; i++) {
        const a = base + j * stride + i
        const b = a + stride
        indices.push(a, a + 1, b, a + 1, b + 1, b)
      }
    }
  }

  const wSeg = 56
  const hSeg = 10
  // +Y top, -Y bottom, +Z front, -Z back, +X right, -X left
  addGridFace(wSeg, wSeg, (u, v) => [(u - 0.5) * 2 * hx, hy, (0.5 - v) * 2 * hz])
  addGridFace(wSeg, wSeg, (u, v) => [(u - 0.5) * 2 * hx, -hy, (v - 0.5) * 2 * hz])
  addGridFace(wSeg, hSeg, (u, v) => [(u - 0.5) * 2 * hx, (v - 0.5) * 2 * hy, hz])
  addGridFace(wSeg, hSeg, (u, v) => [(0.5 - u) * 2 * hx, (v - 0.5) * 2 * hy, -hz])
  addGridFace(wSeg, hSeg, (u, v) => [hx, (v - 0.5) * 2 * hy, (0.5 - u) * 2 * hz])
  addGridFace(wSeg, hSeg, (u, v) => [-hx, (v - 0.5) * 2 * hy, (u - 0.5) * 2 * hz])

  return packWithSmoothNormals(positions, uvs, indices)
}

/** Build a solid surface of revolution around Y from `(radius, y)` profile points. */
function buildLatheGeometry(
  profile: ReadonlyArray<readonly [number, number]>,
  segments = 96,
): GeometryData {
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const rings = profile.length

  for (let r = 0; r < rings; r++) {
    const [rad, py] = profile[r]!
    const v = r / Math.max(1, rings - 1)
    for (let s = 0; s <= segments; s++) {
      const u = s / segments
      const ang = u * Math.PI * 2
      positions.push(Math.cos(ang) * rad, py, Math.sin(ang) * rad)
      uvs.push(u, v)
    }
  }

  const stride = segments + 1
  for (let r = 0; r < rings - 1; r++) {
    for (let s = 0; s < segments; s++) {
      const a = r * stride + s
      const b = a + stride
      indices.push(a, a + 1, b, a + 1, b + 1, b)
    }
  }

  return packWithSmoothNormals(positions, uvs, indices)
}

export interface ShaderMeshItem {
  readonly mesh: MeshHandle
  readonly localMatrix: Mat4
}

export interface StaticPbrItem {
  readonly mesh: MeshHandle
  readonly localMatrix: Mat4
  readonly material: PbrMaterial
}

export interface HeroBuildResult {
  readonly shaderItems: readonly ShaderMeshItem[]
  readonly pbrItems: readonly StaticPbrItem[]
  readonly dispose: () => void
}

export function buildPreviewShape(engine: Gl3dEngine, shape: PreviewShape): HeroBuildResult {
  const shaderItems: ShaderMeshItem[] = []
  const pbrItems: StaticPbrItem[] = []
  const owned: MeshHandle[] = []

  if (shape === 'shaderball') {
    const shell = engine.createMesh(buildCutawayShellGeometry())
    owned.push(shell)
    shaderItems.push({
      mesh: shell,
      localMatrix: mat4ComposeTRS([0, 0, 0], [0, -0.58, 0], [1, 1, 1]),
    })

    // Nested inner core sphere receiving live material inside the cutaway cavity
    const core = engine.createMesh(createSphere(0.60, 72, 54))
    owned.push(core)
    shaderItems.push({ mesh: core, localMatrix: mat4Identity() })

    // Machined brushed-obsidian collar seated closely around the nested core
    const gimbal = engine.createMesh(createTorus(0.65, 0.024, 18, 96))
    owned.push(gimbal)
    pbrItems.push({
      mesh: gimbal,
      localMatrix: mat4ComposeTRS([0, 0, 0], [0.18, 0.18, 0.12], [1, 1, 1]),
      material: {
        color: [0.12, 0.11, 0.13],
        roughness: 0.24,
        metallic: 0.94,
        clearcoat: 0.4,
      },
    })

    // Subtle crimson optical reticle ring inside the lower collar
    const accent = engine.createMesh(createTorus(0.68, 0.0085, 12, 80))
    owned.push(accent)
    pbrItems.push({
      mesh: accent,
      localMatrix: mat4ComposeTRS([0, -0.82, 0], [0, 0, 0], [1, 1, 1]),
      material: {
        color: [0.55, 0.02, 0.08],
        emissive: [0.88, 0.04, 0.12],
        emissiveIntensity: 0.88,
        roughness: 0.22,
      },
    })
  } else if (shape === 'sphere') {
    const mesh = engine.createMesh(createSphere(1.16, 112, 84))
    owned.push(mesh)
    shaderItems.push({ mesh, localMatrix: mat4Identity() })
  } else if (shape === 'torusKnot') {
    const mesh = engine.createMesh(buildTorusKnotGeometry(0.74, 0.27, 200, 40, 2, 3))
    owned.push(mesh)
    shaderItems.push({ mesh, localMatrix: mat4Identity() })
  } else {
    const mesh = engine.createMesh(buildFluidSlabGeometry())
    owned.push(mesh)
    shaderItems.push({
      mesh,
      localMatrix: mat4ComposeTRS([0, -0.05, 0], [0.32, 0.42, -0.06], [1, 1, 1]),
    })
  }

  return {
    shaderItems,
    pbrItems,
    dispose: () => {
      for (const m of owned) m.dispose()
    },
  }
}

const FLOOR_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
uniform mat4 uModel;
uniform mat4 uViewProj;
out vec3 vPos;
void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vPos = wp.xyz;
  gl_Position = uViewProj * wp;
}
`

const FLOOR_FS = `#version 300 es
precision highp float;
in vec3 vPos;
out vec4 fragColor;
void main() {
  float r = length(vPos.xz);
  vec3 obs = vec3(0.032, 0.030, 0.034);
  vec3 wine = vec3(0.118, 0.012, 0.031);
  float glow = exp(-r * r * 0.14);
  vec3 col = mix(obs, wine, glow * 0.48);

  float shadow = smoothstep(0.85, 1.85, r);
  col *= mix(0.22, 1.0, shadow);

  float ring1 = smoothstep(0.012, 0.0, abs(r - 1.65)) * 0.16;
  float ring2 = smoothstep(0.012, 0.0, abs(r - 2.55)) * 0.09;
  float ring3 = smoothstep(0.014, 0.0, abs(r - 3.65)) * 0.05;
  float angle = atan(vPos.z, vPos.x);
  float ticks = smoothstep(0.985, 1.0, cos(angle * 36.0)) * smoothstep(0.08, 0.0, abs(r - 1.65)) * 0.22;
  col += vec3(0.97, 0.95, 0.91) * (ring1 + ring2 + ring3 + ticks) * 0.45;

  float fade = smoothstep(14.0, 2.5, r);
  col = mix(vec3(0.039, 0.039, 0.039), col, fade);
  fragColor = vec4(col, 1.0);
}
`

export interface StudioStageResult {
  readonly pbrItems: readonly StaticPbrItem[]
  readonly floorMesh: MeshHandle
  readonly floorModel: Mat4
  readonly floorProgram: CustomProgramHandle
  readonly dispose: () => void
}

/**
 * Builds the chamfered dark-anodized calibration pedestal, crimson & bone rings,
 * and obsidian cyclorama floor with contact shadow + radial degree calibration ticks.
 */
export function buildStudioStage(engine: Gl3dEngine): StudioStageResult {
  const profile: ReadonlyArray<readonly [number, number]> = [
    [0.001, -1.46],
    [1.18, -1.46],
    [1.22, -1.42],
    [1.22, -1.32],
    [1.06, -1.25],
    [1.02, -1.21],
    [0.84, -1.19],
    [0.76, -1.11],
    [0.54, -1.11],
    [0.46, -1.03],
    [0.001, -1.03],
  ]

  const pedMesh = engine.createMesh(buildLatheGeometry(profile, 96))
  const collarMesh = engine.createMesh(createTorus(1.045, 0.0085, 12, 96))
  const topRingMesh = engine.createMesh(createTorus(0.765, 0.005, 10, 96))
  const floorMesh = engine.createMesh(createPlane(36, 36, 1, 1, 'xz'))
  const floorProgram = engine.createCustomProgram(FLOOR_VS, FLOOR_FS)

  const pbrItems: StaticPbrItem[] = [
    {
      mesh: pedMesh,
      localMatrix: mat4Identity(),
      material: {
        color: [0.042, 0.038, 0.046],
        roughness: 0.30,
        metallic: 0.86,
        clearcoat: 0.38,
      },
    },
    {
      mesh: collarMesh,
      localMatrix: mat4ComposeTRS([0, -1.245, 0], [0, 0, 0], [1, 1, 1]),
      material: {
        color: [0.55, 0.02, 0.08],
        emissive: [0.88, 0.04, 0.12],
        emissiveIntensity: 0.92,
        roughness: 0.22,
      },
    },
    {
      mesh: topRingMesh,
      localMatrix: mat4ComposeTRS([0, -1.112, 0], [0, 0, 0], [1, 1, 1]),
      material: {
        color: [0.97, 0.95, 0.91],
        emissive: [0.97, 0.95, 0.91],
        emissiveIntensity: 0.36,
        opacity: 0.32,
        blend: 'alpha',
      },
    },
  ]

  const floorModel = mat4ComposeTRS([0, -1.465, 0], [0, 0, 0], [1, 1, 1])

  return {
    pbrItems,
    floorMesh,
    floorModel,
    floorProgram,
    dispose: () => {
      pedMesh.dispose()
      collarMesh.dispose()
      topRingMesh.dispose()
      floorMesh.dispose()
      floorProgram.dispose()
    },
  }
}
