import { useCallback, useState } from 'react'
import {
  VeinFlow,
  type VeinConnection,
  type VeinEdge,
  type VeinNode,
  type VeinNodeChange,
  type VeinSubgraphSpec,
} from '../../../js/react/src/index.ts'

type Wire = 'bezier' | 'round-taxi' | 'physics-rope' | 'organic-vine'
interface NodeData { readonly label: string; readonly subgraph?: VeinSubgraphSpec<NodeData> }

const WIRES: readonly Wire[] = ['bezier', 'round-taxi', 'physics-rope', 'organic-vine']

const OPTIMIZER_SUBGRAPH: VeinSubgraphSpec<NodeData> = {
  title: 'IR Optimizer',
  liveValue: '0 allocs · 3 passes',
  nodes: [
    { id: 'o1', position: { x: 40, y: 120 }, data: { label: 'SSA Lowering' } },
    { id: 'o2', position: { x: 300, y: 60 }, data: { label: 'CSE & Fold' } },
    { id: 'o3', position: { x: 300, y: 190 }, data: { label: 'Bounds Elision' } },
    { id: 'o4', position: { x: 560, y: 120 }, data: { label: 'WASM Emit' } },
  ],
  edges: [
    { id: 'oe1', source: 'o1', target: 'o2' }, { id: 'oe2', source: 'o1', target: 'o3' },
    { id: 'oe3', source: 'o2', target: 'o4' }, { id: 'oe4', source: 'o3', target: 'o4' },
  ],
}

const COMPILER_SUBGRAPH: VeinSubgraphSpec<NodeData> = {
  title: 'Blood Compiler',
  liveValue: 'Zoom into Optimizer',
  nodes: [
    { id: 'c1', position: { x: 40, y: 120 }, data: { label: 'Lexer & Parser' } },
    { id: 'c2', position: { x: 310, y: 120 }, data: { label: 'Optimizer Portal', subgraph: OPTIMIZER_SUBGRAPH } },
    { id: 'c3', position: { x: 580, y: 120 }, data: { label: '0-Import .wasm' } },
  ],
  edges: [{ id: 'ce1', source: 'c1', target: 'c2' }, { id: 'ce2', source: 'c2', target: 'c3' }],
}

const INITIAL_NODES: readonly VeinNode<NodeData>[] = [
  { id: 'src', position: { x: 60, y: 180 }, data: { label: 'Graph Source (.vn)' } },
  { id: 'core', position: { x: 340, y: 180 }, data: { label: 'Blood Kernel', subgraph: COMPILER_SUBGRAPH } },
  { id: 'ui', position: { x: 630, y: 180 }, data: { label: 'Thin UI Surface' } },
]
const INITIAL_EDGES: readonly VeinEdge[] = [
  { id: 'e1', source: 'src', target: 'core' }, { id: 'e2', source: 'core', target: 'ui' },
]

export function App() {
  const [nodes, setNodes] = useState(INITIAL_NODES)
  const [edges, setEdges] = useState(INITIAL_EDGES)
  const [wire, setWire] = useState<Wire>('bezier')

  const onNodesChange = useCallback((changes: readonly VeinNodeChange[]) => {
    setNodes((prev) => prev.map((n) => {
      const m = changes.find((c) => c.type === 'position' && c.id === n.id)
      return m?.type === 'position' && m.position ? { ...n, position: m.position } : n
    }))
  }, [])

  const onConnect = useCallback((c: VeinConnection) => {
    setEdges((prev) => [...prev, { id: `e-${Date.now()}`, source: c.source, target: c.target }])
  }, [])

  return (
    <div style={{ width: '100vw', height: '100vh', position: 'relative', fontFamily: "'IBM Plex Mono', monospace" }}>
      <VeinFlow theme="manim" background="dots" portalZoomThreshold={1.35} defaultConnectionDriver={wire}
        nodes={nodes} edges={edges} onNodesChange={onNodesChange} onConnect={onConnect} defaultViewport={{ x: 110, y: 90, zoom: 1 }} />
      <div style={{ position: 'fixed', top: 14, left: 14, display: 'flex', gap: 6, padding: 6, borderRadius: 10, background: 'rgba(10,13,18,0.88)', border: '1px solid rgba(88,196,221,0.28)' }}>
        {WIRES.map((w) => (
          <button key={w} type="button" onClick={() => setWire(w)} style={{ padding: '5px 10px', borderRadius: 6, border: 'none', cursor: 'pointer', fontSize: 12, background: wire === w ? '#58C4DD' : 'transparent', color: wire === w ? '#0A0D12' : '#E6E2D8' }}>{w}</button>
        ))}
      </div>
    </div>
  )
}
