// Shared deterministic graph scene generator for all browser benchmark runners.
// - `computeSceneDims` provides O(1) 40-byte geometry descriptors (ZERO per-node JS objects)
//   for `vein-wasm` so 1k / 10k / 100k / 1M graphs live strictly in Blood WASM linear memory.
// - `generateScene` materializes standard JS SceneNode[] / SceneEdge[] arrays for
//   `react-flow-tuned` and `canvas2d-baseline`.

export type BenchScale = 1000 | 10000 | 100000 | 1000000;
export type RunnerId = 'vein-wasm' | 'react-flow-tuned' | 'canvas2d-baseline';

export interface SceneDims {
  readonly count: BenchScale;
  readonly cols: number;
  readonly rows: number;
  readonly worldW: number;
  readonly worldH: number;
}

export interface SceneNode {
  readonly id: string;
  readonly idx: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly title: string;
  readonly value: number;
  readonly group: number;
}

export interface SceneEdge {
  readonly id: string;
  readonly src: number;
  readonly dst: number;
  readonly sourceId: string;
  readonly targetId: string;
}

export interface BenchScene extends SceneDims {
  readonly nodes: readonly SceneNode[];
  readonly edges: readonly SceneEdge[];
  readonly posX: Float32Array;
  readonly posY: Float32Array;
  readonly values: Float64Array;
  readonly edgeSrc: Uint32Array;
  readonly edgeDst: Uint32Array;
}

export const NODE_W = 136;
export const NODE_H = 54;
export const CELL_X = 188;
export const CELL_Y = 96;

/** O(1) geometry descriptor — allocates ZERO per-node JS objects or typed arrays. */
export function computeSceneDims(count: BenchScale): SceneDims {
  const cols = Math.ceil(Math.sqrt(count * 1.4));
  const rows = Math.ceil(count / cols);
  return {
    count,
    cols,
    rows,
    worldW: cols * CELL_X + NODE_W,
    worldH: rows * CELL_Y + NODE_H,
  };
}

/** Deterministic initial node value matching `generateScene` without storing an array. */
export function initialNodeValue(idx: number): number {
  return (idx * 17 + 42) % 1000;
}

/** Deterministic node world X/Y coordinate matching `generateScene` identically. */
export function nodePosX(col: number, row: number): number {
  return col * CELL_X + (row & 1) * 28;
}

export function nodePosY(row: number): number {
  return row * CELL_Y;
}

export function generateScene(count: BenchScale): BenchScene {
  const dims = computeSceneDims(count);
  const { cols } = dims;
  const nodes: SceneNode[] = new Array(count);
  const posX = new Float32Array(count);
  const posY = new Float32Array(count);
  const values = new Float64Array(count);

  for (let i = 0; i < count; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = nodePosX(col, row);
    const y = nodePosY(row);
    const val = initialNodeValue(i);
    posX[i] = x;
    posY[i] = y;
    values[i] = val;
    nodes[i] = {
      id: `n${i}`,
      idx: i,
      x,
      y,
      w: NODE_W,
      h: NODE_H,
      title: `NODE_${String(i).padStart(5, '0')}`,
      value: val,
      group: (col + row) & 3,
    };
  }

  const edges: SceneEdge[] = [];
  for (let i = 0; i < count; i++) {
    const col = i % cols;
    if (col + 1 < cols && i + 1 < count) {
      edges.push({
        id: `e${i}_r`,
        src: i,
        dst: i + 1,
        sourceId: `n${i}`,
        targetId: `n${i + 1}`,
      });
    }
    if (i + cols < count) {
      edges.push({
        id: `e${i}_d`,
        src: i,
        dst: i + cols,
        sourceId: `n${i}`,
        targetId: `n${i + cols}`,
      });
    }
  }

  const edgeSrc = new Uint32Array(edges.length);
  const edgeDst = new Uint32Array(edges.length);
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    if (e) {
      edgeSrc[i] = e.src;
      edgeDst[i] = e.dst;
    }
  }

  return {
    ...dims,
    nodes,
    edges,
    posX,
    posY,
    values,
    edgeSrc,
    edgeDst,
  };
}

export interface CameraTarget {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

/** Deterministic 60-frame pan + zoom trajectory shared identically across all 3 runners. */
export function trajectoryAt(frame: number, dims: SceneDims): CameraTarget {
  const t = frame / 59;
  const zoom = 0.72 + 0.34 * Math.sin(t * Math.PI * 2);
  const maxPanX = Math.max(400, Math.min(dims.worldW * 0.35, 6400));
  const maxPanY = Math.max(300, Math.min(dims.worldH * 0.35, 4200));
  const x = -maxPanX * (0.1 + 0.45 * (1 - Math.cos(t * Math.PI * 2)));
  const y = -maxPanY * (0.1 + 0.45 * Math.sin(t * Math.PI));
  return { x, y, zoom };
}
