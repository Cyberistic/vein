// Runner 2: Real `@xyflow/react` v13 properly tuned to React Flow best practices:
// - `onlyRenderVisibleElements={true}` (viewport virtualization enabled)
// - `React.memo` minimal flat custom node (zero shadows/nested bloat)
// - Stable top-level `NODE_TYPES` & callbacks
// - Targeted single-node immutable update so `React.memo` skips untouched siblings

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { type BenchScene, NODE_H, NODE_W } from '../scene';
import type { RunnerHandle } from '../types';

interface TunedNodeData extends Record<string, unknown> {
  readonly title: string;
  readonly value: number;
  readonly group: number;
}

type TunedFlowNode = Node<TunedNodeData, 'tuned'>;

const GROUP_COLORS = ['#dc1f3a', '#d4a94e', '#4b8fd6', '#6fd3a7'] as const;

const TunedNode = memo(function TunedNode({ data }: NodeProps<TunedFlowNode>) {
  const accent = GROUP_COLORS[data.group & 3] ?? '#dc1f3a';
  return (
    <div
      className="rf-tuned-node"
      style={{ width: NODE_W, height: NODE_H, borderLeftColor: accent }}
      data-node-val={data.value}
    >
      <Handle type="target" position={Position.Left} className="rf-handle" />
      <div className="rf-title">{data.title}</div>
      <div className="rf-val">val: {data.value}</div>
      <Handle type="source" position={Position.Right} className="rf-handle" />
    </div>
  );
});

const NODE_TYPES = { tuned: TunedNode };
const DEFAULT_VIEWPORT = { x: 40, y: 40, zoom: 0.72 };

interface InnerProps {
  readonly scene: BenchScene;
  readonly onReady: (handle: RunnerHandle) => void;
}

function ReactFlowInner({ scene, onReady }: InnerProps) {
  const rf = useReactFlow<TunedFlowNode, Edge>();
  const initialNodes = useMemo<TunedFlowNode[]>(
    () =>
      scene.nodes.map((n) => ({
        id: n.id,
        type: 'tuned',
        position: { x: n.x, y: n.y },
        data: { title: n.title, value: n.value, group: n.group },
        width: n.w,
        height: n.h,
      })),
    [scene],
  );
  const initialEdges = useMemo<Edge[]>(
    () =>
      scene.edges.map((e) => ({
        id: e.id,
        source: e.sourceId,
        target: e.targetId,
        type: 'straight',
      })),
    [scene],
  );

  const [nodes, setNodes] = useState<TunedFlowNode[]>(initialNodes);
  const [edges, setEdges] = useState<Edge[]>(initialEdges);
  const nodeZeroValRef = useRef<number>(scene.nodes[0]?.value ?? 0);

  useEffect(() => {
    setNodes(initialNodes);
    setEdges(initialEdges);
    nodeZeroValRef.current = scene.nodes[0]?.value ?? 0;
  }, [initialNodes, initialEdges, scene]);

  useEffect(() => {
    const handle: RunnerHandle = {
      setViewport: (cam) => {
        rf.setViewport({ x: cam.x, y: cam.y, zoom: cam.zoom }, { duration: 0 });
        return document.querySelectorAll('.react-flow__node').length;
      },
      editNodeZero: (nextValue) => {
        nodeZeroValRef.current = nextValue;
        setNodes((prev) => {
          const first = prev[0];
          if (!first) return prev;
          const next = prev.slice();
          next[0] = {
            ...first,
            data: { ...first.data, value: nextValue },
          };
          return next;
        });
      },
      readNodeZeroValue: () => {
        const el = document.querySelector('[data-id="n0"] .rf-tuned-node');
        if (el) {
          const attr = el.getAttribute('data-node-val');
          if (attr !== null) return Number(attr);
        }
        return nodeZeroValRef.current;
      },
    };
    onReady(handle);
  }, [rf, onReady]);

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={NODE_TYPES}
      defaultViewport={DEFAULT_VIEWPORT}
      onlyRenderVisibleElements={true}
      nodesDraggable={true}
      nodesConnectable={false}
      elementsSelectable={false}
      edgesFocusable={false}
      nodesFocusable={false}
      elevateNodesOnSelect={false}
      minZoom={0.05}
      maxZoom={4}
      proOptions={{ hideAttribution: true }}
    />
  );
}

interface ReactFlowRunnerProps {
  readonly scene: BenchScene;
  readonly onReady: (handle: RunnerHandle) => void;
}

export function ReactFlowRunner({ scene, onReady }: ReactFlowRunnerProps) {
  return (
    <div className="rf-host">
      <ReactFlowProvider>
        <ReactFlowInner scene={scene} onReady={onReady} />
      </ReactFlowProvider>
    </div>
  );
}
