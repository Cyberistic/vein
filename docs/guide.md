# Vein Guide

## Quick start

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood check && blood lint && blood test   # engine
sh scripts/verify-packages.sh             # @vein/* JS packages
sh scripts/build-showcase-site.sh         # every demo as one static site
```

Run any example:

```sh
cd examples/minimal-starter && nub install && nub run dev
```

## React

```tsx
import { VeinFlow } from '@vein/react'

<VeinFlow
  theme="manim"
  background="dots"
  nodes={nodes}
  edges={edges}
  onNodesChange={onNodesChange}
  onConnect={onConnect}
/>
```

Put `data.subgraph` on a node to make it a portal you can zoom into. The full 78-line version lives in [`examples/minimal-starter`](../examples/minimal-starter/src/App.tsx).

## Layout

```text
packages/*   pure Blood engine (graph, spatial, lod, layout, routing, exec, crdt, sync, render, ...)
js/*         thin TS adapters: @vein/wasm, @vein/core, @vein/react, @vein/gl3d, @vein/sync
apps/*       showcase site, studio, MCP server, trailer
examples/*   runnable demos
```

| Package | Role |
|---|---|
| `core` | Handles, math, clock/RNG effects |
| `schema` | Typed ports and the `.vn` graph DSL |
| `graph` | SoA graph store and CSR snapshots |
| `spatial` | BVH index and hit-testing |
| `lod` | Cluster tree and level-of-detail cuts |
| `layout` | Layered, tree, and force layouts |
| `routing` | Obstacle-avoiding edge routing |
| `exec` | Reactive graphs and circuit simulation |
| `crdt` / `sync` | Multiplayer ops and viewport subscriptions |
| `session` | Camera, gestures, undo/redo |
| `render` / `render3d` | Zero-copy draw lists, 3D meshes, PBR |
| `abi` / `abi_core` | C and WebAssembly exports |
| `mcp` | MCP server over the graph kernels |
| `verify` | Property tests and parity suites |
| `cpu6502`, `dsp`, `state`, `pcb`, `city`, `fluid`, `cnn`, `demos` | Domain kernels behind the examples |

## Examples

| Example | Shows |
|---|---|
| `minimal-starter` | Smallest React app |
| `react-flow-dropin` | Drop-in replacement for React Flow |
| `riemann-lean-graph` | 175K Lean modules, 900K edges |
| `n8n-workflow`, `agent-flow` | Workflow editors |
| `shader-nodes`, `shaderball`, `color-grade-nodes` | Shader and grading graphs |
| `cpu-doom`, `cpu-fault-lab` | Gate-level CPUs |
| `esp32-pcb` | Schematic → routed PCB → 3D board |
| `eurorack-synth` | Modular audio synth |
| `life-city`, `city-builder` | City simulations |
| `state-markov`, `git-dag-timetravel`, `neural-transformer` | Statecharts, DAGs, attention |
| `manim-graph`, `transitions-studio`, `vascular-intro`, `blood-compiler-explainer` | Motion and transitions |
| `mcp-workbench` | MCP tool playground |

## MCP server

```sh
blood build apps/vein-mcp
```

A stdio JSON-RPC MCP server exposing graph, layout, routing, and DRC tools.

## Performance

Numbers and how they were measured are in [`benchmarks/README.md`](../benchmarks/README.md).
