import type {
  EvaluatedGraph,
  FrameBuffer,
  GradeEdge,
  GradeNode,
  GradeParams,
  LookPresetId,
  ParadeData,
} from './types'

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

export function defaultParams(overrides?: Partial<GradeParams>): GradeParams {
  return {
    exposure: 0,
    temp: 0,
    lift: 0,
    gamma: 1,
    gain: 1,
    contrast: 1,
    saturation: 1,
    hueKeyCenter: 26,
    hueKeyWidth: 34,
    vignetteFeather: 0.45,
    mixWeight: 0.75,
    keyOp: 'add',
    ...overrides,
  }
}

export const COMPOUND_GROUP_ID = 'film-print-split'

export function createInitialGraph(): { nodes: GradeNode[]; edges: GradeEdge[] } {
  const nodes: GradeNode[] = [
    {
      id: 'source',
      indexLabel: '01',
      name: 'Source Frame',
      kind: 'source',
      x: 24,
      y: 160,
      bypassed: false,
      hasRgbIn: false,
      hasRgbOut: true,
      hasKeyIn: false,
      hasKeyOut: false,
      showsMattePip: false,
      description: 'Procedural 16:9 HDR cinema test plate (sunset canyon, cyan water reflection, warm skin subject).',
      params: defaultParams(),
    },
    {
      id: 'primary',
      indexLabel: '02',
      name: 'Primary Balance',
      kind: 'serial',
      x: 212,
      y: 160,
      bypassed: false,
      hasRgbIn: true,
      hasRgbOut: true,
      hasKeyIn: false,
      hasKeyOut: false,
      showsMattePip: false,
      description: 'Primary serial grade: sets overall exposure, contrast pivot, color temperature, and Lift/Gamma/Gain.',
      params: defaultParams({ exposure: 0.08, contrast: 1.12, gamma: 1.02, gain: 1.06, saturation: 1.08 }),
    },
    {
      id: 'qualifier',
      indexLabel: '03',
      name: 'Skin Qualifier',
      kind: 'serial',
      x: 400,
      y: 44,
      bypassed: false,
      hasRgbIn: true,
      hasRgbOut: true,
      hasKeyIn: false,
      hasKeyOut: true,
      showsMattePip: true,
      description: 'HSL Hue Qualifier isolating warm skin & golden highlights into a violet Key matte while warming subject tones.',
      params: defaultParams({ temp: 0.22, gain: 1.08, saturation: 1.12, hueKeyCenter: 26, hueKeyWidth: 34 }),
    },
    {
      id: 'outside',
      indexLabel: '04',
      name: 'Outside World',
      kind: 'outside',
      x: 400,
      y: 236,
      bypassed: false,
      hasRgbIn: true,
      hasRgbOut: true,
      hasKeyIn: true,
      hasKeyOut: true,
      showsMattePip: true,
      description: 'Automatically receives the inverted violet key matte from Skin Qualifier — grades everything outside the subject.',
      params: defaultParams({ temp: -0.42, lift: -0.04, gamma: 0.94, contrast: 1.14, saturation: 1.24 }),
    },
    {
      id: 'par-glow',
      indexLabel: '05',
      name: 'Parallel · Glow',
      kind: 'serial',
      x: 598,
      y: 26,
      bypassed: false,
      hasRgbIn: true,
      hasRgbOut: true,
      hasKeyIn: false,
      hasKeyOut: false,
      showsMattePip: false,
      description: 'Parallel branch A: lifts warm highlight roll-off and golden sheen independently before additive parallel blend.',
      params: defaultParams({ exposure: 0.12, temp: 0.24, gain: 1.12, saturation: 1.05 }),
    },
    {
      id: 'par-vig',
      indexLabel: '06',
      name: 'Vignette Key',
      kind: 'serial',
      x: 598,
      y: 162,
      bypassed: false,
      hasRgbIn: true,
      hasRgbOut: true,
      hasKeyIn: false,
      hasKeyOut: true,
      showsMattePip: true,
      description: 'Parallel branch B: darkens outer frame corners via a feathered radial vignette matte (also routed to Key Mixer).',
      params: defaultParams({ exposure: -0.26, lift: -0.06, contrast: 1.08, vignetteFeather: 0.48 }),
    },
    {
      id: 'par-mix',
      indexLabel: '07',
      name: 'Parallel Mixer',
      kind: 'parallel_mixer',
      x: 794,
      y: 78,
      bypassed: false,
      hasRgbIn: true,
      hasRgbOut: true,
      hasKeyIn: false,
      hasKeyOut: false,
      showsMattePip: false,
      description: 'Blends independent parallel corrections additively without cascading quantization or highlight clipping.',
      params: defaultParams({ mixWeight: 0.68 }),
    },
    {
      id: 'key-mix',
      indexLabel: '08',
      name: 'Key Mixer',
      kind: 'key_mixer',
      x: 794,
      y: 236,
      bypassed: false,
      hasRgbIn: false,
      hasRgbOut: false,
      hasKeyIn: true,
      hasKeyOut: true,
      showsMattePip: true,
      description: 'Combines the violet Outside matte and Vignette matte via Add / Subtract / Intersect algebra for the Layer Mixer.',
      params: defaultParams({ keyOp: 'intersect', mixWeight: 0.85 }),
    },
    {
      id: 'rgb-split',
      indexLabel: '09',
      name: 'RGB Splitter',
      kind: 'rgb_splitter',
      x: 990,
      y: 160,
      bypassed: false,
      hasRgbIn: true,
      hasRgbOut: true,
      hasKeyIn: false,
      hasKeyOut: false,
      showsMattePip: false,
      description: 'Separates the signal into discrete R, G, and B channels for true print-film split-channel grading.',
      params: defaultParams(),
    },
    {
      id: 'ch-r',
      indexLabel: '10',
      name: 'R Channel Grade',
      kind: 'channel_grade',
      channel: 'r',
      compoundGroup: COMPOUND_GROUP_ID,
      x: 1184,
      y: 32,
      bypassed: false,
      hasRgbIn: true,
      hasRgbOut: true,
      hasKeyIn: false,
      hasKeyOut: false,
      showsMattePip: false,
      description: 'Dedicated Red channel density: adds warm amber highlight punch and tight shadow toe.',
      params: defaultParams({ lift: -0.03, gamma: 1.03, gain: 1.12, contrast: 1.08 }),
    },
    {
      id: 'ch-g',
      indexLabel: '11',
      name: 'G Channel Grade',
      kind: 'channel_grade',
      channel: 'g',
      compoundGroup: COMPOUND_GROUP_ID,
      x: 1184,
      y: 160,
      bypassed: false,
      hasRgbIn: true,
      hasRgbOut: true,
      hasKeyIn: false,
      hasKeyOut: false,
      showsMattePip: false,
      description: 'Dedicated Green channel density: shapes emerald/cyan midtone balance cleanly.',
      params: defaultParams({ lift: 0.01, gamma: 1.01, gain: 1.0, contrast: 1.03 }),
    },
    {
      id: 'ch-b',
      indexLabel: '12',
      name: 'B Channel Grade',
      kind: 'channel_grade',
      channel: 'b',
      compoundGroup: COMPOUND_GROUP_ID,
      x: 1184,
      y: 288,
      bypassed: false,
      hasRgbIn: true,
      hasRgbOut: true,
      hasKeyIn: false,
      hasKeyOut: false,
      showsMattePip: false,
      description: 'Dedicated Blue channel density: pushes cool cinema cyan into shadows while keeping highlights warm.',
      params: defaultParams({ lift: 0.05, gamma: 0.96, gain: 0.9, contrast: 1.04 }),
    },
    {
      id: 'rgb-comb',
      indexLabel: '13',
      name: 'RGB Combiner',
      kind: 'rgb_combiner',
      x: 1384,
      y: 160,
      bypassed: false,
      hasRgbIn: true,
      hasRgbOut: true,
      hasKeyIn: false,
      hasKeyOut: false,
      showsMattePip: false,
      description: 'Recombines the individually graded Red, Green, and Blue channels into a unified RGB film print image.',
      params: defaultParams(),
    },
    {
      id: 'layer-mix',
      indexLabel: '14',
      name: 'Layer Mixer',
      kind: 'layer_mixer',
      x: 1596,
      y: 160,
      bypassed: false,
      hasRgbIn: true,
      hasRgbOut: true,
      hasKeyIn: true,
      hasKeyOut: false,
      showsMattePip: true,
      description: 'Composite-over layer mixer blending the Film Print Split branch over the Parallel branch through the Key Mixer matte.',
      params: defaultParams({ mixWeight: 0.78 }),
    },
    {
      id: 'output',
      indexLabel: '15',
      name: 'Final Output',
      kind: 'output',
      x: 1790,
      y: 160,
      bypassed: false,
      hasRgbIn: true,
      hasRgbOut: false,
      hasKeyIn: false,
      hasKeyOut: false,
      showsMattePip: false,
      description: 'Calibrated Rec.709 filmic highlight roll-off output feeding the reference cinema monitor and RGB Parade scope.',
      params: defaultParams(),
    },
  ]

  const edges: GradeEdge[] = [
    // RGB Video Signal Path (solid green/white)
    { id: 'e-src-pri', from: 'source', to: 'primary', channel: 'rgb' },
    { id: 'e-pri-qual', from: 'primary', to: 'qualifier', channel: 'rgb' },
    { id: 'e-pri-out', from: 'primary', to: 'outside', channel: 'rgb' },
    { id: 'e-qual-glow', from: 'qualifier', to: 'par-glow', channel: 'rgb' },
    { id: 'e-out-vig', from: 'outside', to: 'par-vig', channel: 'rgb' },
    { id: 'e-glow-pmix', from: 'par-glow', to: 'par-mix', channel: 'rgb', slot: 0 },
    { id: 'e-vig-pmix', from: 'par-vig', to: 'par-mix', channel: 'rgb', slot: 1 },
    { id: 'e-pmix-split', from: 'par-mix', to: 'rgb-split', channel: 'rgb' },
    { id: 'e-split-r', from: 'rgb-split', to: 'ch-r', channel: 'rgb' },
    { id: 'e-split-g', from: 'rgb-split', to: 'ch-g', channel: 'rgb' },
    { id: 'e-split-b', from: 'rgb-split', to: 'ch-b', channel: 'rgb' },
    { id: 'e-r-comb', from: 'ch-r', to: 'rgb-comb', channel: 'rgb', slot: 0 },
    { id: 'e-g-comb', from: 'ch-g', to: 'rgb-comb', channel: 'rgb', slot: 1 },
    { id: 'e-b-comb', from: 'ch-b', to: 'rgb-comb', channel: 'rgb', slot: 2 },
    { id: 'e-pmix-lmix', from: 'par-mix', to: 'layer-mix', channel: 'rgb', slot: 0 },
    { id: 'e-comb-lmix', from: 'rgb-comb', to: 'layer-mix', channel: 'rgb', slot: 1 },
    { id: 'e-lmix-out', from: 'layer-mix', to: 'output', channel: 'rgb' },

    // Violet Key / Matte Alpha Path (dashed violet top/bottom triangle sockets)
    { id: 'k-qual-out', from: 'qualifier', to: 'outside', channel: 'key' },
    { id: 'k-out-kmix', from: 'outside', to: 'key-mix', channel: 'key', slot: 0 },
    { id: 'k-vig-kmix', from: 'par-vig', to: 'key-mix', channel: 'key', slot: 1 },
    { id: 'k-kmix-lmix', from: 'key-mix', to: 'layer-mix', channel: 'key' },
  ]

  return { nodes, edges }
}

export function applyLookPreset(nodes: GradeNode[], preset: LookPresetId): GradeNode[] {
  const overridesByLook: Record<LookPresetId, Record<string, Partial<GradeParams>>> = {
    'teal-amber': {
      primary: { exposure: 0.08, temp: 0.02, lift: -0.01, gamma: 1.02, gain: 1.06, contrast: 1.12, saturation: 1.08 },
      qualifier: { temp: 0.24, gain: 1.08, saturation: 1.14, hueKeyCenter: 26, hueKeyWidth: 34 },
      outside: { temp: -0.45, lift: -0.04, gamma: 0.94, contrast: 1.15, saturation: 1.26 },
      'par-glow': { exposure: 0.12, temp: 0.24, gain: 1.12, saturation: 1.06 },
      'par-vig': { exposure: -0.26, lift: -0.06, contrast: 1.08, vignetteFeather: 0.48 },
      'par-mix': { mixWeight: 0.7 },
      'key-mix': { keyOp: 'intersect', mixWeight: 0.85 },
      'ch-r': { lift: -0.03, gamma: 1.03, gain: 1.12, contrast: 1.08 },
      'ch-g': { lift: 0.01, gamma: 1.01, gain: 1.0, contrast: 1.03 },
      'ch-b': { lift: 0.06, gamma: 0.96, gain: 0.89, contrast: 1.04 },
      'layer-mix': { mixWeight: 0.78 },
    },
    'midnight-crimson': {
      primary: { exposure: -0.14, temp: -0.12, lift: -0.05, gamma: 0.92, gain: 1.08, contrast: 1.26, saturation: 1.12 },
      qualifier: { temp: 0.38, gain: 1.16, saturation: 1.28, hueKeyCenter: 18, hueKeyWidth: 42 },
      outside: { temp: -0.62, lift: -0.08, gamma: 0.84, contrast: 1.28, saturation: 0.88 },
      'par-glow': { exposure: 0.16, temp: 0.42, gain: 1.2, saturation: 1.22 },
      'par-vig': { exposure: -0.42, lift: -0.09, contrast: 1.16, vignetteFeather: 0.36 },
      'par-mix': { mixWeight: 0.78 },
      'key-mix': { keyOp: 'add', mixWeight: 0.92 },
      'ch-r': { lift: 0.03, gamma: 1.08, gain: 1.24, contrast: 1.14 },
      'ch-g': { lift: -0.04, gamma: 0.88, gain: 0.86, contrast: 1.06 },
      'ch-b': { lift: 0.04, gamma: 0.94, gain: 1.05, contrast: 1.08 },
      'layer-mix': { mixWeight: 0.86 },
    },
    'bleach-bypass': {
      primary: { exposure: 0.04, temp: -0.08, lift: -0.06, gamma: 0.96, gain: 1.14, contrast: 1.42, saturation: 0.44 },
      qualifier: { temp: 0.1, gain: 1.04, saturation: 0.62, hueKeyCenter: 26, hueKeyWidth: 36 },
      outside: { temp: -0.18, lift: -0.08, gamma: 0.92, contrast: 1.32, saturation: 0.34 },
      'par-glow': { exposure: 0.18, temp: -0.04, gain: 1.18, saturation: 0.38 },
      'par-vig': { exposure: -0.35, lift: -0.08, contrast: 1.22, vignetteFeather: 0.42 },
      'par-mix': { mixWeight: 0.72 },
      'key-mix': { keyOp: 'subtract', mixWeight: 0.82 },
      'ch-r': { lift: -0.02, gamma: 0.98, gain: 1.06, contrast: 1.18 },
      'ch-g': { lift: -0.01, gamma: 1.0, gain: 1.04, contrast: 1.16 },
      'ch-b': { lift: 0.01, gamma: 0.99, gain: 0.96, contrast: 1.16 },
      'layer-mix': { mixWeight: 0.84 },
    },
    neutral: {
      primary: defaultParams(),
      qualifier: defaultParams({ hueKeyCenter: 26, hueKeyWidth: 34 }),
      outside: defaultParams(),
      'par-glow': defaultParams(),
      'par-vig': defaultParams({ vignetteFeather: 0.55 }),
      'par-mix': defaultParams({ mixWeight: 0.5 }),
      'key-mix': defaultParams({ keyOp: 'intersect', mixWeight: 0.5 }),
      'ch-r': defaultParams(),
      'ch-g': defaultParams(),
      'ch-b': defaultParams(),
      'layer-mix': defaultParams({ mixWeight: 0.5 }),
    },
  }

  const presetMap = overridesByLook[preset]
  return nodes.map((node) => {
    const patch = presetMap[node.id]
    if (!patch) {
      return { ...node, bypassed: false }
    }
    return {
      ...node,
      bypassed: false,
      params: defaultParams(patch),
    }
  })
}

function rgbToHueSatLum(r: number, g: number, b: number): [number, number, number] {
  const cr = clamp(r, 0, 1)
  const cg = clamp(g, 0, 1)
  const cb = clamp(b, 0, 1)
  const max = Math.max(cr, cg, cb)
  const min = Math.min(cr, cg, cb)
  const lum = 0.5 * (max + min)
  const d = max - min
  if (d < 1e-5) {
    return [0, 0, lum]
  }
  const sat = d / (1 - Math.abs(2 * lum - 1) + 1e-5)
  let h = 0
  if (max === cr) {
    h = ((cg - cb) / d) % 6
  } else if (max === cg) {
    h = (cb - cr) / d + 2
  } else {
    h = (cr - cg) / d + 4
  }
  let deg = h * 60
  if (deg < 0) deg += 360
  return [deg, clamp(sat, 0, 1), lum]
}

function hueDistDeg(a: number, b: number): number {
  const d = Math.abs(a - b) % 360
  return d > 180 ? 360 - d : d
}

function gradePixel(
  r: number,
  g: number,
  b: number,
  p: GradeParams,
): [number, number, number] {
  const expMul = Math.pow(2, p.exposure)
  const tempR = 1 + p.temp * 0.24
  const tempB = 1 - p.temp * 0.24
  const invGamma = 1 / Math.max(0.2, p.gamma)

  let rr = r * expMul * tempR
  let gg = g * expMul
  let bb = b * expMul * tempB

  // Lift / Gamma / Gain (fast-path skip Math.pow when gamma == 1)
  rr = clamp(rr * p.gain + p.lift * (1 - rr), 0, 1.5)
  gg = clamp(gg * p.gain + p.lift * (1 - gg), 0, 1.5)
  bb = clamp(bb * p.gain + p.lift * (1 - bb), 0, 1.5)

  if (Math.abs(invGamma - 1) > 1e-4) {
    rr = Math.pow(Math.max(0, rr), invGamma)
    gg = Math.pow(Math.max(0, gg), invGamma)
    bb = Math.pow(Math.max(0, bb), invGamma)
  }

  // Contrast around 0.44 cinema mid-gray pivot
  const pivot = 0.44
  rr = (rr - pivot) * p.contrast + pivot
  gg = (gg - pivot) * p.contrast + pivot
  bb = (bb - pivot) * p.contrast + pivot

  // Rec.709 luminance saturation
  const luma = 0.2126 * rr + 0.7152 * gg + 0.0722 * bb
  rr = luma + (rr - luma) * p.saturation
  gg = luma + (gg - luma) * p.saturation
  bb = luma + (bb - luma) * p.saturation

  return [clamp(rr, 0, 1.4), clamp(gg, 0, 1.4), clamp(bb, 0, 1.4)]
}

function cloneFrame(src: FrameBuffer): FrameBuffer {
  return {
    width: src.width,
    height: src.height,
    rgb: new Float32Array(src.rgb),
    key: new Float32Array(src.key),
  }
}

function filmicToU8(v: number): number {
  // Gentle cinema shoulder roll-off above 0.85 so HDR peaks never hard-clip uglily
  const mapped = v <= 0.85 ? v : 0.85 + ((v - 0.85) / (1 + (v - 0.85) * 2.2)) * 0.15
  return Math.round(clamp(mapped, 0, 1) * 255)
}

export function frameToRgbaBytes(frame: FrameBuffer): Uint8ClampedArray<ArrayBuffer> {
  const n = frame.width * frame.height
  const out = new Uint8ClampedArray(n * 4)
  for (let i = 0; i < n; i++) {
    const ro = i * 3
    const bo = i * 4
    out[bo] = filmicToU8(frame.rgb[ro] ?? 0)
    out[bo + 1] = filmicToU8(frame.rgb[ro + 1] ?? 0)
    out[bo + 2] = filmicToU8(frame.rgb[ro + 2] ?? 0)
    out[bo + 3] = 255
  }
  return out
}

export function matteToRgbaBytes(frame: FrameBuffer): Uint8ClampedArray<ArrayBuffer> {
  const n = frame.width * frame.height
  const out = new Uint8ClampedArray(n * 4)
  for (let i = 0; i < n; i++) {
    const k = clamp(frame.key[i] ?? 0, 0, 1)
    const bo = i * 4
    // Crisp violet-tinted cinema key matte preview
    out[bo] = Math.round(k * 212)
    out[bo + 1] = Math.round(k * 150)
    out[bo + 2] = Math.round(k * 255)
    out[bo + 3] = 255
  }
  return out
}

export function evaluateGradeGraph(
  sourcePlate: FrameBuffer,
  nodes: GradeNode[],
  edges: GradeEdge[],
  activeNodeId: string,
): EvaluatedGraph {
  const { width, height } = sourcePlate
  const pixelCount = width * height
  const frames = new Map<string, FrameBuffer>()

  const getRgbInputs = (nodeId: string): FrameBuffer[] => {
    const incoming = edges
      .filter((e) => e.to === nodeId && e.channel === 'rgb')
      .sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0))
    const list: FrameBuffer[] = []
    for (const e of incoming) {
      const fb = frames.get(e.from)
      if (fb) list.push(fb)
    }
    return list
  }

  const getKeyInputs = (nodeId: string): Float32Array[] => {
    const incoming = edges
      .filter((e) => e.to === nodeId && e.channel === 'key')
      .sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0))
    const list: Float32Array[] = []
    for (const e of incoming) {
      const fb = frames.get(e.from)
      if (fb) list.push(fb.key)
    }
    return list
  }

  // Nodes are already in topological order (01 .. 15).
  for (const node of nodes) {
    const rgbIns = getRgbInputs(node.id)
    const keyIns = getKeyInputs(node.id)
    const primaryIn = rgbIns[0] ?? sourcePlate

    if (node.kind === 'source') {
      frames.set(node.id, cloneFrame(sourcePlate))
      continue
    }

    if (node.bypassed && node.kind !== 'output' && node.kind !== 'key_mixer') {
      frames.set(node.id, cloneFrame(primaryIn))
      continue
    }

    const outRgb = new Float32Array(pixelCount * 3)
    const outKey = new Float32Array(pixelCount)
    const p = node.params

    if (node.kind === 'serial') {
      const isQualifier = node.id === 'qualifier'
      const isVignette = node.id === 'par-vig'
      const aspect = width / height

      for (let py = 0; py < height; py++) {
        const ny = (py / (height - 1) - 0.5) * 2
        for (let px = 0; px < width; px++) {
          const idx = py * width + px
          const off = idx * 3
          const r = primaryIn.rgb[off] ?? 0
          const g = primaryIn.rgb[off + 1] ?? 0
          const b = primaryIn.rgb[off + 2] ?? 0

          let matte = 1.0
          if (isQualifier) {
            const [hue, sat, lum] = rgbToHueSatLum(r, g, b)
            const dh = hueDistDeg(hue, p.hueKeyCenter)
            const hMask = 1 - clamp((dh - p.hueKeyWidth * 0.45) / (p.hueKeyWidth * 0.55 + 1), 0, 1)
            const sMask = clamp((sat - 0.12) / 0.22, 0, 1)
            const lMask = clamp((lum - 0.14) / 0.16, 0, 1) * (1 - clamp((lum - 0.88) / 0.14, 0, 1))
            matte = clamp(hMask * sMask * lMask, 0, 1)
          } else if (isVignette) {
            const nx = ((px / (width - 1) - 0.5) * 2) * (aspect * 0.62)
            const dist = Math.hypot(nx, ny)
            const inner = clamp(0.92 - p.vignetteFeather * 0.72, 0.1, 0.9)
            const outer = inner + 0.35 + p.vignetteFeather * 0.55
            matte = clamp((dist - inner) / (outer - inner), 0, 1)
          }

          const [gr, gg, gb] = gradePixel(r, g, b, p)
          outRgb[off] = r + (gr - r) * matte
          outRgb[off + 1] = g + (gg - g) * matte
          outRgb[off + 2] = b + (gb - b) * matte
          outKey[idx] = matte
        }
      }
      frames.set(node.id, { width, height, rgb: outRgb, key: outKey })
      continue
    }

    if (node.kind === 'outside') {
      // Automatically inverts upstream violet key matte (`1 - upstreamKey`)!
      const upKey = keyIns[0]
      for (let i = 0; i < pixelCount; i++) {
        const off = i * 3
        const invMatte = 1 - clamp(upKey ? (upKey[i] ?? 0) : 0, 0, 1)
        const r = primaryIn.rgb[off] ?? 0
        const g = primaryIn.rgb[off + 1] ?? 0
        const b = primaryIn.rgb[off + 2] ?? 0
        const [gr, gg, gb] = gradePixel(r, g, b, p)
        outRgb[off] = r + (gr - r) * invMatte
        outRgb[off + 1] = g + (gg - g) * invMatte
        outRgb[off + 2] = b + (gb - b) * invMatte
        outKey[i] = invMatte
      }
      frames.set(node.id, { width, height, rgb: outRgb, key: outKey })
      continue
    }

    if (node.kind === 'parallel_mixer') {
      const a = rgbIns[0] ?? primaryIn
      const b = rgbIns[1] ?? primaryIn
      const w = clamp(p.mixWeight, 0, 1)
      const invW = 1 - w * 0.5
      const bW = w * 0.5
      for (let i = 0; i < pixelCount; i++) {
        const off = i * 3
        outRgb[off] = clamp((a.rgb[off] ?? 0) * invW + (b.rgb[off] ?? 0) * bW, 0, 1.4)
        outRgb[off + 1] = clamp((a.rgb[off + 1] ?? 0) * invW + (b.rgb[off + 1] ?? 0) * bW, 0, 1.4)
        outRgb[off + 2] = clamp((a.rgb[off + 2] ?? 0) * invW + (b.rgb[off + 2] ?? 0) * bW, 0, 1.4)
        outKey[i] = 1
      }
      frames.set(node.id, { width, height, rgb: outRgb, key: outKey })
      continue
    }

    if (node.kind === 'key_mixer') {
      const kA = keyIns[0]
      const kB = keyIns[1]
      const gain = clamp(p.mixWeight, 0, 1)
      for (let i = 0; i < pixelCount; i++) {
        const a = clamp(kA ? (kA[i] ?? 0) : 0, 0, 1)
        const b = clamp(kB ? (kB[i] ?? 0) : 0, 0, 1)
        let combined = a
        if (!node.bypassed) {
          if (p.keyOp === 'add') {
            combined = clamp(a + b, 0, 1)
          } else if (p.keyOp === 'subtract') {
            combined = clamp(a - b * 0.85, 0, 1)
          } else {
            combined = clamp(a * (0.35 + 0.65 * b), 0, 1)
          }
          combined = clamp(combined * gain, 0, 1)
        }
        outKey[i] = combined
        const off = i * 3
        // Render matte luminance with subtle violet tint in Key Mixer thumbnail
        outRgb[off] = combined * 0.78
        outRgb[off + 1] = combined * 0.48
        outRgb[off + 2] = combined * 0.98
      }
      frames.set(node.id, { width, height, rgb: outRgb, key: outKey })
      continue
    }

    if (node.kind === 'rgb_splitter') {
      frames.set(node.id, cloneFrame(primaryIn))
      continue
    }

    if (node.kind === 'channel_grade') {
      const chIdx = node.channel === 'r' ? 0 : node.channel === 'g' ? 1 : 2
      const invGamma = 1 / Math.max(0.2, p.gamma)
      for (let i = 0; i < pixelCount; i++) {
        const off = i * 3
        let val = primaryIn.rgb[off + chIdx] ?? 0
        val = clamp(val * p.gain + p.lift * (1 - val), 0, 1.4)
        val = Math.pow(Math.max(0, val), invGamma)
        val = clamp((val - 0.44) * p.contrast + 0.44, 0, 1.4)
        // Display channel-tinted monochrome in thumbnail while preserving exact scalar value
        outRgb[off] = chIdx === 0 ? val : val * 0.14
        outRgb[off + 1] = chIdx === 1 ? val : val * 0.14
        outRgb[off + 2] = chIdx === 2 ? val : val * 0.14
        outKey[i] = val
      }
      frames.set(node.id, { width, height, rgb: outRgb, key: outKey })
      continue
    }

    if (node.kind === 'rgb_combiner') {
      const rFb = rgbIns[0] ?? primaryIn
      const gFb = rgbIns[1] ?? primaryIn
      const bFb = rgbIns[2] ?? primaryIn
      for (let i = 0; i < pixelCount; i++) {
        const off = i * 3
        outRgb[off] = rFb.rgb[off] ?? 0
        outRgb[off + 1] = gFb.rgb[off + 1] ?? 0
        outRgb[off + 2] = bFb.rgb[off + 2] ?? 0
        outKey[i] = 1
      }
      frames.set(node.id, { width, height, rgb: outRgb, key: outKey })
      continue
    }

    if (node.kind === 'layer_mixer') {
      const base = rgbIns[0] ?? primaryIn
      const top = rgbIns[1] ?? primaryIn
      const matte = keyIns[0]
      const strength = clamp(p.mixWeight, 0, 1)
      for (let i = 0; i < pixelCount; i++) {
        const off = i * 3
        const k = clamp((matte ? (matte[i] ?? 1) : 1) * strength, 0, 1)
        outRgb[off] = (base.rgb[off] ?? 0) * (1 - k) + (top.rgb[off] ?? 0) * k
        outRgb[off + 1] = (base.rgb[off + 1] ?? 0) * (1 - k) + (top.rgb[off + 1] ?? 0) * k
        outRgb[off + 2] = (base.rgb[off + 2] ?? 0) * (1 - k) + (top.rgb[off + 2] ?? 0) * k
        outKey[i] = k
      }
      frames.set(node.id, { width, height, rgb: outRgb, key: outKey })
      continue
    }

    // Output node: calibrated pass-through
    frames.set(node.id, cloneFrame(primaryIn))
  }

  const finalFrame = frames.get('output') ?? sourcePlate
  const activeFrame = frames.get(activeNodeId) ?? finalFrame

  return {
    frames,
    sourceRgba: frameToRgbaBytes(sourcePlate),
    finalRgba: frameToRgbaBytes(finalFrame),
    activeMatteRgba: matteToRgbaBytes(activeFrame),
  }
}

export function computeRgbParade(rgba: Uint8ClampedArray, width: number, height: number): ParadeData {
  const columns = 96
  const bins = 64
  const size = columns * bins
  const r = new Uint16Array(size)
  const g = new Uint16Array(size)
  const b = new Uint16Array(size)
  let peakR = 0
  let peakG = 0
  let peakB = 0

  // Sample every 2nd pixel vertically for crisp 60fps real-time scopes
  for (let py = 0; py < height; py += 2) {
    for (let px = 0; px < width; px += 2) {
      const col = Math.min(columns - 1, Math.floor((px / width) * columns))
      const off = (py * width + px) * 4
      const rv = rgba[off] ?? 0
      const gv = rgba[off + 1] ?? 0
      const bv = rgba[off + 2] ?? 0
      if (rv > peakR) peakR = rv
      if (gv > peakG) peakG = gv
      if (bv > peakB) peakB = bv

      const rBin = Math.min(bins - 1, (rv * bins) >> 8)
      const gBin = Math.min(bins - 1, (gv * bins) >> 8)
      const bBin = Math.min(bins - 1, (bv * bins) >> 8)

      const rIdx = rBin * columns + col
      const gIdx = gBin * columns + col
      const bIdx = bBin * columns + col
      r[rIdx] = (r[rIdx] ?? 0) + 1
      g[gIdx] = (g[gIdx] ?? 0) + 1
      b[bIdx] = (b[bIdx] ?? 0) + 1
    }
  }

  return {
    bins,
    columns,
    r,
    g,
    b,
    peakR: Math.round((peakR / 255) * 100),
    peakG: Math.round((peakG / 255) * 100),
    peakB: Math.round((peakB / 255) * 100),
  }
}
