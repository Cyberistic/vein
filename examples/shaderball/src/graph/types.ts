export type PortType = 'float' | 'vec2' | 'vec3' | 'color'

export type NodeCategory = 'Inputs' | 'Procedural' | 'Math & Color' | 'Blood & Optics' | 'Output'

export type NodeKind =
  | 'UV'
  | 'WorldPos'
  | 'Normal'
  | 'Time'
  | 'Fresnel'
  | 'SimplexNoise3D'
  | 'Voronoi'
  | 'FBM'
  | 'WaveBands'
  | 'Checker'
  | 'Mix'
  | 'Multiply'
  | 'Add'
  | 'Sin'
  | 'Smoothstep'
  | 'Power'
  | 'ColorRamp'
  | 'ConstantFloat'
  | 'ConstantColor'
  | 'BeerLambertBlood'
  | 'WetClearcoat'
  | 'Iridescence'
  | 'MaterialOutput'

export type PreviewShape = 'shaderball' | 'sphere' | 'torusKnot' | 'fluidSlab'

export type PresetId =
  | 'arterial-blood-glass'
  | 'molten-obsidian'
  | 'liquid-chrome'
  | 'bio-plasma-core'
  | 'crimson-enamel'

export interface PortDef {
  readonly id: string
  readonly label: string
  readonly type: PortType
}

export interface SliderParamDef {
  readonly kind: 'slider'
  readonly id: string
  readonly label: string
  readonly min: number
  readonly max: number
  readonly step: number
  readonly defaultValue: number
}

export interface ColorParamDef {
  readonly kind: 'color'
  readonly id: string
  readonly label: string
  readonly defaultValue: string
}

export type NodeParamDef = SliderParamDef | ColorParamDef

export interface NodeDef {
  readonly kind: NodeKind
  readonly label: string
  readonly category: NodeCategory
  readonly accent: string
  readonly inputs: readonly PortDef[]
  readonly outputs: readonly PortDef[]
  readonly params: readonly NodeParamDef[]
  readonly hasPreview?: boolean
}

export type ParamValue = number | string

export interface ShaderNode {
  readonly id: string
  readonly kind: NodeKind
  readonly x: number
  readonly y: number
  readonly params: Readonly<Record<string, ParamValue>>
}

export interface ShaderWire {
  readonly id: string
  readonly fromNode: string
  readonly fromPort: string
  readonly toNode: string
  readonly toPort: string
}

export interface ShaderGraph {
  readonly nodes: readonly ShaderNode[]
  readonly wires: readonly ShaderWire[]
}

export const PORT_COLORS: Readonly<Record<PortType, string>> = {
  float: '#f7f2e8',
  vec2: '#56cfe1',
  vec3: '#a882ff',
  color: '#f75c40',
}

export const NODE_CATEGORIES: readonly NodeCategory[] = [
  'Inputs',
  'Procedural',
  'Math & Color',
  'Blood & Optics',
]

export const NODE_CATALOG: Readonly<Record<NodeKind, NodeDef>> = {
  UV: {
    kind: 'UV',
    label: 'UV Coords',
    category: 'Inputs',
    accent: '#56cfe1',
    inputs: [],
    outputs: [{ id: 'uv', label: 'UV', type: 'vec2' }],
    params: [],
  },
  WorldPos: {
    kind: 'WorldPos',
    label: 'World Pos',
    category: 'Inputs',
    accent: '#a882ff',
    inputs: [],
    outputs: [{ id: 'pos', label: 'Pos', type: 'vec3' }],
    params: [{ kind: 'slider', id: 'scale', label: 'Scale', min: 0.2, max: 6, step: 0.1, defaultValue: 1.0 }],
  },
  Normal: {
    kind: 'Normal',
    label: 'Normal',
    category: 'Inputs',
    accent: '#a882ff',
    inputs: [],
    outputs: [{ id: 'normal', label: 'N', type: 'vec3' }],
    params: [],
  },
  Time: {
    kind: 'Time',
    label: 'Time',
    category: 'Inputs',
    accent: '#f7f2e8',
    inputs: [],
    outputs: [{ id: 't', label: 'Sec', type: 'float' }],
    params: [{ kind: 'slider', id: 'speed', label: 'Speed', min: 0, max: 4, step: 0.05, defaultValue: 1.0 }],
  },
  Fresnel: {
    kind: 'Fresnel',
    label: 'Fresnel',
    category: 'Inputs',
    accent: '#f7f2e8',
    inputs: [{ id: 'power', label: 'Power', type: 'float' }],
    outputs: [{ id: 'factor', label: 'Rim', type: 'float' }],
    params: [
      { kind: 'slider', id: 'power', label: 'Power', min: 0.5, max: 8, step: 0.1, defaultValue: 3.0 },
      { kind: 'slider', id: 'bias', label: 'Bias', min: 0, max: 0.5, step: 0.01, defaultValue: 0.04 },
    ],
  },

  SimplexNoise3D: {
    kind: 'SimplexNoise3D',
    label: 'Simplex 3D',
    category: 'Procedural',
    accent: '#dc1f3a',
    hasPreview: true,
    inputs: [
      { id: 'pos', label: 'Pos', type: 'vec3' },
      { id: 'time', label: 'Time', type: 'float' },
    ],
    outputs: [{ id: 'value', label: 'Val', type: 'float' }],
    params: [
      { kind: 'slider', id: 'scale', label: 'Scale', min: 0.3, max: 28, step: 0.1, defaultValue: 3.6 },
      { kind: 'slider', id: 'speed', label: 'Drift', min: 0, max: 3, step: 0.05, defaultValue: 0.35 },
    ],
  },
  Voronoi: {
    kind: 'Voronoi',
    label: 'Voronoi 3D',
    category: 'Procedural',
    accent: '#f75c40',
    hasPreview: true,
    inputs: [
      { id: 'pos', label: 'Pos', type: 'vec3' },
      { id: 'time', label: 'Time', type: 'float' },
    ],
    outputs: [
      { id: 'dist', label: 'Cell', type: 'float' },
      { id: 'edge', label: 'Edge', type: 'float' },
    ],
    params: [
      { kind: 'slider', id: 'scale', label: 'Scale', min: 0.5, max: 18, step: 0.1, defaultValue: 4.0 },
      { kind: 'slider', id: 'jitter', label: 'Jitter', min: 0, max: 1, step: 0.05, defaultValue: 0.92 },
      { kind: 'slider', id: 'speed', label: 'Flow', min: 0, max: 2, step: 0.05, defaultValue: 0.2 },
    ],
  },
  FBM: {
    kind: 'FBM',
    label: 'FBM Fractal',
    category: 'Procedural',
    accent: '#dc1f3a',
    hasPreview: true,
    inputs: [
      { id: 'pos', label: 'Pos', type: 'vec3' },
      { id: 'time', label: 'Time', type: 'float' },
    ],
    outputs: [{ id: 'value', label: 'Val', type: 'float' }],
    params: [
      { kind: 'slider', id: 'scale', label: 'Scale', min: 0.3, max: 18, step: 0.1, defaultValue: 2.8 },
      { kind: 'slider', id: 'octaves', label: 'Octaves', min: 1, max: 6, step: 1, defaultValue: 4 },
      { kind: 'slider', id: 'gain', label: 'Gain', min: 0.2, max: 0.85, step: 0.02, defaultValue: 0.52 },
      { kind: 'slider', id: 'speed', label: 'Pulse', min: 0, max: 2, step: 0.05, defaultValue: 0.25 },
    ],
  },
  WaveBands: {
    kind: 'WaveBands',
    label: 'Wave Bands',
    category: 'Procedural',
    accent: '#56cfe1',
    hasPreview: true,
    inputs: [
      { id: 'pos', label: 'Pos', type: 'vec3' },
      { id: 'time', label: 'Time', type: 'float' },
    ],
    outputs: [{ id: 'value', label: 'Wave', type: 'float' }],
    params: [
      { kind: 'slider', id: 'freq', label: 'Freq', min: 0.5, max: 26, step: 0.2, defaultValue: 7.0 },
      { kind: 'slider', id: 'warp', label: 'Warp', min: 0, max: 3.5, step: 0.05, defaultValue: 0.9 },
      { kind: 'slider', id: 'speed', label: 'Speed', min: 0, max: 4, step: 0.05, defaultValue: 0.9 },
    ],
  },
  Checker: {
    kind: 'Checker',
    label: 'Checker 3D',
    category: 'Procedural',
    accent: '#f7f2e8',
    hasPreview: true,
    inputs: [{ id: 'pos', label: 'Pos', type: 'vec3' }],
    outputs: [{ id: 'value', label: 'Mask', type: 'float' }],
    params: [
      { kind: 'slider', id: 'scale', label: 'Scale', min: 1, max: 24, step: 0.5, defaultValue: 6.0 },
      { kind: 'slider', id: 'sharpness', label: 'Sharp', min: 0.05, max: 1, step: 0.05, defaultValue: 0.92 },
    ],
  },

  Mix: {
    kind: 'Mix',
    label: 'Mix / Lerp',
    category: 'Math & Color',
    accent: '#f75c40',
    inputs: [
      { id: 'a', label: 'A', type: 'color' },
      { id: 'b', label: 'B', type: 'color' },
      { id: 't', label: 'Factor', type: 'float' },
    ],
    outputs: [{ id: 'result', label: 'Out', type: 'color' }],
    params: [{ kind: 'slider', id: 'factor', label: 'Factor', min: 0, max: 1, step: 0.01, defaultValue: 0.5 }],
  },
  Multiply: {
    kind: 'Multiply',
    label: 'Multiply',
    category: 'Math & Color',
    accent: '#f7f2e8',
    inputs: [
      { id: 'a', label: 'A', type: 'float' },
      { id: 'b', label: 'B', type: 'float' },
    ],
    outputs: [{ id: 'result', label: 'A*B', type: 'float' }],
    params: [{ kind: 'slider', id: 'b', label: 'Factor', min: -3, max: 4, step: 0.02, defaultValue: 1.0 }],
  },
  Add: {
    kind: 'Add',
    label: 'Add',
    category: 'Math & Color',
    accent: '#f7f2e8',
    inputs: [
      { id: 'a', label: 'A', type: 'float' },
      { id: 'b', label: 'B', type: 'float' },
    ],
    outputs: [{ id: 'result', label: 'A+B', type: 'float' }],
    params: [{ kind: 'slider', id: 'b', label: 'Bias', min: -2, max: 2, step: 0.02, defaultValue: 0.0 }],
  },
  Sin: {
    kind: 'Sin',
    label: 'Sin Wave',
    category: 'Math & Color',
    accent: '#56cfe1',
    inputs: [{ id: 'x', label: 'X', type: 'float' }],
    outputs: [{ id: 'value', label: 'Sin', type: 'float' }],
    params: [
      { kind: 'slider', id: 'freq', label: 'Freq', min: 0.2, max: 16, step: 0.1, defaultValue: 3.14 },
      { kind: 'slider', id: 'phase', label: 'Phase', min: 0, max: 6.28, step: 0.05, defaultValue: 0.0 },
    ],
  },
  Smoothstep: {
    kind: 'Smoothstep',
    label: 'Smoothstep',
    category: 'Math & Color',
    accent: '#f7f2e8',
    inputs: [{ id: 'x', label: 'X', type: 'float' }],
    outputs: [{ id: 'value', label: 'Val', type: 'float' }],
    params: [
      { kind: 'slider', id: 'edge0', label: 'Edge 0', min: 0, max: 1, step: 0.01, defaultValue: 0.2 },
      { kind: 'slider', id: 'edge1', label: 'Edge 1', min: 0, max: 1, step: 0.01, defaultValue: 0.8 },
    ],
  },
  Power: {
    kind: 'Power',
    label: 'Power',
    category: 'Math & Color',
    accent: '#f7f2e8',
    inputs: [{ id: 'base', label: 'Base', type: 'float' }],
    outputs: [{ id: 'value', label: 'Pow', type: 'float' }],
    params: [{ kind: 'slider', id: 'exp', label: 'Exp', min: 0.15, max: 8, step: 0.05, defaultValue: 2.2 }],
  },
  ColorRamp: {
    kind: 'ColorRamp',
    label: 'Color Ramp',
    category: 'Math & Color',
    accent: '#f75c40',
    hasPreview: true,
    inputs: [{ id: 't', label: 'Fac', type: 'float' }],
    outputs: [{ id: 'color', label: 'RGB', type: 'color' }],
    params: [
      { kind: 'color', id: 'colorA', label: 'Low', defaultValue: '#1e0308' },
      { kind: 'color', id: 'colorB', label: 'Mid', defaultValue: '#dc1f3a' },
      { kind: 'color', id: 'colorC', label: 'High', defaultValue: '#f75c40' },
      { kind: 'slider', id: 'mid', label: 'Pivot', min: 0.08, max: 0.92, step: 0.02, defaultValue: 0.5 },
    ],
  },
  ConstantFloat: {
    kind: 'ConstantFloat',
    label: 'Float',
    category: 'Math & Color',
    accent: '#f7f2e8',
    inputs: [],
    outputs: [{ id: 'value', label: 'Val', type: 'float' }],
    params: [{ kind: 'slider', id: 'value', label: 'Value', min: 0, max: 2, step: 0.01, defaultValue: 0.5 }],
  },
  ConstantColor: {
    kind: 'ConstantColor',
    label: 'Color',
    category: 'Math & Color',
    accent: '#f75c40',
    inputs: [],
    outputs: [{ id: 'color', label: 'RGB', type: 'color' }],
    params: [{ kind: 'color', id: 'color', label: 'Swatch', defaultValue: '#dc1f3a' }],
  },

  BeerLambertBlood: {
    kind: 'BeerLambertBlood',
    label: 'Beer-Lambert Blood',
    category: 'Blood & Optics',
    accent: '#f7091d',
    hasPreview: true,
    inputs: [
      { id: 'base', label: 'Tint', type: 'color' },
      { id: 'depth', label: 'Depth', type: 'float' },
      { id: 'fresnel', label: 'Rim', type: 'float' },
    ],
    outputs: [
      { id: 'color', label: 'Body', type: 'color' },
      { id: 'emission', label: 'SSS', type: 'color' },
    ],
    params: [
      { kind: 'slider', id: 'thickness', label: 'Depth', min: 0.2, max: 6, step: 0.05, defaultValue: 2.3 },
      { kind: 'slider', id: 'scatter', label: 'Scatter', min: 0, max: 2.5, step: 0.05, defaultValue: 0.9 },
    ],
  },
  WetClearcoat: {
    kind: 'WetClearcoat',
    label: 'Wet Clearcoat',
    category: 'Blood & Optics',
    accent: '#f7091d',
    inputs: [
      { id: 'color', label: 'Base', type: 'color' },
      { id: 'fresnel', label: 'Rim', type: 'float' },
    ],
    outputs: [
      { id: 'color', label: 'Wet', type: 'color' },
      { id: 'coat', label: 'Coat', type: 'float' },
      { id: 'roughness', label: 'Rough', type: 'float' },
    ],
    params: [
      { kind: 'slider', id: 'wetness', label: 'Wet', min: 0, max: 1, step: 0.01, defaultValue: 0.95 },
      { kind: 'slider', id: 'darken', label: 'Darken', min: 0, max: 0.65, step: 0.02, defaultValue: 0.24 },
    ],
  },
  Iridescence: {
    kind: 'Iridescence',
    label: 'Thin-Film Irid.',
    category: 'Blood & Optics',
    accent: '#a882ff',
    hasPreview: true,
    inputs: [
      { id: 'fresnel', label: 'Angle', type: 'float' },
      { id: 'shift', label: 'Shift', type: 'float' },
    ],
    outputs: [{ id: 'color', label: 'Film', type: 'color' }],
    params: [
      { kind: 'slider', id: 'strength', label: 'Gain', min: 0, max: 1.5, step: 0.02, defaultValue: 0.9 },
      { kind: 'slider', id: 'filmThickness', label: 'Film nm', min: 0.5, max: 6, step: 0.05, defaultValue: 2.6 },
    ],
  },

  MaterialOutput: {
    kind: 'MaterialOutput',
    label: 'Material Output',
    category: 'Output',
    accent: '#f7091d',
    inputs: [
      { id: 'BaseColor', label: 'BaseColor', type: 'color' },
      { id: 'Roughness', label: 'Roughness', type: 'float' },
      { id: 'Metallic', label: 'Metallic', type: 'float' },
      { id: 'Clearcoat', label: 'Clearcoat', type: 'float' },
      { id: 'Emission', label: 'Emission', type: 'color' },
      { id: 'Bump', label: 'Bump', type: 'float' },
      { id: 'Displacement', label: 'Displacement', type: 'float' },
    ],
    outputs: [],
    params: [
      { kind: 'color', id: 'baseColor', label: 'Base', defaultValue: '#3d0610' },
      { kind: 'slider', id: 'roughness', label: 'Rough', min: 0.02, max: 1, step: 0.01, defaultValue: 0.24 },
      { kind: 'slider', id: 'metallic', label: 'Metal', min: 0, max: 1, step: 0.01, defaultValue: 0.05 },
      { kind: 'slider', id: 'clearcoat', label: 'Coat', min: 0, max: 1, step: 0.01, defaultValue: 0.4 },
      { kind: 'slider', id: 'bumpScale', label: 'Bump', min: 0, max: 2.5, step: 0.02, defaultValue: 0.65 },
      { kind: 'slider', id: 'dispScale', label: 'Disp', min: 0, max: 0.25, step: 0.005, defaultValue: 0.08 },
    ],
  },
}

export function defaultParamsFor(kind: NodeKind): Record<string, ParamValue> {
  const def = NODE_CATALOG[kind]
  const out: Record<string, ParamValue> = {}
  for (const p of def.params) {
    out[p.id] = p.defaultValue
  }
  return out
}

export function getNumParam(node: ShaderNode, id: string, fallback = 0): number {
  const v = node.params[id]
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

export function getColorParam(node: ShaderNode, id: string, fallback = '#dc1f3a'): string {
  const v = node.params[id]
  return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : fallback
}

export function hexToRgbTuple(hex: string): readonly [number, number, number] {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex.slice(1) : 'dc1f3a'
  const r = parseInt(clean.slice(0, 2), 16) / 255
  const g = parseInt(clean.slice(2, 4), 16) / 255
  const b = parseInt(clean.slice(4, 6), 16) / 255
  return [r, g, b]
}
