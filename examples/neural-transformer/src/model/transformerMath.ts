export type SurfaceTheme = 'blackboard' | 'paper'
export type HeadId = 0 | 1 | 2

export interface HeadMeta {
  readonly id: HeadId
  readonly name: string
  readonly role: string
  readonly darkColor: string
  readonly paperColor: string
}

export const HEAD_METAS: readonly HeadMeta[] = [
  { id: 0, name: 'Head 1', role: 'Syntax', darkColor: '#58C4DD', paperColor: '#167794' },
  { id: 1, name: 'Head 2', role: 'Semantic', darkColor: '#F0AC5F', paperColor: '#B86B11' },
  { id: 2, name: 'Head 3', role: 'Positional', darkColor: '#A78BFA', paperColor: '#6D44B8' },
]

export interface PromptPreset {
  readonly id: string
  readonly label: string
  readonly text: string
  readonly defaultFocus: number
}

export const PROMPT_PRESETS: readonly PromptPreset[] = [
  {
    id: 'vein',
    label: 'Vein Silicon',
    text: 'The vein flows fast through silicon',
    defaultFocus: 5,
  },
  {
    id: 'gate',
    label: 'Clocked Gate',
    text: 'Gate zero fires next clock tick',
    defaultFocus: 5,
  },
  {
    id: 'attention',
    label: 'Distant Context',
    text: 'Attention links distant context cleanly',
    defaultFocus: 4,
  },
]

export const D_MODEL = 12
export const D_K = 4
export const SQRT_DK = Math.sqrt(D_K)

export interface HeadTrace {
  readonly id: HeadId
  readonly Q: readonly (readonly number[])[]
  readonly K: readonly (readonly number[])[]
  readonly V: readonly (readonly number[])[]
  readonly rawScores: readonly (readonly number[])[]
  readonly maskedScores: readonly (readonly number[])[]
  readonly weights: readonly (readonly number[])[]
  readonly context: readonly (readonly number[])[]
  readonly entropies: readonly number[]
}

export interface NextTokenProb {
  readonly token: string
  readonly prob: number
  readonly logit: number
}

export interface TransformerTrace {
  readonly tokens: readonly string[]
  readonly embeddings: readonly (readonly number[])[]
  readonly rmsNormOut: readonly (readonly number[])[]
  readonly heads: readonly [HeadTrace, HeadTrace, HeadTrace]
  readonly residual: readonly (readonly number[])[]
  readonly swigluGate: readonly (readonly number[])[]
  readonly mlpOut: readonly (readonly number[])[]
  readonly nextTokens: readonly NextTokenProb[]
  readonly temperature: number
  readonly causal: boolean
}

/** Normalized logistic sigmoid easing: exact 0->0 and 1->1. */
export function smoothEase(t: number): number {
  const x = Math.max(0, Math.min(1, t))
  const s = (u: number): number => 1 / (1 + Math.exp(-10 * (u - 0.5)))
  const s0 = s(0)
  const s1 = s(1)
  return (s(x) - s0) / (s1 - s0)
}

/** Linear interpolation helper. */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

// 12D base lexicon: [0..3] syntax (det, noun, verb, mod/prep), [4..7] semantic (flow, hardware, attention, temporal)
const LEXICON: Readonly<Record<string, readonly number[]>> = {
  the: [1.1, 0.1, -0.3, 0.2, 0.1, 0.1, 0.1, 0.0],
  a: [1.0, 0.1, -0.2, 0.2, 0.1, 0.0, 0.1, 0.1],
  vein: [0.1, 1.35, -0.1, 0.0, 1.25, 0.85, 0.25, 0.1],
  flows: [-0.2, 0.1, 1.35, 0.25, 1.3, 0.3, 0.2, 0.45],
  fast: [-0.2, -0.1, 0.45, 1.25, 0.95, 0.35, 0.1, 0.75],
  through: [0.25, 0.1, 0.2, 1.3, 0.85, 0.55, 0.35, 0.1],
  silicon: [0.0, 1.3, -0.15, 0.15, 0.65, 1.4, 0.15, 0.2],
  gate: [0.05, 1.35, 0.0, 0.0, 0.25, 1.35, 0.2, 0.65],
  zero: [0.35, 0.7, -0.1, 0.85, 0.1, 1.05, 0.2, 0.5],
  fires: [-0.2, 0.05, 1.4, 0.2, 0.65, 1.1, 0.15, 0.95],
  next: [0.35, 0.1, 0.15, 1.2, 0.2, 0.45, 0.35, 1.35],
  clock: [0.05, 1.3, 0.0, 0.15, 0.3, 1.2, 0.2, 1.35],
  tick: [0.0, 1.1, 0.55, 0.2, 0.35, 0.95, 0.15, 1.4],
  attention: [0.0, 1.35, 0.1, 0.0, 0.45, 0.2, 1.45, 0.3],
  links: [-0.15, 0.15, 1.35, 0.35, 0.8, 0.35, 1.25, 0.2],
  distant: [-0.1, 0.1, 0.15, 1.3, 0.25, 0.2, 1.15, 0.55],
  context: [0.0, 1.35, -0.1, 0.2, 0.35, 0.25, 1.4, 0.45],
  cleanly: [-0.1, 0.1, 0.45, 1.25, 0.95, 0.45, 0.6, 0.35],
  matrix: [0.0, 1.3, -0.1, 0.1, 0.3, 0.9, 1.15, 0.2],
  vector: [0.0, 1.3, -0.1, 0.1, 0.55, 0.85, 1.15, 0.15],
  signal: [0.0, 1.25, 0.15, 0.1, 0.95, 1.15, 0.55, 0.7],
  graph: [0.0, 1.3, 0.0, 0.1, 0.75, 0.8, 1.05, 0.2],
  nodes: [0.0, 1.3, 0.0, 0.1, 0.65, 0.85, 1.05, 0.15],
  blood: [0.0, 1.3, 0.0, 0.0, 1.35, 0.55, 0.2, 0.3],
  pulse: [0.0, 1.15, 0.65, 0.1, 1.1, 0.85, 0.25, 1.15],
  wire: [0.0, 1.25, 0.0, 0.1, 0.85, 1.3, 0.45, 0.2],
}

interface CandidateEntry {
  readonly token: string
  readonly proto: readonly number[]
}

const CANDIDATE_VOCAB: readonly CandidateEntry[] = [
  { token: 'lanes', proto: [0.0, 1.25, 0.1, 0.2, 1.15, 1.25, 0.2, 0.2, 0.3, 0.2, -0.1, 0.2] },
  { token: 'gates', proto: [0.0, 1.2, 0.15, 0.1, 0.5, 1.35, 0.25, 0.7, 0.2, 0.3, 0.1, -0.1] },
  { token: 'buses', proto: [0.0, 1.15, 0.1, 0.15, 0.9, 1.25, 0.3, 0.3, -0.1, 0.25, 0.2, 0.1] },
  { token: 'cores', proto: [0.0, 1.2, 0.0, 0.1, 0.75, 1.3, 0.3, 0.25, 0.2, -0.1, 0.25, 0.1] },
  { token: 'edge', proto: [0.1, 1.0, 0.3, 0.25, 0.45, 1.1, 0.35, 1.2, 0.15, 0.35, 0.0, 0.2] },
  { token: 'cycle', proto: [0.0, 1.1, 0.2, 0.2, 0.4, 1.05, 0.25, 1.4, 0.3, 0.1, 0.2, -0.1] },
  { token: 'pulse', proto: [0.0, 1.0, 0.45, 0.15, 0.85, 0.95, 0.2, 1.25, 0.1, 0.2, 0.3, 0.1] },
  { token: 'latch', proto: [0.0, 1.15, 0.25, 0.1, 0.25, 1.3, 0.2, 1.1, -0.2, 0.2, 0.1, 0.2] },
  { token: 'tokens', proto: [0.0, 1.2, 0.1, 0.2, 0.4, 0.25, 1.4, 0.45, 0.2, 0.25, -0.1, 0.2] },
  { token: 'heads', proto: [0.0, 1.15, 0.15, 0.2, 0.5, 0.3, 1.35, 0.35, 0.3, 0.1, 0.2, 0.1] },
  { token: 'meaning', proto: [0.0, 1.1, 0.0, 0.3, 0.35, 0.15, 1.45, 0.4, 0.1, 0.3, 0.15, -0.1] },
  { token: 'weights', proto: [0.0, 1.15, 0.1, 0.2, 0.55, 0.45, 1.3, 0.3, -0.1, 0.2, 0.25, 0.15] },
  { token: 'stream', proto: [0.0, 1.15, 0.25, 0.2, 1.3, 0.7, 0.55, 0.45, 0.2, 0.15, 0.1, 0.2] },
  { token: 'cleanly', proto: [-0.1, 0.1, 0.45, 1.2, 0.95, 0.5, 0.45, 0.35, 0.1, -0.1, 0.2, 0.3] },
  { token: 'now', proto: [0.1, 0.2, 0.3, 0.9, 0.35, 0.5, 0.3, 1.3, 0.0, 0.2, 0.2, 0.1] },
  { token: 'forward', proto: [0.0, 0.2, 0.5, 0.95, 1.0, 0.6, 0.65, 0.75, 0.25, 0.2, 0.0, 0.1] },
]

function hashWord(word: string, seed: number): number {
  let h = 2166136261 ^ seed
  for (let i = 0; i < word.length; i++) {
    h ^= word.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return ((h >>> 0) % 2000) / 1000 - 1
}

export function tokenizePrompt(raw: string): readonly string[] {
  const cleaned = raw
    .trim()
    .split(/\s+/)
    .map((s) => s.replace(/[^\p{L}\p{N}_'-]/gu, ''))
    .filter((s) => s.length > 0)
    .slice(0, 7)
  if (cleaned.length === 0) return ['The', 'vein', 'flows']
  return cleaned
}

function embedToken(token: string, pos: number): readonly number[] {
  const lower = token.toLowerCase()
  const base = LEXICON[lower]
  const vec = new Array<number>(D_MODEL)

  if (base) {
    for (let i = 0; i < 8; i++) vec[i] = base[i]!
  } else {
    const endsVerb = /(s|ed|ing)$/.test(lower)
    const endsMod = /(ly|al|ic)$/.test(lower)
    vec[0] = lower.length <= 3 ? 0.65 : 0.0
    vec[1] = endsVerb ? 0.15 : 1.05 + 0.25 * hashWord(lower, 11)
    vec[2] = endsVerb ? 1.15 : 0.2 * hashWord(lower, 17)
    vec[3] = endsMod ? 1.1 : 0.35 * hashWord(lower, 23)
    vec[4] = 0.85 * hashWord(lower, 31)
    vec[5] = 0.85 * hashWord(lower, 41)
    vec[6] = 0.85 * hashWord(lower, 53)
    vec[7] = 0.85 * hashWord(lower, 67)
  }

  const theta1 = pos * 0.82
  const theta2 = pos * 0.37
  vec[8] = Math.cos(theta1)
  vec[9] = Math.sin(theta1)
  vec[10] = Math.cos(theta2)
  vec[11] = Math.sin(theta2)

  return vec
}

const WQ_SYNTAX: readonly (readonly number[])[] = [
  [0.25, 0.35, 1.35, 0.75, 0.15, 0.05, 0.05, 0.0, 0.15, 0.1, 0.0, 0.0],
  [0.85, 0.2, 0.35, 1.15, 0.0, 0.1, 0.0, 0.1, -0.1, 0.15, 0.0, 0.0],
  [0.1, 1.05, 0.15, 0.65, 0.2, 0.15, 0.1, 0.0, 0.1, -0.1, 0.1, 0.0],
  [0.15, 0.45, 0.95, 0.25, 0.1, 0.1, 0.15, 0.15, 0.0, 0.1, -0.1, 0.1],
]

const WK_SYNTAX: readonly (readonly number[])[] = [
  [0.15, 1.45, 0.15, 0.1, 0.1, 0.1, 0.05, 0.0, 0.15, 0.05, 0.0, 0.0],
  [0.1, 0.35, 1.35, 0.45, 0.05, 0.05, 0.0, 0.1, -0.1, 0.1, 0.0, 0.0],
  [0.95, 0.25, 0.2, 1.25, 0.05, 0.1, 0.05, 0.0, 0.05, -0.1, 0.1, 0.0],
  [0.2, 0.95, 0.6, 0.35, 0.1, 0.05, 0.1, 0.1, 0.0, 0.05, -0.05, 0.1],
]

const WQ_SEMANTIC: readonly (readonly number[])[] = [
  [0.0, 0.15, 0.1, 0.0, 1.45, 0.35, 0.15, 0.1, 0.0, 0.0, 0.05, 0.0],
  [0.0, 0.2, 0.05, 0.0, 0.3, 1.45, 0.1, 0.25, 0.0, 0.0, 0.0, 0.05],
  [0.0, 0.15, 0.1, 0.05, 0.15, 0.1, 1.5, 0.2, 0.05, 0.0, 0.0, 0.0],
  [0.0, 0.1, 0.2, 0.1, 0.2, 0.25, 0.15, 1.45, 0.0, 0.05, 0.0, 0.0],
]

const WK_SEMANTIC: readonly (readonly number[])[] = [
  [0.0, 0.2, 0.1, 0.0, 1.4, 0.35, 0.15, 0.1, 0.05, 0.0, 0.0, 0.0],
  [0.0, 0.25, 0.05, 0.0, 0.35, 1.45, 0.1, 0.25, 0.0, 0.05, 0.0, 0.0],
  [0.0, 0.2, 0.1, 0.05, 0.15, 0.1, 1.5, 0.2, 0.0, 0.0, 0.05, 0.0],
  [0.0, 0.15, 0.15, 0.1, 0.15, 0.25, 0.15, 1.45, 0.0, 0.0, 0.0, 0.05],
]

const COS_SHIFT = Math.cos(0.82)
const SIN_SHIFT = Math.sin(0.82)
const WQ_POS: readonly (readonly number[])[] = [
  [0.05, 0.1, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.55 * COS_SHIFT, 1.55 * SIN_SHIFT, 0.0, 0.0],
  [0.0, 0.05, 0.1, 0.0, 0.0, 0.0, 0.0, 0.0, -1.55 * SIN_SHIFT, 1.55 * COS_SHIFT, 0.0, 0.0],
  [0.15, 0.0, 0.0, 0.1, 0.05, 0.05, 0.05, 0.05, 0.0, 0.0, 1.15, 0.42],
  [0.0, 0.05, 0.05, 0.0, 0.05, 0.05, 0.05, 0.05, 0.0, 0.0, -0.42, 1.15],
]

const WK_POS: readonly (readonly number[])[] = [
  [0.1, 0.05, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.55, 0.0, 0.0, 0.0],
  [0.0, 0.05, 0.05, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.55, 0.0, 0.0],
  [0.2, 0.0, 0.0, 0.05, 0.05, 0.05, 0.05, 0.05, 0.0, 0.0, 1.15, 0.0],
  [0.0, 0.05, 0.05, 0.0, 0.05, 0.05, 0.05, 0.05, 0.0, 0.0, 0.0, 1.15],
]

const WV_HEADS: readonly (readonly (readonly number[])[])[] = [
  [
    [0.7, 0.35, -0.1, 0.1, 0.2, 0.15, 0.1, 0.0, 0.1, 0.0, 0.0, 0.0],
    [0.1, 0.85, 0.2, -0.1, 0.15, 0.25, 0.15, 0.1, 0.0, 0.1, 0.0, 0.0],
    [-0.1, 0.2, 0.8, 0.3, 0.3, 0.1, 0.15, 0.2, 0.0, 0.0, 0.1, 0.0],
    [0.1, 0.1, 0.25, 0.85, 0.2, 0.2, 0.2, 0.15, 0.0, 0.0, 0.0, 0.1],
  ],
  [
    [0.0, 0.2, 0.1, 0.0, 1.05, 0.2, 0.1, 0.1, 0.0, 0.0, 0.0, 0.0],
    [0.0, 0.2, 0.0, 0.0, 0.2, 1.05, 0.05, 0.15, 0.0, 0.0, 0.0, 0.0],
    [0.0, 0.15, 0.05, 0.05, 0.1, 0.05, 1.1, 0.15, 0.0, 0.0, 0.0, 0.0],
    [0.0, 0.1, 0.15, 0.1, 0.1, 0.15, 0.1, 1.05, 0.0, 0.0, 0.0, 0.0],
  ],
  [
    [0.1, 0.15, 0.0, 0.0, 0.25, 0.25, 0.2, 0.15, 0.75, 0.15, 0.0, 0.0],
    [0.0, 0.1, 0.15, 0.0, 0.15, 0.25, 0.2, 0.25, -0.15, 0.75, 0.0, 0.0],
    [0.05, 0.1, 0.1, 0.1, 0.15, 0.15, 0.25, 0.2, 0.0, 0.0, 0.75, 0.15],
    [0.0, 0.1, 0.1, 0.15, 0.2, 0.15, 0.15, 0.25, 0.0, 0.0, -0.15, 0.75],
  ],
]

const WQ_HEADS = [WQ_SYNTAX, WQ_SEMANTIC, WQ_POS] as const
const WK_HEADS = [WK_SYNTAX, WK_SEMANTIC, WK_POS] as const

function matVec(mat: readonly (readonly number[])[], vec: readonly number[]): number[] {
  const out = new Array<number>(mat.length)
  for (let r = 0; r < mat.length; r++) {
    const row = mat[r]!
    let acc = 0
    for (let c = 0; c < vec.length; c++) {
      acc += row[c]! * vec[c]!
    }
    out[r] = acc
  }
  return out
}

function dot(a: readonly number[], b: readonly number[]): number {
  let acc = 0
  for (let i = 0; i < a.length; i++) acc += a[i]! * b[i]!
  return acc
}

function softmaxRow(scores: readonly number[]): number[] {
  let maxVal = -Infinity
  for (let i = 0; i < scores.length; i++) {
    const s = scores[i]!
    if (s > maxVal) maxVal = s
  }
  if (!Number.isFinite(maxVal)) return scores.map(() => 0)
  const exps = new Array<number>(scores.length)
  let sum = 0
  for (let i = 0; i < scores.length; i++) {
    const s = scores[i]!
    const e = Number.isFinite(s) ? Math.exp(s - maxVal) : 0
    exps[i] = e
    sum += e
  }
  const inv = sum > 0 ? 1 / sum : 0
  for (let i = 0; i < exps.length; i++) exps[i] = exps[i]! * inv
  return exps
}

function rmsNorm(vec: readonly number[]): number[] {
  let sumSq = 0
  for (let i = 0; i < vec.length; i++) {
    const v = vec[i]!
    sumSq += v * v
  }
  const invRms = 1 / Math.sqrt(sumSq / vec.length + 1e-5)
  return vec.map((v) => v * invRms)
}

function silu(x: number): number {
  return x / (1 + Math.exp(-x))
}

function runHead(
  id: HeadId,
  normedInputs: readonly (readonly number[])[],
  temperature: number,
  causal: boolean,
): HeadTrace {
  const n = normedInputs.length
  const wq = WQ_HEADS[id]
  const wk = WK_HEADS[id]
  const wv = WV_HEADS[id]!

  const Q = normedInputs.map((x) => matVec(wq, x))
  const K = normedInputs.map((x) => matVec(wk, x))
  const V = normedInputs.map((x) => matVec(wv, x))

  const rawScores: number[][] = []
  const maskedScores: number[][] = []
  const weights: number[][] = []
  const entropies: number[] = []
  const scale = Math.max(0.15, temperature) * SQRT_DK

  for (let i = 0; i < n; i++) {
    const rRow = new Array<number>(n)
    const mRow = new Array<number>(n)
    const qi = Q[i]!
    for (let j = 0; j < n; j++) {
      const s = dot(qi, K[j]!) / scale
      rRow[j] = s
      mRow[j] = causal && j > i ? -Infinity : s
    }
    const wRow = softmaxRow(mRow)
    let h = 0
    for (let j = 0; j < n; j++) {
      const p = wRow[j]!
      if (p > 1e-9) h -= p * Math.log2(p)
    }
    rawScores.push(rRow)
    maskedScores.push(mRow)
    weights.push(wRow)
    entropies.push(h)
  }

  const context: number[][] = []
  for (let i = 0; i < n; i++) {
    const out = new Array<number>(D_K).fill(0)
    const wRow = weights[i]!
    for (let j = 0; j < n; j++) {
      const w = wRow[j]!
      const vj = V[j]!
      for (let d = 0; d < D_K; d++) {
        out[d] = out[d]! + w * vj[d]!
      }
    }
    context.push(out)
  }

  return { id, Q, K, V, rawScores, maskedScores, weights, context, entropies }
}

export function runTransformer(
  promptText: string,
  temperature: number,
  causal: boolean,
): TransformerTrace {
  const tokens = tokenizePrompt(promptText)
  const embeddings = tokens.map((tok, idx) => embedToken(tok, idx))
  const rmsNormOut = embeddings.map((x) => rmsNorm(x))

  const h0 = runHead(0, rmsNormOut, temperature, causal)
  const h1 = runHead(1, rmsNormOut, temperature, causal)
  const h2 = runHead(2, rmsNormOut, temperature, causal)
  const heads: readonly [HeadTrace, HeadTrace, HeadTrace] = [h0, h1, h2]

  const residual: number[][] = []
  const swigluGate: number[][] = []
  const mlpOut: number[][] = []

  for (let i = 0; i < tokens.length; i++) {
    const x = embeddings[i]!
    const concat = [...h0.context[i]!, ...h1.context[i]!, ...h2.context[i]!]
    const res = x.map((xv, d) => xv + 0.68 * concat[d]!)
    residual.push(res)

    const normRes = rmsNorm(res)
    const gated = normRes.map((v, d) => {
      const up = 1.18 * v + 0.22 * normRes[(d + 4) % D_MODEL]!
      const gate = silu(1.05 * v - 0.16 * normRes[(d + 7) % D_MODEL]!)
      return gate * up
    })
    swigluGate.push(gated)
    const ffnResidual = res.map((rv, d) => rv + 0.52 * gated[d]!)
    mlpOut.push(rmsNorm(ffnResidual))
  }

  const lastState = mlpOut[mlpOut.length - 1]!
  const meanState = new Array<number>(D_MODEL).fill(0)
  for (let i = 0; i < mlpOut.length; i++) {
    const st = mlpOut[i]!
    for (let d = 0; d < D_MODEL; d++) meanState[d] = meanState[d]! + st[d]! / mlpOut.length
  }
  const queryVec = lastState.map((v, d) => 0.65 * v + 0.35 * meanState[d]!)
  const temp = Math.max(0.25, temperature)
  const lowerSet = new Set(tokens.map((t) => t.toLowerCase()))

  const rawLogits = CANDIDATE_VOCAB.map((entry) => {
    const repeatPenalty = lowerSet.has(entry.token) ? -0.85 : 0
    const causalBoost = causal ? 0.14 * dot(lastState, entry.proto) : -0.08 * dot(meanState, entry.proto)
    return (dot(queryVec, entry.proto) * 0.96 + causalBoost + repeatPenalty) / temp
  })

  const probs = softmaxRow(rawLogits)
  const nextTokens: NextTokenProb[] = CANDIDATE_VOCAB.map((entry, idx) => ({
    token: entry.token,
    prob: probs[idx]!,
    logit: rawLogits[idx]!,
  }))
    .sort((a, b) => b.prob - a.prob)
    .slice(0, 5)

  return {
    tokens,
    embeddings,
    rmsNormOut,
    heads,
    residual,
    swigluGate,
    mlpOut,
    nextTokens,
    temperature,
    causal,
  }
}
