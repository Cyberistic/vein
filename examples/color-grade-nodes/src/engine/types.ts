export type NodeKind =
  | 'source'
  | 'serial'
  | 'outside'
  | 'parallel_mixer'
  | 'key_mixer'
  | 'rgb_splitter'
  | 'channel_grade'
  | 'rgb_combiner'
  | 'layer_mixer'
  | 'output'

export type ChannelTarget = 'r' | 'g' | 'b'

export type KeyMixOp = 'add' | 'subtract' | 'intersect'

export type WireChannel = 'rgb' | 'key'

export type LookPresetId = 'teal-amber' | 'midnight-crimson' | 'bleach-bypass' | 'neutral'

export interface GradeParams {
  exposure: number // -1.5 .. 1.5
  temp: number // -1.0 .. 1.0 (cool .. warm)
  lift: number // -0.35 .. 0.35
  gamma: number // 0.55 .. 1.65
  gain: number // 0.55 .. 1.65
  contrast: number // 0.6 .. 1.6
  saturation: number // 0.0 .. 1.8
  hueKeyCenter: number // 0 .. 360 deg (qualifier)
  hueKeyWidth: number // 8 .. 90 deg (qualifier)
  vignetteFeather: number // 0.0 .. 1.0 (radial key)
  mixWeight: number // 0.0 .. 1.0 (mixer strength)
  keyOp: KeyMixOp
}

export interface GradeNode {
  id: string
  indexLabel: string
  name: string
  kind: NodeKind
  channel?: ChannelTarget
  compoundGroup?: string
  x: number
  y: number
  bypassed: boolean
  hasRgbIn: boolean
  hasRgbOut: boolean
  hasKeyIn: boolean
  hasKeyOut: boolean
  showsMattePip: boolean
  description: string
  params: GradeParams
}

export interface GradeEdge {
  id: string
  from: string
  to: string
  channel: WireChannel
  slot?: number
}

export interface FrameBuffer {
  width: number
  height: number
  // Interleaved RGB floats in [0, 1.5] (length = width * height * 3)
  rgb: Float32Array
  // Alpha / Key matte floats in [0, 1] (length = width * height)
  key: Float32Array
}

export interface EvaluatedGraph {
  frames: Map<string, FrameBuffer>
  sourceRgba: Uint8ClampedArray<ArrayBuffer>
  finalRgba: Uint8ClampedArray<ArrayBuffer>
  activeMatteRgba: Uint8ClampedArray<ArrayBuffer>
}

export interface ParadeData {
  bins: number
  columns: number
  r: Uint16Array
  g: Uint16Array
  b: Uint16Array
  peakR: number
  peakG: number
  peakB: number
}
