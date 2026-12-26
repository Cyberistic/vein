// Obsidian-Gold Silicon Die Macro Schematic Canvas (real 2,998-gate MOS 6502 Blood WASM).
// Features precision #080B10 micro-dot floor with diagonal studio key-light, beveled smoked-glass
// CPU subsystem cards, etched gold/cyan multi-pass silicon buses with ShowPassingFlash pulses,
// live real-time binary/hex logic-analyzer waveform rail, and an on-die 8x8 64-Universe Fault
// Divergence Jewel Matrix centerpiece in ?cinematic=1 frameless live-clocking mode.

import React, { useEffect, useRef, useState } from "react";
import {
  BLOCK_META,
  FAULT_KIND_LABEL,
  hex8,
  laneSiteFourState,
  type BlockId,
  type CpuSnapshot,
  type CycleWaveSample,
  type DisasmLine,
  type FaultKind,
  type FaultSiteInfo,
  type FourState,
  type LaneState,
  type SchematicLod,
  type VisualTheme,
} from "../types";

interface SchematicCanvasProps {
  readonly snapshot: CpuSnapshot | null;
  readonly waveHistory: readonly CycleWaveSample[];
  readonly romListing: readonly DisasmLine[];
  readonly selectedLane: number;
  readonly selectedSite: number | null;
  readonly faultTool: FaultKind;
  readonly theme: VisualTheme;
  readonly cinematic: boolean;
  readonly onSelectLane: (lane: number) => void;
  readonly onSelectSite: (siteId: number) => void;
  readonly onInjectAtSite: (siteId: number) => void;
  readonly onChangeFaultTool: (kind: FaultKind) => void;
}

interface SiteBox {
  readonly site: FaultSiteInfo;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

interface UniverseCellBox {
  readonly lane: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

interface BusDef {
  readonly fromBlock: BlockId;
  readonly toBlock: BlockId;
  readonly label: string;
  readonly tone: "gold" | "cyan";
  readonly activeLow?: boolean;
  readonly pillT?: number;
  readonly pillDy?: number;
  readonly pts: readonly (readonly [number, number])[];
}

const INTER_BLOCK_BUSES: readonly BusDef[] = [
  {
    fromBlock: 0,
    toBlock: 1,
    label: "ROM[PC]",
    tone: "cyan",
    pillDy: -14,
    pts: [[-345, -205], [-320, -205], [-320, -205], [-295, -205]],
  },
  {
    fromBlock: 1,
    toBlock: 2,
    label: "ALU_OP",
    tone: "gold",
    pillDy: -14,
    pts: [[0, -205], [25, -205], [25, -205], [50, -205]],
  },
  {
    fromBlock: 1,
    toBlock: 3,
    label: "WE_REG",
    tone: "gold",
    activeLow: true,
    pillT: 0.5,
    pts: [[-200, -95], [-200, -68], [-320, -68], [-320, -35]],
  },
  {
    fromBlock: 1,
    toBlock: 4,
    label: "WE_ZP",
    tone: "gold",
    activeLow: true,
    pillT: 0.45,
    pts: [[-65, -95], [-65, -76], [30, -76], [30, -35]],
  },
  {
    fromBlock: 2,
    toBlock: 3,
    label: "ALU[7:0]",
    tone: "gold",
    pillT: 0.34,
    pts: [[225, -95], [225, -52], [-200, -52], [-200, -35]],
  },
  {
    fromBlock: 3,
    toBlock: 2,
    label: "A_BUS",
    tone: "cyan",
    pillT: 0.72,
    pts: [[-145, 22], [-120, 22], [-120, -64], [115, -64], [115, -95]],
  },
  {
    fromBlock: 3,
    toBlock: 4,
    label: "DATA[7:0]",
    tone: "cyan",
    pillDy: -14,
    pts: [[-145, 118], [-120, 118], [-120, 118], [-95, 118]],
  },
  {
    fromBlock: 3,
    toBlock: 0,
    label: "RST",
    tone: "cyan",
    activeLow: true,
    pts: [[-485, -35], [-485, -65], [-490, -65], [-490, -95]],
  },
];

// Telemetry probe buses feeding the on-die 64-Universe Fault Matrix in ?cinematic=1
const MATRIX_CARD = { x: 456, y: -315, w: 332, h: 515 };
const WAVE_CARD_FULL = { x: -630, y: 228, w: 1418, h: 110 };
const WAVE_CARD_STUDIO = { x: -630, y: 228, w: 1030, h: 108 };

const ACTIVE_LOW_SITES = new Set<string>(["WE_A", "WE_X", "WE_ZP"]);

function computeSiteBoxes(sites: readonly FaultSiteInfo[]): SiteBox[] {
  const byBlock: FaultSiteInfo[][] = [[], [], [], [], []];
  for (const s of sites) {
    const arr = byBlock[s.blockId];
    if (arr) arr.push(s);
  }
  const boxes: SiteBox[] = [];
  for (const blk of BLOCK_META) {
    const list = byBlock[blk.id] ?? [];
    if (list.length === 0) continue;
    const padX = 14;
    // Leave clean header space (Block IV also holds live A/X/Y/SP + NVBDIZC strip; Block V reserves right 138px for live 8x8 Zero-Page LED matrix!)
    const topY = blk.id === 3 ? blk.y + 76 : blk.y + 52;
    const rightReserve = blk.id === 4 ? 148 : 0;
    const availW = blk.w - padX * 2 - rightReserve;
    const availH = blk.y + blk.h - topY - 12;
    const cols =
      availW >= 340
        ? Math.min(7, Math.max(4, Math.ceil(Math.sqrt(list.length * 1.9))))
        : Math.min(5, Math.max(3, Math.ceil(Math.sqrt(list.length * 1.4))));
    const rows = Math.max(1, Math.ceil(list.length / cols));
    const gapX = 5;
    const gapY = 5;
    const cellW = Math.max(24, (availW - gapX * (cols - 1)) / cols);
    const cellH = Math.max(20, Math.min(31, (availH - gapY * (rows - 1)) / rows));

    for (let i = 0; i < list.length; i += 1) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      boxes.push({
        site: list[i]!,
        x: blk.x + padX + col * (cellW + gapX),
        y: topY + row * (cellH + gapY),
        w: cellW,
        h: cellH,
      });
    }
  }
  return boxes;
}

function computeMatrixCellBoxes(): UniverseCellBox[] {
  const padX = 16;
  const gridY = MATRIX_CARD.y + 132;
  const gridSize = MATRIX_CARD.w - padX * 2;
  const gap = 5;
  const cell = (gridSize - gap * 7) / 8;
  const out: UniverseCellBox[] = [];
  for (let i = 0; i < 64; i += 1) {
    const col = i % 8;
    const row = Math.floor(i / 8);
    out.push({
      lane: i,
      x: MATRIX_CARD.x + padX + col * (cell + gap),
      y: gridY + row * (cell + gap),
      w: cell,
      h: cell,
    });
  }
  return out;
}

const MATRIX_CELL_BOXES = computeMatrixCellBoxes();

function blockAggregateState(sites: readonly FaultSiteInfo[], blockId: BlockId, lane: number): FourState {
  let anyHigh = false;
  for (const s of sites) {
    if (s.blockId !== blockId) continue;
    const st = laneSiteFourState(s, lane);
    if (st === 2) return 2;
    if (st === 3) return 3;
    if (st === 1) anyHigh = true;
  }
  return anyHigh ? 1 : 0;
}

function stateColors(
  st: FourState,
  theme: VisualTheme,
): { stroke: string; glow: string; fill: string; text: string } {
  const isDark = theme === "blackboard";
  if (st === 2) {
    return isDark
      ? { stroke: "#F4BE62", glow: "rgba(244, 190, 98, 0.42)", fill: "rgba(126, 78, 20, 0.42)", text: "#FCE2B0" }
      : { stroke: "#B56C18", glow: "rgba(181, 108, 24, 0.22)", fill: "rgba(240, 172, 95, 0.22)", text: "#7A450A" };
  }
  if (st === 3) {
    return isDark
      ? { stroke: "#B284CC", glow: "rgba(178, 132, 204, 0.36)", fill: "rgba(74, 46, 92, 0.44)", text: "#E7D1F2" }
      : { stroke: "#6F4985", glow: "rgba(111, 73, 133, 0.2)", fill: "rgba(154, 114, 172, 0.18)", text: "#4F2E63" };
  }
  if (st === 1) {
    return isDark
      ? { stroke: "#58D4EE", glow: "rgba(88, 212, 238, 0.36)", fill: "rgba(24, 84, 104, 0.40)", text: "#F1F5F9" }
      : { stroke: "#1D728C", glow: "rgba(29, 114, 140, 0.18)", fill: "rgba(88, 196, 221, 0.18)", text: "#103D4C" };
  }
  return isDark
    ? { stroke: "rgba(226, 232, 240, 0.16)", glow: "rgba(0,0,0,0)", fill: "rgba(14, 18, 27, 0.86)", text: "rgba(203, 213, 225, 0.64)" }
    : { stroke: "rgba(24, 28, 36, 0.16)", glow: "rgba(0,0,0,0)", fill: "rgba(255, 255, 255, 0.92)", text: "rgba(24, 28, 36, 0.65)" };
}

export function SchematicCanvas({
  snapshot,
  waveHistory,
  romListing,
  selectedLane,
  selectedSite,
  faultTool,
  theme,
  cinematic,
  onSelectLane,
  onSelectSite,
  onInjectAtSite,
  onChangeFaultTool,
}: SchematicCanvasProps): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  const camRef = useRef({ cx: 75, cy: 10, zoom: 0.85, targetCx: 75, targetCy: 10, targetZoom: 0.85 });
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
  }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
  });
  const hoveredSiteRef = useRef<number | null>(null);
  const [hoveredInfo, setHoveredInfo] = useState<{ site: FaultSiteInfo; sx: number; sy: number } | null>(null);
  const [lodLabel, setLodLabel] = useState<SchematicLod>("L1_BLOCKS");

  const snapRef = useRef<CpuSnapshot | null>(snapshot);
  const waveRef = useRef<readonly CycleWaveSample[]>(waveHistory);
  const romRef = useRef<readonly DisasmLine[]>(romListing);
  const laneRef = useRef<number>(selectedLane);
  const selSiteRef = useRef<number | null>(selectedSite);
  const themeRef = useRef<VisualTheme>(theme);
  const cinematicRef = useRef<boolean>(cinematic);
  const siteBoxesRef = useRef<SiteBox[]>([]);

  snapRef.current = snapshot;
  waveRef.current = waveHistory;
  romRef.current = romListing;
  laneRef.current = selectedLane;
  selSiteRef.current = selectedSite;
  themeRef.current = theme;
  cinematicRef.current = cinematic;
  siteBoxesRef.current = snapshot ? computeSiteBoxes(snapshot.sites) : [];

  const screenToWorld = (sx: number, sy: number, w: number, h: number): { wx: number; wy: number } => {
    const c = camRef.current;
    return {
      wx: (sx - w * 0.5) / c.zoom + c.cx,
      wy: (sy - h * 0.5) / c.zoom + c.cy,
    };
  };

  const fitView = (zoomTarget?: number): void => {
    const wrap = wrapRef.current;
    const w = wrap?.clientWidth ?? 960;
    const h = wrap?.clientHeight ?? 700;
    if (cinematicRef.current) {
      // Fit full 6-block silicon die + 64-universe centerpiece + bottom waveform rail cleanly in 1440x900
      const worldW = 1525;
      const worldH = 775;
      const fitZoom = Math.min((w - 52) / worldW, (h - 52) / worldH);
      camRef.current.targetCx = 78;
      camRef.current.targetCy = -6;
      camRef.current.targetZoom = zoomTarget ?? Math.max(0.5, Math.min(1.18, fitZoom));
    } else {
      const worldW = 1130;
      const worldH = 740;
      const fitZoom = Math.min((w - 44) / worldW, (h - 86) / worldH);
      camRef.current.targetCx = -114;
      camRef.current.targetCy = 6;
      camRef.current.targetZoom = zoomTarget ?? Math.max(0.45, Math.min(1.25, fitZoom));
    }
  };

  const jumpLod = (lod: SchematicLod): void => {
    if (lod === "L0_DIE") {
      camRef.current.targetCx = -114;
      camRef.current.targetCy = 6;
      camRef.current.targetZoom = 0.54;
    } else if (lod === "L1_BLOCKS") {
      fitView();
    } else {
      camRef.current.targetCx = 210;
      camRef.current.targetCy = -205;
      camRef.current.targetZoom = 1.55;
    }
  };

  useEffect(() => {
    fitView();
    camRef.current.cx = camRef.current.targetCx;
    camRef.current.cy = camRef.current.targetCy;
    camRef.current.zoom = camRef.current.targetZoom;
  }, [cinematic]);

  useEffect(() => {
    const onResize = () => fitView();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (ev: WheelEvent): void => {
      if (cinematicRef.current) return;
      ev.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = ev.clientX - rect.left;
      const sy = ev.clientY - rect.top;
      const before = screenToWorld(sx, sy, rect.width, rect.height);
      const factor = Math.exp(-ev.deltaY * 0.0018);
      const nextZ = Math.max(0.4, Math.min(3.2, camRef.current.targetZoom * factor));
      camRef.current.targetZoom = nextZ;
      camRef.current.zoom = nextZ;
      camRef.current.targetCx = before.wx - (sx - rect.width * 0.5) / nextZ;
      camRef.current.targetCy = before.wy - (sy - rect.height * 0.5) / nextZ;
      camRef.current.cx = camRef.current.targetCx;
      camRef.current.cy = camRef.current.targetCy;
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    let lastLod: SchematicLod = "L1_BLOCKS";

    const render = (now: number): void => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = Math.max(300, wrap.clientWidth);
      const cssH = Math.max(240, wrap.clientHeight);
      const pw = Math.floor(cssW * dpr);
      const ph = Math.floor(cssH * dpr);
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }

      const cam = camRef.current;
      cam.cx += (cam.targetCx - cam.cx) * 0.16;
      cam.cy += (cam.targetCy - cam.cy) * 0.16;
      cam.zoom += (cam.targetZoom - cam.zoom) * 0.16;

      const curLod: SchematicLod =
        cam.zoom < 0.62 ? "L0_DIE" : cam.zoom < 1.25 ? "L1_BLOCKS" : "L2_GATES";
      if (curLod !== lastLod) {
        lastLod = curLod;
        setLodLabel(curLod);
      }

      const t = now * 0.001;
      const isDark = themeRef.current === "blackboard";
      const isCin = cinematicRef.current;
      const bgHex = isDark ? "#080B10" : "#FAF8F3";
      const inkHex = isDark ? "#F0F4FA" : "#181C24";
      const mutedHex = isDark ? "rgba(186, 198, 218, 0.58)" : "rgba(24, 28, 36, 0.56)";
      const blueHex = isDark ? "#58D4EE" : "#1D728C";
      const goldHex = isDark ? "#F4BE62" : "#B56C18";
      const emeraldHex = isDark ? "#4ADE80" : "#2E7D32";
      const coralHex = isDark ? "#F43F5E" : "#C93D33";

      const snap = snapRef.current;
      const waves = waveRef.current;
      const rom = romRef.current;
      const laneIdx = laneRef.current;
      const goldenLane: LaneState | null = snap?.lanes[0] ?? null;
      const activeLane: LaneState | null = snap?.lanes[laneIdx] ?? goldenLane;
      const sites = snap?.sites ?? [];
      const boxes = siteBoxesRef.current;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // 1. Deep Obsidian Floor (#080B10) with soft diagonal studio key-light sweep
      ctx.fillStyle = bgHex;
      ctx.fillRect(0, 0, cssW, cssH);

      if (isDark) {
        const keySweep = ctx.createRadialGradient(
          cssW * 0.28,
          cssH * 0.22,
          20,
          cssW * 0.45,
          cssH * 0.52,
          Math.max(cssW, cssH) * 0.85,
        );
        keySweep.addColorStop(0.0, "rgba(244, 190, 98, 0.055)");
        keySweep.addColorStop(0.45, "rgba(88, 212, 238, 0.032)");
        keySweep.addColorStop(1.0, "rgba(4, 6, 10, 0.25)");
        ctx.fillStyle = keySweep;
        ctx.fillRect(0, 0, cssW, cssH);
      }

      // 2. Precision Zoom-Synchronized Micro-Dot Darkroom Floor
      const dotWorldStep = 24;
      const dotScreenStep = Math.max(12, dotWorldStep * cam.zoom);
      const originSx = cssW * 0.5 - cam.cx * cam.zoom;
      const originSy = cssH * 0.5 - cam.cy * cam.zoom;
      const startX = ((originSx % dotScreenStep) + dotScreenStep) % dotScreenStep;
      const startY = ((originSy % dotScreenStep) + dotScreenStep) % dotScreenStep;
      const dotR = Math.max(0.75, Math.min(1.25, 0.95 * Math.sqrt(cam.zoom)));

      ctx.fillStyle = isDark ? "rgba(216, 228, 248, 0.16)" : "rgba(24, 28, 36, 0.15)";
      ctx.beginPath();
      for (let sx = startX; sx < cssW; sx += dotScreenStep) {
        for (let sy = startY; sy < cssH; sy += dotScreenStep) {
          ctx.moveTo(sx + dotR, sy);
          ctx.arc(sx, sy, dotR, 0, Math.PI * 2);
        }
      }
      ctx.fill();

      // World transform
      ctx.save();
      ctx.translate(cssW * 0.5, cssH * 0.5);
      ctx.scale(cam.zoom, cam.zoom);
      ctx.translate(-cam.cx, -cam.cy);

      // 3. Beveled Obsidian-Gold Silicon Die Package Frame + Gold Bond-Finger Pins
      const dieX = -664;
      const dieY = -362;
      const dieW = isCin ? 1486 : 1098;
      const dieH = 728;

      ctx.save();
      if (isDark) {
        ctx.shadowColor = "rgba(0, 0, 0, 0.72)";
        ctx.shadowBlur = 42;
        ctx.shadowOffsetY = 18;
      }
      const dieGrad = ctx.createLinearGradient(dieX, dieY, dieX + dieW, dieY + dieH);
      if (isDark) {
        dieGrad.addColorStop(0.0, "rgba(18, 22, 32, 0.86)");
        dieGrad.addColorStop(0.5, "rgba(11, 14, 21, 0.92)");
        dieGrad.addColorStop(1.0, "rgba(15, 18, 28, 0.88)");
      } else {
        dieGrad.addColorStop(0.0, "rgba(255, 255, 255, 0.76)");
        dieGrad.addColorStop(1.0, "rgba(245, 240, 230, 0.86)");
      }
      ctx.fillStyle = dieGrad;
      roundRect(ctx, dieX, dieY, dieW, dieH, 16);
      ctx.fill();
      ctx.restore();

      // Hairline brushed-gold outer package bevel + top specular highlight
      ctx.strokeStyle = isDark ? "rgba(244, 190, 98, 0.34)" : "rgba(181, 108, 24, 0.28)";
      ctx.lineWidth = 1.5;
      roundRect(ctx, dieX, dieY, dieW, dieH, 16);
      ctx.stroke();

      ctx.strokeStyle = isDark ? "rgba(255, 244, 214, 0.28)" : "rgba(255, 255, 255, 0.65)";
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(dieX + 20, dieY + 1);
      ctx.lineTo(dieX + dieW - 20, dieY + 1);
      ctx.stroke();

      // Subtle ceramic-gold package bond-pad fingers along top & bottom die rails
      const pinStep = 52;
      ctx.fillStyle = isDark ? "rgba(244, 190, 98, 0.28)" : "rgba(181, 108, 24, 0.22)";
      for (let px = dieX + 46; px < dieX + dieW - 46; px += pinStep) {
        roundRect(ctx, px, dieY - 5, 16, 6, 1.5);
        ctx.fill();
        roundRect(ctx, px, dieY + dieH - 1, 16, 6, 1.5);
        ctx.fill();
      }

      // Editorial Silicon Die Header Strip
      ctx.font = 'italic 600 15.5px "STIX Two Text", Georgia, serif';
      ctx.fillStyle = inkHex;
      ctx.fillText("VEIN // MOS 6502 Silicon Die", dieX + 26, dieY + 27);

      ctx.font = '500 10.5px "IBM Plex Mono", monospace';
      ctx.fillStyle = goldHex;
      const gateStr = snap ? snap.summary.gateCount.toLocaleString() : "2,998";
      const cycStr = snap ? `CLK #${snap.summary.cycle}` : "CLK #0";
      const stepUs = snap
        ? snap.summary.lastStepUs >= 1
          ? `${snap.summary.lastStepUs.toFixed(0)} µs / 64×`
          : "< 0.1 ms / 64×"
        : "—";
      ctx.fillText(
        `${gateStr} GATES · 64 PARALLEL UNIVERSES · ${cycStr} · ${stepUs}`,
        dieX + 244,
        dieY + 26.5,
      );

      // Right-aligned active lane pill on die frame
      const laneTag =
        laneIdx === 0
          ? "LANE 0 · GOLDEN REFERENCE"
          : `LANE #${laneIdx} · ${activeLane?.xCorrupted ? "X-HAZARD" : activeLane?.diverged ? "FAULT DIVERGED" : "MASKED"}`;
      ctx.font = '600 10px "IBM Plex Mono", monospace';
      const ltW = ctx.measureText(laneTag).width + 18;
      const ltX = dieX + dieW - ltW - 22;
      ctx.fillStyle =
        laneIdx === 0
          ? "rgba(74, 222, 128, 0.14)"
          : activeLane?.xCorrupted
            ? "rgba(244, 190, 98, 0.16)"
            : activeLane?.diverged
              ? "rgba(244, 63, 94, 0.18)"
              : "rgba(88, 212, 238, 0.14)";
      roundRect(ctx, ltX, dieY + 12, ltW, 20, 10);
      ctx.fill();
      ctx.strokeStyle =
        laneIdx === 0
          ? emeraldHex
          : activeLane?.xCorrupted
            ? goldHex
            : activeLane?.diverged
              ? coralHex
              : blueHex;
      ctx.lineWidth = 1;
      roundRect(ctx, ltX, dieY + 12, ltW, 20, 10);
      ctx.stroke();
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fillText(laneTag, ltX + 9, dieY + 25.5);

      // 4. Etched Gold & Cyan Multi-Pass Silicon Buses with ShowPassingFlash Pulses
      const busPills: { x: number; y: number; label: string; activeLow: boolean; color: string }[] = [];
      for (let bi = 0; bi < INTER_BLOCK_BUSES.length; bi += 1) {
        const bus = INTER_BLOCK_BUSES[bi]!;
        const st = blockAggregateState(sites, bus.fromBlock, laneIdx);
        const isHaz = st === 2;
        const isActive = st !== 0;
        const strokeCol = isHaz
          ? goldHex
          : isActive
            ? bus.tone === "gold"
              ? goldHex
              : blueHex
            : isDark
              ? "rgba(180, 196, 220, 0.22)"
              : "rgba(24, 28, 36, 0.22)";
        const glowCol = isHaz
          ? "rgba(244, 190, 98, 0.36)"
          : bus.tone === "gold"
            ? "rgba(244, 190, 98, 0.26)"
            : "rgba(88, 212, 238, 0.26)";

        // Ambient glow halo
        if (isDark && isActive) {
          tracePolyline(ctx, bus.pts);
          ctx.strokeStyle = glowCol;
          ctx.lineWidth = 7.5;
          ctx.lineJoin = "round";
          ctx.stroke();
        }

        // Core etched copper/gold trace
        tracePolyline(ctx, bus.pts);
        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = isActive ? 2.3 : 1.35;
        ctx.lineJoin = "round";
        ctx.setLineDash(isHaz ? [6, 4] : []);
        ctx.stroke();
        ctx.setLineDash([]);

        // Gold metallic bond pads at bus terminals
        const startPt = bus.pts[0]!;
        const endPt = bus.pts[bus.pts.length - 1]!;
        for (const pt of [startPt, endPt]) {
          ctx.fillStyle = isDark ? "#0D111A" : "#FFFFFF";
          ctx.beginPath();
          ctx.arc(pt[0], pt[1], 4.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = strokeCol;
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }

        // Travelling luminous ShowPassingFlash light packet
        if (isActive) {
          const frac = (t * 0.65 + bi * 0.17) % 1;
          const p = samplePts(bus.pts, frac);
          const pGrad = ctx.createRadialGradient(p.x, p.y, 0.5, p.x, p.y, 8.5);
          pGrad.addColorStop(0.0, "#FFFFFF");
          pGrad.addColorStop(0.45, strokeCol);
          pGrad.addColorStop(1.0, "rgba(0,0,0,0)");
          ctx.fillStyle = pGrad;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 8.5, 0, Math.PI * 2);
          ctx.fill();
        }

        const mid = samplePts(bus.pts, bus.pillT ?? 0.5);
        busPills.push({
          x: mid.x,
          y: mid.y + (bus.pillDy ?? 0),
          label: bus.label,
          activeLow: Boolean(bus.activeLow),
          color: strokeCol,
        });
      }

      // In ?cinematic=1, draw glowing gold/crimson probe telemetry buses feeding the 64-Universe Fault Matrix!
      if (isCin) {
        const probeBuses: Array<{ pts: readonly (readonly [number, number])[]; color: string; label: string }> = [
          { pts: [[400, -205], [428, -205], [428, -205], [456, -205]], color: goldHex, label: "64× ALU" },
          { pts: [[400, 82], [428, 82], [428, 82], [456, 82]], color: coralHex, label: "FAULT Δ" },
        ];
        for (let pi = 0; pi < probeBuses.length; pi += 1) {
          const pb = probeBuses[pi]!;
          tracePolyline(ctx, pb.pts);
          ctx.strokeStyle = pb.color === coralHex ? "rgba(244, 63, 94, 0.30)" : "rgba(244, 190, 98, 0.28)";
          ctx.lineWidth = 7.5;
          ctx.stroke();

          tracePolyline(ctx, pb.pts);
          ctx.strokeStyle = pb.color;
          ctx.lineWidth = 2.2;
          ctx.stroke();

          const p = samplePts(pb.pts, (t * 0.8 + pi * 0.45) % 1);
          const g = ctx.createRadialGradient(p.x, p.y, 0.5, p.x, p.y, 8);
          g.addColorStop(0, "#FFFFFF");
          g.addColorStop(0.45, pb.color);
          g.addColorStop(1, "rgba(0,0,0,0)");
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 8, 0, Math.PI * 2);
          ctx.fill();

          const mid = samplePts(pb.pts, 0.5);
          busPills.push({ x: mid.x, y: mid.y - 14, label: pb.label, activeLow: false, color: pb.color });
        }
      }

      // 5. Render the 5 Beveled Smoked-Glass CPU Subsystem Blocks
      const blockFaultCounts = [0, 0, 0, 0, 0];
      if (snap) {
        for (let li = 1; li < snap.lanes.length; li += 1) {
          const ln = snap.lanes[li]!;
          if (ln.faultKind !== 0 && ln.faultSite >= 0 && ln.faultSite < sites.length) {
            const b = sites[ln.faultSite]!.blockId;
            blockFaultCounts[b] = (blockFaultCounts[b] ?? 0) + 1;
          }
        }
      }

      const activeInsn =
        activeLane !== null ? rom.find((r) => r.addr === activeLane.pc) ?? null : null;

      for (const blk of BLOCK_META) {
        const hasActiveLaneFault =
          activeLane !== null &&
          activeLane.faultKind !== 0 &&
          activeLane.faultSite >= 0 &&
          sites[activeLane.faultSite]?.blockId === blk.id;

        const accentCol =
          blk.accent === "gold" ? goldHex : blk.accent === "emerald" ? emeraldHex : blueHex;
        drawSmokedGlassCard(ctx, blk.x, blk.y, blk.w, blk.h, 11, isDark, hasActiveLaneFault ? goldHex : accentCol, hasActiveLaneFault);

        // Card title & subtitle
        ctx.font = '600 14px "STIX Two Text", Georgia, serif';
        ctx.fillStyle = inkHex;
        ctx.fillText(`${blk.code}. ${blk.name}`, blk.x + 14, blk.y + 20);

        ctx.font = '400 9.5px "IBM Plex Mono", monospace';
        ctx.fillStyle = mutedHex;
        ctx.fillText(blk.subtitle, blk.x + 14, blk.y + 34);

        // Live architectural readout badge in top-right of each CPU block!
        let liveBadge = "";
        let badgeCol = accentCol;
        if (blk.id === 0 && activeLane) {
          liveBadge = `PC ${hex8(activeLane.pc)}`;
        } else if (blk.id === 1 && activeInsn) {
          liveBadge = activeInsn.mnemonic;
        } else if (blk.id === 2) {
          let aluByte = 0;
          for (let b = 0; b < 8; b += 1) {
            const s = sites[56 + b];
            if (s && laneSiteFourState(s, laneIdx) === 1) aluByte |= 1 << b;
          }
          liveBadge = `OUT ${hex8(aluByte)}`;
        } else if (blk.id === 3 && activeLane) {
          const fc = blockFaultCounts[blk.id] ?? 0;
          liveBadge = fc > 0 ? `${fc} PROBES` : `A ${hex8(activeLane.a)}`;
          if (fc > 0) badgeCol = goldHex;
        } else if (blk.id === 4) {
          const fc = blockFaultCounts[blk.id] ?? 0;
          liveBadge = fc > 0 ? `${fc} PROBES` : "ZP[$00..$07]";
          if (fc > 0) badgeCol = goldHex;
        }

        if (liveBadge) {
          ctx.font = '600 9.5px "IBM Plex Mono", monospace';
          const bw = ctx.measureText(liveBadge).width + 14;
          const bx = blk.x + blk.w - bw - 10;
          ctx.fillStyle = isDark ? "rgba(8, 12, 20, 0.85)" : "rgba(24, 28, 36, 0.06)";
          roundRect(ctx, bx, blk.y + 10, bw, 19, 9.5);
          ctx.fill();
          ctx.strokeStyle = badgeCol;
          ctx.globalAlpha = 0.55;
          roundRect(ctx, bx, blk.y + 10, bw, 19, 9.5);
          ctx.stroke();
          ctx.globalAlpha = 1;
          ctx.fillStyle = badgeCol;
          ctx.fillText(liveBadge, bx + 7, blk.y + 22.5);
        }

        // Block IV: Inline Live Architectural Register & NVBDIZC Flag Strip!
        if (blk.id === 3 && activeLane && goldenLane) {
          const stripY = blk.y + 44;
          const regs: Array<[string, number, number]> = [
            ["A", activeLane.a, goldenLane.a],
            ["X", activeLane.x, goldenLane.x],
            ["Y", activeLane.y, goldenLane.y],
            ["SP", 0xfd, 0xfd],
          ];
          let rx = blk.x + 14;
          for (const [rName, rVal, gVal] of regs) {
            const diff = laneIdx > 0 && rVal !== gVal;
            const rw = 62;
            ctx.fillStyle = diff ? "rgba(244, 63, 94, 0.20)" : "rgba(10, 14, 22, 0.82)";
            roundRect(ctx, rx, stripY, rw, 22, 5);
            ctx.fill();
            ctx.strokeStyle = diff ? coralHex : "rgba(88, 212, 238, 0.25)";
            ctx.lineWidth = 1;
            roundRect(ctx, rx, stripY, rw, 22, 5);
            ctx.stroke();
            ctx.font = '600 9px "IBM Plex Mono", monospace';
            ctx.fillStyle = mutedHex;
            ctx.fillText(rName, rx + 6, stripY + 14);
            ctx.fillStyle = diff ? "#FDA4AF" : inkHex;
            ctx.fillText(hex8(rVal), rx + 26, stripY + 14);
            rx += rw + 6;
          }

          // NVBDIZC 7-bit processor status jewel strip
          const fN = (activeLane.flags & 4) !== 0;
          const fZ = (activeLane.flags & 1) !== 0;
          const fC = (activeLane.flags & 2) !== 0;
          const flagBits: Array<[string, boolean]> = [
            ["N", fN],
            ["V", false],
            ["B", false],
            ["D", false],
            ["I", true],
            ["Z", fZ],
            ["C", fC],
          ];
          let fx = rx + 6;
          for (const [ch, on] of flagBits) {
            ctx.fillStyle = on ? "rgba(244, 190, 98, 0.24)" : "rgba(10, 14, 22, 0.72)";
            roundRect(ctx, fx, stripY, 21, 22, 4);
            ctx.fill();
            ctx.strokeStyle = on ? goldHex : "rgba(226, 232, 240, 0.14)";
            ctx.lineWidth = 1;
            roundRect(ctx, fx, stripY, 21, 22, 4);
            ctx.stroke();
            ctx.font = '600 9px "IBM Plex Mono", monospace';
            ctx.fillStyle = on ? "#FDE68A" : mutedHex;
            ctx.textAlign = "center";
            ctx.fillText(ch, fx + 10.5, stripY + 14);
            ctx.textAlign = "left";
            fx += 24;
          }
        }

        // Block V: Live Embedded 8x8 Zero-Page Hardware LED Matrix inside the silicon card!
        if (blk.id === 4 && activeLane && goldenLane) {
          const mx = blk.x + blk.w - 146;
          const my = blk.y + 52;
          const ms = 132;
          ctx.fillStyle = isDark ? "rgba(6, 9, 14, 0.94)" : "rgba(24, 28, 36, 0.06)";
          roundRect(ctx, mx, my, ms, ms, 7);
          ctx.fill();
          ctx.strokeStyle = isDark ? "rgba(74, 222, 128, 0.26)" : "rgba(24, 28, 36, 0.16)";
          ctx.lineWidth = 1;
          roundRect(ctx, mx, my, ms, ms, 7);
          ctx.stroke();

          const pad = 7;
          const gap = 3;
          const pxSize = (ms - pad * 2 - gap * 7) / 8;
          for (let row = 0; row < 8; row += 1) {
            const bVal = activeLane.zp[row] ?? 0;
            const gVal = goldenLane.zp[row] ?? 0;
            for (let col = 0; col < 8; col += 1) {
              const mask = 1 << (7 - col);
              const on = (bVal & mask) !== 0;
              const diff = laneIdx > 0 && on !== ((gVal & mask) !== 0);
              const lx = mx + pad + col * (pxSize + gap);
              const ly = my + pad + row * (pxSize + gap);
              if (diff) {
                ctx.fillStyle = coralHex;
              } else if (on) {
                ctx.fillStyle = emeraldHex;
              } else {
                ctx.fillStyle = isDark ? "rgba(255, 255, 255, 0.06)" : "rgba(24, 28, 36, 0.08)";
              }
              roundRect(ctx, lx, ly, pxSize, pxSize, 2.5);
              ctx.fill();
            }
          }
          ctx.font = '500 8.5px "IBM Plex Mono", monospace';
          ctx.fillStyle = mutedHex;
          ctx.textAlign = "center";
          ctx.fillText("8×8 LIVE ZP MATRIX", mx + ms * 0.5, my + ms + 16);
          ctx.textAlign = "left";
        }
      }

      // 6. Clickable Gate Probe Sites inside all 5 CPU blocks
      const siteHeat = new Map<number, number>();
      if (snap) {
        for (let li = 1; li < snap.lanes.length; li += 1) {
          const ln = snap.lanes[li]!;
          if (ln.faultKind !== 0 && ln.faultSite >= 0) {
            siteHeat.set(ln.faultSite, (siteHeat.get(ln.faultSite) ?? 0) + 1);
          }
        }
      }

      for (const box of boxes) {
        const s = box.site;
        const st = laneSiteFourState(s, laneIdx);
        const goldenSt = laneSiteFourState(s, 0);
        const divergedHere = laneIdx > 0 && st !== goldenSt;
        const cols = stateColors(st, themeRef.current);
        const isSel = selSiteRef.current === s.siteId;
        const isHov = hoveredSiteRef.current === s.siteId;
        const isLaneTarget =
          activeLane !== null && activeLane.faultKind !== 0 && activeLane.faultSite === s.siteId;
        const heat = siteHeat.get(s.siteId) ?? 0;

        ctx.fillStyle = cols.fill;
        roundRect(ctx, box.x, box.y, box.w, box.h, 5);
        ctx.fill();

        ctx.strokeStyle = isLaneTarget
          ? goldHex
          : isSel || isHov
            ? inkHex
            : divergedHere
              ? coralHex
              : cols.stroke;
        ctx.lineWidth = isLaneTarget || isSel ? 1.85 : isHov ? 1.5 : 1.0;
        roundRect(ctx, box.x, box.y, box.w, box.h, 5);
        ctx.stroke();

        ctx.save();
        ctx.beginPath();
        ctx.rect(box.x + 2, box.y + 1, box.w - 4, box.h - 2);
        ctx.clip();

        const shortName = s.name.length > 7 && cam.zoom < 1.12 ? s.name.slice(0, 7) : s.name;
        const fontSize = cam.zoom > 1.25 ? 8.4 : 7.5;
        ctx.font = `500 ${fontSize}px "IBM Plex Mono", monospace`;
        ctx.fillStyle = cols.text;
        const textY = box.y + 11.5;
        ctx.fillText(shortName, box.x + 4, textY);

        if (ACTIVE_LOW_SITES.has(s.name)) {
          const nw = ctx.measureText(shortName).width;
          ctx.strokeStyle = cols.text;
          ctx.lineWidth = 0.85;
          ctx.beginPath();
          ctx.moveTo(box.x + 4, textY - fontSize - 0.7);
          ctx.lineTo(box.x + 4 + nw, textY - fontSize - 0.7);
          ctx.stroke();
        }

        const stateChar = st === 0 ? "0" : st === 1 ? "1" : st === 2 ? "X" : "Z";
        ctx.font = '600 8px "IBM Plex Mono", monospace';
        ctx.fillStyle =
          st === 2 ? goldHex : st === 3 ? "#B284CC" : st === 1 ? blueHex : mutedHex;
        ctx.fillText(stateChar, box.x + 4, box.y + box.h - 4);

        if (isLaneTarget && activeLane) {
          ctx.fillStyle = goldHex;
          ctx.textAlign = "right";
          ctx.fillText(FAULT_KIND_LABEL[activeLane.faultKind], box.x + box.w - 3, box.y + box.h - 4);
          ctx.textAlign = "left";
        } else if (heat > 0) {
          ctx.beginPath();
          ctx.arc(box.x + box.w - 6, box.y + box.h - 6.5, 2.2, 0, Math.PI * 2);
          ctx.fillStyle = goldHex;
          ctx.fill();
        }
        ctx.restore();
      }

      // 7. In ?cinematic=1: Render the HERO CENTERPIECE VI. 64-Universe Fault Divergence Jewel Matrix!
      if (isCin && snap) {
        const mc = MATRIX_CARD;
        drawSmokedGlassCard(ctx, mc.x, mc.y, mc.w, mc.h, 12, isDark, goldHex, true);

        ctx.font = '600 15px "STIX Two Text", Georgia, serif';
        ctx.fillStyle = inkHex;
        ctx.fillText("VI. 64-Universe Fault Matrix", mc.x + 16, mc.y + 22);

        ctx.font = '400 9.5px "IBM Plex Mono", monospace';
        ctx.fillStyle = mutedHex;
        ctx.fillText("Simultaneous Bit-Parallel 64-Lane Divergence", mc.x + 16, mc.y + 37);

        // 3 KPI Jewel Counters (Detected, X-Hazard, Masked)
        const kpis: Array<[string, number, string]> = [
          ["DETECTED", snap.summary.detectedCount, coralHex],
          ["X-HAZARD", snap.summary.xCorruptedCount, goldHex],
          ["MASKED", snap.summary.silentCount, blueHex],
        ];
        const kpiW = (mc.w - 32 - 12) / 3;
        for (let ki = 0; ki < 3; ki += 1) {
          const [kLbl, kVal, kCol] = kpis[ki]!;
          const kx = mc.x + 16 + ki * (kpiW + 6);
          const ky = mc.y + 50;
          ctx.fillStyle = "rgba(8, 11, 18, 0.86)";
          roundRect(ctx, kx, ky, kpiW, 42, 7);
          ctx.fill();
          ctx.strokeStyle = "rgba(255, 255, 255, 0.10)";
          ctx.lineWidth = 1;
          roundRect(ctx, kx, ky, kpiW, 42, 7);
          ctx.stroke();

          ctx.font = '500 8px "IBM Plex Mono", monospace';
          ctx.fillStyle = mutedHex;
          ctx.fillText(kLbl, kx + 8, ky + 14);
          ctx.font = '600 17px "IBM Plex Mono", monospace';
          ctx.fillStyle = kCol;
          ctx.fillText(String(kVal), kx + 8, ky + 34);
        }

        // Fault coverage progress rail
        const armed = snap.summary.activeFaultCount;
        const detTotal = snap.summary.detectedCount + snap.summary.xCorruptedCount;
        const covPct = armed > 0 ? Math.min(100, Math.round((detTotal / armed) * 100)) : 0;
        ctx.font = '500 9px "IBM Plex Mono", monospace';
        ctx.fillStyle = mutedHex;
        ctx.fillText(`COVERAGE (${armed}/63 ARMED)`, mc.x + 16, mc.y + 110);
        ctx.fillStyle = goldHex;
        ctx.textAlign = "right";
        ctx.fillText(`${covPct}%`, mc.x + mc.w - 16, mc.y + 110);
        ctx.textAlign = "left";

        ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
        roundRect(ctx, mc.x + 16, mc.y + 116, mc.w - 32, 6, 3);
        ctx.fill();
        const barGrad = ctx.createLinearGradient(mc.x + 16, 0, mc.x + mc.w - 16, 0);
        barGrad.addColorStop(0, emeraldHex);
        barGrad.addColorStop(0.55, goldHex);
        barGrad.addColorStop(1, coralHex);
        ctx.fillStyle = barGrad;
        roundRect(ctx, mc.x + 16, mc.y + 116, ((mc.w - 32) * covPct) / 100, 6, 3);
        ctx.fill();

        // Faceted 8x8 Emerald / Amber / Crimson Jewel-Cell Heatmap!
        for (const cb of MATRIX_CELL_BOXES) {
          const ln = snap.lanes[cb.lane];
          if (!ln) continue;
          const isSel = ln.lane === laneIdx;
          let topCol = "#1C2434";
          let botCol = "#101521";
          let rimCol = "rgba(148, 163, 184, 0.25)";
          let txtCol = "rgba(203, 213, 225, 0.72)";

          if (ln.lane === 0) {
            topCol = "#4ADE80";
            botCol = "#166534";
            rimCol = "#86EFAC";
            txtCol = "#052E16";
          } else if (ln.xCorrupted) {
            topCol = "#FBBF24";
            botCol = "#92400E";
            rimCol = "#FDE68A";
            txtCol = "#FFFBEB";
          } else if (ln.diverged) {
            topCol = "#FB7185";
            botCol = "#9F1239";
            rimCol = "#FDA4AF";
            txtCol = "#FFF1F2";
          } else if (ln.faultKind !== 0) {
            topCol = "#334155";
            botCol = "#1E293B";
            rimCol = "rgba(88, 212, 238, 0.42)";
            txtCol = "#CBD5E1";
          }

          const g = ctx.createLinearGradient(cb.x, cb.y, cb.x, cb.y + cb.h);
          g.addColorStop(0, topCol);
          g.addColorStop(1, botCol);
          ctx.fillStyle = g;
          roundRect(ctx, cb.x, cb.y, cb.w, cb.h, 5.5);
          ctx.fill();

          // Top jewel specular facet glint
          ctx.fillStyle = "rgba(255, 255, 255, 0.22)";
          roundRect(ctx, cb.x + 2, cb.y + 1.5, cb.w - 4, cb.h * 0.36, 3);
          ctx.fill();

          ctx.strokeStyle = isSel ? "#FFFFFF" : rimCol;
          ctx.lineWidth = isSel ? 2.1 : 1.0;
          roundRect(ctx, cb.x, cb.y, cb.w, cb.h, 5.5);
          ctx.stroke();

          ctx.font = '600 9px "IBM Plex Mono", monospace';
          ctx.fillStyle = txtCol;
          ctx.textAlign = "center";
          ctx.fillText(ln.lane === 0 ? "L0" : String(ln.lane), cb.x + cb.w * 0.5, cb.y + cb.h * 0.62);
          ctx.textAlign = "left";
        }

        // Bottom Jewel Legend inside Matrix Card
        const legY = mc.y + mc.h - 28;
        const legs: Array<[string, string]> = [
          ["Golden", emeraldHex],
          ["Diverged", coralHex],
          ["X-Hazard", goldHex],
          ["Masked", "#475569"],
        ];
        let lx = mc.x + 18;
        ctx.font = '500 9.5px "IBM Plex Mono", monospace';
        for (const [lText, lCol] of legs) {
          ctx.fillStyle = lCol;
          roundRect(ctx, lx, legY - 7, 9, 9, 2.5);
          ctx.fill();
          ctx.fillStyle = mutedHex;
          ctx.fillText(lText, lx + 13, legY + 1);
          lx += ctx.measureText(lText).width + 26;
        }
      }

      // 8. Bottom Smoked-Glass Live Real-Time Binary / Hex Logic-Analyzer Bus Waveforms!
      const wc = isCin ? WAVE_CARD_FULL : WAVE_CARD_STUDIO;
      drawSmokedGlassCard(ctx, wc.x, wc.y, wc.w, wc.h, 11, isDark, blueHex, false);

      ctx.font = '600 12px "STIX Two Text", Georgia, serif';
      ctx.fillStyle = inkHex;
      ctx.fillText("Real-Time Silicon Bus Waveforms", wc.x + 14, wc.y + 19);
      ctx.font = '400 9px "IBM Plex Mono", monospace';
      ctx.fillStyle = mutedHex;
      ctx.fillText("Live 2,998-Gate Clock History (vein-cpu6502.wasm)", wc.x + 215, wc.y + 18.5);

      const tracks: Array<{
        label: string;
        color: string;
        valFn: (s: CycleWaveSample) => number;
        textFn: (s: CycleWaveSample) => string;
        isAnalog?: boolean;
      }> = [
        { label: "CLK", color: "#94A3B8", valFn: (s) => s.cycle & 1, textFn: (s) => `#${s.cycle}` },
        { label: "PC[7:0]", color: blueHex, valFn: (s) => (s.pc >> 1) & 1, textFn: (s) => hex8(s.pc) },
        { label: "ACC[7:0]", color: goldHex, valFn: (s) => s.acc & 1, textFn: (s) => hex8(s.acc) },
        { label: "FAULT Δ", color: coralHex, valFn: (s) => s.diverged + s.xCorrupt, textFn: (s) => `${s.diverged + s.xCorrupt}/63`, isAnalog: true },
      ];

      const labelColW = 74;
      const plotX = wc.x + labelColW + 12;
      const plotW = wc.w - labelColW - 92;
      const rowH = 18;
      const baseTrackY = wc.y + 30;
      const nSamples = Math.max(2, waves.length);
      const stepW = plotW / Math.max(16, nSamples);

      for (let ti = 0; ti < tracks.length; ti += 1) {
        const tr = tracks[ti]!;
        const ry = baseTrackY + ti * rowH;

        ctx.font = '600 9px "IBM Plex Mono", monospace';
        ctx.fillStyle = tr.color;
        ctx.fillText(tr.label, wc.x + 14, ry + 11);

        // Subtle rail baseline
        ctx.strokeStyle = isDark ? "rgba(255, 255, 255, 0.06)" : "rgba(24, 28, 36, 0.08)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(plotX, ry + 13);
        ctx.lineTo(plotX + plotW, ry + 13);
        ctx.stroke();

        if (waves.length >= 2) {
          ctx.beginPath();
          for (let si = 0; si < waves.length; si += 1) {
            const sample = waves[si]!;
            const sx = plotX + si * stepW;
            const norm = tr.isAnalog ? Math.min(1, tr.valFn(sample) / 63) : tr.valFn(sample);
            const sy = ry + 13 - norm * 10;
            if (si === 0) {
              ctx.moveTo(sx, sy);
            } else {
              const prevSample = waves[si - 1]!;
              const prevNorm = tr.isAnalog ? Math.min(1, tr.valFn(prevSample) / 63) : tr.valFn(prevSample);
              const prevY = ry + 13 - prevNorm * 10;
              ctx.lineTo(sx, prevY);
              ctx.lineTo(sx, sy);
            }
          }
          ctx.lineTo(plotX + waves.length * stepW, ry + 13 - (tr.isAnalog ? Math.min(1, tr.valFn(waves[waves.length - 1]!) / 63) : tr.valFn(waves[waves.length - 1]!)) * 10);
          ctx.strokeStyle = tr.color;
          ctx.lineWidth = 1.6;
          ctx.stroke();

          // Live hex/count readout on the right of each waveform track
          const latest = waves[waves.length - 1]!;
          ctx.font = '600 9.5px "IBM Plex Mono", monospace';
          ctx.fillStyle = tr.color;
          ctx.textAlign = "right";
          ctx.fillText(tr.textFn(latest), wc.x + wc.w - 14, ry + 11.5);
          ctx.textAlign = "left";
        }
      }

      // 9. Borderless Matte Knockout Bus Pills rendered cleanly ABOVE all wires!
      for (const pill of busPills) {
        ctx.font = '600 8.5px "IBM Plex Mono", monospace';
        const tw = ctx.measureText(pill.label).width;
        ctx.fillStyle = bgHex;
        roundRect(ctx, pill.x - tw * 0.5 - 5, pill.y - 7.5, tw + 10, 15, 4);
        ctx.fill();

        ctx.fillStyle = pill.color;
        ctx.textAlign = "center";
        ctx.fillText(pill.label, pill.x, pill.y + 3);
        if (pill.activeLow) {
          ctx.strokeStyle = pill.color;
          ctx.lineWidth = 0.85;
          ctx.beginPath();
          ctx.moveTo(pill.x - tw * 0.5, pill.y - 5.5);
          ctx.lineTo(pill.x + tw * 0.5, pill.y - 5.5);
          ctx.stroke();
        }
        ctx.textAlign = "left";
      }

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const hitTestSite = (
    clientX: number,
    clientY: number,
  ): { site: FaultSiteInfo; sx: number; sy: number } | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const { wx, wy } = screenToWorld(sx, sy, rect.width, rect.height);
    for (const box of siteBoxesRef.current) {
      if (wx >= box.x && wx <= box.x + box.w && wy >= box.y && wy <= box.y + box.h) {
        return { site: box.site, sx, sy };
      }
    }
    return null;
  };

  const hitTestMatrixCell = (clientX: number, clientY: number): number | null => {
    if (!cinematicRef.current) return null;
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const { wx, wy } = screenToWorld(clientX - rect.left, clientY - rect.top, rect.width, rect.height);
    for (const cb of MATRIX_CELL_BOXES) {
      if (wx >= cb.x && wx <= cb.x + cb.w && wy >= cb.y && wy <= cb.y + cb.h) {
        return cb.lane;
      }
    }
    return null;
  };

  const onPointerDown = (ev: React.PointerEvent<HTMLCanvasElement>): void => {
    ev.currentTarget.setPointerCapture(ev.pointerId);
    dragRef.current = {
      active: true,
      moved: false,
      startX: ev.clientX,
      startY: ev.clientY,
      lastX: ev.clientX,
      lastY: ev.clientY,
    };
  };

  const onPointerMove = (ev: React.PointerEvent<HTMLCanvasElement>): void => {
    if (dragRef.current.active && !cinematicRef.current) {
      const dx = ev.clientX - dragRef.current.lastX;
      const dy = ev.clientY - dragRef.current.lastY;
      dragRef.current.lastX = ev.clientX;
      dragRef.current.lastY = ev.clientY;
      if (Math.hypot(ev.clientX - dragRef.current.startX, ev.clientY - dragRef.current.startY) > 4) {
        dragRef.current.moved = true;
      }
      const z = camRef.current.zoom;
      camRef.current.targetCx -= dx / z;
      camRef.current.targetCy -= dy / z;
      camRef.current.cx = camRef.current.targetCx;
      camRef.current.cy = camRef.current.targetCy;
      return;
    }
    const hit = hitTestSite(ev.clientX, ev.clientY);
    hoveredSiteRef.current = hit ? hit.site.siteId : null;
    setHoveredInfo(hit);
  };

  const onPointerUp = (ev: React.PointerEvent<HTMLCanvasElement>): void => {
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    if (!wasMoved) {
      const laneHit = hitTestMatrixCell(ev.clientX, ev.clientY);
      if (laneHit !== null) {
        onSelectLane(laneHit);
        return;
      }
      const hit = hitTestSite(ev.clientX, ev.clientY);
      if (hit) {
        onSelectSite(hit.site.siteId);
        onInjectAtSite(hit.site.siteId);
      }
    }
  };

  return (
    <div ref={wrapRef} className="schematic-viewport">
      <canvas
        ref={canvasRef}
        className="schematic-canvas"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => {
          hoveredSiteRef.current = null;
          setHoveredInfo(null);
        }}
      />

      {hoveredInfo && !cinematic && (
        <div
          className="gate-tooltip"
          style={{
            left: Math.min((wrapRef.current?.clientWidth ?? 600) - 210, hoveredInfo.sx + 14),
            top: Math.max(12, hoveredInfo.sy - 12),
          }}
        >
          <div className="tt-title">
            #{hoveredInfo.site.siteId} · {hoveredInfo.site.name}
          </div>
          <div className="tt-sub">
            {BLOCK_META[hoveredInfo.site.blockId]?.name} · {hoveredInfo.site.gateKind}
          </div>
          <div className="tt-hint">
            Click to apply <strong>{FAULT_KIND_LABEL[faultTool]}</strong> on Lane #{selectedLane === 0 ? 1 : selectedLane}
          </div>
        </div>
      )}

      {/* Whisper-Quiet Floating Canvas Dock (hidden in ?cinematic=1 frameless mode) */}
      {!cinematic && (
        <div className="canvas-hud-bar">
          <div className="hud-group" role="group" aria-label="Schematic zoom tier">
            {(
              [
                ["L0_DIE", "Die"],
                ["L1_BLOCKS", "Blocks"],
                ["L2_GATES", "Gates"],
              ] as const
            ).map(([id, lbl]) => (
              <button
                key={id}
                type="button"
                data-lod={id}
                className={`mini-btn ${lodLabel === id ? "active" : ""}`}
                onClick={() => jumpLod(id)}
              >
                {lbl}
              </button>
            ))}
            <button type="button" className="mini-btn" onClick={() => fitView()}>
              Fit
            </button>
          </div>

          <div className="hud-group" role="group" aria-label="Click-to-inject fault tool">
            <span className="hud-tag">Probe</span>
            {(
              [
                [1, "SA0"],
                [2, "SA1"],
                [3, "X"],
                [0, "Clear"],
              ] as readonly [FaultKind, string][]
            ).map(([kind, lbl]) => (
              <button
                key={kind}
                type="button"
                data-fault-tool={lbl}
                className={`mini-btn ${faultTool === kind ? "active-amber" : ""}`}
                onClick={() => onChangeFaultTool(kind)}
              >
                {lbl}
              </button>
            ))}
          </div>

          <div className="four-state-legend">
            <span><i className="dot s0" />0</span>
            <span><i className="dot s1" />1</span>
            <span><i className="dot sx" />X</span>
            <span><i className="dot sz" />Z</span>
          </div>
        </div>
      )}
    </div>
  );
}

function drawSmokedGlassCard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  isDark: boolean,
  accentHex: string,
  highlighted: boolean,
): void {
  ctx.save();
  if (isDark) {
    ctx.shadowColor = "rgba(0, 0, 0, 0.58)";
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 9;
  }
  const grad = ctx.createLinearGradient(x, y, x, y + h);
  if (isDark) {
    grad.addColorStop(0.0, "rgba(23, 29, 43, 0.94)");
    grad.addColorStop(0.45, "rgba(15, 20, 30, 0.95)");
    grad.addColorStop(1.0, "rgba(11, 15, 23, 0.97)");
  } else {
    grad.addColorStop(0.0, "rgba(255, 255, 255, 0.98)");
    grad.addColorStop(1.0, "rgba(247, 244, 236, 0.96)");
  }
  ctx.fillStyle = grad;
  roundRect(ctx, x, y, w, h, r);
  ctx.fill();
  ctx.restore();

  // Subtle diagonal optical glass sheen across top-left facet
  if (isDark) {
    ctx.save();
    roundRect(ctx, x, y, w, h, r);
    ctx.clip();
    const sheen = ctx.createLinearGradient(x, y, x + w * 0.65, y + h * 0.55);
    sheen.addColorStop(0.0, "rgba(255, 255, 255, 0.055)");
    sheen.addColorStop(0.45, "rgba(255, 255, 255, 0.012)");
    sheen.addColorStop(1.0, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = sheen;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
  }

  // Header frosted band
  ctx.fillStyle = isDark ? "rgba(255, 255, 255, 0.032)" : "rgba(24, 28, 36, 0.04)";
  roundRectTop(ctx, x + 1, y + 1, w - 2, 41, r - 1);
  ctx.fill();

  // Hairline beveled border + crisp top specular rim
  ctx.strokeStyle = highlighted ? accentHex : isDark ? "rgba(226, 232, 240, 0.16)" : "rgba(24, 28, 36, 0.14)";
  ctx.lineWidth = highlighted ? 1.85 : 1.15;
  roundRect(ctx, x, y, w, h, r);
  ctx.stroke();

  ctx.strokeStyle = isDark ? "rgba(255, 255, 255, 0.28)" : "rgba(255, 255, 255, 0.85)";
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(x + r + 2, y + 0.8);
  ctx.lineTo(x + w - r - 2, y + 0.8);
  ctx.stroke();
}

function tracePolyline(ctx: CanvasRenderingContext2D, pts: readonly (readonly [number, number])[]): void {
  if (pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0]![0], pts[0]![1]);
  for (let i = 1; i < pts.length; i += 1) {
    ctx.lineTo(pts[i]![0], pts[i]![1]);
  }
}

function samplePts(pts: readonly (readonly [number, number])[], t: number): { x: number; y: number } {
  const segLens: number[] = [];
  let total = 0;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const len = Math.hypot(pts[i + 1]![0] - pts[i]![0], pts[i + 1]![1] - pts[i]![1]);
    segLens.push(len);
    total += len;
  }
  let target = Math.max(0, Math.min(1, t)) * total;
  for (let i = 0; i < segLens.length; i += 1) {
    const l = segLens[i]!;
    if (target <= l || i === segLens.length - 1) {
      const f = l > 0.001 ? target / l : 0;
      return {
        x: pts[i]![0] + (pts[i + 1]![0] - pts[i]![0]) * f,
        y: pts[i]![1] + (pts[i + 1]![1] - pts[i]![1]) * f,
      };
    }
    target -= l;
  }
  const last = pts[pts.length - 1]!;
  return { x: last[0], y: last[1] };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function roundRectTop(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w * 0.5, h);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}
