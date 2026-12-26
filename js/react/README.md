# `@vein/react`

Zero-Effect React adapter over `@vein/core` + `@vein/wasm`, delivering a drop-in React Flow migration path backed by a unified zero-copy `DrawListView` canvas and bounded DOM lease overlays (`<= 32` mounted interactive nodes at any graph scale).

## 10-Line Migration from React Flow

Swap `@xyflow/react` for `@vein/react` — keep your `nodes`, `edges`, `onNodesChange`, and `onConnect` handlers intact:

```tsx
import { useState } from "react";
import { VeinFlow, type VeinEdge, type VeinNode } from "@vein/react";

const initialNodes: VeinNode[] = [
  { id: "src", position: { x: 80, y: 140 }, data: { label: "Sensor Input" } },
  { id: "alu", position: { x: 380, y: 140 }, data: { label: "Blood Kernel" } },
];
const initialEdges: VeinEdge[] = [{ id: "e1", source: "src", target: "alu", animated: true }];

export function App() {
  const [nodes, setNodes] = useState(initialNodes);
  const [edges, setEdges] = useState(initialEdges);
  return (
    <VeinFlow
      nodes={nodes}
      edges={edges}
      mode="3d"
      wasmSource="/vein.wasm"
      onNodesChange={(changes) =>
        setNodes((prev) =>
          prev.map((n) => {
            const move = changes.find((c) => c.type === "position" && c.id === n.id);
            return move && move.type === "position" ? { ...n, position: move.position } : n;
          }),
        )
      }
      onConnect={(c) => setEdges((prev) => [...prev, { id: `${c.source}-${c.target}`, ...c }])}
    />
  );
}
```

## Hooks

Inside `<VeinProvider wasmSource="/vein.wasm">` or `<VeinFlow>`:

- `useVeinEngine()` — `{ engine, loading, error }`
- `useVeinViewport()` — `{ viewport, setViewport }`
- `useVeinSelection()` — `{ selectedIds, selectNode, clearSelection, hoveredId, setHoveredId }`
