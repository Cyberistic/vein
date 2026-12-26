export type ViewportMode = 'spheres' | 'checker'
export type SocketType = 'vector' | 'float' | 'color' | 'bsdf'

export type ShaderNodeKind =
  | 'texcoord'
  | 'mapping'
  | 'stripe'
  | 'circle'
  | 'checker'
  | 'noise'
  | 'bump'
  | 'mix'
  | 'colorizer'
  | 'bsdf'
  | 'output'

export interface ShaderParams {
  readonly mapScale: number
  readonly mapRotation: number
  readonly stripeWidth: number
  readonly circleRadius: number
  readonly checkerScale: number
  readonly noiseScale: number
  readonly bumpStrength: number
  readonly mixFactor: number
  readonly roughness: number
  readonly metallic: number
  readonly clearcoat: number
  readonly ior: number
}

export const DEFAULT_PARAMS_SPHERES: ShaderParams = {
  mapScale: 1.0,
  mapRotation: 0.0,
  stripeWidth: 0.44,
  circleRadius: 0.24,
  checkerScale: 6.0,
  noiseScale: 4.5,
  bumpStrength: 0.22,
  mixFactor: 0.82,
  roughness: 0.14,
  metallic: 0.08,
  clearcoat: 0.92,
  ior: 1.52,
}

export const DEFAULT_PARAMS_CHECKER: ShaderParams = {
  mapScale: 1.2,
  mapRotation: 0.25,
  stripeWidth: 0.44,
  circleRadius: 0.24,
  checkerScale: 8.0,
  noiseScale: 5.2,
  bumpStrength: 0.68,
  mixFactor: 0.48,
  roughness: 0.26,
  metallic: 0.18,
  clearcoat: 0.78,
  ior: 1.54,
}

export interface SliderSpec {
  readonly key: keyof ShaderParams
  readonly label: string
  readonly min: number
  readonly max: number
  readonly step: number
}

export interface PortSpec {
  readonly id: string
  readonly label: string
  readonly type: SocketType
}

export interface ShaderNodeDef {
  readonly id: string
  readonly kind: ShaderNodeKind
  readonly title: string
  readonly subtitle: string
  readonly x: number
  readonly y: number
  readonly inputs: readonly PortSpec[]
  readonly outputs: readonly PortSpec[]
  readonly sliders: readonly SliderSpec[]
}

export interface ShaderEdgeDef {
  readonly id: string
  readonly fromNode: string
  readonly fromPort: string
  readonly toNode: string
  readonly toPort: string
  readonly type: SocketType
}

export const SOCKET_COLORS: Readonly<Record<SocketType, string>> = {
  vector: '#C084FC',
  float: '#CBD5E1',
  color: '#FB7185',
  bsdf: '#F43F5E',
}

export const NODE_WIDTH = 160

export function getGraphForMode(mode: ViewportMode): {
  readonly nodes: readonly ShaderNodeDef[]
  readonly edges: readonly ShaderEdgeDef[]
} {
  if (mode === 'checker') {
    return {
      nodes: [
        {
          id: 'texcoord',
          kind: 'texcoord',
          title: 'Texture Coord',
          subtitle: 'UV',
          x: 24,
          y: 162,
          inputs: [],
          outputs: [{ id: 'uv', label: 'UV', type: 'vector' }],
          sliders: [],
        },
        {
          id: 'mapping',
          kind: 'mapping',
          title: 'Mapping',
          subtitle: 'Affine',
          x: 24,
          y: 382,
          inputs: [{ id: 'vec', label: 'Vector', type: 'vector' }],
          outputs: [{ id: 'vec', label: 'Vector', type: 'vector' }],
          sliders: [
            { key: 'mapScale', label: 'Scale', min: 0.5, max: 3.0, step: 0.05 },
            { key: 'mapRotation', label: 'Rot', min: -1.5, max: 1.5, step: 0.05 },
          ],
        },
        {
          id: 'checker',
          kind: 'checker',
          title: 'Checker',
          subtitle: 'Tile Grid',
          x: 214,
          y: 162,
          inputs: [{ id: 'vec', label: 'Vector', type: 'vector' }],
          outputs: [{ id: 'fac', label: 'Fac', type: 'float' }],
          sliders: [{ key: 'checkerScale', label: 'Scale', min: 2.0, max: 16.0, step: 0.5 }],
        },
        {
          id: 'noise',
          kind: 'noise',
          title: 'Capillary fBM',
          subtitle: '4-Octave',
          x: 214,
          y: 416,
          inputs: [{ id: 'vec', label: 'Vector', type: 'vector' }],
          outputs: [{ id: 'fac', label: 'Height', type: 'float' }],
          sliders: [{ key: 'noiseScale', label: 'Scale', min: 1.5, max: 12.0, step: 0.25 }],
        },
        {
          id: 'colorizer',
          kind: 'colorizer',
          title: 'Oxblood Ramp',
          subtitle: 'Bone/Ruby',
          x: 408,
          y: 108,
          inputs: [{ id: 'fac', label: 'Fac', type: 'float' }],
          outputs: [{ id: 'col', label: 'Color', type: 'color' }],
          sliders: [],
        },
        {
          id: 'mix',
          kind: 'mix',
          title: 'Hemoglobin Mix',
          subtitle: 'Arterial',
          x: 408,
          y: 318,
          inputs: [
            { id: 'a', label: 'A', type: 'color' },
            { id: 'b', label: 'B', type: 'float' },
          ],
          outputs: [{ id: 'out', label: 'Color', type: 'color' }],
          sliders: [{ key: 'mixFactor', label: 'Blood', min: 0.0, max: 1.0, step: 0.02 }],
        },
        {
          id: 'bump',
          kind: 'bump',
          title: 'Vein Bump',
          subtitle: 'Normal',
          x: 408,
          y: 536,
          inputs: [{ id: 'height', label: 'Height', type: 'float' }],
          outputs: [{ id: 'normal', label: 'Normal', type: 'vector' }],
          sliders: [{ key: 'bumpStrength', label: 'Depth', min: 0.0, max: 1.4, step: 0.02 }],
        },
        {
          id: 'bsdf',
          kind: 'bsdf',
          title: 'Blood SSS BSDF',
          subtitle: 'Wet Coat',
          x: 604,
          y: 132,
          inputs: [
            { id: 'base', label: 'Base Color', type: 'color' },
            { id: 'normal', label: 'Normal', type: 'vector' },
          ],
          outputs: [{ id: 'bsdf', label: 'BSDF', type: 'bsdf' }],
          sliders: [
            { key: 'roughness', label: 'Rough', min: 0.04, max: 0.85, step: 0.02 },
            { key: 'metallic', label: 'Iron', min: 0.0, max: 1.0, step: 0.02 },
            { key: 'clearcoat', label: 'Plasma', min: 0.0, max: 1.0, step: 0.02 },
            { key: 'ior', label: 'IOR', min: 1.1, max: 2.2, step: 0.02 },
          ],
        },
        {
          id: 'output',
          kind: 'output',
          title: 'Arterial Output',
          subtitle: 'Blood',
          x: 604,
          y: 472,
          inputs: [{ id: 'surface', label: 'Surface', type: 'bsdf' }],
          outputs: [],
          sliders: [],
        },
      ],
      edges: [
        { id: 'e-tc-map', fromNode: 'texcoord', fromPort: 'uv', toNode: 'mapping', toPort: 'vec', type: 'vector' },
        { id: 'e-map-chk', fromNode: 'mapping', fromPort: 'vec', toNode: 'checker', toPort: 'vec', type: 'vector' },
        { id: 'e-map-noi', fromNode: 'mapping', fromPort: 'vec', toNode: 'noise', toPort: 'vec', type: 'vector' },
        { id: 'e-chk-col', fromNode: 'checker', fromPort: 'fac', toNode: 'colorizer', toPort: 'fac', type: 'float' },
        { id: 'e-col-mix', fromNode: 'colorizer', fromPort: 'col', toNode: 'mix', toPort: 'a', type: 'color' },
        { id: 'e-noi-mix', fromNode: 'noise', fromPort: 'fac', toNode: 'mix', toPort: 'b', type: 'float' },
        { id: 'e-noi-bmp', fromNode: 'noise', fromPort: 'fac', toNode: 'bump', toPort: 'height', type: 'float' },
        { id: 'e-mix-bsdf', fromNode: 'mix', fromPort: 'out', toNode: 'bsdf', toPort: 'base', type: 'color' },
        { id: 'e-bmp-bsdf', fromNode: 'bump', fromPort: 'normal', toNode: 'bsdf', toPort: 'normal', type: 'vector' },
        { id: 'e-bsdf-out', fromNode: 'bsdf', fromPort: 'bsdf', toNode: 'output', toPort: 'surface', type: 'bsdf' },
      ],
    }
  }

  return {
    nodes: [
      {
        id: 'texcoord',
        kind: 'texcoord',
        title: 'Texture Coord',
        subtitle: 'UV',
        x: 24,
        y: 162,
        inputs: [],
        outputs: [{ id: 'uv', label: 'UV', type: 'vector' }],
        sliders: [],
      },
      {
        id: 'mapping',
        kind: 'mapping',
        title: 'Mapping',
        subtitle: 'Affine',
        x: 24,
        y: 382,
        inputs: [{ id: 'vec', label: 'Vector', type: 'vector' }],
        outputs: [{ id: 'vec', label: 'Vector', type: 'vector' }],
        sliders: [
          { key: 'mapScale', label: 'Scale', min: 0.6, max: 2.2, step: 0.05 },
          { key: 'mapRotation', label: 'Rot', min: -1.5, max: 1.5, step: 0.05 },
        ],
      },
      {
        id: 'stripe',
        kind: 'stripe',
        title: 'Stripe Mask',
        subtitle: 'Band',
        x: 214,
        y: 102,
        inputs: [{ id: 'vec', label: 'Vector', type: 'vector' }],
        outputs: [{ id: 'mask', label: 'Mask', type: 'float' }],
        sliders: [{ key: 'stripeWidth', label: 'Width', min: 0.14, max: 0.82, step: 0.02 }],
      },
      {
        id: 'circle',
        kind: 'circle',
        title: 'Circle Mask',
        subtitle: 'Patch',
        x: 214,
        y: 318,
        inputs: [{ id: 'vec', label: 'Vector', type: 'vector' }],
        outputs: [{ id: 'mask', label: 'Mask', type: 'float' }],
        sliders: [{ key: 'circleRadius', label: 'Radius', min: 0.08, max: 0.42, step: 0.01 }],
      },
      {
        id: 'noise',
        kind: 'noise',
        title: 'Noise fBM',
        subtitle: 'Grain',
        x: 214,
        y: 534,
        inputs: [{ id: 'vec', label: 'Vector', type: 'vector' }],
        outputs: [{ id: 'fac', label: 'Height', type: 'float' }],
        sliders: [{ key: 'noiseScale', label: 'Scale', min: 1.5, max: 12.0, step: 0.25 }],
      },
      {
        id: 'colorizer',
        kind: 'colorizer',
        title: 'Colorizer',
        subtitle: 'Lacquer',
        x: 408,
        y: 102,
        inputs: [{ id: 'mask', label: 'Stripe', type: 'float' }],
        outputs: [{ id: 'col', label: 'Color', type: 'color' }],
        sliders: [],
      },
      {
        id: 'mix',
        kind: 'mix',
        title: 'Mix',
        subtitle: 'Composite',
        x: 408,
        y: 318,
        inputs: [
          { id: 'a', label: 'Lacquer', type: 'color' },
          { id: 'b', label: 'Patch', type: 'float' },
        ],
        outputs: [{ id: 'out', label: 'Color', type: 'color' }],
        sliders: [{ key: 'mixFactor', label: 'Factor', min: 0.0, max: 1.0, step: 0.02 }],
      },
      {
        id: 'bump',
        kind: 'bump',
        title: 'Bump',
        subtitle: 'Normal',
        x: 408,
        y: 534,
        inputs: [{ id: 'height', label: 'Height', type: 'float' }],
        outputs: [{ id: 'normal', label: 'Normal', type: 'vector' }],
        sliders: [{ key: 'bumpStrength', label: 'Strength', min: 0.0, max: 1.2, step: 0.02 }],
      },
      {
        id: 'bsdf',
        kind: 'bsdf',
        title: 'Principled BSDF',
        subtitle: 'GGX',
        x: 604,
        y: 126,
        inputs: [
          { id: 'base', label: 'Base Color', type: 'color' },
          { id: 'normal', label: 'Normal', type: 'vector' },
        ],
        outputs: [{ id: 'bsdf', label: 'BSDF', type: 'bsdf' }],
        sliders: [
          { key: 'roughness', label: 'Rough', min: 0.04, max: 0.85, step: 0.02 },
          { key: 'metallic', label: 'Metal', min: 0.0, max: 1.0, step: 0.02 },
          { key: 'clearcoat', label: 'Coat', min: 0.0, max: 1.0, step: 0.02 },
          { key: 'ior', label: 'IOR', min: 1.1, max: 2.2, step: 0.02 },
        ],
      },
      {
        id: 'output',
        kind: 'output',
        title: 'Material Output',
        subtitle: 'Out',
        x: 604,
        y: 472,
        inputs: [{ id: 'surface', label: 'Surface', type: 'bsdf' }],
        outputs: [],
        sliders: [],
      },
    ],
    edges: [
      { id: 'e-tc-map', fromNode: 'texcoord', fromPort: 'uv', toNode: 'mapping', toPort: 'vec', type: 'vector' },
      { id: 'e-map-str', fromNode: 'mapping', fromPort: 'vec', toNode: 'stripe', toPort: 'vec', type: 'vector' },
      { id: 'e-map-cir', fromNode: 'mapping', fromPort: 'vec', toNode: 'circle', toPort: 'vec', type: 'vector' },
      { id: 'e-map-noi', fromNode: 'mapping', fromPort: 'vec', toNode: 'noise', toPort: 'vec', type: 'vector' },
      { id: 'e-str-col', fromNode: 'stripe', fromPort: 'mask', toNode: 'colorizer', toPort: 'mask', type: 'float' },
      { id: 'e-col-mix', fromNode: 'colorizer', fromPort: 'col', toNode: 'mix', toPort: 'a', type: 'color' },
      { id: 'e-cir-mix', fromNode: 'circle', fromPort: 'mask', toNode: 'mix', toPort: 'b', type: 'float' },
      { id: 'e-noi-bmp', fromNode: 'noise', fromPort: 'fac', toNode: 'bump', toPort: 'height', type: 'float' },
      { id: 'e-mix-bsdf', fromNode: 'mix', fromPort: 'out', toNode: 'bsdf', toPort: 'base', type: 'color' },
      { id: 'e-bmp-bsdf', fromNode: 'bump', fromPort: 'normal', toNode: 'bsdf', toPort: 'normal', type: 'vector' },
      { id: 'e-bsdf-out', fromNode: 'bsdf', fromPort: 'bsdf', toNode: 'output', toPort: 'surface', type: 'bsdf' },
    ],
  }
}

// =========================================================================
// Procedural CPU Evaluators (1:1 parity with WebGL2 GLSL studio shader!)
// =========================================================================

export function fract(x: number): number {
  return x - Math.floor(x)
}

export function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x
}

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0))
  return t * t * (3 - 2 * t)
}

function hash21(px: number, py: number): number {
  const h = Math.sin(px * 127.1 + py * 311.7) * 43758.5453123
  return fract(h)
}

export function valueNoise2D(x: number, y: number): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = x - ix
  const fy = y - iy
  const ux = fx * fx * (3 - 2 * fx)
  const uy = fy * fy * (3 - 2 * fy)
  const a = hash21(ix, iy)
  const b = hash21(ix + 1, iy)
  const c = hash21(ix, iy + 1)
  const d = hash21(ix + 1, iy + 1)
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy
}

export function fbm2D(x: number, y: number): number {
  let val = 0
  let amp = 0.52
  let fx = x
  let fy = y
  for (let i = 0; i < 4; i++) {
    val += amp * valueNoise2D(fx, fy)
    const nx = fx * 1.98 - fy * 0.42
    const ny = fx * 0.42 + fy * 1.98
    fx = nx
    fy = ny
    amp *= 0.5
  }
  return clamp01(val)
}

export function mapUv(u: number, v: number, p: ShaderParams): readonly [number, number] {
  const cu = u - 0.5
  const cv = v - 0.5
  const c = Math.cos(p.mapRotation)
  const s = Math.sin(p.mapRotation)
  const ru = (cu * c - cv * s) * p.mapScale + 0.5
  const rv = (cu * s + cv * c) * p.mapScale + 0.5
  return [ru, rv]
}

export function evalStripeMask(v: number, width: number): number {
  const dist = Math.abs(v - 0.5)
  const halfW = width * 0.5
  return 1 - smoothstep(halfW - 0.015, halfW + 0.015, dist)
}

export function evalCircleMask(u: number, v: number, radius: number): number {
  const d1 = Math.hypot((u - 0.25) * 2.0, v - 0.5)
  const d2 = Math.hypot((u - 0.75) * 2.0, v - 0.5)
  const d = Math.min(d1, d2)
  return 1 - smoothstep(radius - 0.015, radius + 0.015, d)
}

export function evalChecker(u: number, v: number, scale: number): number {
  const ix = Math.floor(u * scale)
  const iy = Math.floor(v * scale)
  return ((ix + iy) & 1) === 0 ? 1 : 0
}
