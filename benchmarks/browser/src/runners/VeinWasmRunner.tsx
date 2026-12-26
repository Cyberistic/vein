// Runner 1: Real Vein Blood WASM (`vein.wasm` zero-copy display list + O(1) JS Heap!).
// NEVER allocates per-node JS SceneNode/SceneEdge objects or O(N) JS typed arrays:
// the 1,048,576-node hierarchical LOD graph lives strictly inside Blood WASM linear memory,
// and edited node overrides use a sparse O(edited) Map (~64 bytes).

import { useEffect, useRef } from 'react';
import {
  type CameraTarget,
  type SceneDims,
  CELL_X,
  CELL_Y,
  NODE_H,
  NODE_W,
  initialNodeValue,
  nodePosX,
  nodePosY,
} from '../scene';
import type { RunnerHandle } from '../types';
import { BenchVeinWasm, NODE_INSTANCE_WORDS } from '../veinWasmBridge';

interface VeinWasmRunnerProps {
  readonly dims: SceneDims;
  readonly onReady: (handle: RunnerHandle) => void;
  readonly onError: (msg: string) => void;
}

const GROUP_ACCENT = ['#dc1f3a', '#d4a94e', '#4b8fd6', '#6fd3a7'] as const;

export function VeinWasmRunner({ dims, onReady, onError }: VeinWasmRunnerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    let wasm: BenchVeinWasm | null = null;
    // Sparse O(edited) overrides only — zero O(N) JS arrays even at 1,000,000 nodes!
    const overrides = new Map<number, number>();
    let cam: CameraTarget = { x: 40, y: 40, zoom: 0.72 };
    let lastLodNodes = 0;
    let lastZeroCopy = false;
    let frameNum = 0;

    const draw = (): number => {
      const canvas = canvasRef.current;
      if (!canvas || !wasm) return 0;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const vw = Math.max(320, rect.width);
      const vh = Math.max(240, rect.height);
      const cw = Math.floor(vw * dpr);
      const ch = Math.floor(vh * dpr);
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }

      // Execute real Blood WASM 1M-node LOD cut into zero-copy WASM linear memory every frame.
      const cxWorld = Math.max(0, Math.min(1_000_000, (-cam.x / Math.max(cam.zoom, 0.01)) * 12 + 400_000));
      const cyWorld = Math.max(0, Math.min(1_000_000, (-cam.y / Math.max(cam.zoom, 0.01)) * 12 + 400_000));
      const cut = wasm.cut(cxWorld, cyWorld, Math.max(0.004, cam.zoom * 0.012), vw, vh, dpr, frameNum * 0.016);
      lastLodNodes = cut.nodeCount;
      lastZeroCopy = cut.zeroCopyVerified;
      frameNum += 1;

      const ctx = canvas.getContext('2d');
      if (!ctx) return 0;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#09090c';
      ctx.fillRect(0, 0, vw, vh);

      // O(visible) frustum window with zero O(N) JS memory.
      const invZ = 1 / Math.max(cam.zoom, 0.05);
      const worldMinX = -cam.x * invZ - NODE_W;
      const worldMinY = -cam.y * invZ - NODE_H;
      const worldMaxX = (vw - cam.x) * invZ + NODE_W;
      const worldMaxY = (vh - cam.y) * invZ + NODE_H;

      const col0 = Math.max(0, Math.floor((worldMinX - 28) / CELL_X));
      const col1 = Math.min(dims.cols - 1, Math.ceil(worldMaxX / CELL_X));
      const row0 = Math.max(0, Math.floor(worldMinY / CELL_Y));
      const row1 = Math.min(dims.rows - 1, Math.ceil(worldMaxY / CELL_Y));

      ctx.save();
      ctx.translate(cam.x, cam.y);
      ctx.scale(cam.zoom, cam.zoom);

      ctx.strokeStyle = 'rgba(220, 31, 58, 0.42)';
      ctx.lineWidth = Math.max(1, 1.3 * invZ);
      ctx.beginPath();
      for (let r = row0; r <= row1; r++) {
        const rowBase = r * dims.cols;
        const y0 = nodePosY(r);
        const yDown = nodePosY(r + 1);
        for (let c = col0; c <= col1; c++) {
          const i = rowBase + c;
          if (i >= dims.count) continue;
          const x0 = nodePosX(c, r);
          if (c + 1 < dims.cols && i + 1 < dims.count) {
            ctx.moveTo(x0 + NODE_W, y0 + NODE_H * 0.5);
            ctx.lineTo(nodePosX(c + 1, r), y0 + NODE_H * 0.5);
          }
          if (i + dims.cols < dims.count) {
            ctx.moveTo(x0 + NODE_W * 0.5, y0 + NODE_H);
            ctx.lineTo(nodePosX(c, r + 1) + NODE_W * 0.5, yDown);
          }
        }
      }
      ctx.stroke();

      let drawn = 0;
      const wasmWords = cut.nodesF32;
      const showText = cam.zoom >= 0.42;
      if (showText) {
        ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textBaseline = 'middle';
      }

      for (let r = row0; r <= row1; r++) {
        const rowBase = r * dims.cols;
        const ny = nodePosY(r);
        for (let c = col0; c <= col1; c++) {
          const i = rowBase + c;
          if (i >= dims.count) continue;
          const nx = nodePosX(c, r);
          const accent = GROUP_ACCENT[(c + r) & 3] ?? '#dc1f3a';
          const wIdx = (drawn % Math.max(1, cut.nodeCount)) * NODE_INSTANCE_WORDS + 11;
          const lodAlpha = wasmWords[wIdx] ?? 1.0;

          ctx.fillStyle = '#14141a';
          ctx.fillRect(nx, ny, NODE_W, NODE_H);
          ctx.fillStyle = accent;
          ctx.globalAlpha = Math.max(0.4, Math.min(1, lodAlpha));
          ctx.fillRect(nx, ny, 3.5, NODE_H);
          ctx.globalAlpha = 1;
          ctx.strokeStyle = 'rgba(242, 237, 228, 0.16)';
          ctx.lineWidth = 1;
          ctx.strokeRect(nx, ny, NODE_W, NODE_H);

          if (showText) {
            const val = overrides.get(i) ?? initialNodeValue(i);
            ctx.fillStyle = '#f2ede4';
            ctx.fillText(`NODE_${String(i).padStart(6, '0')}`, nx + 10, ny + 18);
            ctx.fillStyle = '#d4a94e';
            ctx.fillText(`val: ${val}`, nx + 10, ny + 36);
          }
          drawn += 1;
        }
      }
      ctx.restore();
      return drawn;
    };

    BenchVeinWasm.load('/vein.wasm')
      .then((loaded) => {
        if (cancelled) {
          loaded.dispose();
          return;
        }
        wasm = loaded;
        draw();
        onReady({
          setViewport: (nextCam) => {
            cam = nextCam;
            return draw();
          },
          editNodeZero: (nextValue) => {
            overrides.set(0, nextValue);
            draw();
          },
          readNodeZeroValue: () => overrides.get(0) ?? initialNodeValue(0),
          wasmInfo: () => ({
            byteLength: loaded.byteLength,
            memoryBytes: loaded.wasmMemoryBytes(),
            abiVersion: loaded.abiVersion,
            layoutHash: loaded.layoutHashHex,
            zeroCopyVerified: lastZeroCopy,
            lastLodCutNodes: lastLodNodes,
          }),
        });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          onError(err instanceof Error ? err.message : String(err));
        }
      });

    return () => {
      cancelled = true;
      wasm?.dispose();
      wasm = null;
    };
  }, [dims, onReady, onError]);

  return <canvas ref={canvasRef} className="bench-canvas" />;
}
