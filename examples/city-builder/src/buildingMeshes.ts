// Pure raw-WebGL2 (@vein/gl3d) procedural PBR architectural builders for all 9 Vein city building nodes,
// obsidian micro-dot island deck texture, wireframe X-Ray hulls, and Blood Harbor GLSL 300 es water.

import {
  createBeveledBox,
  createBox,
  createCylinder,
  createLines,
  createSphere,
  createTorus,
  mat4ComposeTRS,
  mergeGeometries,
  transformGeometry,
  type CustomProgramHandle,
  type GeometryData,
  type Gl3dEngine,
  type MeshHandle,
  type TextureHandle,
  type Vec3,
} from '../../../js/gl3d/dist/index.js'
import { BUILDING_SPECS, ISLAND_HALF, type BuildingKind } from './citySim'

export function hexToLinear(hex: number | string): Vec3 {
  const n = typeof hex === 'string' ? parseInt(hex.replace('#', ''), 16) : hex
  const sr = ((n >> 16) & 0xff) / 255
  const sg = ((n >> 8) & 0xff) / 255
  const sb = (n & 0xff) / 255
  return [Math.pow(sr, 2.2), Math.pow(sg, 2.2), Math.pow(sb, 2.2)]
}

export interface BuildingArchetype {
  readonly kind: BuildingKind
  readonly bodyMesh: MeshHandle
  readonly accentMesh: MeshHandle | null
  readonly windowMesh: MeshHandle | null
  readonly beaconMesh: MeshHandle | null
  readonly wireMesh: MeshHandle
  readonly pylonTopY: number
  readonly boundsHalf: Vec3
  readonly bodyColor: Vec3
  readonly bodyMetallic: number
  readonly bodyRoughness: number
  readonly accentColor: Vec3
  readonly beaconOffset: Vec3
}

export interface CityMeshLibrary {
  readonly archetypes: Readonly<Record<BuildingKind, BuildingArchetype>>
  readonly nodeRingMesh: MeshHandle
  readonly ghostRingMesh: MeshHandle
  readonly pulseOrbMesh: MeshHandle
  readonly carMesh: MeshHandle
  readonly treeTrunkMesh: MeshHandle
  readonly treeCanopyMesh: MeshHandle
  readonly islandMesh: MeshHandle
  readonly seawallMesh: MeshHandle
  readonly gridLinesMesh: MeshHandle
  readonly islandTexture: TextureHandle
  readonly waterProgram: CustomProgramHandle
  dispose(): void
}

function placed(
  geo: GeometryData,
  pos: Vec3,
  rot: Vec3 = [0, 0, 0],
  scale: Vec3 = [1, 1, 1],
): GeometryData {
  return transformGeometry(geo, mat4ComposeTRS(pos, rot, scale))
}

function makeWireBoxLines(w: number, h: number, d: number, yCenter: number): GeometryData {
  const hx = w * 0.5
  const hy = h * 0.5
  const hz = d * 0.5
  const y0 = yCenter - hy
  const y1 = yCenter + hy
  const c000: Vec3 = [-hx, y0, -hz]
  const c100: Vec3 = [hx, y0, -hz]
  const c101: Vec3 = [hx, y0, hz]
  const c001: Vec3 = [-hx, y0, hz]
  const c010: Vec3 = [-hx, y1, -hz]
  const c110: Vec3 = [hx, y1, -hz]
  const c111: Vec3 = [hx, y1, hz]
  const c011: Vec3 = [-hx, y1, hz]
  return createLines([
    [c000, c100],
    [c100, c101],
    [c101, c001],
    [c001, c000],
    [c010, c110],
    [c110, c111],
    [c111, c011],
    [c011, c010],
    [c000, c010],
    [c100, c110],
    [c101, c111],
    [c001, c011],
  ])
}

function buildArchetype(engine: Gl3dEngine, kind: BuildingKind): BuildingArchetype {
  const bodyParts: GeometryData[] = []
  const accentParts: GeometryData[] = []
  const windowParts: GeometryData[] = []
  let beaconGeo: GeometryData | null = null
  let beaconOffset: Vec3 = [0, 2.0, 0]
  let pylonTopY = 2.0
  let bodyColor: Vec3 = hexToLinear(0x202432)
  let bodyMetallic = 0.42
  let bodyRoughness = 0.34
  let accentColor: Vec3 = hexToLinear(0x525c73)

  switch (kind) {
    case 'House': {
      bodyColor = hexToLinear(0x282d3d)
      bodyMetallic = 0.32
      bodyRoughness = 0.44
      accentColor = hexToLinear(0x3a1c28)
      bodyParts.push(placed(createBeveledBox(3.1, 0.24, 3.1, 0.06, 2), [0, 0.12, 0]))
      bodyParts.push(placed(createBeveledBox(2.25, 1.48, 2.05, 0.08, 2), [0, 0.96, 0]))
      // Sculpted pitched architectural roof
      accentParts.push(placed(createCylinder(0.06, 1.85, 1.08, 4), [0, 2.22, 0], [0, Math.PI / 4, 0], [1.05, 1, 0.96]))
      // Warm champagne window ribbons (go dark on blackout!)
      windowParts.push(placed(createBox(1.68, 0.4, 2.12), [0, 1.05, 0]))
      windowParts.push(placed(createBox(2.32, 0.4, 1.28), [0, 1.05, 0]))
      pylonTopY = 2.4
      break
    }
    case 'Apartment': {
      bodyColor = hexToLinear(0x202434)
      bodyMetallic = 0.48
      bodyRoughness = 0.3
      accentColor = hexToLinear(0x4a546b)
      bodyParts.push(placed(createBeveledBox(3.7, 0.28, 3.7, 0.07, 2), [0, 0.14, 0]))
      bodyParts.push(placed(createBeveledBox(2.82, 3.82, 2.62, 0.1, 2), [0, 2.18, 0]))
      bodyParts.push(placed(createBeveledBox(2.24, 0.92, 2.04, 0.08, 2), [0, 4.52, 0]))
      accentParts.push(placed(createBeveledBox(0.8, 0.44, 0.8, 0.05, 2), [0.5, 5.18, -0.3]))
      for (const wy of [1.1, 2.05, 3.0, 3.85]) {
        windowParts.push(placed(createBox(2.9, 0.32, 2.12), [0, wy, 0]))
        windowParts.push(placed(createBox(2.22, 0.32, 2.7), [0, wy, 0]))
      }
      pylonTopY = 4.95
      break
    }
    case 'Skyscraper': {
      bodyColor = hexToLinear(0x161a27)
      bodyMetallic = 0.68
      bodyRoughness = 0.2
      accentColor = hexToLinear(0x6c7890)
      bodyParts.push(placed(createBeveledBox(4.3, 0.36, 4.3, 0.08, 2), [0, 0.18, 0]))
      bodyParts.push(placed(createBeveledBox(3.32, 5.2, 3.32, 0.12, 2), [0, 2.95, 0]))
      bodyParts.push(placed(createBeveledBox(2.56, 3.6, 2.56, 0.1, 2), [0, 7.35, 0]))
      bodyParts.push(placed(createBeveledBox(1.84, 1.64, 1.84, 0.08, 2), [0, 9.95, 0]))
      accentParts.push(placed(createCylinder(0.06, 0.14, 2.4, 10), [0, 11.95, 0]))
      for (const wy of [1.4, 2.5, 3.6, 4.7, 6.2, 7.3, 8.4]) {
        const w = wy < 5.2 ? 3.4 : 2.64
        windowParts.push(placed(createBox(w, 0.34, w - 0.52), [0, wy, 0]))
        windowParts.push(placed(createBox(w - 0.52, 0.34, w), [0, wy, 0]))
      }
      // Crown accent band + spire beacon
      windowParts.push(placed(createBox(1.96, 0.26, 1.96), [0, 10.65, 0]))
      beaconGeo = createSphere(0.28, 14, 10)
      beaconOffset = [0, 13.15, 0]
      pylonTopY = 10.7
      break
    }
    case 'PowerPlant': {
      bodyColor = hexToLinear(0x272430)
      bodyMetallic = 0.52
      bodyRoughness = 0.38
      accentColor = hexToLinear(0x4c5364)
      bodyParts.push(placed(createBeveledBox(5.6, 0.34, 5.0, 0.08, 2), [0, 0.17, 0]))
      bodyParts.push(placed(createBeveledBox(2.65, 2.1, 3.85, 0.1, 2), [-1.1, 1.38, 0]))
      // Twin hyperbolic cooling towers
      accentParts.push(placed(createCylinder(0.72, 1.18, 3.9, 16), [1.4, 2.25, -1.05]))
      accentParts.push(placed(createCylinder(0.72, 1.18, 3.9, 16), [1.4, 2.25, 1.15]))
      accentParts.push(placed(createCylinder(0.09, 0.16, 4.4, 10), [0, 2.4, 0]))
      // Pulsing arterial reactor core + glowing bands
      windowParts.push(placed(createBox(2.74, 0.32, 3.24), [-1.1, 1.5, 0]))
      beaconGeo = createCylinder(0.72, 0.72, 2.55, 18)
      beaconOffset = [-1.1, 2.55, 0]
      pylonTopY = 4.5
      break
    }
    case 'Substation': {
      bodyColor = hexToLinear(0x262c3a)
      bodyMetallic = 0.62
      bodyRoughness = 0.34
      accentColor = hexToLinear(0x8c563a)
      bodyParts.push(placed(createBeveledBox(3.4, 0.26, 3.4, 0.06, 2), [0, 0.13, 0]))
      bodyParts.push(placed(createBeveledBox(1.62, 1.18, 1.12, 0.07, 2), [-0.45, 0.84, 0.3]))
      accentParts.push(placed(createCylinder(0.28, 0.28, 1.35, 12), [0.85, 0.9, -0.4]))
      accentParts.push(placed(createCylinder(0.08, 0.12, 3.0, 10), [-0.9, 1.75, -0.9]))
      accentParts.push(placed(createCylinder(0.08, 0.12, 3.0, 10), [0.9, 1.75, -0.9]))
      accentParts.push(placed(createBox(2.2, 0.14, 0.14), [0, 3.15, -0.9]))
      beaconGeo = createBox(1.92, 0.2, 0.2)
      beaconOffset = [0, 2.65, -0.9]
      pylonTopY = 3.2
      break
    }
    case 'WaterTower': {
      bodyColor = hexToLinear(0x1f3042)
      bodyMetallic = 0.6
      bodyRoughness = 0.24
      accentColor = hexToLinear(0x5d6a82)
      bodyParts.push(placed(createBeveledBox(3.4, 0.26, 3.4, 0.06, 2), [0, 0.13, 0]))
      for (const [sx, sz] of [
        [-0.75, -0.75],
        [0.75, -0.75],
        [-0.75, 0.75],
        [0.75, 0.75],
      ] as const) {
        accentParts.push(placed(createCylinder(0.1, 0.13, 3.3, 10), [sx, 1.85, sz]))
      }
      bodyParts.push(placed(createCylinder(1.42, 1.42, 1.9, 20), [0, 4.1, 0]))
      bodyParts.push(placed(createCylinder(0.16, 1.48, 0.72, 20), [0, 5.4, 0]))
      beaconGeo = createCylinder(1.48, 1.48, 0.34, 20)
      beaconOffset = [0, 4.1, 0]
      pylonTopY = 4.2
      break
    }
    case 'Factory': {
      bodyColor = hexToLinear(0x2a2730)
      bodyMetallic = 0.48
      bodyRoughness = 0.42
      accentColor = hexToLinear(0x525a6c)
      bodyParts.push(placed(createBeveledBox(4.8, 0.3, 4.2, 0.07, 2), [0, 0.15, 0]))
      bodyParts.push(placed(createBeveledBox(3.92, 2.0, 3.22, 0.09, 2), [0, 1.3, 0.1]))
      for (const rx of [-1.1, 0.0, 1.1]) {
        bodyParts.push(placed(createBox(0.95, 0.62, 3.0), [rx, 2.52, 0.1], [0, 0, 0.22]))
      }
      accentParts.push(placed(createCylinder(0.24, 0.36, 3.45, 12), [-1.45, 3.1, -1.2]))
      accentParts.push(placed(createCylinder(0.24, 0.36, 2.95, 12), [-0.55, 2.85, -1.2]))
      windowParts.push(placed(createBox(4.0, 0.42, 2.42), [0, 1.35, 0.1]))
      pylonTopY = 3.2
      break
    }
    case 'Park': {
      bodyColor = hexToLinear(0x182524)
      bodyMetallic = 0.16
      bodyRoughness = 0.72
      accentColor = hexToLinear(0x525d72)
      bodyParts.push(placed(createBeveledBox(3.95, 0.24, 3.95, 0.06, 2), [0, 0.12, 0]))
      accentParts.push(placed(createCylinder(0.88, 0.98, 0.32, 20), [0, 0.34, 0]))
      beaconGeo = createCylinder(0.7, 0.7, 0.14, 20)
      beaconOffset = [0, 0.5, 0]
      pylonTopY = 1.6
      break
    }
    case 'RoadHub': {
      bodyColor = hexToLinear(0x222633)
      bodyMetallic = 0.32
      bodyRoughness = 0.52
      bodyParts.push(placed(createCylinder(1.75, 1.88, 0.24, 24), [0, 0.12, 0]))
      beaconGeo = createCylinder(0.86, 0.86, 0.28, 24)
      beaconOffset = [0, 0.15, 0]
      pylonTopY = 0.8
      break
    }
  }

  const spec = BUILDING_SPECS[kind]
  const hullH = Math.max(1.2, pylonTopY)
  const wireMesh = engine.createMesh(makeWireBoxLines(spec.radius * 1.55, hullH, spec.radius * 1.55, hullH * 0.5 + 0.1))

  return {
    kind,
    bodyMesh: engine.createMesh(mergeGeometries(bodyParts)),
    accentMesh: accentParts.length > 0 ? engine.createMesh(mergeGeometries(accentParts)) : null,
    windowMesh: windowParts.length > 0 ? engine.createMesh(mergeGeometries(windowParts)) : null,
    beaconMesh: beaconGeo ? engine.createMesh(beaconGeo) : null,
    wireMesh,
    pylonTopY,
    boundsHalf: [spec.radius * 0.85, hullH * 0.55, spec.radius * 0.85],
    bodyColor,
    bodyMetallic,
    bodyRoughness,
    accentColor,
    beaconOffset,
  }
}

function createIslandMicroDotTexture(engine: Gl3dEngine): TextureHandle {
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 1024
  const ctx = c.getContext('2d')
  if (ctx) {
    ctx.fillStyle = '#11141e'
    ctx.fillRect(0, 0, 1024, 1024)
    // Crisp obsidian architectural micro-grid tiles (26x26 subdivisions matching ISLAND_HALF*2)
    ctx.strokeStyle = 'rgba(216, 48, 74, 0.14)'
    ctx.lineWidth = 1
    const step = 1024 / 26
    for (let i = 0; i <= 26; i += 1) {
      const p = i * step
      ctx.beginPath()
      ctx.moveTo(p, 0)
      ctx.lineTo(p, 1024)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(0, p)
      ctx.lineTo(1024, p)
      ctx.stroke()
    }
    // Precision studio micro-dots at every architectural cell center
    ctx.fillStyle = 'rgba(206, 224, 248, 0.36)'
    for (let r = 0; r < 26; r += 1) {
      for (let col = 0; col < 26; col += 1) {
        ctx.beginPath()
        ctx.arc((col + 0.5) * step, (r + 0.5) * step, 1.45, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }
  return engine.createTextureFromCanvas(c, { wrap: 'clamp', flipY: false })
}

function createGridLineGeo(): GeometryData {
  const segs: [Vec3, Vec3][] = []
  const half = ISLAND_HALF
  const step = (half * 2) / 26
  for (let i = 0; i <= 26; i += 1) {
    const p = -half + i * step
    segs.push([
      [-half, 0.03, p],
      [half, 0.03, p],
    ])
    segs.push([
      [p, 0.03, -half],
      [p, 0.03, half],
    ])
  }
  return createLines(segs)
}

const HARBOR_WATER_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
uniform mat4 uViewProj;
uniform mat4 uModel;
out vec3 vWorldPos;
void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = uViewProj * wp;
}
`

const HARBOR_WATER_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
uniform float uTime;
uniform float uBlood;
out vec4 fragColor;

float wave(vec2 p, float t) {
  float w1 = sin(p.x * 0.34 + t * 0.85) * cos(p.y * 0.31 - t * 0.65);
  float w2 = sin((p.x * 0.72 - p.y * 0.68) * 0.42 - t * 1.1) * 0.55;
  float r = length(p);
  float w3 = sin(r * 0.45 - t * 1.25) * 0.28;
  return (w1 + w2 + w3) * 0.5 + 0.5;
}

void main() {
  vec2 p = vWorldPos.xz;
  float h = wave(p, uTime);
  float h2 = wave(p + vec2(0.35, 0.28), uTime);
  float slope = clamp(abs(h - h2) * 3.4, 0.0, 1.0);

  // Linear-space calibrated deep oxblood-obsidian Blood Harbor vs Midnight Ocean
  vec3 deepBlood = vec3(0.005, 0.001, 0.002);
  vec3 midBlood = vec3(0.036, 0.003, 0.008);
  vec3 crestBlood = vec3(0.21, 0.014, 0.03);
  vec3 boneSpec = vec3(0.88, 0.72, 0.74);

  vec3 deepOcean = vec3(0.003, 0.008, 0.022);
  vec3 midOcean = vec3(0.012, 0.034, 0.082);
  vec3 crestOcean = vec3(0.045, 0.16, 0.32);

  vec3 deep = mix(deepOcean, deepBlood, uBlood);
  vec3 mid = mix(midOcean, midBlood, uBlood);
  vec3 crest = mix(crestOcean, crestBlood, uBlood);

  vec3 col = mix(deep, mid, smoothstep(0.2, 0.84, h));
  col = mix(col, crest, smoothstep(0.6, 0.96, h) * 0.5);
  col += boneSpec * pow(slope, 3.8) * mix(0.12, 0.22, uBlood);

  // Refined seawall shoreline meniscus glow
  float shore = max(abs(p.x), abs(p.y)) - 26.2;
  float rim = exp(-max(shore, 0.0) * 0.52);
  col += crest * rim * 0.85;

  // Deep darkroom distance falloff
  float distFade = smoothstep(115.0, 32.0, length(p));
  col *= mix(0.18, 1.0, distFade);

  fragColor = vec4(col, 1.0);
}
`

export function createCityMeshLibrary(engine: Gl3dEngine): CityMeshLibrary {
  const kinds: readonly BuildingKind[] = [
    'House',
    'Apartment',
    'Skyscraper',
    'PowerPlant',
    'Substation',
    'WaterTower',
    'Factory',
    'Park',
    'RoadHub',
  ]
  const archMap = {} as Record<BuildingKind, BuildingArchetype>
  for (const k of kinds) {
    archMap[k] = buildArchetype(engine, k)
  }

  const nodeRingMesh = engine.createMesh(createTorus(1.0, 0.055, 8, 32))
  const ghostRingMesh = engine.createMesh(createTorus(1.0, 0.09, 10, 36))
  const pulseOrbMesh = engine.createMesh(createSphere(0.24, 10, 8))
  const carMesh = engine.createMesh(createBeveledBox(0.42, 0.24, 0.82, 0.05, 2))
  const treeTrunkMesh = engine.createMesh(createCylinder(0.11, 0.14, 1.0, 7))
  const treeCanopyMesh = engine.createMesh(createSphere(0.62, 10, 8))
  const islandMesh = engine.createMesh(createBox(ISLAND_HALF * 2, 1.4, ISLAND_HALF * 2))
  const seawallMesh = engine.createMesh(createBox(ISLAND_HALF * 2 + 0.56, 0.26, ISLAND_HALF * 2 + 0.56))
  const gridLinesMesh = engine.createMesh(createGridLineGeo())
  const islandTexture = createIslandMicroDotTexture(engine)
  const waterProgram = engine.createCustomProgram(HARBOR_WATER_VS, HARBOR_WATER_FS)

  return {
    archetypes: archMap,
    nodeRingMesh,
    ghostRingMesh,
    pulseOrbMesh,
    carMesh,
    treeTrunkMesh,
    treeCanopyMesh,
    islandMesh,
    seawallMesh,
    gridLinesMesh,
    islandTexture,
    waterProgram,
    dispose() {
      for (const k of kinds) {
        const a = archMap[k]
        a.bodyMesh.dispose()
        a.accentMesh?.dispose()
        a.windowMesh?.dispose()
        a.beaconMesh?.dispose()
        a.wireMesh.dispose()
      }
      nodeRingMesh.dispose()
      ghostRingMesh.dispose()
      pulseOrbMesh.dispose()
      carMesh.dispose()
      treeTrunkMesh.dispose()
      treeCanopyMesh.dispose()
      islandMesh.dispose()
      seawallMesh.dispose()
      gridLinesMesh.dispose()
      engine.disposeTexture(islandTexture)
      waterProgram.dispose()
    },
  }
}

export const PARK_TREE_OFFSETS: readonly (readonly [number, number, number])[] = [
  [-1.15, -1.05, 1.35],
  [1.15, -1.1, 1.15],
  [-1.05, 1.15, 1.25],
  [1.15, 1.05, 1.45],
]
