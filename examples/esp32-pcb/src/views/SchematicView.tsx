// Manim-Grade 2D EDA Schematic Canvas over the unified ESP32_BOARD graph.
// Features Blackboard & Paper themes, zoom-synced standard dotted canvas,
// true tscircuit-style active-low overbars (EN, RST, BOOT), and Cytoscape knockout net pills.

import { useEffect, useRef, useCallback, useState } from 'react';
import type { Esp32Board, ComponentDef, PinDef } from '../esp32Board';
import type { PcbTheme } from '../wasm/pcbWasm';
import {
  PART_CATALOG,
  buildOrthogonalWire,
  pinAnchor,
  snapGrid,
  type ErcReport,
  type PinRef,
} from '../schematicBuilder';

export type SchematicTool = 'select' | 'wire';

interface SchematicViewProps {
  readonly board: Esp32Board;
  readonly theme: PcbTheme;
  readonly erc: ErcReport;
  readonly canUndo: boolean;
  readonly pcbDirty: boolean;
  readonly selectedCompId: string | null;
  readonly selectedNet: string | null;
  readonly onSelectComponent: (id: string | null) => void;
  readonly onSelectNet: (net: string | null) => void;
  readonly onAddComponent: (catalogKey: string, schX?: number, schY?: number) => void;
  readonly onMoveComponent: (compId: string, schX: number, schY: number) => void;
  readonly onRotateComponent: (compId: string) => void;
  readonly onDeleteComponent: (compId: string) => void;
  readonly onConnectPins: (from: PinRef, to: PinRef, flipBend: boolean) => void;
  readonly onDisconnectNet: (net: string) => void;
  readonly onUndo: () => void;
  readonly onUpdatePcb: () => void;
  readonly fitTrigger: number;
}

interface ViewTransform {
  x: number;
  y: number;
  scale: number;
}

const SCH_BOUNDS = { minX: 40, minY: 20, maxX: 985, maxY: 710 };
const ACTIVE_LOW_NAMES = new Set(['EN', 'RST', 'BOOT', 'CS', 'IO0_BOOT']);

function manimNetColor(netName: string, theme: PcbTheme): string {
  const dark = theme === 'blackboard';
  if (netName === 'VBUS_5V' || netName === 'PWR_LED_A') return dark ? '#FC6255' : '#C93D33';
  if (netName === '3V3') return dark ? '#F0AC5F' : '#B56C18';
  if (netName === 'USB_DP' || netName === 'USB_DN') return dark ? '#F8C854' : '#A66F0A';
  if (netName === 'UART_TX' || netName === 'UART_RX') return dark ? '#58C4DD' : '#1D728C';
  if (netName === 'EN' || netName === 'IO0_BOOT') return dark ? '#9A72AC' : '#6F4985';
  if (netName === 'GND') return dark ? '#8B95A7' : '#5E6674';
  if (netName.startsWith('GPIO') || netName === 'IO48_LED') return dark ? '#83C167' : '#387D3B';
  return dark ? '#9BA5B8' : '#5E6674';
}

function drawTextWithOptionalOverbar(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  overbar: boolean,
  align: CanvasTextAlign,
  fontHeightPx: number,
  color: string,
): void {
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.fillText(text, x, y);
  if (!overbar) return;
  const w = ctx.measureText(text).width;
  let x0 = x;
  if (align === 'center') x0 = x - w * 0.5;
  else if (align === 'right') x0 = x - w;
  ctx.strokeStyle = color;
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(x0, y - fontHeightPx - 0.6);
  ctx.lineTo(x0 + w, y - fontHeightPx - 0.6);
  ctx.stroke();
}

function computeJunctions(board: Esp32Board): readonly (readonly [number, number, string])[] {
  const counts = new Map<string, { x: number; y: number; net: string; n: number }>();
  const add = (x: number, y: number, net: string) => {
    const key = `${x},${y},${net}`;
    const cur = counts.get(key);
    if (cur) cur.n += 1;
    else counts.set(key, { x, y, net, n: 1 });
  };
  for (const w of board.schWires) {
    for (const [x, y] of w.points) add(x, y, w.net);
  }
  const out: (readonly [number, number, string])[] = [];
  for (const v of counts.values()) {
    if (v.n >= 2) out.push([v.x, v.y, v.net]);
  }
  return out;
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function drawGndSymbol(ctx: CanvasRenderingContext2D, x: number, y: number, color: string) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y + 10);
  ctx.moveTo(x - 7.5, y + 10);
  ctx.lineTo(x + 7.5, y + 10);
  ctx.moveTo(x - 4.5, y + 14);
  ctx.lineTo(x + 4.5, y + 14);
  ctx.moveTo(x - 2, y + 18);
  ctx.lineTo(x + 2, y + 18);
  ctx.stroke();
}

function drawPowerFlag(ctx: CanvasRenderingContext2D, x: number, y: number, label: string, color: string) {
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y - 12);
  ctx.moveTo(x - 7, y - 12);
  ctx.lineTo(x + 7, y - 12);
  ctx.stroke();
  ctx.font = '500 9.5px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(label, x, y - 16);
}

function drawComponentSymbol(
  ctx: CanvasRenderingContext2D,
  c: ComponentDef,
  theme: PcbTheme,
  isSelected: boolean,
  selectedNet: string | null,
) {
  const dark = theme === 'blackboard';
  const hasActiveNet = selectedNet !== null && c.pins.some((p) => p.net === selectedNet);
  const blue = dark ? '#58C4DD' : '#1D728C';
  const gold = dark ? '#F0AC5F' : '#B56C18';
  const ink = dark ? '#ECEFF4' : '#181C24';
  const muted = dark ? '#8B95A7' : '#5E6674';
  const stroke = isSelected ? blue : hasActiveNet ? gold : dark ? 'rgba(236, 239, 244, 0.36)' : 'rgba(24, 28, 36, 0.36)';
  const fill = isSelected
    ? dark ? 'rgba(88, 196, 221, 0.12)' : 'rgba(29, 114, 140, 0.08)'
    : dark ? 'rgba(17, 22, 32, 0.94)' : 'rgba(255, 255, 255, 0.96)';

  ctx.save();
  ctx.translate(c.schX, c.schY);

  if (c.schKind === 'mcu' || c.schKind === 'usbc' || c.schKind === 'ldo' || c.schKind === 'uart' || c.schKind === 'header') {
    const hw = c.schW * 0.5;
    const hh = c.schH * 0.5;
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = isSelected ? 2.0 : 1.35;
    ctx.beginPath();
    ctx.roundRect(-hw, -hh, c.schW, c.schH, 7);
    ctx.fill();
    ctx.stroke();

    if (c.schKind === 'mcu') {
      ctx.fillStyle = dark ? 'rgba(88, 196, 221, 0.09)' : 'rgba(29, 114, 140, 0.07)';
      ctx.beginPath();
      ctx.roundRect(-hw + 1, -hh + 1, c.schW - 2, 24, [6, 6, 0, 0]);
      ctx.fill();
      ctx.strokeStyle = gold;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(hw - 30, -hh + 17);
      ctx.lineTo(hw - 30, -hh + 7);
      ctx.lineTo(hw - 22, -hh + 7);
      ctx.lineTo(hw - 22, -hh + 17);
      ctx.lineTo(hw - 14, -hh + 17);
      ctx.lineTo(hw - 14, -hh + 7);
      ctx.lineTo(hw - 7, -hh + 7);
      ctx.stroke();
    }

    // Editorial STIX Two Text designator & value
    ctx.fillStyle = isSelected ? blue : ink;
    ctx.font = '600 13px "STIX Two Text", Georgia, serif';
    ctx.textAlign = 'left';
    ctx.fillText(c.id, -hw + 4, -hh - 6);
    ctx.fillStyle = muted;
    ctx.font = 'italic 500 11.5px "STIX Two Text", Georgia, serif';
    ctx.textAlign = 'right';
    ctx.fillText(c.value, hw - 4, -hh - 6);

    for (const p of c.pins) {
      const pinHot = selectedNet === p.net;
      const pColor = pinHot ? ink : manimNetColor(p.net, theme);
      ctx.strokeStyle = pColor;
      ctx.lineWidth = pinHot ? 2.1 : 1.35;
      ctx.beginPath();
      ctx.moveTo(p.schDx, p.schDy);
      if (p.schSide === 'L') ctx.lineTo(-hw, p.schDy);
      else if (p.schSide === 'R') ctx.lineTo(hw, p.schDy);
      else if (p.schSide === 'B') ctx.lineTo(p.schDx, hh);
      else ctx.lineTo(p.schDx, -hh);
      ctx.stroke();

      ctx.fillStyle = pColor;
      ctx.beginPath();
      ctx.arc(p.schDx, p.schDy, pinHot ? 3.0 : 2.1, 0, Math.PI * 2);
      ctx.fill();

      const labelCol = pinHot ? ink : dark ? '#CFD6E2' : '#2C3340';
      const isActiveLow = ACTIVE_LOW_NAMES.has(p.name);
      ctx.font = '500 8.5px "IBM Plex Mono", monospace';
      if (p.schSide === 'L') {
        drawTextWithOptionalOverbar(ctx, p.name, -hw + 6, p.schDy + 3, isActiveLow, 'left', 8.5, labelCol);
      } else if (p.schSide === 'R') {
        drawTextWithOptionalOverbar(ctx, p.name, hw - 6, p.schDy + 3, isActiveLow, 'right', 8.5, labelCol);
      } else if (p.schSide === 'B') {
        drawTextWithOptionalOverbar(ctx, p.name, p.schDx, hh - 6, isActiveLow, 'center', 8.5, labelCol);
      }
    }
  } else if (c.schKind === 'resistor') {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = isSelected ? 2.0 : 1.5;
    ctx.beginPath();
    ctx.moveTo(-26, 0);
    ctx.lineTo(-16, 0);
    ctx.lineTo(-13, -5.5);
    ctx.lineTo(-7, 5.5);
    ctx.lineTo(-1, -5.5);
    ctx.lineTo(5, 5.5);
    ctx.lineTo(11, -5.5);
    ctx.lineTo(15, 0);
    ctx.lineTo(26, 0);
    ctx.stroke();
    ctx.fillStyle = isSelected ? blue : ink;
    ctx.font = '500 10.5px "STIX Two Text", Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${c.id} · ${c.value}`, 0, -10);
  } else if (c.schKind === 'capacitor') {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = isSelected ? 2.0 : 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -24);
    ctx.lineTo(0, -4);
    ctx.moveTo(-9.5, -4);
    ctx.lineTo(9.5, -4);
    ctx.moveTo(-9.5, 4);
    ctx.lineTo(9.5, 4);
    ctx.moveTo(0, 4);
    ctx.lineTo(0, 24);
    ctx.stroke();
    const hasRightGnd = c.pins.some((p) => p.net === 'GND' && p.schDx > 0);
    const lx = hasRightGnd ? -13 : 13;
    ctx.textAlign = hasRightGnd ? 'right' : 'left';
    ctx.fillStyle = isSelected ? blue : ink;
    ctx.font = '600 10.5px "STIX Two Text", Georgia, serif';
    ctx.fillText(c.id, lx, -2);
    ctx.fillStyle = muted;
    ctx.font = '400 9.5px "IBM Plex Mono", monospace';
    ctx.fillText(c.value, lx, 10);
  } else if (c.schKind === 'switch') {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = isSelected ? 2.0 : 1.5;
    ctx.beginPath();
    ctx.moveTo(-32, 0);
    ctx.lineTo(-12, 0);
    ctx.moveTo(12, 0);
    ctx.lineTo(32, 0);
    ctx.moveTo(-12, -10);
    ctx.lineTo(12, -10);
    ctx.moveTo(0, -10);
    ctx.lineTo(0, -17);
    ctx.stroke();
    ctx.fillStyle = blue;
    ctx.beginPath();
    ctx.arc(-12, 0, 2.6, 0, Math.PI * 2);
    ctx.arc(12, 0, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '600 10.5px "STIX Two Text", Georgia, serif';
    const label = `${c.id} · ${c.value}`;
    drawTextWithOptionalOverbar(ctx, label, 0, 17, false, 'center', 10.5, isSelected ? blue : ink);
  } else if (c.schKind === 'led') {
    const ledCol = c.ledColor ?? (c.id === 'D1' ? '#FC6255' : '#F0AC5F');
    ctx.strokeStyle = stroke;
    ctx.fillStyle = ledCol;
    ctx.lineWidth = isSelected ? 2.0 : 1.5;
    ctx.beginPath();
    ctx.moveTo(-24, 0);
    ctx.lineTo(-8, 0);
    ctx.moveTo(8, 0);
    ctx.lineTo(24, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-8, -7.5);
    ctx.lineTo(-8, 7.5);
    ctx.lineTo(8, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(8, -7.5);
    ctx.lineTo(8, 7.5);
    ctx.stroke();
    ctx.strokeStyle = ledCol;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(1, -10);
    ctx.lineTo(7, -17);
    ctx.moveTo(7, -10);
    ctx.lineTo(13, -17);
    ctx.stroke();
    ctx.fillStyle = isSelected ? blue : ink;
    ctx.font = '500 10.5px "STIX Two Text", Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${c.id} · ${c.value}`, 0, 20);
  }

  for (const p of c.pins) {
    if (p.net === 'GND' && (c.schKind === 'resistor' || c.schKind === 'capacitor' || c.schKind === 'switch' || c.schKind === 'led' || c.schKind === 'ldo')) {
      drawGndSymbol(ctx, p.schDx, p.schDy, selectedNet === 'GND' ? ink : muted);
    }
  }

  ctx.restore();
}

interface HoveredPin {
  readonly comp: ComponentDef;
  readonly pin: PinDef;
  readonly x: number;
  readonly y: number;
}

export function SchematicView({
  board,
  theme,
  erc,
  canUndo,
  pcbDirty,
  selectedCompId,
  selectedNet,
  onSelectComponent,
  onSelectNet,
  onAddComponent,
  onMoveComponent,
  onRotateComponent,
  onDeleteComponent,
  onConnectPins,
  onDisconnectNet,
  onUndo,
  onUpdatePcb,
  fitTrigger,
}: SchematicViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const tfRef = useRef<ViewTransform>({ x: 0, y: 0, scale: 1 });
  const dragRef = useRef<{
    mode: 'none' | 'pan' | 'node';
    moved: boolean;
    sx: number;
    sy: number;
    ox: number;
    oy: number;
    compId: string | null;
    nodeStartX: number;
    nodeStartY: number;
  }>({ mode: 'none', moved: false, sx: 0, sy: 0, ox: 0, oy: 0, compId: null, nodeStartX: 0, nodeStartY: 0 });

  const [tool, setTool] = useState<SchematicTool>('select');
  const [libraryOpen, setLibraryOpen] = useState<boolean>(true);
  const [wireStart, setWireStart] = useState<HoveredPin | null>(null);
  const [hoverPin, setHoverPin] = useState<HoveredPin | null>(null);
  const [cursorSch, setCursorSch] = useState<readonly [number, number]>([0, 0]);
  const [flipBend, setFlipBend] = useState<boolean>(false);

  const boardRef = useRef<Esp32Board>(board);
  boardRef.current = board;

  const fitView = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(100, rect.width);
    const h = Math.max(100, rect.height);
    const narrow = w < 680;
    if (narrow) setLibraryOpen(false);
    const comps = boardRef.current.components;
    let minX = SCH_BOUNDS.minX;
    let minY = SCH_BOUNDS.minY;
    let maxX = SCH_BOUNDS.maxX;
    let maxY = SCH_BOUNDS.maxY;
    if (comps.length > 0 && comps.length < 14) {
      minX = Infinity;
      minY = Infinity;
      maxX = -Infinity;
      maxY = -Infinity;
      for (const c of comps) {
        minX = Math.min(minX, c.schX - c.schW * 0.5 - 60);
        minY = Math.min(minY, c.schY - c.schH * 0.5 - 60);
        maxX = Math.max(maxX, c.schX + c.schW * 0.5 + 60);
        maxY = Math.max(maxY, c.schY + c.schH * 0.5 + 60);
      }
    }
    const sw = Math.max(320, maxX - minX);
    const sh = Math.max(240, maxY - minY);
    const leftPad = libraryOpen && !narrow ? 186 : 24;
    const scale = Math.min(1.55, Math.min((w - leftPad - 36) / sw, (h - 110) / sh));
    tfRef.current = {
      scale,
      x: leftPad + (w - leftPad - sw * scale) * 0.5 - minX * scale,
      y: (h - sh * scale) * 0.5 - minY * scale + 14,
    };
  }, [libraryOpen]);

  const findPinAt = useCallback(
    (sx: number, sy: number, radius = 12): HoveredPin | null => {
      let best: HoveredPin | null = null;
      let bestDist = radius;
      for (const c of board.components) {
        for (const p of c.pins) {
          const [px, py] = pinAnchor(c, p);
          const d = Math.hypot(sx - px, sy - py);
          if (d < bestDist) {
            bestDist = d;
            best = { comp: c, pin: p, x: px, y: py };
          }
        }
      }
      return best;
    },
    [board.components],
  );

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
    const cyan = dark ? '#58C4DD' : '#1D728C';
    const gold = dark ? '#F0AC5F' : '#B56C18';

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, rect.width, rect.height);

    const tf = tfRef.current;

    // Crisp zoom-synchronized standard dotted canvas background!
    const dotStep = Math.max(12, 20 * tf.scale);
    const ox = ((tf.x % dotStep) + dotStep) % dotStep;
    const oy = ((tf.y % dotStep) + dotStep) % dotStep;
    const dotR = Math.max(0.75, Math.min(1.3, 1.0 * Math.sqrt(tf.scale)));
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

    // Calm editorial KiCad-style sheet border & live title cartouche
    ctx.strokeStyle = dark ? 'rgba(88, 196, 221, 0.16)' : 'rgba(24, 28, 36, 0.14)';
    ctx.lineWidth = 1.1 / tf.scale;
    ctx.beginPath();
    ctx.roundRect(24, 16, 980, 704, 10);
    ctx.stroke();

    ctx.fillStyle = dark ? 'rgba(14, 18, 25, 0.92)' : 'rgba(255, 255, 255, 0.94)';
    ctx.beginPath();
    ctx.roundRect(38, 654, 376, 52, 7);
    ctx.fill();
    ctx.strokeStyle = dark ? 'rgba(88, 196, 221, 0.24)' : 'rgba(24, 28, 36, 0.15)';
    ctx.stroke();
    ctx.fillStyle = ink;
    ctx.font = '600 13px "STIX Two Text", Georgia, serif';
    ctx.textAlign = 'left';
    ctx.fillText(`${board.name} · Node Schematic`, 50, 675);
    ctx.fillStyle = muted;
    ctx.font = '400 9.5px "IBM Plex Mono", monospace';
    const activeNets = new Set(board.components.flatMap((c) => c.pins.map((p) => p.net).filter(Boolean))).size;
    ctx.fillText(
      `Sheet 1/1 · ${board.components.length} Nodes · ${activeNets} Nets · Blood WASM Live Sync`,
      50,
      694,
    );

    // Empty-sheet helper prompt
    if (board.components.length === 0) {
      ctx.fillStyle = muted;
      ctx.font = '500 15px "STIX Two Text", Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText('Click any component in the Library on the left to place a schematic node.', 514, 330);
      ctx.font = '400 11px "IBM Plex Mono", monospace';
      ctx.fillText('Click any pin dot to wire orthogonal nets · Press F8 to autoroute in Blood WASM & extrude 3D', 514, 356);
    }

    // Orthogonal schematic wires (rounded joins)
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const w of board.schWires) {
      const hot = selectedNet === w.net;
      const dimmed = selectedNet !== null && !hot;
      ctx.strokeStyle = hot ? ink : manimNetColor(w.net, theme);
      ctx.globalAlpha = dimmed ? 0.2 : 0.92;
      ctx.lineWidth = hot ? 2.6 : 1.6;
      ctx.beginPath();
      for (let i = 0; i < w.points.length; i++) {
        const pt = w.points[i];
        if (!pt) continue;
        if (i === 0) ctx.moveTo(pt[0], pt[1]);
        else ctx.lineTo(pt[0], pt[1]);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1.0;

    // Junction dots
    for (const [jx, jy, net] of computeJunctions(board)) {
      const hot = selectedNet === net;
      ctx.fillStyle = hot ? ink : manimNetColor(net, theme);
      ctx.beginPath();
      ctx.arc(jx, jy, hot ? 3.5 : 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Dynamic power/GND flags on power pins
    const hasEsp32Ref = board.components.some((c) => c.id === 'U1' && c.schKind === 'mcu');
    if (hasEsp32Ref) {
      drawPowerFlag(ctx, 238, 98, '+5V VBUS', manimNetColor('VBUS_5V', theme));
      drawPowerFlag(ctx, 468, 54, '+3.3V', manimNetColor('3V3', theme));
      drawGndSymbol(ctx, 160, 374, manimNetColor('GND', theme));
    }

    // Component symbols
    for (const c of board.components) {
      drawComponentSymbol(ctx, c, theme, selectedCompId === c.id, selectedNet);
    }

    // Interactive electrical pin port halos (shows all clickable ports when wiring or hovering)
    for (const c of board.components) {
      const compHot = selectedCompId === c.id || tool === 'wire' || wireStart !== null;
      for (const p of c.pins) {
        const [px, py] = pinAnchor(c, p);
        const isStart = wireStart !== null && wireStart.comp.id === c.id && wireStart.pin.num === p.num;
        const isHover = hoverPin !== null && hoverPin.comp.id === c.id && hoverPin.pin.num === p.num;
        if (!compHot && !isStart && !isHover) continue;
        const r = isStart || isHover ? 5.6 : 3.2;
        ctx.fillStyle = isStart ? '#FC6255' : isHover ? cyan : p.net ? manimNetColor(p.net, theme) : gold;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
        if (isStart || isHover) {
          ctx.strokeStyle = ink;
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
      }
    }

    // Dynamic Cytoscape knockout net pills on midpoints of wired nets
    const labeledNets = new Set<string>();
    ctx.font = '500 8.5px "IBM Plex Mono", monospace';
    for (const w of board.schWires) {
      if (!w.net || labeledNets.has(w.net) || w.points.length < 2) continue;
      const midIdx = Math.floor(w.points.length / 2);
      const a = w.points[midIdx - 1];
      const b = w.points[midIdx];
      if (!a || !b) continue;
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 34) continue;
      labeledNets.add(w.net);
      const mx = (a[0] + b[0]) * 0.5;
      const my = (a[1] + b[1]) * 0.5;
      const tw = ctx.measureText(w.net).width;
      ctx.fillStyle = bgHex;
      ctx.beginPath();
      ctx.roundRect(mx - tw * 0.5 - 5, my - 7, tw + 10, 14, 4);
      ctx.fill();
      drawTextWithOptionalOverbar(
        ctx,
        w.net,
        mx,
        my + 3,
        ACTIVE_LOW_NAMES.has(w.net),
        'center',
        8.5,
        manimNetColor(w.net, theme),
      );
    }

    // Live rubber-band orthogonal wire preview when actively wiring!
    if (wireStart !== null) {
      const targetPt: readonly [number, number] = hoverPin
        ? [hoverPin.x, hoverPin.y]
        : [snapGrid(cursorSch[0], 10), snapGrid(cursorSch[1], 10)];
      const previewPts = buildOrthogonalWire([wireStart.x, wireStart.y], targetPt, flipBend);
      ctx.strokeStyle = hoverPin ? '#83C167' : cyan;
      ctx.lineWidth = 2.2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      for (let i = 0; i < previewPts.length; i += 1) {
        const pt = previewPts[i]!;
        if (i === 0) ctx.moveTo(pt[0], pt[1]);
        else ctx.lineTo(pt[0], pt[1]);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Floating pin tooltip on hover
    if (hoverPin !== null) {
      const tag = `${hoverPin.comp.id}.${hoverPin.pin.num} ${hoverPin.pin.name}${hoverPin.pin.net ? ` · ${hoverPin.pin.net}` : ' · NC'}`;
      ctx.font = '600 9.5px "IBM Plex Mono", monospace';
      const tw = ctx.measureText(tag).width;
      const tx = hoverPin.x + 10;
      const ty = hoverPin.y - 18;
      ctx.fillStyle = dark ? 'rgba(11, 15, 23, 0.94)' : 'rgba(255, 255, 255, 0.96)';
      ctx.strokeStyle = cyan;
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.roundRect(tx, ty - 11, tw + 12, 18, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = ink;
      ctx.textAlign = 'left';
      ctx.fillText(tag, tx + 6, ty + 1);
    }

    ctx.restore();
  }, [board, theme, selectedCompId, selectedNet, tool, wireStart, hoverPin, cursorSch, flipBend]);

  // Fit only when fitTrigger changes (not on every node edit!)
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

  // KiCad-style schematic hotkeys (V=Select, W=Wire, R=Rotate, Space=Flip Bend, Esc=Cancel, Del=Delete)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const k = e.key.toLowerCase();
      if (k === 'v') {
        setTool('select');
        setWireStart(null);
      } else if (k === 'w') {
        setTool('wire');
      } else if (k === ' ' && wireStart !== null) {
        e.preventDefault();
        setFlipBend((v) => !v);
      } else if (k === 'escape') {
        setWireStart(null);
        setTool('select');
      } else if (k === 'r' && selectedCompId) {
        e.preventDefault();
        onRotateComponent(selectedCompId);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && (selectedCompId || selectedNet)) {
        e.preventDefault();
        if (selectedCompId) onDeleteComponent(selectedCompId);
        else if (selectedNet) onDisconnectNet(selectedNet);
      } else if (e.key === 'F8') {
        e.preventDefault();
        onUpdatePcb();
      } else if ((e.metaKey || e.ctrlKey) && k === 'z') {
        e.preventDefault();
        onUndo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [wireStart, selectedCompId, selectedNet, onRotateComponent, onDeleteComponent, onDisconnectNet, onUpdatePcb, onUndo]);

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
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      const nextScale = Math.max(0.4, Math.min(4.0, tf.scale * factor));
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

  const screenToSch = (clientX: number, clientY: number): readonly [number, number] => {
    const canvas = canvasRef.current;
    if (!canvas) return [0, 0];
    const rect = canvas.getBoundingClientRect();
    const tf = tfRef.current;
    return [(clientX - rect.left - tf.x) / tf.scale, (clientY - rect.top - tf.y) / tf.scale];
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 2) {
      setWireStart(null);
      return;
    }
    const [sx, sy] = screenToSch(e.clientX, e.clientY);
    const hitPin = findPinAt(sx, sy, 13);

    // 1. Clicking any electrical pin either begins or completes an orthogonal wire!
    if (hitPin !== null) {
      if (wireStart === null) {
        setWireStart(hitPin);
        onSelectComponent(hitPin.comp.id);
        return;
      }
      if (wireStart.comp.id !== hitPin.comp.id || wireStart.pin.num !== hitPin.pin.num) {
        onConnectPins(
          { compId: wireStart.comp.id, pinNum: wireStart.pin.num },
          { compId: hitPin.comp.id, pinNum: hitPin.pin.num },
          flipBend,
        );
      }
      setWireStart(null);
      return;
    }

    // If wiring and clicked empty space, cancel wire cleanly.
    if (wireStart !== null) {
      setWireStart(null);
      return;
    }

    // 2. In Select mode, grabbing a component body drags that schematic node on the 10px grid!
    if (tool === 'select') {
      for (let i = board.components.length - 1; i >= 0; i -= 1) {
        const c = board.components[i]!;
        const pad = 6;
        if (Math.abs(sx - c.schX) <= c.schW * 0.5 + pad && Math.abs(sy - c.schY) <= c.schH * 0.5 + pad) {
          e.currentTarget.setPointerCapture(e.pointerId);
          onSelectComponent(c.id);
          dragRef.current = {
            mode: 'node',
            moved: false,
            sx: e.clientX,
            sy: e.clientY,
            ox: tfRef.current.x,
            oy: tfRef.current.y,
            compId: c.id,
            nodeStartX: c.schX,
            nodeStartY: c.schY,
          };
          return;
        }
      }
    }

    // 3. Otherwise pan canvas
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      mode: 'pan',
      moved: false,
      sx: e.clientX,
      sy: e.clientY,
      ox: tfRef.current.x,
      oy: tfRef.current.y,
      compId: null,
      nodeStartX: 0,
      nodeStartY: 0,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const [sx, sy] = screenToSch(e.clientX, e.clientY);
    setCursorSch([sx, sy]);
    const d = dragRef.current;

    if (d.mode === 'node' && d.compId) {
      const dx = (e.clientX - d.sx) / tfRef.current.scale;
      const dy = (e.clientY - d.sy) / tfRef.current.scale;
      if (Math.hypot(dx, dy) > 2) d.moved = true;
      onMoveComponent(d.compId, d.nodeStartX + dx, d.nodeStartY + dy);
      return;
    }
    if (d.mode === 'pan') {
      const dx = e.clientX - d.sx;
      const dy = e.clientY - d.sy;
      if (Math.hypot(dx, dy) > 3) d.moved = true;
      tfRef.current = { ...tfRef.current, x: d.ox + dx, y: d.oy + dy };
      draw();
      return;
    }

    const hp = findPinAt(sx, sy, 13);
    setHoverPin(hp);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    const wasMode = d.mode;
    const wasMoved = d.moved;
    d.mode = 'none';
    d.compId = null;
    if (wasMode === 'node' || wasMoved) return;

    const [sx, sy] = screenToSch(e.clientX, e.clientY);
    let bestNet: string | null = null;
    let bestDist = 10;
    for (const w of board.schWires) {
      for (let i = 0; i < w.points.length - 1; i++) {
        const a = w.points[i];
        const b = w.points[i + 1];
        if (!a || !b) continue;
        const dist = distToSegment(sx, sy, a[0], a[1], b[0], b[1]);
        if (dist < bestDist) {
          bestDist = dist;
          bestNet = w.net;
        }
      }
    }
    if (bestNet) onSelectNet(bestNet);
    else {
      onSelectComponent(null);
      onSelectNet(null);
    }
  };

  const placeInViewportCenter = (catalogKey: string) => {
    const canvas = canvasRef.current;
    if (!canvas) {
      onAddComponent(catalogKey);
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const tf = tfRef.current;
    const cx = (rect.width * 0.54 - tf.x) / tf.scale;
    const cy = (rect.height * 0.48 - tf.y) / tf.scale;
    const jitter = (board.components.length % 5) * 20 - 40;
    onAddComponent(catalogKey, cx + jitter, cy + jitter);
  };

  return (
    <div className="canvas-stage">
      <canvas
        ref={canvasRef}
        className={`eda-canvas ${tool === 'wire' || wireStart ? 'cursor-crosshair' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onContextMenu={(e) => {
          e.preventDefault();
          setWireStart(null);
        }}
      />

      {/* KiCad-Style Left Component Node Library Rail */}
      <div className={`sch-library ${libraryOpen ? 'open' : 'collapsed'}`} data-testid="schematic-library">
        <div className="sch-lib-head">
          <span>Parts Library</span>
          <button
            type="button"
            className="sch-lib-toggle"
            onClick={() => setLibraryOpen((o) => !o)}
            title={libraryOpen ? 'Collapse library' : 'Expand library'}
          >
            {libraryOpen ? '‹' : '›'}
          </button>
        </div>
        {libraryOpen && (
          <div className="sch-lib-list">
            {PART_CATALOG.map((part) => (
              <button
                key={part.key}
                type="button"
                data-testid={`add-part-${part.key}`}
                className="sch-part-btn"
                onClick={() => placeInViewportCenter(part.key)}
                title={`Place ${part.partName} (${part.footprint})`}
              >
                <span className="sch-part-plus">+</span>
                <span className="sch-part-meta">
                  <strong>{part.label}</strong>
                  <em>{part.defaultValue}</em>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Top Floating KiCad Schematic Tool Strip */}
      <div className="sch-toolbar" data-testid="schematic-toolbar">
        <button
          type="button"
          data-testid="tool-select"
          className={`layer-chip ${tool === 'select' && !wireStart ? 'on' : ''}`}
          onClick={() => {
            setTool('select');
            setWireStart(null);
          }}
        >
          Select (V)
        </button>
        <button
          type="button"
          data-testid="tool-wire"
          className={`layer-chip ${tool === 'wire' || wireStart ? 'on' : ''}`}
          onClick={() => setTool('wire')}
        >
          Wire (W)
        </button>
        <button
          type="button"
          data-testid="tool-rotate"
          className="layer-chip"
          disabled={!selectedCompId}
          onClick={() => selectedCompId && onRotateComponent(selectedCompId)}
        >
          Rotate (R)
        </button>
        <button
          type="button"
          data-testid="tool-delete"
          className="layer-chip"
          disabled={!selectedCompId && !selectedNet}
          onClick={() => {
            if (selectedCompId) onDeleteComponent(selectedCompId);
            else if (selectedNet) onDisconnectNet(selectedNet);
          }}
        >
          Delete
        </button>
        <button
          type="button"
          data-testid="tool-undo"
          className="layer-chip"
          disabled={!canUndo}
          onClick={onUndo}
        >
          Undo
        </button>
        <button
          type="button"
          data-testid="btn-update-pcb"
          className={`router-btn ${pcbDirty ? 'active' : ''}`}
          onClick={onUpdatePcb}
          title="Compile schematic nodes & nets into pure-Blood vein-pcb.wasm and autoroute (F8)"
        >
          {pcbDirty ? '● F8 Update PCB & Route' : 'F8 Sync & Route PCB'}
        </button>
      </div>

      <div className="stage-legend">
        <span className={`legend-pill ${erc.errors > 0 ? 'erc-err' : 'erc-ok'}`} data-testid="erc-pill">
          <i style={{ background: erc.errors > 0 ? '#FC6255' : '#83C167' }} />
          ERC · {erc.errors} err · {erc.warnings} warn
        </span>
        <span className="legend-pill"><i style={{ background: '#FC6255' }} />VBUS</span>
        <span className="legend-pill"><i style={{ background: '#F0AC5F' }} />3.3V</span>
        <span className="legend-pill"><i style={{ background: '#58C4DD' }} />Signals</span>
        <span className="legend-hint">
          {wireStart
            ? `Wiring from ${wireStart.comp.id}.${wireStart.pin.name} — click target pin · Space flips bend · Esc cancels`
            : 'Drag nodes · Click any pin dot to wire · R rotates · F8 compiles to Blood WASM PCB & 3D'}
        </span>
      </div>
    </div>
  );
}
