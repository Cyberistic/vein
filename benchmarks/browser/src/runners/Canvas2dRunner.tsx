// Runner 3: Neutral plain-JS Canvas2D baseline (linear frustum scan, no WASM, no React DOM).

import { useEffect, useRef } from 'react';
import { type BenchScene, type CameraTarget, NODE_H, NODE_W } from '../scene';
import type { RunnerHandle } from '../types';

interface Canvas2dRunnerProps {
  readonly scene: BenchScene;
  readonly onReady: (handle: RunnerHandle) => void;
}

const GROUP_ACCENT = ['#dc1f3a', '#d4a94e', '#4b8fd6', '#6fd3a7'] as const;

export function Canvas2dRunner({ scene, onReady }: Canvas2dRunnerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const values = new Float64Array(scene.values);
    let cam: CameraTarget = { x: 40, y: 40, zoom: 0.72 };

    const draw = (): number => {
      const canvas = canvasRef.current;
      if (!canvas) return 0;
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

      const ctx = canvas.getContext('2d');
      if (!ctx) return 0;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#0b0c10';
      ctx.fillRect(0, 0, vw, vh);

      const invZ = 1 / Math.max(cam.zoom, 0.05);
      const minX = -cam.x * invZ - NODE_W;
      const minY = -cam.y * invZ - NODE_H;
      const maxX = (vw - cam.x) * invZ + NODE_W;
      const maxY = (vh - cam.y) * invZ + NODE_H;

      ctx.save();
      ctx.translate(cam.x, cam.y);
      ctx.scale(cam.zoom, cam.zoom);

      // Plain linear frustum cull over edges.
      ctx.strokeStyle = 'rgba(130, 155, 195, 0.38)';
      ctx.lineWidth = Math.max(1, 1.3 * invZ);
      ctx.beginPath();
      const nEdges = scene.edgeSrc.length;
      for (let e = 0; e < nEdges; e++) {
        const s = scene.edgeSrc[e] ?? 0;
        const d = scene.edgeDst[e] ?? 0;
        const x0 = scene.posX[s] ?? 0;
        const y0 = scene.posY[s] ?? 0;
        const x1 = scene.posX[d] ?? 0;
        const y1 = scene.posY[d] ?? 0;
        if (
          (x0 < minX && x1 < minX) ||
          (x0 > maxX && x1 > maxX) ||
          (y0 < minY && y1 < minY) ||
          (y0 > maxY && y1 > maxY)
        ) {
          continue;
        }
        ctx.moveTo(x0 + NODE_W * 0.5, y0 + NODE_H * 0.5);
        ctx.lineTo(x1 + NODE_W * 0.5, y1 + NODE_H * 0.5);
      }
      ctx.stroke();

      // Plain linear frustum cull over nodes.
      let drawn = 0;
      const showText = cam.zoom >= 0.42;
      if (showText) {
        ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textBaseline = 'middle';
      }
      for (let i = 0; i < scene.count; i++) {
        const nx = scene.posX[i] ?? 0;
        const ny = scene.posY[i] ?? 0;
        if (nx < minX || nx > maxX || ny < minY || ny > maxY) continue;
        const accent = GROUP_ACCENT[i & 3] ?? '#4b8fd6';
        ctx.fillStyle = '#151720';
        ctx.fillRect(nx, ny, NODE_W, NODE_H);
        ctx.fillStyle = accent;
        ctx.fillRect(nx, ny, 3.5, NODE_H);
        ctx.strokeStyle = 'rgba(242, 237, 228, 0.14)';
        ctx.lineWidth = 1;
        ctx.strokeRect(nx, ny, NODE_W, NODE_H);
        if (showText) {
          ctx.fillStyle = '#e6e2d8';
          ctx.fillText(`NODE_${String(i).padStart(5, '0')}`, nx + 10, ny + 18);
          ctx.fillStyle = '#9aa7bd';
          ctx.fillText(`val: ${values[i] ?? 0}`, nx + 10, ny + 36);
        }
        drawn += 1;
      }

      ctx.restore();
      return drawn;
    };

    draw();
    onReady({
      setViewport: (nextCam) => {
        cam = nextCam;
        return draw();
      },
      editNodeZero: (nextValue) => {
        values[0] = nextValue;
        draw();
      },
      readNodeZeroValue: () => values[0] ?? 0,
    });
  }, [scene, onReady]);

  return <canvas ref={canvasRef} className="bench-canvas" />;
}
