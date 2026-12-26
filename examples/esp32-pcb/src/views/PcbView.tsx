// Manim-Grade 2D FR-4 Copper PCB Layout Canvas powered by live Blood WASM Capacity-Mesh Autorouter.
// Displays live CapacityMesh cells colored by congestion, 3b1b F.Cu (#FC6255) & B.Cu (#58C4DD) 45° traces,
// plated vias, and real-time Before -> After optimization receipts.

import { useEffect, useRef, useState, useCallback } from 'react';
import type { Esp32Board, PcbTrace, PcbVia } from '../esp32Board';
import type { CapacityMeshCell, PcbStageMetrics, PcbTheme, PcbWasmSnapshot } from '../wasm/pcbWasm';

interface PcbViewProps {
  readonly board: Esp32Board;
  readonly theme: PcbTheme;
  readonly traces: readonly PcbTrace[];
  readonly vias: readonly PcbVia[];
  readonly meshCells: readonly CapacityMeshCell[];
  readonly wasmSnapshot: PcbWasmSnapshot | null;
  readonly wasmReady: boolean;
  readonly selectedCompId: string | null;
  readonly selectedNet: string | null;
  readonly onSelectComponent: (id: string | null) => void;
  readonly onSelectNet: (net: string | null) => void;
  readonly onMovePcbComponent: (compId: string, pcbX: number, pcbY: number) => void;
  readonly onCommitPcbMove: () => void;
  readonly onAutoroute: () => void;
  readonly onOptimize: () => void;
  readonly onMatchUsb: () => void;
  readonly fitTrigger: number;
}

interface ViewTransform {
  x: number;
  y: number;
  scale: number; // px per mm
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function deltaBadge(base: number | undefined, cur: number, unit = '', decimals = 1): string | null {
  if (base === undefined) return null;
  const diff = cur - base;
  if (Math.abs(diff) < 1e-4) return null;
  const sign = diff > 0 ? '+' : '−';
  return `${sign}${Math.abs(diff).toFixed(decimals)}${unit}`;
}

export function PcbView({
  board,
  theme,
  traces,
  vias,
  meshCells,
  wasmSnapshot,
  wasmReady,
  selectedCompId,
  selectedNet,
  onSelectComponent,
  onSelectNet,
  onMovePcbComponent,
  onCommitPcbMove,
  onAutoroute,
  onOptimize,
  onMatchUsb,
  fitTrigger,
}: PcbViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const tfRef = useRef<ViewTransform>({ x: 0, y: 0, scale: 16 });
  const dragRef = useRef<{
    mode: 'none' | 'pan' | 'comp';
    moved: boolean;
    sx: number;
    sy: number;
    ox: number;
    oy: number;
    compId: string | null;
    compStartX: number;
    compStartY: number;
  }>({ mode: 'none', moved: false, sx: 0, sy: 0, ox: 0, oy: 0, compId: null, compStartX: 0, compStartY: 0 });

  const [showFCu, setShowFCu] = useState(true);
  const [showBCu, setShowBCu] = useState(true);
  const [showMesh, setShowMesh] = useState(true);
  const [showSilk, setShowSilk] = useState(true);
  const [showPads, setShowPads] = useState(true);

  const fitView = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(100, rect.width);
    const h = Math.max(100, rect.height);
    const scale = Math.min((w - 110) / board.widthMm, (h - 175) / board.heightMm);
    tfRef.current = {
      scale,
      x: (w - board.widthMm * scale) * 0.5,
      y: (h - board.heightMm * scale) * 0.5 + 12,
    };
  }, [board.widthMm, board.heightMm]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const cw = Math.max(1, Math.floor(rect.width * dpr));
    const ch = Math.max(1, Math.floor(rect.height * dpr));
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dark = theme === 'blackboard';
    const bgHex = dark ? '#0A0D12' : '#FAF8F3';
    const ink = dark ? '#ECEFF4' : '#181C24';
    const muted = dark ? '#8B95A7' : '#5E6674';
    const fcuCol = dark ? '#FC6255' : '#C93D33';
    const bcuCol = dark ? '#58C4DD' : '#1D728C';
    const goldCol = dark ? '#F0AC5F' : '#B56C18';

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, rect.width, rect.height);

    const tf = tfRef.current;

    // Crisp zoom-synchronized standard dotted canvas background
    const dotStep = Math.max(12, 2.0 * tf.scale);
    const ox = ((tf.x % dotStep) + dotStep) % dotStep;
    const oy = ((tf.y % dotStep) + dotStep) % dotStep;
    const dotR = Math.max(0.75, Math.min(1.3, 0.95 * Math.sqrt(tf.scale / 14)));
    ctx.fillStyle = dark ? 'rgba(236, 239, 244, 0.16)' : 'rgba(24, 28, 36, 0.16)';
    ctx.beginPath();
    for (let sx = ox; sx < rect.width; sx += dotStep) {
      for (let sy = oy; sy < rect.height; sy += dotStep) {
        ctx.moveTo(sx + dotR, sy);
        ctx.arc(sx, sy, dotR, 0, Math.PI * 2);
      }
    }
    ctx.fill();

    ctx.save();
    ctx.translate(tf.x, tf.y);
    ctx.scale(tf.scale, tf.scale);

    // Matte FR-4 substrate
    ctx.fillStyle = dark ? '#10151F' : '#F3EEE3';
    ctx.beginPath();
    ctx.roundRect(0, 0, board.widthMm, board.heightMm, 1.4);
    ctx.fill();

    // Live Blood WASM Capacity-Mesh Congestion Overlay!
    if (showMesh && meshCells.length > 0) {
      for (const cell of meshCells) {
        if (cell.layer === 'B.Cu') continue; // Show F.Cu adaptive quadtree cells cleanly
        const cwMm = cell.x1 - cell.x0;
        const chMm = cell.y1 - cell.y0;
        if (cwMm <= 0 || chMm <= 0) continue;
        const ratio = cell.blocked ? 1 : cell.demand / Math.max(1, cell.capacity);
        if (cell.blocked) {
          ctx.fillStyle = dark ? 'rgba(252, 98, 85, 0.13)' : 'rgba(201, 61, 51, 0.10)';
        } else if (ratio >= 0.75) {
          ctx.fillStyle = dark ? 'rgba(240, 172, 95, 0.18)' : 'rgba(181, 108, 24, 0.14)';
        } else if (cell.demand > 0) {
          ctx.fillStyle = dark ? 'rgba(88, 196, 221, 0.11)' : 'rgba(29, 114, 140, 0.09)';
        } else {
          ctx.fillStyle = dark ? 'rgba(88, 196, 221, 0.03)' : 'rgba(29, 114, 140, 0.025)';
        }
        ctx.fillRect(cell.x0, cell.y0, cwMm, chMm);
        ctx.strokeStyle = dark ? 'rgba(88, 196, 221, 0.22)' : 'rgba(29, 114, 140, 0.22)';
        ctx.lineWidth = 0.75 / tf.scale;
        ctx.strokeRect(cell.x0, cell.y0, cwMm, chMm);
      }
    }

    // RF Antenna keepout hatch (only when an ESP32-S3 MCU is present on the board)
    const hasMcu = board.components.some((c) => c.schKind === 'mcu');
    if (hasMcu) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(47.2, 5.0, 6.5, 18.0);
      ctx.clip();
      ctx.strokeStyle = dark ? 'rgba(252, 98, 85, 0.26)' : 'rgba(201, 61, 51, 0.22)';
      ctx.lineWidth = 0.14;
      for (let k = -24; k < 30; k += 1.2) {
        ctx.beginPath();
        ctx.moveTo(47.2 + k, 5.0);
        ctx.lineTo(47.2 + k + 18.0, 23.0);
        ctx.stroke();
      }
      ctx.restore();
      ctx.strokeStyle = dark ? 'rgba(252, 98, 85, 0.44)' : 'rgba(201, 61, 51, 0.42)';
      ctx.lineWidth = 0.11;
      ctx.strokeRect(47.2, 5.0, 6.5, 18.0);
    }

    // Edge.Cuts gold board outline
    ctx.strokeStyle = goldCol;
    ctx.lineWidth = 0.22;
    ctx.beginPath();
    ctx.roundRect(0, 0, board.widthMm, board.heightMm, 1.4);
    ctx.stroke();

    // Dimension callouts
    ctx.fillStyle = muted;
    ctx.font = '500 1.15px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${board.widthMm.toFixed(1)} mm`, board.widthMm * 0.5, -1.2);
    ctx.save();
    ctx.translate(-1.6, board.heightMm * 0.5);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(`${board.heightMm.toFixed(1)} mm`, 0, 0);
    ctx.restore();

    // Draw live Blood WASM 45° copper traces on B.Cu then F.Cu
    const drawTraces = (layer: 'F.Cu' | 'B.Cu', baseColor: string) => {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const t of traces) {
        if (t.layer !== layer) continue;
        const hot = selectedNet === t.net;
        const isUsb = t.net === 'USB_DP' || t.net === 'USB_DN';
        const dim = selectedNet !== null && !hot;
        ctx.strokeStyle = hot ? ink : isUsb ? (dark ? '#F8C854' : '#B56C18') : baseColor;
        ctx.globalAlpha = dim ? 0.2 : layer === 'B.Cu' ? 0.84 : 0.96;
        ctx.lineWidth = hot ? t.widthMm * 1.45 : isUsb ? Math.max(0.28, t.widthMm * 1.15) : t.widthMm;
        ctx.beginPath();
        for (let i = 0; i < t.points.length; i++) {
          const p = t.points[i];
          if (!p) continue;
          if (i === 0) ctx.moveTo(p[0], p[1]);
          else ctx.lineTo(p[0], p[1]);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1.0;
    };

    if (showBCu) drawTraces('B.Cu', bcuCol);
    if (showFCu) drawTraces('F.Cu', fcuCol);

    // Plated through-hole vias
    for (const v of vias) {
      const hot = selectedNet === v.net;
      ctx.fillStyle = hot ? ink : goldCol;
      ctx.beginPath();
      ctx.arc(v.x, v.y, v.outerMm * 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = bgHex;
      ctx.beginPath();
      ctx.arc(v.x, v.y, v.drillMm * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Component footprints, ENIG pads & silkscreen
    for (const c of board.components) {
      const isSel = selectedCompId === c.id;
      const hasNet = selectedNet !== null && c.pins.some((p) => p.net === selectedNet);

      ctx.fillStyle = isSel
        ? dark ? 'rgba(88, 196, 221, 0.16)' : 'rgba(29, 114, 140, 0.12)'
        : hasNet
          ? dark ? 'rgba(240, 172, 95, 0.14)' : 'rgba(181, 108, 24, 0.10)'
          : dark ? 'rgba(236, 239, 244, 0.03)' : 'rgba(24, 28, 36, 0.035)';
      ctx.fillRect(c.pcbX - c.bodyW * 0.5, c.pcbY - c.bodyH * 0.5, c.bodyW, c.bodyH);

      if (showPads) {
        for (const p of c.pins) {
          const px = c.pcbX + p.padDx;
          const py = c.pcbY + p.padDy;
          const padHot = selectedNet === p.net;
          ctx.fillStyle = padHot ? ink : goldCol;
          if (p.drillMm) {
            ctx.beginPath();
            ctx.arc(px, py, p.padW * 0.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = bgHex;
            ctx.beginPath();
            ctx.arc(px, py, p.drillMm * 0.5, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.fillRect(px - p.padW * 0.5, py - p.padH * 0.5, p.padW, p.padH);
          }
        }
      }

      if (showSilk) {
        ctx.strokeStyle = isSel ? bcuCol : hasNet ? goldCol : dark ? 'rgba(236, 239, 244, 0.52)' : 'rgba(24, 28, 36, 0.45)';
        ctx.lineWidth = isSel ? 0.24 : 0.12;
        ctx.strokeRect(c.pcbX - c.bodyW * 0.5, c.pcbY - c.bodyH * 0.5, c.bodyW, c.bodyH);

        ctx.fillStyle = isSel ? bcuCol : ink;
        const fontSize = c.bodyW < 3 ? 0.85 : 1.3;
        ctx.font = `600 ${fontSize}px "STIX Two Text", Georgia, serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (c.schKind === 'mcu') {
          ctx.fillText(`${c.id} · ${c.value}`, c.pcbX - 2.6, c.pcbY - 1.0);
          ctx.fillStyle = muted;
          ctx.font = '400 0.88px "IBM Plex Mono", monospace';
          ctx.fillText('18 × 25.5 mm', c.pcbX - 2.6, c.pcbY + 1.1);
          ctx.fillStyle = fcuCol;
          ctx.fillText('ANT', 50.4, c.pcbY);
        } else if (c.schKind !== 'header') {
          ctx.fillText(c.id, c.pcbX, c.pcbY);
        }
      }
    }

    ctx.restore();
  }, [board, theme, traces, vias, meshCells, selectedCompId, selectedNet, showFCu, showBCu, showMesh, showSilk, showPads]);

  useEffect(() => {
    fitView();
    draw();
  }, [fitView, fitTrigger]);

  useEffect(() => {
    draw();
  }, [draw]);

  useEffect(() => {
    const onResize = () => draw();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [draw]);

  // Non-passive wheel zoom
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const tf = tfRef.current;
      const factor = e.deltaY < 0 ? 1.14 : 0.88;
      const nextScale = Math.max(6, Math.min(72, tf.scale * factor));
      const ratio = nextScale / tf.scale;
      tfRef.current = {
        scale: nextScale,
        x: mx - (mx - tf.x) * ratio,
        y: my - (my - tf.y) * ratio,
      };
      draw();
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [draw]);

  const screenToMm = (clientX: number, clientY: number): readonly [number, number] => {
    const canvas = canvasRef.current;
    if (!canvas) return [0, 0];
    const rect = canvas.getBoundingClientRect();
    const tf = tfRef.current;
    return [(clientX - rect.left - tf.x) / tf.scale, (clientY - rect.top - tf.y) / tf.scale];
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const [mx, my] = screenToMm(e.clientX, e.clientY);
    const hits = board.components
      .filter(
        (c) =>
          Math.abs(mx - c.pcbX) <= c.bodyW * 0.5 + 0.6 &&
          Math.abs(my - c.pcbY) <= c.bodyH * 0.5 + 0.6,
      )
      .sort((a, b) => a.bodyW * a.bodyH - b.bodyW * b.bodyH);

    if (hits[0]) {
      onSelectComponent(hits[0].id);
      dragRef.current = {
        mode: 'comp',
        moved: false,
        sx: e.clientX,
        sy: e.clientY,
        ox: tfRef.current.x,
        oy: tfRef.current.y,
        compId: hits[0].id,
        compStartX: hits[0].pcbX,
        compStartY: hits[0].pcbY,
      };
      return;
    }

    dragRef.current = {
      mode: 'pan',
      moved: false,
      sx: e.clientX,
      sy: e.clientY,
      ox: tfRef.current.x,
      oy: tfRef.current.y,
      compId: null,
      compStartX: 0,
      compStartY: 0,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    if (d.mode === 'comp' && d.compId) {
      const dxMm = (e.clientX - d.sx) / tfRef.current.scale;
      const dyMm = (e.clientY - d.sy) / tfRef.current.scale;
      if (Math.hypot(dxMm, dyMm) > 0.25) d.moved = true;
      onMovePcbComponent(d.compId, d.compStartX + dxMm, d.compStartY + dyMm);
      return;
    }
    if (d.mode !== 'pan') return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (Math.hypot(dx, dy) > 3) d.moved = true;
    tfRef.current = { ...tfRef.current, x: d.ox + dx, y: d.oy + dy };
    draw();
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    const wasMode = d.mode;
    const wasMoved = d.moved;
    d.mode = 'none';
    d.compId = null;
    if (wasMode === 'comp') {
      if (wasMoved) onCommitPcbMove();
      return;
    }
    if (wasMoved) return;

    const [mx, my] = screenToMm(e.clientX, e.clientY);
    const hits = board.components
      .filter(
        (c) =>
          Math.abs(mx - c.pcbX) <= c.bodyW * 0.5 + 0.5 &&
          Math.abs(my - c.pcbY) <= c.bodyH * 0.5 + 0.5,
      )
      .sort((a, b) => a.bodyW * a.bodyH - b.bodyW * b.bodyH);

    if (hits[0]) {
      onSelectComponent(hits[0].id);
      return;
    }

    let bestNet: string | null = null;
    let bestDist = 0.85;
    for (const t of traces) {
      if ((t.layer === 'F.Cu' && !showFCu) || (t.layer === 'B.Cu' && !showBCu)) continue;
      for (let i = 0; i < t.points.length - 1; i++) {
        const a = t.points[i];
        const b = t.points[i + 1];
        if (!a || !b) continue;
        const dist = distToSegment(mx, my, a[0], a[1], b[0], b[1]);
        if (dist < bestDist) {
          bestDist = dist;
          bestNet = t.net;
        }
      }
    }
    if (bestNet) onSelectNet(bestNet);
    else {
      onSelectComponent(null);
      onSelectNet(null);
    }
  };

  const m: PcbStageMetrics | null = wasmSnapshot?.metrics ?? null;
  const base: PcbStageMetrics | null = wasmSnapshot?.baseline ?? null;
  const copperDelta = m ? deltaBadge(m.copperBeforeMm || base?.totalCopperMm, m.totalCopperMm, ' mm', 1) : null;
  const viaDelta = m ? deltaBadge(m.viasBefore || base?.viaCount, m.viaCount, '', 0) : null;
  const bendChanged = m !== null && m.bend90Before > m.bend90Now;
  const skewChanged = m !== null && m.usbSkewBeforeMm > m.usbSkewAfterMm + 0.001;

  return (
    <div className="canvas-stage">
      <canvas
        ref={canvasRef}
        className="eda-canvas"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
      />

      {/* Top-Left Layer & Capacity-Mesh Overlay Toggles */}
      <div className="layer-bar">
        <button type="button" className={`layer-chip ${showMesh ? 'on' : ''}`} data-testid="toggle-mesh" onClick={() => setShowMesh((v) => !v)}>
          <i style={{ background: '#58C4DD' }} /> Capacity Mesh
        </button>
        <button type="button" className={`layer-chip ${showFCu ? 'on' : ''}`} onClick={() => setShowFCu((v) => !v)}>
          <i style={{ background: '#FC6255' }} /> F.Cu
        </button>
        <button type="button" className={`layer-chip ${showBCu ? 'on' : ''}`} onClick={() => setShowBCu((v) => !v)}>
          <i style={{ background: '#58C4DD' }} /> B.Cu
        </button>
        <button type="button" className={`layer-chip ${showPads ? 'on' : ''}`} onClick={() => setShowPads((v) => !v)}>
          <i style={{ background: '#F0AC5F' }} /> Pads
        </button>
        <button type="button" className={`layer-chip ${showSilk ? 'on' : ''}`} onClick={() => setShowSilk((v) => !v)}>
          <i style={{ background: '#ECEFF4' }} /> Silk
        </button>
      </div>

      {/* Top-Right Blood WASM Capacity-Mesh Pipeline Actions */}
      <div className="router-bar">
        <button
          type="button"
          data-testid="btn-autoroute"
          className={`router-btn ${wasmSnapshot?.stage === 'autorouted' ? 'active' : ''}`}
          disabled={!wasmReady}
          onClick={onAutoroute}
        >
          Autoroute (Capacity Mesh)
        </button>
        <button
          type="button"
          data-testid="btn-optimize"
          className={`router-btn ${wasmSnapshot?.stage === 'optimized' ? 'active' : ''}`}
          disabled={!wasmReady}
          onClick={onOptimize}
        >
          Optimize Traces
        </button>
        <button
          type="button"
          data-testid="btn-match-usb"
          className={`router-btn ${wasmSnapshot?.stage === 'matched' ? 'active' : ''}`}
          disabled={!wasmReady}
          onClick={onMatchUsb}
        >
          Match USB D+/D−
        </button>
      </div>

      {/* Bottom Whisper-Quiet Before -> After Optimization Receipt */}
      <div className="stage-legend">
        {m ? (
          <div className="receipt-bar" data-testid="pcb-receipt">
            <span className="receipt-item">
              Copper <strong>{m.totalCopperMm.toFixed(1)} mm</strong>
              {copperDelta && <em className="delta-good">{copperDelta}</em>}
            </span>
            <span className="receipt-sep">·</span>
            <span className="receipt-item">
              Vias <strong>{m.viaCount}</strong>
              {viaDelta && <em className="delta-good">{viaDelta}</em>}
            </span>
            <span className="receipt-sep">·</span>
            <span className="receipt-item">
              90° Bends{' '}
              <strong>
                {bendChanged ? `${m.bend90Before} → ${m.bend90Now}` : m.bend90Now}
              </strong>
            </span>
            <span className="receipt-sep">·</span>
            <span className="receipt-item">
              USB Skew{' '}
              <strong data-testid="usb-skew">
                {skewChanged
                  ? `${m.usbSkewBeforeMm.toFixed(2)} → ${m.usbSkewAfterMm.toFixed(3)} mm`
                  : `${m.usbSkewAfterMm.toFixed(3)} mm`}
              </strong>
            </span>
            <span className="receipt-sep">·</span>
            <span className="receipt-item">
              Mesh <strong>{m.meshCellCount} cells</strong>
            </span>
            <span className="receipt-sep">·</span>
            <span className="receipt-item ok">
              DRC <strong>{m.drcViolations}</strong>
            </span>
          </div>
        ) : (
          <span className="legend-pill">FR-4 2-Layer · 54.0 × 28.0 × 1.6 mm · ENIG Gold</span>
        )}
      </div>
    </div>
  );
}
