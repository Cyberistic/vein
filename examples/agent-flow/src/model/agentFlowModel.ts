// Clean-room model for VEIN // Agentic Automation Flow.
// Zero third-party brand names; strictly typed state and geometry.

export type StudioMode = 'agentic' | 'ecosystem'
export type StudioTheme = 'blackboard' | 'paper'

export type BuiltInFlowNodeId =
  | 'event-listener'
  | 'conv-agent'
  | 'dispatch-msg'
  | 'error-handler'
  | 'lang-model'
  | 'window-memory'
  | 'image-tool'
  | 'output-parser'
  | 'sub-trigger'
  | 'sub-prompt'
  | 'sub-render'
  | 'sub-deliver'

export type FlowNodeId = BuiltInFlowNodeId | (string & {})

export type FlowNodeShape = 'square' | 'wide' | 'circle'

export interface FlowNodeSpec {
  readonly id: FlowNodeId
  readonly glyph?: BuiltInFlowNodeId
  readonly title: string
  readonly caption: string
  readonly shape: FlowNodeShape
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
  readonly accent: 'blue' | 'violet' | 'emerald' | 'crimson' | 'gold' | 'teal'
  readonly trigger?: boolean
  readonly subflow?: boolean
  readonly custom?: boolean
}

export interface CustomFlowEdge {
  readonly id: string
  readonly from: FlowNodeId
  readonly to: FlowNodeId
  readonly label?: string
  readonly accent?: FlowNodeSpec['accent']
}

export interface PaletteNodeTemplate {
  readonly kind: string
  readonly title: string
  readonly caption: string
  readonly glyph: BuiltInFlowNodeId
  readonly accent: FlowNodeSpec['accent']
}

export const PALETTE_TEMPLATES: readonly PaletteNodeTemplate[] = [
  { kind: 'slack-notify', title: 'Slack Notify', caption: 'channel · #ops-alerts', glyph: 'dispatch-msg', accent: 'emerald' },
  { kind: 'http-fetch', title: 'HTTP Request', caption: 'POST · webhook json', glyph: 'event-listener', accent: 'blue' },
  { kind: 'vector-db', title: 'Vector Store', caption: 'cosine · top-k recall', glyph: 'window-memory', accent: 'teal' },
  { kind: 'code-step', title: 'Code Transform', caption: 'typed schema map', glyph: 'output-parser', accent: 'violet' },
  { kind: 'if-guard', title: 'Safety Guard', caption: 'policy · retry gate', glyph: 'error-handler', accent: 'crimson' },
  { kind: 'sub-call', title: 'Sub-Flow Call', caption: 'nested pipeline', glyph: 'sub-prompt', accent: 'gold' },
]

export interface AgentFlowConfig {
  readonly simulateError: boolean
  readonly modelTier: 'Vein-70B' | 'Vein-8B-Fast' | 'Reasoning-Pro'
  readonly temperature: number
  readonly memoryWindow: number
  readonly imageResolution: '1024×1024' | '1536×1024' | '2048×2048'
  readonly retryLimit: number
}

export interface Palette {
  readonly bg: string
  readonly dot: string
  readonly surface: string
  readonly surfaceAlt: string
  readonly subflowFill: string
  readonly border: string
  readonly borderStrong: string
  readonly ink: string
  readonly muted: string
  readonly blue: string
  readonly violet: string
  readonly emerald: string
  readonly crimson: string
  readonly gold: string
  readonly teal: string
}

export const BLACKBOARD_PALETTE: Palette = {
  bg: '#0B0E18',
  dot: 'rgba(148, 163, 184, 0.2)',
  surface: '#131826',
  surfaceAlt: '#171D2E',
  subflowFill: 'rgba(20, 26, 44, 0.56)',
  border: 'rgba(148, 163, 184, 0.24)',
  borderStrong: 'rgba(203, 213, 225, 0.36)',
  ink: '#ECEFF4',
  muted: '#8E99AD',
  blue: '#58C4DD',
  violet: '#A78BFA',
  emerald: '#52C788',
  crimson: '#F26D6D',
  gold: '#F0C451',
  teal: '#4FD1C5',
}

export const PAPER_PALETTE: Palette = {
  bg: '#FAF8F3',
  dot: 'rgba(28, 32, 38, 0.16)',
  surface: '#FFFFFF',
  surfaceAlt: '#F4F1EA',
  subflowFill: 'rgba(241, 238, 230, 0.68)',
  border: 'rgba(28, 32, 38, 0.17)',
  borderStrong: 'rgba(28, 32, 38, 0.3)',
  ink: '#1C2026',
  muted: '#667080',
  blue: '#1C7C9C',
  violet: '#7348C6',
  emerald: '#267D4F',
  crimson: '#C23B3B',
  gold: '#B87C14',
  teal: '#177E75',
}

export const DEFAULT_FLOW_NODES: readonly FlowNodeSpec[] = [
  // Primary pipeline row
  {
    id: 'event-listener',
    title: 'Event Listener',
    caption: 'webhook · incoming message',
    shape: 'square',
    x: 150,
    y: 196,
    w: 84,
    h: 84,
    accent: 'blue',
    trigger: true,
  },
  {
    id: 'conv-agent',
    title: 'Conversational Agent',
    caption: 'tool-calling orchestrator',
    shape: 'wide',
    x: 410,
    y: 184,
    w: 284,
    h: 108,
    accent: 'violet',
  },
  {
    id: 'dispatch-msg',
    title: 'Dispatch Message',
    caption: 'channel · verified reply',
    shape: 'square',
    x: 882,
    y: 122,
    w: 84,
    h: 84,
    accent: 'emerald',
  },
  {
    id: 'error-handler',
    title: 'Error Handler',
    caption: 'alert · fallback queue',
    shape: 'square',
    x: 882,
    y: 280,
    w: 84,
    h: 84,
    accent: 'crimson',
  },

  // Bottom circular satellite nodes attached to Conversational Agent's violet diamond sockets
  {
    id: 'lang-model',
    title: 'Language Model',
    caption: 'chat inference',
    shape: 'circle',
    x: 326,
    y: 378,
    w: 68,
    h: 68,
    accent: 'violet',
  },
  {
    id: 'window-memory',
    title: 'Window Buffer Memory',
    caption: 'rolling context',
    shape: 'circle',
    x: 466,
    y: 378,
    w: 68,
    h: 68,
    accent: 'teal',
  },
  {
    id: 'image-tool',
    title: 'Image Synthesis Tool',
    caption: 'sub-flow invoker',
    shape: 'circle',
    x: 606,
    y: 378,
    w: 68,
    h: 68,
    accent: 'gold',
  },
  {
    id: 'output-parser',
    title: 'Structured Parser',
    caption: 'typed schema guard',
    shape: 'circle',
    x: 746,
    y: 378,
    w: 68,
    h: 68,
    accent: 'blue',
  },

  // Sub-Flow Container Nodes: "Sub-Flow: Synthesize & Send Image"
  {
    id: 'sub-trigger',
    title: 'Sub-Flow Trigger',
    caption: 'execute on tool call',
    shape: 'square',
    x: 248,
    y: 590,
    w: 74,
    h: 74,
    accent: 'gold',
    trigger: true,
    subflow: true,
  },
  {
    id: 'sub-prompt',
    title: 'Prompt Refiner',
    caption: 'style & safety pass',
    shape: 'square',
    x: 458,
    y: 590,
    w: 74,
    h: 74,
    accent: 'violet',
    subflow: true,
  },
  {
    id: 'sub-render',
    title: 'Diffusion Render',
    caption: 'latent synthesis',
    shape: 'square',
    x: 668,
    y: 590,
    w: 74,
    h: 74,
    accent: 'blue',
    subflow: true,
  },
  {
    id: 'sub-deliver',
    title: 'Deliver Asset',
    caption: 'signed media link',
    shape: 'square',
    x: 878,
    y: 590,
    w: 74,
    h: 74,
    accent: 'emerald',
    subflow: true,
  },
]

export interface DiamondSocket {
  readonly label: string
  readonly fracX: number
  readonly targetId: FlowNodeId
}

export const AGENT_DIAMOND_SOCKETS: readonly DiamondSocket[] = [
  { label: 'Chat Model', fracX: 0.16, targetId: 'lang-model' },
  { label: 'Memory', fracX: 0.38, targetId: 'window-memory' },
  { label: 'Tool', fracX: 0.59, targetId: 'image-tool' },
  { label: 'Output Parser', fracX: 0.82, targetId: 'output-parser' },
]

export function paletteAccent(pal: Palette, accent: FlowNodeSpec['accent']): string {
  switch (accent) {
    case 'blue':
      return pal.blue
    case 'violet':
      return pal.violet
    case 'emerald':
      return pal.emerald
    case 'crimson':
      return pal.crimson
    case 'gold':
      return pal.gold
    case 'teal':
      return pal.teal
  }
}

export function nodeLatencyMs(id: FlowNodeId, cfg: AgentFlowConfig): number {
  const tierFactor = cfg.modelTier === 'Vein-8B-Fast' ? 0.6 : cfg.modelTier === 'Reasoning-Pro' ? 1.45 : 1.0
  switch (id) {
    case 'event-listener':
      return 3
    case 'conv-agent':
      return Math.round(42 * tierFactor)
    case 'dispatch-msg':
      return 11
    case 'error-handler':
      return 6 + cfg.retryLimit * 4
    case 'lang-model':
      return Math.round(68 * tierFactor)
    case 'window-memory':
      return 4 + Math.round(cfg.memoryWindow * 0.4)
    case 'image-tool':
      return 190
    case 'output-parser':
      return 5
    case 'sub-trigger':
      return 2
    case 'sub-prompt':
      return 18
    case 'sub-render':
      return cfg.imageResolution === '2048×2048' ? 240 : cfg.imageResolution === '1536×1024' ? 165 : 115
    case 'sub-deliver':
      return 14
    default:
      return 9
  }
}
