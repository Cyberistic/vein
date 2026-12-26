// Museum-grade real Lean 4 Node-Card & Input-Socket Wire renderer:
// Renders crisp frosted obsidian-glass Lean 4 theorem cards from the 175,557-node DAG
// with luminous radial-glow gem pins, explicit left-edge incoming `import` ports,
// dramatic gold/cyan/violet sweeping cubic Bezier wires, and a radiant diamond-flare `riemannHypothesis` apex.

import {
  APEX_HEADER_H,
  CARD_HEADER_H,
  MAX_VISIBLE_PORTS,
  PORT_ROW_H,
  formatShortModule,
  formatShortSymbol,
  getInputPortWorldPos,
  getOutputPortWorldPos,
  queryVisibleCards,
  type DagLayout,
  type HitTestResult,
} from "../data/dagLayout.ts";
import {
  KIND_AXIOM,
  KIND_DEF,
  KIND_IMPORT,
  KIND_LABELS,
  KIND_LEMMA,
  type LoadedRiemannGraph,
} from "../data/graphLoader.ts";
import { getKindColorCss, type ThemeMode } from "./BlackboardWebGL2.ts";
import type { CameraState } from "../tour/flyThrough.ts";

type WirePalette = "gold" | "cyan" | "violet";

const WIRE_DARK: Record<
  WirePalette,
  { readonly outer: string; readonly mid: string; readonly core: string; readonly comet: string; readonly pin: string }
> = {
  gold: {
    outer: "rgba(248, 206, 102, 0.24)",
    mid: "rgba(248, 213, 126, 0.68)",
    core: "rgba(255, 250, 228, 0.96)",
    comet: "#FFFDF0",
    pin: "#F8D57E",
  },
  cyan: {
    outer: "rgba(74, 206, 244, 0.22)",
    mid: "rgba(88, 213, 247, 0.62)",
    core: "rgba(226, 250, 255, 0.94)",
    comet: "#ECFCFF",
    pin: "#58D5F7",
  },
  violet: {
    outer: "rgba(162, 130, 252, 0.22)",
    mid: "rgba(178, 152, 252, 0.58)",
    core: "rgba(240, 232, 255, 0.92)",
    comet: "#F6F0FF",
    pin: "#A78BFA",
  },
};

const WIRE_PAPER: Record<
  WirePalette,
  { readonly outer: string; readonly mid: string; readonly core: string; readonly comet: string; readonly pin: string }
> = {
  gold: {
    outer: "rgba(196, 120, 14, 0.18)",
    mid: "rgba(192, 114, 12, 0.58)",
    core: "rgba(152, 82, 4, 0.92)",
    comet: "#D97706",
    pin: "#B86008",
  },
  cyan: {
    outer: "rgba(14, 132, 172, 0.16)",
    mid: "rgba(14, 132, 172, 0.54)",
    core: "rgba(8, 96, 132, 0.90)",
    comet: "#0284C7",
    pin: "#0E7490",
  },
  violet: {
    outer: "rgba(116, 76, 212, 0.16)",
    mid: "rgba(116, 76, 212, 0.52)",
    core: "rgba(88, 48, 176, 0.90)",
    comet: "#7C3AED",
    pin: "#6D28D9",
  },
};

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function evalCubic(
  p0x: number,
  p0y: number,
  p1x: number,
  p1y: number,
  p2x: number,
  p2y: number,
  p3x: number,
  p3y: number,
  t: number,
): readonly [number, number] {
  const u = 1 - t;
  const u2 = u * u;
  const t2 = t * t;
  return [
    u2 * u * p0x + 3 * u2 * t * p1x + 3 * u * t2 * p2x + t2 * t * p3x,
    u2 * u * p0y + 3 * u2 * t * p1y + 3 * u * t2 * p2y + t2 * t * p3y,
  ] as const;
}

function chooseWirePalette(
  graph: LoadedRiemannGraph,
  srcId: number,
  dstId: number,
  isFocusedWire: boolean,
  isMainSpine: boolean,
): WirePalette {
  if (isFocusedWire || isMainSpine) return "gold";
  const dd = graph.depth[dstId]! - graph.depth[srcId]!;
  if (dd <= 3) {
    const k = graph.kind[srcId]!;
    if (k === KIND_LEMMA) return "gold";
    return "cyan";
  }
  const sk = graph.kind[srcId]!;
  if (sk === KIND_IMPORT || sk === KIND_AXIOM) return "violet";
  if (sk === KIND_DEF) return "cyan";
  return dd > 20 ? "violet" : "cyan";
}

/** Luminous radial-glow gem socket pin (bright solid core + soft colored halo). */
function drawPinGem(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  coreColor: string,
  radius: number,
  emphasized: boolean,
): void {
  ctx.save();
  const glowR = radius * (emphasized ? 3.8 : 2.9);
  const g = ctx.createRadialGradient(x, y, 0.4, x, y, glowR);
  g.addColorStop(0, coreColor);
  g.addColorStop(0.36, color);
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, glowR, 0, Math.PI * 2);
  ctx.fill();

  // Metallic outer ring
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();

  // Bright solid luminous jewel core
  ctx.beginPath();
  ctx.arc(x, y, radius * (emphasized ? 0.62 : 0.54), 0, Math.PI * 2);
  ctx.fillStyle = coreColor;
  ctx.fill();
  ctx.restore();
}

/** Radiant geometric compass starburst reticle + 4-point diamond flare rays behind `riemannHypothesis`. */
function drawApexStarburst(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  timeSec: number,
  isPaper: boolean,
): void {
  ctx.save();
  const breath = 1 + 0.025 * Math.sin(timeSec * 2.0);
  const maxR = 315 * breath;

  // Warm multi-stop golden radial bloom
  const grad = ctx.createRadialGradient(cx, cy, 24, cx, cy, maxR);
  if (isPaper) {
    grad.addColorStop(0, "rgba(217, 119, 6, 0.26)");
    grad.addColorStop(0.42, "rgba(217, 119, 6, 0.09)");
    grad.addColorStop(1, "rgba(217, 119, 6, 0)");
  } else {
    grad.addColorStop(0, "rgba(255, 232, 152, 0.40)");
    grad.addColorStop(0.36, "rgba(248, 206, 102, 0.16)");
    grad.addColorStop(0.72, "rgba(248, 196, 86, 0.04)");
    grad.addColorStop(1, "rgba(246, 198, 92, 0)");
  }
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, maxR, 0, Math.PI * 2);
  ctx.fill();

  // 4-point tapered diamond flare spears (cardinal + subtle diagonals)
  const drawSpear = (ang: number, length: number, halfWidth: number, alpha: number): void => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    const sg = ctx.createLinearGradient(-length, 0, length, 0);
    const col = isPaper ? `rgba(184, 96, 8, ${alpha})` : `rgba(255, 238, 182, ${alpha})`;
    sg.addColorStop(0, "rgba(255, 238, 182, 0)");
    sg.addColorStop(0.35, col);
    sg.addColorStop(0.5, isPaper ? `rgba(217, 119, 6, ${Math.min(1, alpha * 1.4)})` : `rgba(255, 252, 236, ${Math.min(1, alpha * 1.45)})`);
    sg.addColorStop(0.65, col);
    sg.addColorStop(1, "rgba(255, 238, 182, 0)");
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.moveTo(-length, 0);
    ctx.lineTo(0, -halfWidth);
    ctx.lineTo(length, 0);
    ctx.lineTo(0, halfWidth);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  drawSpear(0, 310 * breath, 5.2, 0.42);
  drawSpear(Math.PI * 0.5, 285 * breath, 5.2, 0.42);
  drawSpear(Math.PI * 0.25, 215 * breath, 2.8, 0.26);
  drawSpear(-Math.PI * 0.25, 215 * breath, 2.8, 0.26);

  // Concentric fine geometric compass circles
  ctx.strokeStyle = isPaper ? "rgba(180, 96, 10, 0.30)" : "rgba(248, 213, 126, 0.36)";
  ctx.lineWidth = 1.25;
  for (const r of [146, 192, 238]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r * breath, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 8 crisp hairline Manim compass rays + subtle degree ticks
  ctx.strokeStyle = isPaper ? "rgba(180, 96, 10, 0.38)" : "rgba(255, 236, 174, 0.44)";
  ctx.lineWidth = 1.15;
  for (let i = 0; i < 8; i++) {
    const ang = (i * Math.PI) / 4;
    const len = (i % 2 === 0 ? 255 : 210) * breath;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * 72, cy + Math.sin(ang) * 72);
    ctx.lineTo(cx + Math.cos(ang) * len, cy + Math.sin(ang) * len);
    ctx.stroke();
  }
  ctx.restore();
}

function drawCubicWire(
  ctx: CanvasRenderingContext2D,
  p0x: number,
  p0y: number,
  p1x: number,
  p1y: number,
  p2x: number,
  p2y: number,
  p3x: number,
  p3y: number,
  palette: WirePalette,
  theme: ThemeMode,
  weight: number,
  alpha: number,
  fadeLeft: boolean,
  cometPhase: number | null,
): void {
  const pal = (theme === "paper" ? WIRE_PAPER : WIRE_DARK)[palette];
  ctx.save();
  ctx.lineCap = "round";
  ctx.globalAlpha = alpha;

  const strokeWith = (color: string, width: number): void => {
    if (fadeLeft) {
      const g = ctx.createLinearGradient(p0x, p0y, p3x, p3y);
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(0.24, color);
      g.addColorStop(1, color);
      ctx.strokeStyle = g;
    } else {
      ctx.strokeStyle = color;
    }
    ctx.lineWidth = width;
    ctx.stroke();
  };

  ctx.beginPath();
  ctx.moveTo(p0x, p0y);
  ctx.bezierCurveTo(p1x, p1y, p2x, p2y, p3x, p3y);

  // Outer atmospheric bloom
  strokeWith(pal.outer, 9.5 * weight);
  // Saturated mid luminous tube
  strokeWith(pal.mid, 3.0 * weight);
  // Razor-sharp inner white-tinted core filament
  strokeWith(pal.core, 1.2 * weight);

  if (cometPhase !== null) {
    const [cx, cy] = evalCubic(p0x, p0y, p1x, p1y, p2x, p2y, p3x, p3y, cometPhase);
    const cg = ctx.createRadialGradient(cx, cy, 0.6, cx, cy, 11.5 * weight);
    cg.addColorStop(0, pal.comet);
    cg.addColorStop(0.38, pal.mid);
    cg.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(cx, cy, 11.5 * weight, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export interface NodeRenderStats {
  readonly visibleCards: number;
  readonly visibleWires: number;
}

export function renderRealLeanNodeGraph(
  ctx: CanvasRenderingContext2D,
  graph: LoadedRiemannGraph,
  layout: DagLayout,
  cam: CameraState,
  cssW: number,
  cssH: number,
  dpr: number,
  theme: ThemeMode,
  activeNodeId: number,
  hoveredHit: HitTestResult | null,
  timeSec: number,
  hasFocusedNode: boolean,
): NodeRenderStats {
  const isPaper = theme === "paper";
  const aspect = cssH / Math.max(1, cssW);
  const halfW = cam.spanW * 0.5;
  const halfH = halfW * aspect;
  const scale = cssW / Math.max(100, cam.spanW);

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);

  // Subtle macro overview spatial reticle on Main.riemannHypothesis & depth landmarks when zoomed way out!
  if (cam.spanW > 11000) {
    const ovAlpha = Math.max(0, Math.min(1, (cam.spanW - 11000) / 16000));
    const axWorld = layout.cardX[layout.mainRhNodeId]! + layout.cardW[layout.mainRhNodeId]! * 0.5;
    const ayWorld = layout.cardY[layout.mainRhNodeId]! + layout.cardH[layout.mainRhNodeId]! * 0.5;
    const axPx = cssW * 0.5 + (axWorld - cam.cx) * scale;
    const ayPx = cssH * 0.5 + (ayWorld - cam.cy) * scale;

    ctx.save();
    ctx.globalAlpha = ovAlpha;
    // Crisp golden compass target rings on the apex theorem we are about to dive into
    const pulse = 1 + 0.08 * Math.sin(timeSec * 3.0);
    ctx.strokeStyle = isPaper ? "rgba(184, 96, 8, 0.58)" : "rgba(248, 213, 126, 0.62)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(axPx, ayPx, 19 * pulse, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = isPaper ? "rgba(184, 96, 8, 0.28)" : "rgba(248, 213, 126, 0.28)";
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.arc(axPx, ayPx, 32 * pulse, 0, Math.PI * 2);
    ctx.stroke();

    // Clean editorial apex tag just to the left of the apex star
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.font = 'italic 600 15px "STIX Two Text", Georgia, serif';
    ctx.fillStyle = isPaper ? "#9A4D06" : "#FFF1C6";
    ctx.fillText("Main.riemannHypothesis", axPx - 28, ayPx - 7);
    ctx.font = '500 10.5px "IBM Plex Mono", monospace';
    ctx.fillStyle = isPaper ? "rgba(24, 27, 34, 0.70)" : "rgba(248, 213, 126, 0.84)";
    ctx.fillText(`DEPTH ${layout.maxDepth} · Q.E.D.`, axPx - 28, ayPx + 10);

    // Subtle foundation landmark cleanly positioned above-left of d=0 (never colliding with nodes)
    const rootPx = cssW * 0.5 + (0 - cam.cx) * scale;
    const rootPy = cssH * 0.5 + (0 - cam.cy) * scale;
    if (rootPx > 16 && rootPx < cssW * 0.5) {
      ctx.textAlign = "left";
      ctx.font = '500 10.5px "IBM Plex Mono", monospace';
      ctx.fillStyle = isPaper ? "rgba(68, 44, 126, 0.72)" : "rgba(167, 139, 250, 0.85)";
      ctx.fillText("d0 · MATHLIB & FOUNDATIONS (175,557 NODES · 909,821 EDGES)", Math.max(24, rootPx), Math.max(36, rootPy - 215));
    }
    ctx.restore();
  }

  // Smooth zoom cross-fade: skip vector cards completely when zoomed way out (> 8,600 spanW)
  if (cam.spanW >= 8600) {
    ctx.restore();
    return { visibleCards: 0, visibleWires: 0 };
  }
  const cardFadeT = Math.max(0, Math.min(1, (8600 - cam.spanW) / (8600 - 4400)));
  const cardAlpha = cardFadeT * cardFadeT * (3 - 2 * cardFadeT);
  if (cardAlpha < 0.01) {
    ctx.restore();
    return { visibleCards: 0, visibleWires: 0 };
  }
  ctx.globalAlpha = cardAlpha;

  const minX = cam.cx - halfW - 180;
  const maxX = cam.cx + halfW + 180;
  const minY = cam.cy - halfH - 180;
  const maxY = cam.cy + halfH + 180;

  const visibleIds = queryVisibleCards(layout, minX, maxX, minY, maxY, 84);
  const visibleSet = new Set<number>(visibleIds);
  const isDenseMidView = visibleIds.length > 10;

  // Transform directly into world coordinates for crisp vector cards & Bezier wires!
  ctx.translate(cssW * 0.5, cssH * 0.5);
  ctx.scale(scale, scale);
  ctx.translate(-cam.cx, -cam.cy);

  // Pre-draw radiant diamond-flare compass starburst behind Main.riemannHypothesis if visible
  if (visibleSet.has(layout.mainRhNodeId)) {
    const ax = layout.cardX[layout.mainRhNodeId]! + layout.cardW[layout.mainRhNodeId]! * 0.5;
    const ay = layout.cardY[layout.mainRhNodeId]! + layout.cardH[layout.mainRhNodeId]! * 0.5;
    drawApexStarburst(ctx, ax, ay, timeSec, isPaper);
  }

  // PASS 1: Draw glowing cubic Bezier input wires into EVERY visible card's explicit input sockets!
  const compactMode = scale < 0.30;
  let visibleWires = 0;

  // Draw background/secondary wires on pass 0, then active/primary/hovered wires on pass 1 so they shine on top!
  for (let pass = 0; pass < 2; pass++) {
    for (let vi = 0; vi < visibleIds.length; vi++) {
      const dstId = visibleIds[vi]!;
      const inS = graph.inOff[dstId]!;
      const inE = graph.inOff[dstId + 1]!;
      const shown = compactMode ? Math.min(inE - inS, 2) : Math.min(inE - inS, MAX_VISIBLE_PORTS);

      for (let pi = 0; pi < shown; pi++) {
        const srcId = layout.sortedInAdj[inS + pi]!;
        const isHoveredPort =
          hoveredHit?.kind === "input-port" &&
          hoveredHit.nodeId === dstId &&
          hoveredHit.portIndex === pi;
        const isPrimarySpineWire =
          layout.spinePriority[srcId] === 2 && layout.spinePriority[dstId] === 2;
        const isFocusWire =
          hasFocusedNode && (dstId === activeNodeId || srcId === activeNodeId);
        const isEmph =
          isHoveredPort ||
          isFocusWire ||
          (!isDenseMidView && isPrimarySpineWire);

        if ((pass === 0 && isEmph) || (pass === 1 && !isEmph)) continue;

        const [dx, dy] = getInputPortWorldPos(layout, dstId, pi);
        const srcNear =
          visibleSet.has(srcId) ||
          (layout.cardX[srcId]! + layout.cardW[srcId]! >= minX - 420 &&
            layout.cardX[srcId]! <= maxX &&
            Math.abs(layout.cardY[srcId]! - dy) < halfH * (isDenseMidView ? 0.72 : 1.15));

        const isApexPrimary = dstId === layout.mainRhNodeId && pi === 0;
        const pal = chooseWirePalette(
          graph,
          srcId,
          dstId,
          isHoveredPort || isFocusWire,
          isPrimarySpineWire || isApexPrimary,
        );

        // In dense mid-DAG fly-through frames, dim non-active background wires cleanly (~0.20)
        // while keeping the actively visited node's incoming/outgoing wires blazing at ~0.96!
        let weight: number;
        let alpha: number;
        if (isHoveredPort) {
          weight = 1.65;
          alpha = 1.0;
        } else if (isFocusWire) {
          weight = 1.48;
          alpha = 0.96;
        } else if (isDenseMidView) {
          weight = srcNear ? 0.76 : 0.62;
          alpha = srcNear ? 0.24 : 0.18;
        } else if (isPrimarySpineWire || isApexPrimary) {
          weight = 1.42;
          alpha = 0.96;
        } else {
          weight = srcNear ? 1.16 : 0.92;
          alpha = srcNear ? 0.88 : 0.72;
        }

        const showComet =
          isFocusWire ||
          isHoveredPort ||
          (!isDenseMidView && (isPrimarySpineWire || srcNear || pi < 2));
        const comet = showComet
          ? (timeSec * 0.36 + ((dstId * 7 + pi * 19) % 100) * 0.01) % 1
          : null;

        if (srcNear) {
          const [sx, sy] = getOutputPortWorldPos(layout, srcId);
          const spanX = Math.max(92, dx - sx);
          const colGap = graph.depth[dstId]! - graph.depth[srcId]!;
          // Graceful sweeping skip-arc when leaping multiple columns (e.g. CorGKOf d199 -> MainTheoremsAll d202)
          const archY =
            colGap > 1
              ? (sy <= dy ? -1 : 1) * Math.min(280, 66 * colGap)
              : 0;
          const c1x = sx + spanX * 0.46;
          const c1y = sy + archY * 0.65;
          const c2x = dx - spanX * 0.46;
          const c2y = dy + archY * 0.35;
          drawCubicWire(ctx, sx, sy, c1x, c1y, c2x, c2y, dx, dy, pal, theme, weight, alpha, false, comet);
        } else if (!isDenseMidView) {
          // Hero / culminating spine view: dramatic long-range sweeping arcs curving HIGH above
          // and WIDE below the rising diagonal spine into each card's real incoming import sockets!
          const isApex = dstId === layout.mainRhNodeId;
          const arcUpper = !isApex && (dstId + pi) % 2 === 1;
          const busLen = isApex ? 1120 : 540 + (pi % 4) * 160;
          const sweepY = isApex
            ? 480
            : arcUpper
              ? -(290 + pi * 85)
              : 260 + pi * 78;
          const sx = dx - busLen;
          const sy = dy + sweepY;
          const c1x = sx + busLen * (arcUpper ? 0.44 : 0.54);
          const c1y = sy + (arcUpper ? -120 : 65);
          const c2x = dx - busLen * (arcUpper ? 0.30 : 0.24);
          const c2y = dy + (arcUpper ? -28 : 28);
          const busPal: WirePalette = isApex ? "violet" : arcUpper ? (pi === 1 ? "gold" : "cyan") : "violet";
          drawCubicWire(ctx, sx, sy, c1x, c1y, c2x, c2y, dx, dy, busPal, theme, weight, alpha, true, comet);
        } else {
          // Dense mid-DAG view: sleek compact incoming bus curves (zero vertical clutter!)
          const busLen = isFocusWire ? 240 : 120 + (pi % 3) * 28;
          const sweepY = ((srcId + pi) % 2 === 0 ? 1 : -1) * (36 + pi * 14);
          const sx = dx - busLen;
          const sy = dy + sweepY;
          const c1x = sx + busLen * 0.44;
          const c1y = sy - sweepY * 0.15;
          const c2x = dx - busLen * 0.34;
          const c2y = dy;
          drawCubicWire(ctx, sx, sy, c1x, c1y, c2x, c2y, dx, dy, pal, theme, weight, alpha, true, comet);
        }
        visibleWires++;
      }
    }
  }

  // PASS 2: Draw crisp frosted obsidian-glass Lean 4 theorem cards with beveled specular rims & gem pins!
  for (let vi = 0; vi < visibleIds.length; vi++) {
    const id = visibleIds[vi]!;
    const x = layout.cardX[id]!;
    const y = layout.cardY[id]!;
    const w = layout.cardW[id]!;
    const h = layout.cardH[id]!;
    const isApex = id === layout.mainRhNodeId;
    const isActive = hasFocusedNode && id === activeNodeId;
    const isHoveredCard = hoveredHit?.nodeId === id;
    const headerH = isApex ? APEX_HEADER_H : CARD_HEADER_H;
    const kind = graph.kind[id] ?? 4;
    const kindColor = getKindColorCss(kind, theme);
    const palDark = isPaper ? WIRE_PAPER : WIRE_DARK;

    ctx.save();
    roundRectPath(ctx, x, y, w, h, isApex ? 12 : 9);

    // 1. Layered frosted obsidian-glass body gradient + subtle drop shadow
    const bodyGrad = ctx.createLinearGradient(x, y, x, y + h);
    if (isPaper) {
      if (isApex) {
        bodyGrad.addColorStop(0, "rgba(255, 251, 238, 0.98)");
        bodyGrad.addColorStop(1, "rgba(248, 235, 202, 0.98)");
      } else {
        bodyGrad.addColorStop(0, "rgba(255, 255, 255, 0.97)");
        bodyGrad.addColorStop(1, "rgba(242, 240, 234, 0.96)");
      }
    } else if (isApex) {
      bodyGrad.addColorStop(0, "rgba(56, 46, 30, 0.94)");
      bodyGrad.addColorStop(0.45, "rgba(32, 28, 24, 0.95)");
      bodyGrad.addColorStop(1, "rgba(17, 17, 24, 0.97)");
    } else if (isActive) {
      bodyGrad.addColorStop(0, "rgba(42, 54, 78, 0.94)");
      bodyGrad.addColorStop(0.45, "rgba(24, 33, 52, 0.95)");
      bodyGrad.addColorStop(1, "rgba(14, 19, 32, 0.97)");
    } else {
      bodyGrad.addColorStop(0, "rgba(30, 44, 68, 0.90)");
      bodyGrad.addColorStop(0.42, "rgba(18, 27, 44, 0.92)");
      bodyGrad.addColorStop(1, "rgba(11, 16, 28, 0.95)");
    }

    ctx.fillStyle = bodyGrad;
    ctx.shadowColor = isApex || isActive
      ? (isPaper ? "rgba(184, 96, 8, 0.34)" : "rgba(248, 213, 126, 0.56)")
      : isHoveredCard
        ? "rgba(88, 213, 247, 0.38)"
        : "rgba(0, 0, 0, 0.68)";
    ctx.shadowBlur = isApex || isActive ? 28 : isHoveredCard ? 18 : 16;
    ctx.shadowOffsetY = isApex || isActive ? 4 : 6;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    // Clipped glass sheen + top accent ribbon + crisp beveled top specular rim
    ctx.save();
    roundRectPath(ctx, x, y, w, h, isApex ? 12 : 9);
    ctx.clip();

    // Subtle frosted glass diagonal highlight across upper third
    if (!isPaper) {
      const sheen = ctx.createLinearGradient(x, y, x + w * 0.8, y + headerH * 1.4);
      sheen.addColorStop(0, isApex ? "rgba(255, 238, 186, 0.14)" : "rgba(196, 224, 255, 0.11)");
      sheen.addColorStop(0.55, "rgba(196, 224, 255, 0.03)");
      sheen.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = sheen;
      ctx.fillRect(x, y, w, headerH * 1.5);
    }

    // Colored top kind accent strip
    ctx.fillStyle = isApex ? (isPaper ? "#C86D10" : "#F8D57E") : kindColor;
    ctx.globalAlpha = isApex || isActive ? 0.95 : 0.78;
    ctx.fillRect(x, y, w, isApex ? 3.8 : 2.8);
    ctx.globalAlpha = 1;

    // Razor-sharp top beveled specular catchlight hairline
    ctx.beginPath();
    ctx.moveTo(x + 10, y + (isApex ? 4.5 : 3.5));
    ctx.lineTo(x + w - 10, y + (isApex ? 4.5 : 3.5));
    ctx.strokeStyle = isPaper
      ? "rgba(255, 255, 255, 0.85)"
      : isApex
        ? "rgba(255, 245, 206, 0.52)"
        : "rgba(220, 236, 255, 0.32)";
    ctx.lineWidth = 1.0;
    ctx.stroke();
    ctx.restore();

    // Outer metallic glass rim
    roundRectPath(ctx, x, y, w, h, isApex ? 12 : 9);
    ctx.lineWidth = isApex ? 2.2 : isActive ? 2.0 : isHoveredCard ? 1.5 : 1.15;
    ctx.strokeStyle = isApex || isActive
      ? (isPaper ? "#B86008" : "#F8D57E")
      : isHoveredCard
        ? "#58D5F7"
        : isPaper
          ? "rgba(24, 27, 34, 0.24)"
          : "rgba(190, 216, 248, 0.34)";
    ctx.stroke();

    // Double-bevel golden inner hairline frame for apex & active focused node!
    if (isApex || isActive) {
      roundRectPath(ctx, x + 3, y + 3, w - 6, h - 6, isApex ? 9 : 6);
      ctx.lineWidth = 0.85;
      ctx.strokeStyle = isPaper ? "rgba(184, 96, 8, 0.32)" : "rgba(255, 244, 204, 0.44)";
      ctx.stroke();
    }

    // 2. Header Typography: Crisp Lean 4 Theorem Title + Module Breadcrumb + Depth/Decl Badge
    const symRaw = graph.symbols[id] || graph.milestoneById.get(id)?.symbol || `node_${id}`;
    const modRaw = graph.modules[id] || graph.milestoneById.get(id)?.module || "";
    const depth = graph.depth[id] ?? 0;
    const decls = graph.declCount[id] ?? 0;

    ctx.textBaseline = "middle";
    ctx.textAlign = "left";

    if (isApex) {
      ctx.save();
      ctx.font = 'italic 600 30px "STIX Two Text", Georgia, serif';
      ctx.fillStyle = isPaper ? "#181B22" : "#FFFDF6";
      if (!isPaper) {
        ctx.shadowColor = "rgba(255, 224, 134, 0.58)";
        ctx.shadowBlur = 14;
      }
      ctx.fillText(symRaw, x + 18, y + 31);
      ctx.restore();

      ctx.font = '500 11.5px "IBM Plex Mono", monospace';
      ctx.fillStyle = isPaper ? "rgba(152, 82, 4, 0.90)" : "#FCE4A6";
      ctx.fillText(
        `Q.E.D. · Lean 4 Formal Proof · ${graph.nodeCount.toLocaleString()} modules`,
        x + 18,
        y + 59,
      );
    } else {
      const displaySym = formatShortSymbol(symRaw, 24);
      ctx.font = 'italic 600 18px "STIX Two Text", Georgia, serif';
      ctx.fillStyle = isPaper ? "#181B22" : isActive ? "#FFFBF0" : "#F4F8FF";
      ctx.fillText(displaySym, x + 15, y + 23);

      const badge = `d${depth}${decls > 0 ? ` · ${decls}d` : ""}`;
      ctx.font = '500 10.5px "IBM Plex Mono", monospace';
      const badgeW = ctx.measureText(badge).width + 12;
      const modMaxChars = Math.max(14, Math.floor((w - badgeW - 38) / 6.7));
      const shortMod = formatShortModule(modRaw, modMaxChars);

      ctx.fillStyle = isPaper ? "rgba(24, 27, 34, 0.68)" : "rgba(196, 214, 238, 0.80)";
      ctx.fillText(shortMod, x + 15, y + 43);

      const bx = x + w - badgeW - 14;
      const by = y + 34;
      roundRectPath(ctx, bx, by, badgeW, 17, 4.5);
      ctx.fillStyle = isPaper ? "rgba(24, 27, 34, 0.08)" : "rgba(164, 194, 234, 0.16)";
      ctx.fill();
      ctx.textAlign = "center";
      ctx.fillStyle = isActive
        ? (isPaper ? "#B86008" : "#F8D57E")
        : isPaper
          ? "rgba(24, 27, 34, 0.78)"
          : "#E2E8F0";
      ctx.fillText(badge, bx + badgeW * 0.5, by + 9);
    }

    // 3. Explicit Left-Edge Incoming `import` Input Ports Section (High Contrast!)
    if (!compactMode) {
      ctx.beginPath();
      ctx.moveTo(x + 12, y + headerH);
      ctx.lineTo(x + w - 12, y + headerH);
      ctx.strokeStyle = isPaper ? "rgba(24, 27, 34, 0.12)" : "rgba(182, 210, 246, 0.18)";
      ctx.lineWidth = 1;
      ctx.stroke();

      const inS = graph.inOff[id]!;
      const inE = graph.inOff[id + 1]!;
      const totalIn = inE - inS;

      if (totalIn === 0) {
        ctx.textAlign = "left";
        ctx.font = '500 11px "IBM Plex Mono", monospace';
        ctx.fillStyle = isPaper ? "rgba(24, 27, 34, 0.55)" : "rgba(203, 213, 225, 0.72)";
        ctx.fillText(`∅ Root · ${KIND_LABELS[kind] ?? "Import"}`, x + 15, y + headerH + 14);
      } else {
        const shown = Math.min(totalIn, MAX_VISIBLE_PORTS);
        for (let pi = 0; pi < shown; pi++) {
          const srcId = layout.sortedInAdj[inS + pi]!;
          const rowTop = y + headerH + pi * PORT_ROW_H;
          const py = rowTop + 12.5;
          const isHovPort =
            hoveredHit?.kind === "input-port" &&
            hoveredHit.nodeId === id &&
            hoveredHit.portIndex === pi;

          const isPrimaryEdge =
            (layout.spinePriority[srcId] === 2 && layout.spinePriority[id] === 2) ||
            (isApex && pi === 0);
          const palKey = chooseWirePalette(
            graph,
            srcId,
            id,
            (isHovPort || isActive) && !(isApex && pi > 0 && !isHovPort),
            isPrimaryEdge,
          );
          const pinCol = palDark[palKey];

          if (isHovPort) {
            ctx.fillStyle = isPaper ? "rgba(184, 96, 8, 0.12)" : "rgba(248, 213, 126, 0.16)";
            ctx.fillRect(x + 2, rowTop + 1, w - 4, PORT_ROW_H - 2);
          }

          // Luminous radial-glow gem socket pin right on the left card border!
          drawPinGem(
            ctx,
            x,
            py,
            pinCol.pin,
            pinCol.comet,
            isHovPort || isApex ? 5.2 : 4.4,
            isHovPort || isActive || isApex || isPrimaryEdge,
          );

          const srcMod = graph.modules[srcId] || graph.symbols[srcId] || `node_${srcId}`;
          const srcDepth = `d${graph.depth[srcId] ?? 0}`;
          const shortInput = formatShortModule(srcMod, isApex ? 34 : 26);

          ctx.textAlign = "left";
          ctx.font = isHovPort
            ? '600 11.8px "IBM Plex Mono", monospace'
            : '500 11.5px "IBM Plex Mono", monospace';
          ctx.fillStyle = isHovPort
            ? (isPaper ? "#111318" : "#FFFDF4")
            : isPaper
              ? "rgba(24, 27, 34, 0.88)"
              : "#E2E8F0";
          ctx.fillText(shortInput, x + 15, py + 0.5);

          ctx.textAlign = "right";
          ctx.font = '500 10.5px "IBM Plex Mono", monospace';
          ctx.fillStyle = isPaper ? "rgba(24, 27, 34, 0.58)" : "#CBD5E1";
          ctx.fillText(srcDepth, x + w - 12, py + 0.5);
        }

        if (totalIn > MAX_VISIBLE_PORTS) {
          const ovY = y + headerH + shown * PORT_ROW_H + 12;
          drawPinGem(ctx, x, ovY, palDark.violet.pin, palDark.violet.comet, 3.6, false);
          ctx.textAlign = "left";
          ctx.font = '500 10.8px "IBM Plex Mono", monospace';
          ctx.fillStyle = isPaper ? "rgba(116, 76, 212, 0.88)" : "#C4B5FD";
          ctx.fillText(`+${totalIn - MAX_VISIBLE_PORTS} more imports (${totalIn} total)`, x + 15, ovY + 0.5);
        }
      }
    }

    // 4. Right-edge Luminous Output Socket Pin
    const outDeg = graph.outDeg[id] ?? 0;
    if (outDeg > 0) {
      const [ox, oy] = getOutputPortWorldPos(layout, id);
      const isPrimaryOut = layout.spinePriority[id] === 2 || isActive;
      const outPal = isPrimaryOut ? palDark.gold : palDark.cyan;
      drawPinGem(ctx, ox, oy, outPal.pin, outPal.comet, isPrimaryOut ? 5.0 : 4.2, isPrimaryOut);
    }

    ctx.restore();
  }

  ctx.restore();
  return { visibleCards: visibleIds.length, visibleWires };
}
