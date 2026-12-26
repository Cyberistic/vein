// Live reactive AI Workflow Evaluator for VEIN // AI Workflow Studio.
// Evaluates root + nested LLM Router & RAG Retrieval subgraphs deterministically in < 0.05 ms.

export type QueryPresetId = 'pcb' | 'refund' | 'cpu6502'
export type WorkflowTheme = 'blackboard' | 'paper'
export type WireDriverMode = 'bezier' | 'round-taxi' | 'physics-rope'
export type SubgraphId = 'llm-router' | 'rag-retrieval' | 'hnsw-engine'

export interface QueryPreset {
  readonly id: QueryPresetId
  readonly label: string
  readonly payload: string
  readonly inputTokens: number
  readonly intentLabel: string
  readonly baseRecall: number
  readonly baseConfidence: number
}

export const QUERY_PRESETS: readonly QueryPreset[] = [
  {
    id: 'pcb',
    label: 'PCB DRC Check',
    payload: 'Verify USB D+/D− skew < 0.1 mm on ESP32-S3',
    inputTokens: 84,
    intentLabel: 'hardware.eda',
    baseRecall: 0.78,
    baseConfidence: 0.85,
  },
  {
    id: 'refund',
    label: 'Urgent Refund',
    payload: 'Disputed enterprise invoice #88412 ($14,200)',
    inputTokens: 62,
    intentLabel: 'billing.dispute',
    baseRecall: 0.61,
    baseConfidence: 0.63,
  },
  {
    id: 'cpu6502',
    label: '6502 Opcodes',
    payload: 'Explain ADC carry flag propagation across ALU',
    inputTokens: 96,
    intentLabel: 'silicon.isa',
    baseRecall: 0.82,
    baseConfidence: 0.89,
  },
]

export interface WorkflowParams {
  readonly queryId: QueryPresetId
  readonly temperature: number // 0.0 .. 1.0
  readonly topK: number // 2 .. 12
  readonly threshold: number // 0.50 .. 0.95
}

export interface WorkflowEval {
  readonly preset: QueryPreset
  readonly routerTokens: number
  readonly routerEntropy: number
  readonly routerMs: number
  readonly embedDims: number
  readonly vectorMatches: number
  readonly recallScore: number
  readonly rerankScore: number
  readonly packedTokens: number
  readonly ragMs: number
  readonly confidence: number
  readonly branch: 'auto' | 'escalate'
  readonly totalMs: number
  readonly totalTokens: number
}

export interface MacroNodeRect {
  readonly id: 'webhook' | 'llm-router' | 'rag-retrieval' | 'gate' | 'auto-respond' | 'escalate'
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}

export const DEFAULT_MACRO_NODES: readonly MacroNodeRect[] = [
  { id: 'webhook', x: 44, y: 248, w: 204, h: 124 },
  { id: 'llm-router', x: 352, y: 174, w: 304, h: 272 },
  { id: 'rag-retrieval', x: 764, y: 174, w: 326, h: 272 },
  { id: 'gate', x: 1198, y: 236, w: 220, h: 148 },
  { id: 'auto-respond', x: 1534, y: 144, w: 206, h: 112 },
  { id: 'escalate', x: 1534, y: 366, w: 206, h: 112 },
]

export const MACRO_EDGES: readonly { readonly id: string; readonly from: MacroNodeRect['id']; readonly to: MacroNodeRect['id'] }[] = [
  { id: 'e-in-router', from: 'webhook', to: 'llm-router' },
  { id: 'e-router-rag', from: 'llm-router', to: 'rag-retrieval' },
  { id: 'e-rag-gate', from: 'rag-retrieval', to: 'gate' },
  { id: 'e-gate-auto', from: 'gate', to: 'auto-respond' },
  { id: 'e-gate-esc', from: 'gate', to: 'escalate' },
]

export function evaluateWorkflow(params: WorkflowParams): WorkflowEval {
  const preset = QUERY_PRESETS.find((q) => q.id === params.queryId) ?? QUERY_PRESETS[0]!
  const temp = Math.max(0, Math.min(1, params.temperature))
  const topK = Math.max(2, Math.min(12, Math.round(params.topK)))
  const thr = Math.max(0.5, Math.min(0.95, params.threshold))

  // LLM Router subgraph
  const routerTokens = preset.inputTokens + 42
  const routerEntropy = 0.14 + temp * 0.68
  const routerMs = Math.round(9 + preset.inputTokens * 0.08 + temp * 4)

  // RAG Retrieval subgraph (diminishing returns on top_k, slight penalty on high temp)
  const kGain = Math.log2(topK / 2 + 1) / Math.log2(7) // ~0..1
  const recallScore = Math.min(0.98, Math.max(0.42, preset.baseRecall - 0.12 + kGain * 0.21))
  const rerankScore = Math.min(0.99, Math.max(0.40, recallScore * 0.62 + preset.baseConfidence * 0.44 - temp * 0.11))
  const packedTokens = routerTokens + topK * 58
  const ragMs = Math.round(11 + topK * 2.4)

  // Final calibrated confidence score
  const confidence = Math.min(0.99, Math.max(0.32, rerankScore))
  const branch: 'auto' | 'escalate' = confidence >= thr ? 'auto' : 'escalate'

  return {
    preset,
    routerTokens,
    routerEntropy,
    routerMs,
    embedDims: 1536,
    vectorMatches: topK,
    recallScore,
    rerankScore,
    packedTokens,
    ragMs,
    confidence,
    branch,
    totalMs: routerMs + ragMs + 4,
    totalTokens: packedTokens + (branch === 'auto' ? 148 : 36),
  }
}
