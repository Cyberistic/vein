// TODO: confirm the public repository URL before launch.
export const REPO = 'https://github.com/cyberistic/vein'

export interface GraphNode {
  readonly id: string
  readonly kind: string
  readonly x: number
  readonly y: number
}

/** A tiny `.vn` graph: nodes plus `a.port -> b.port` wires. */
export interface Preset {
  readonly nodes: readonly GraphNode[]
  readonly wires: readonly string[]
}

const n = (id: string, kind: string, x: number, y: number): GraphNode => ({ id, kind, x, y })

export const HERO: Preset = {
  nodes: [
    n('graph', 'schema.vn', 0, 110),
    n('layout', 'layout.dag', 190, 20),
    n('route', 'routing.taxi', 190, 200),
    n('drawlist', 'render.sdf', 380, 110),
    n('react', 'ui.react', 570, 20),
    n('webgl', 'ui.webgl2', 570, 200),
  ],
  wires: [
    'graph.out -> layout.in',
    'graph.out -> route.in',
    'layout.out -> drawlist.in',
    'route.out -> drawlist.in',
    'drawlist.out -> react.in',
    'drawlist.out -> webgl.in',
  ],
}

export const PRESETS = {
  circuit: {
    nodes: [
      n('a', 'io.in', 0, 20),
      n('b', 'io.in', 0, 170),
      n('xor', 'gate.xor', 230, 20),
      n('and', 'gate.and', 230, 170),
      n('sum', 'io.out', 460, 20),
      n('carry', 'io.out', 460, 170),
    ],
    wires: ['a.y -> xor.a', 'b.y -> xor.b', 'a.y -> and.a', 'b.y -> and.b', 'xor.y -> sum.a', 'and.y -> carry.a'],
  },
  workflow: {
    nodes: [
      n('webhook', 'http.trigger', 0, 95),
      n('classify', 'llm.prompt', 165, 95),
      n('reply', 'mail.send', 330, 20),
      n('ticket', 'issue.create', 330, 170),
      n('log', 'db.insert', 495, 95),
    ],
    wires: ['webhook.body -> classify.in', 'classify.ok -> reply.in', 'classify.bug -> ticket.in', 'reply.out -> log.in', 'ticket.out -> log.in'],
  },
  shader: {
    nodes: [
      n('uv', 'tex.coord', 0, 20),
      n('time', 'input.time', 0, 170),
      n('noise', 'fx.noise', 165, 95),
      n('ramp', 'color.ramp', 330, 95),
      n('surface', 'pbr.surface', 495, 95),
    ],
    wires: ['uv.out -> noise.uv', 'time.out -> noise.t', 'noise.out -> ramp.t', 'ramp.out -> surface.albedo'],
  },
  statechart: {
    nodes: [
      n('idle', 'state', 0, 95),
      n('armed', 'state', 170, 20),
      n('safe', 'state', 170, 170),
      n('firing', 'state', 340, 20),
      n('done', 'state.final', 510, 95),
    ],
    wires: ['idle.arm -> armed.in', 'idle.lock -> safe.in', 'armed.fire -> firing.in', 'firing.end -> done.in', 'safe.end -> done.in'],
  },
} as const satisfies Record<string, Preset>

/** Prints a preset as `.vn` source, the same text `parse_vn` reads. */
export const toVn = ({ nodes, wires }: Preset): string =>
  [...nodes.map((g) => `node ${g.id}: ${g.kind} @(${g.x}, ${g.y})`), '', ...wires.map((w) => `wire ${w}`)].join('\n')

export interface BenchRow {
  readonly scale: string
  readonly vein: number
  readonly rival: number | null
}

export interface Metric {
  readonly unit: string
  readonly rival: string
  readonly better: string
  readonly worse: string
  readonly rows: readonly BenchRow[]
}

/** react flow runs that never painted within this many ms are reported as timeouts. */
export const TIMEOUT_MS = 20_000

// Source: benchmarks/browser-results.json (Chrome 159, M2 Pro, N = 10 fresh tabs).
export const BENCH = {
  mount: {
    unit: 'ms',
    rival: 'react flow',
    better: 'faster',
    worse: 'slower',
    rows: [
      { scale: '1k', vein: 33.15, rival: 97.14 },
      { scale: '10k', vein: 36.13, rival: 781.35 },
      { scale: '100k', vein: 36.66, rival: null },
      { scale: '1M', vein: 33.56, rival: null },
    ],
  },
  pan: {
    unit: 'ms',
    rival: 'react flow',
    better: 'faster',
    worse: 'slower',
    rows: [
      { scale: '1k', vein: 1.35, rival: 10.55 },
      { scale: '10k', vein: 1.57, rival: 25.0 },
      { scale: '100k', vein: 2.55, rival: null },
      { scale: '1M', vein: 1.62, rival: null },
    ],
  },
  // Vein totals are JS heap plus its 7.06 MB of wasm linear memory.
  memory: {
    unit: 'MB',
    rival: 'canvas2d',
    better: 'less',
    worse: 'more',
    rows: [
      { scale: '1k', vein: 8.65, rival: 1.85 },
      { scale: '10k', vein: 8.65, rival: 4.32 },
      { scale: '100k', vein: 8.67, rival: 29.17 },
      { scale: '1M', vein: 8.65, rival: 286.49 },
    ],
  },
} as const satisfies Record<string, Metric>

export const DROP_IN = `- import { ReactFlow, Background } from '@xyflow/react'
+ import { VeinFlow } from '@vein/react'

  export function Editor() {
    const [nodes, setNodes] = useState(initialNodes)
    return (
-     <ReactFlow nodes={nodes} edges={edges} onNodesChange={onChange}>
-       <Background variant="dots" />
-     </ReactFlow>
+     <VeinFlow nodes={nodes} edges={edges} onNodesChange={onChange} background="dots" />
    )
  }`

// Verbatim from packages/session/session_tests.blood.
export const BUDGET = `@budget(max_heap_allocs: 0)
priv fn budget_camera_hot_path(mut cam: Camera, sx: f64, sy: f64, factor: f64, dt_s: f64) -> Vec2d {
    cam.zoom_to_cursor(sx, sy, factor)
    cam.pan_by_screen(4.0, -3.0)
    cam.step_physics(dt_s)
    let w = cam.screen_to_world(sx, sy)
    let _s = cam.world_to_screen(w.x, w.y)
    w
}`

export interface Demo {
  readonly slug: string
  readonly title: string
  readonly line: string
}

/** Slugs match `scripts/build-showcase-site.sh`, which mounts each build at `demos/<slug>/`. */
export const DEMOS: readonly Demo[] = [
  { slug: 'studio', title: 'studio', line: 'a million-node deep dive, gate-level life, crdt, fluid.' },
  { slug: 'react-flow-dropin', title: 'react flow drop-in', line: '100k nodes on webgl2. same props.' },
  { slug: 'riemann-lean-graph', title: 'lean proof galaxy', line: '175,557 lean modules. 909,821 imports.' },
  { slug: 'esp32-pcb', title: 'esp32 pcb', line: 'schematic to autorouted board to 3d.' },
  { slug: 'cpu-fault-lab', title: '6502 fault lab', line: '2,998 gates. 64 faults at once.' },
  { slug: 'eurorack-synth', title: 'eurorack synth', line: 'blood dsp in an audio worklet. patch it.' },
  { slug: 'shader-nodes', title: 'shader nodes', line: 'a material graph with live pbr.' },
  { slug: 'shaderball', title: 'shaderball', line: 'a node graph that compiles to glsl and wgsl.' },
  { slug: 'color-grade-nodes', title: 'color grade', line: 'rgb and key/matte grading as nodes.' },
  { slug: 'state-markov', title: 'markov + statecharts', line: '2,200 particles settle into equilibrium.' },
  { slug: 'git-dag-timetravel', title: 'git dag', line: 'rebase and cherry-pick, animated.' },
  { slug: 'agent-flow', title: 'agent flow', line: 'an agent, its tools, and what comes back.' },
  { slug: 'portal-workflow', title: 'portal workflow', line: 'graphs inside nodes. zoom in to enter.' },
  { slug: 'mcp-workbench', title: 'mcp workbench', line: 'an llm edits the graph over json-rpc.' },
  { slug: 'neural-transformer', title: 'transformer', line: 'multi-head attention, wired up.' },
  { slug: 'manim-graph', title: 'manim graph', line: 'graphs typeset like math.' },
  { slug: 'transitions-studio', title: 'transitions', line: 'camera flights and wire morphs.' },
  { slug: 'city-builder', title: 'city builder', line: 'power, water and roads as graphs.' },
  { slug: 'life-city', title: 'life city', line: 'a living city on vein-3d.wasm.' },
  { slug: 'blood-compiler-explainer', title: 'blood compiler', line: 'the compiler pipeline, assembled live.' },
  { slug: 'vascular-intro', title: 'vascular intro', line: 'webgl2 arteries. no three.js.' },
]
