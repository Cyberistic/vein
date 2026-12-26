// Raw WebGL2 3D Hardware Board powered by @vein/gl3d (~10 KiB gz, 0 third-party 3D deps).
// Renders ALL 9 official KiCad 8.0.8 VRML97 (.wrl) models via `parseWrlGeometry` seated flush
// on a beveled matte obsidian-black FR-4 PCB with brushed laser-etched VEIN-S3 RF shield,
// raised ENIG gold Wi-Fi meander antenna, live Blood WASM 45-degree gold F.Cu traces &
// molten-gold 0.000 mm USB D+/D- serpentine trombone, sapphire-cyan B.Cu traces, plated vias,
// canopy-level glowing cyan 166-cell Capacity-Mesh wireframe + junction dots, selective half-res
// ACES bloom, and ?cinematic=1 elevated 42-degree Apple-Keynote hardware macro framing.

import { useEffect, useRef, useState } from 'react';
import {
  Gl3dEngine,
  OrbitCamera,
  createBeveledBox,
  createBox,
  createCylinder,
  createLines,
  createPlane,
  createSphere,
  mat4ComposeTRS,
  mat4Identity,
  mat4Mul,
  mergeGeometries,
  rayBox,
  transformGeometry,
  type CustomProgramHandle,
  type GeometryData,
  type Mat4,
  type MeshHandle,
  type PbrMaterial,
  type TextureHandle,
  type Vec3,
} from '../../../../js/gl3d/dist/index.js';
import {
  type Esp32Board,
  type ModelKey,
  type PcbTrace,
  type PcbVia,
  MODEL_FILES,
} from '../esp32Board';
import type { CapacityMeshCell } from '../wasm/pcbWasm';
import {
  buildKiCadPbrMaterial,
  loadKiCadModel,
  type LoadedModelAsset,
} from '../wrlLoader';

export type CameraPreset = 'hero' | 'macro' | 'top' | 'usbc' | 'bottom';

export interface ModelLoadStats {
  readonly loaded: number;
  readonly total: number;
  readonly triangles: number;
  readonly failed: readonly string[];
}

interface Board3DViewProps {
  readonly board: Esp32Board;
  readonly traces: readonly PcbTrace[];
  readonly vias: readonly PcbVia[];
  readonly meshCells: readonly CapacityMeshCell[];
  readonly selectedCompId: string | null;
  readonly selectedNet: string | null;
  readonly bloodSurface: boolean;
  readonly showMeshOverlay: boolean;
  readonly cinematic: boolean;
  readonly onToggleMeshOverlay: () => void;
  readonly onSelectComponent: (id: string | null) => void;
  readonly onStatsChange: (stats: ModelLoadStats) => void;
}

const STUDIO_TABLE_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
uniform mat4 uViewProj;
uniform mat4 uModel;
out vec3 vWorldPos;
void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = uViewProj * wp;
}
`;

const STUDIO_TABLE_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
uniform float uTime;
uniform float uCrimsonMix;
out vec4 fragColor;

void main() {
  vec2 p = vWorldPos.xz;
  float dist = length(p * vec2(0.85, 1.15));
  float radial = exp(-dist * dist * 0.00058);

  // Linear-space deep darkroom obsidian satin table (ACES-tonemapped by Gl3dEngine)
  vec3 base = mix(vec3(0.004, 0.005, 0.009), vec3(0.015, 0.017, 0.025), radial);

  // Precision darkroom micro-dot studio surface
  vec2 grid = fract(p * 0.36) - 0.5;
  float dotDist = length(grid);
  float dotMask = (1.0 - smoothstep(0.028, 0.052, dotDist)) * smoothstep(95.0, 18.0, dist);
  base += vec3(0.068, 0.082, 0.108) * dotMask;

  // Deep velvet arterial-crimson under-slab glow tucked tightly beneath the PCB
  vec2 boxD = max(abs(p) - vec2(27.0, 14.0), 0.0);
  float edgeDist = length(boxD);
  float pulse = 0.90 + 0.10 * sin(uTime * 1.4);
  float crimsonHalo = exp(-edgeDist * 0.18) * uCrimsonMix * pulse;
  base += vec3(0.16, 0.009, 0.020) * crimsonHalo;

  // Subtle cyan reflection sheen on right antenna side
  float cyanAura = exp(-edgeDist * 0.15) * 0.018;
  base += vec3(0.06, 0.38, 0.56) * cyanAura;

  // Grounded contact shadow directly beneath the hovering FR-4 slab
  float underBoard = smoothstep(28.5, 21.5, abs(p.x)) * smoothstep(15.5, 10.0, abs(p.y));
  base *= (1.0 - underBoard * 0.74);

  fragColor = vec4(base, 1.0);
}
`;

// Brushed-aluminum micro-anisotropy + crisp dark laser-etched VEIN-S3 shield canvas for U1 RF can.
function createRfShieldCanvas(): HTMLCanvasElement {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0.0, '#c8cdd6');
  grad.addColorStop(0.45, '#afb7c2');
  grad.addColorStop(0.75, '#d2d8e0');
  grad.addColorStop(1.0, '#9ba3af');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Fine directional horizontal brushed-aluminum micro-grain
  for (let y = 0; y < h; y += 2) {
    const n = Math.sin(y * 12.9898) * 43758.5453;
    const frac = n - Math.floor(n);
    const alpha = 0.03 + frac * 0.075;
    ctx.fillStyle =
      frac > 0.5 ? `rgba(255,255,255,${alpha.toFixed(3)})` : `rgba(18,22,28,${alpha.toFixed(3)})`;
    ctx.fillRect(0, y, w, 1.5);
  }

  // Chamfered perimeter bevel
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, w - 20, h - 20);
  ctx.strokeStyle = 'rgba(22, 26, 34, 0.44)';
  ctx.lineWidth = 3;
  ctx.strokeRect(18, 18, w - 36, h - 36);

  // Pin-1 laser fiducial dot
  ctx.fillStyle = 'rgba(24, 28, 36, 0.78)';
  ctx.beginPath();
  ctx.arc(54, 54, 11, 0, Math.PI * 2);
  ctx.fill();

  // Dark laser-etched markings
  ctx.fillStyle = 'rgba(20, 24, 32, 0.86)';
  ctx.textAlign = 'center';
  ctx.font = '700 58px "IBM Plex Mono", monospace';
  ctx.fillText('VEIN-S3', w * 0.5, h * 0.44);

  ctx.fillStyle = 'rgba(28, 33, 42, 0.72)';
  ctx.font = '600 24px "IBM Plex Mono", monospace';
  ctx.fillText('ESP32-S3 · DUAL LX7', w * 0.5, h * 0.56);

  ctx.strokeStyle = 'rgba(30, 36, 46, 0.38)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(116, h * 0.63);
  ctx.lineTo(w - 116, h * 0.63);
  ctx.stroke();

  ctx.fillStyle = 'rgba(34, 40, 50, 0.66)';
  ctx.font = '500 20px "IBM Plex Mono", monospace';
  ctx.fillText('2.4 GHz · BLOOD WASM', w * 0.5, h * 0.72);

  return canvas;
}

function buildPcbSurfaceCanvas(board: Esp32Board, isTop: boolean): HTMLCanvasElement {
  const pxPerMm = 40;
  const w = Math.round(board.widthMm * pxPerMm);
  const h = Math.round(board.heightMm * pxPerMm);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  // Genuine deep matte obsidian-black soldermask across 100% of the board.
  ctx.fillStyle = '#07080b';
  ctx.fillRect(0, 0, w, h);

  // Subtle FR-4 micro-weave.
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.018)';
  ctx.lineWidth = 1;
  for (let x = 0; x < w; x += 8) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y < h; y += 8) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Hairline ENIG gold perimeter frame.
  ctx.strokeStyle = 'rgba(240, 186, 94, 0.36)';
  ctx.lineWidth = 2;
  ctx.strokeRect(
    0.45 * pxPerMm,
    0.45 * pxPerMm,
    (board.widthMm - 0.9) * pxPerMm,
    (board.heightMm - 0.9) * pxPerMm,
  );

  if (isTop) {
    // Crisp unclipped silkscreen strictly inside the open bottom-left obsidian corner (x < 9.5 mm)
    ctx.fillStyle = '#f2eadc';
    ctx.font = `700 ${Math.round(1.05 * pxPerMm)}px "IBM Plex Mono", monospace`;
    ctx.textAlign = 'left';
    ctx.fillText('VEIN·S3', 1.35 * pxPerMm, 22.8 * pxPerMm);

    ctx.fillStyle = '#f2be62';
    ctx.font = `600 ${Math.round(0.78 * pxPerMm)}px "IBM Plex Mono", monospace`;
    ctx.fillText('ENIG REV 2', 1.35 * pxPerMm, 25.5 * pxPerMm);

    for (const c of board.components) {
      const x = (c.pcbX - c.bodyW * 0.5) * pxPerMm;
      const y = (c.pcbY - c.bodyH * 0.5) * pxPerMm;
      const bw = c.bodyW * pxPerMm;
      const bh = c.bodyH * pxPerMm;
      if (c.id !== 'J2' && c.id !== 'J3' && c.id !== 'U1') {
        ctx.strokeStyle = 'rgba(237, 229, 216, 0.28)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x, y, bw, bh);
      }

      ctx.fillStyle = 'rgba(237, 229, 216, 0.82)';
      ctx.font = `600 ${Math.round(0.78 * pxPerMm)}px "IBM Plex Mono", monospace`;
      ctx.textAlign = 'center';
      if (c.id === 'SW1') {
        ctx.fillText('EN', c.pcbX * pxPerMm, (c.pcbY - 2.35) * pxPerMm);
      } else if (c.id === 'SW2') {
        ctx.fillText('BOOT', c.pcbX * pxPerMm, (c.pcbY + 2.8) * pxPerMm);
      } else if (c.id === 'D1') {
        ctx.fillStyle = '#ff4b5c';
        ctx.fillText('PWR', c.pcbX * pxPerMm, (c.pcbY - 0.85) * pxPerMm);
      } else if (c.id === 'D2') {
        ctx.fillStyle = '#f0ba5e';
        ctx.fillText('IO48', c.pcbX * pxPerMm, (c.pcbY - 0.85) * pxPerMm);
      } else if (c.id === 'U2' || c.id === 'U3') {
        ctx.fillText(c.id, c.pcbX * pxPerMm, (c.pcbY - c.bodyH * 0.5 - 0.5) * pxPerMm);
      }
    }

    const j2 = board.components.find((c) => c.id === 'J2');
    const j3 = board.components.find((c) => c.id === 'J3');
    ctx.fillStyle = 'rgba(237, 229, 216, 0.74)';
    ctx.font = `600 ${Math.round(0.62 * pxPerMm)}px "IBM Plex Mono", monospace`;
    ctx.textAlign = 'center';
    if (j2) {
      for (const p of j2.pins) {
        const label = p.name.replace('GPIO', 'G').replace('UART_', '').replace('IO48_LED', '48');
        ctx.fillText(label, (j2.pcbX + p.padDx) * pxPerMm, (j2.pcbY + 2.1) * pxPerMm);
      }
    }
    if (j3) {
      for (const p of j3.pins) {
        const label = p.name
          .replace('GPIO', 'G')
          .replace('UART_', '')
          .replace('VBUS_5V', '5V')
          .replace('IO0_BOOT', 'IO0')
          .replace('USB_', '');
        ctx.fillText(label, (j3.pcbX + p.padDx) * pxPerMm, (j3.pcbY - 1.55) * pxPerMm);
      }
    }
  } else {
    ctx.save();
    ctx.translate(w * 0.5, h * 0.5);
    ctx.scale(-1, 1);
    ctx.fillStyle = 'rgba(237, 229, 216, 0.65)';
    ctx.font = `700 ${Math.round(1.7 * pxPerMm)}px "IBM Plex Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.fillText('VEIN ENGINE · ESP32-S3 DEVKIT', 0, -24);
    ctx.fillStyle = 'rgba(240, 186, 94, 0.85)';
    ctx.font = `500 ${Math.round(0.95 * pxPerMm)}px "IBM Plex Mono", monospace`;
    ctx.fillText('BLOOD WASM CAPACITY-MESH · 2-LAYER ENIG GOLD', 0, 22);
    ctx.restore();
  }

  return canvas;
}

function buildTraceGeometry(
  board: Esp32Board,
  points: readonly (readonly [number, number])[],
  widthMm: number,
  yOffset: number,
  traceH = 0.095,
): GeometryData | null {
  const halfW = board.widthMm * 0.5;
  const halfH = board.heightMm * 0.5;
  const parts: GeometryData[] = [];

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (!a || !b) continue;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) continue;

    const segMat = mat4ComposeTRS(
      [(a[0] + b[0]) * 0.5 - halfW, yOffset, (a[1] + b[1]) * 0.5 - halfH],
      [0, -Math.atan2(dy, dx), 0],
    );
    parts.push(transformGeometry(createBox(len, traceH, widthMm), segMat));

    const capMat = mat4ComposeTRS([a[0] - halfW, yOffset, a[1] - halfH]);
    parts.push(transformGeometry(createCylinder(widthMm * 0.5, widthMm * 0.5, traceH, 10), capMat));
  }
  const last = points[points.length - 1];
  if (last) {
    const endMat = mat4ComposeTRS([last[0] - halfW, yOffset, last[1] - halfH]);
    parts.push(transformGeometry(createCylinder(widthMm * 0.5, widthMm * 0.5, traceH, 10), endMat));
  }
  return parts.length > 0 ? mergeGeometries(parts) : null;
}

function buildGoldMeanderAntennaGeo(board: Esp32Board, yOffset: number): GeometryData {
  const meanderPts: readonly (readonly [number, number])[] = [
    [47.4, 19.6],
    [47.4, 8.2],
    [49.1, 8.2],
    [49.1, 18.0],
    [50.8, 18.0],
    [50.8, 8.2],
    [52.5, 8.2],
    [52.5, 19.2],
  ];
  return buildTraceGeometry(board, meanderPts, 0.52, yOffset, 0.095) ?? createBox(0.1, 0.1, 0.1);
}

interface DrawItem {
  readonly mesh: MeshHandle;
  readonly mat: PbrMaterial;
  readonly model: Mat4;
  readonly net?: string;
}

interface ComponentDrawItem {
  readonly compId: string;
  readonly mesh: MeshHandle;
  readonly mat: PbrMaterial;
  readonly model: Mat4;
}

interface PickBox {
  readonly compId: string;
  readonly min: Vec3;
  readonly max: Vec3;
}

interface PulsePath {
  readonly pts: readonly Vec3[];
  readonly isUsb: boolean;
}

interface DynamicCopperState {
  readonly items: DrawItem[];
  readonly pulses: PulsePath[];
  readonly pulseMesh: MeshHandle | null;
}

interface DynamicMeshOverlayState {
  readonly items: DrawItem[];
}

export function Board3DView({
  board,
  traces,
  vias,
  meshCells,
  selectedCompId,
  selectedNet,
  bloodSurface,
  showMeshOverlay,
  cinematic,
  onToggleMeshOverlay,
  onSelectComponent,
  onStatsChange,
}: Board3DViewProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [autoSpin, setAutoSpin] = useState(false);
  const [preset, setPreset] = useState<CameraPreset>(cinematic ? 'macro' : 'hero');

  const engineRef = useRef<Gl3dEngine | null>(null);
  const cameraRef = useRef<OrbitCamera | null>(null);
  const autoSpinRef = useRef(false);
  const cinematicRef = useRef(cinematic);
  const bloodSurfaceRef = useRef(bloodSurface);
  const showMeshOverlayRef = useRef(showMeshOverlay);
  const selectedCompRef = useRef(selectedCompId);
  const selectedNetRef = useRef(selectedNet);

  const copperRef = useRef<DynamicCopperState>({ items: [], pulses: [], pulseMesh: null });
  const meshOverlayRef = useRef<DynamicMeshOverlayState>({ items: [] });

  useEffect(() => {
    autoSpinRef.current = autoSpin;
  }, [autoSpin]);

  useEffect(() => {
    cinematicRef.current = cinematic;
  }, [cinematic]);

  useEffect(() => {
    bloodSurfaceRef.current = bloodSurface;
  }, [bloodSurface]);

  useEffect(() => {
    showMeshOverlayRef.current = showMeshOverlay;
  }, [showMeshOverlay]);

  useEffect(() => {
    selectedCompRef.current = selectedCompId;
  }, [selectedCompId]);

  useEffect(() => {
    selectedNetRef.current = selectedNet;
  }, [selectedNet]);

  // Helper to rebuild copper GPU meshes whenever Blood WASM traces/vias update.
  const rebuildCopper = (engine: Gl3dEngine) => {
    for (const item of copperRef.current.items) item.mesh.dispose();
    copperRef.current.pulseMesh?.dispose();

    const halfW = board.widthMm * 0.5;
    const halfH = board.heightMm * 0.5;
    const topY = board.thicknessMm * 0.5;
    const botY = -board.thicknessMm * 0.5;

    const items: DrawItem[] = [];
    const pulses: PulsePath[] = [];
    const ident = mat4Identity();

    for (const t of traces) {
      const isUsb = t.net === 'USB_DP' || t.net === 'USB_DN';
      const isTop = t.layer === 'F.Cu';
      const y = isTop ? topY + 0.055 : botY - 0.055;
      const wMm = Math.max(isUsb ? 0.42 : 0.34, t.widthMm * 1.28);
      const geo = buildTraceGeometry(board, t.points, wMm, y, isUsb ? 0.115 : 0.095);
      if (!geo) continue;

      const mat: PbrMaterial = isUsb
        ? {
            color: [0.98, 0.78, 0.24],
            metallic: 0.96,
            roughness: 0.15,
            emissive: [1.0, 0.64, 0.12],
            emissiveIntensity: 0.92,
          }
        : isTop
          ? {
              color: [0.94, 0.68, 0.18],
              metallic: 0.94,
              roughness: 0.19,
              emissive: [0.85, 0.50, 0.08],
              emissiveIntensity: 0.52,
            }
          : {
              color: [0.22, 0.78, 0.94],
              metallic: 0.88,
              roughness: 0.22,
              emissive: [0.10, 0.56, 0.72],
              emissiveIntensity: 0.50,
            };

      items.push({ mesh: engine.createMesh(geo), mat, model: ident, net: t.net });

      if (isTop && t.points.length >= 2) {
        pulses.push({
          isUsb,
          pts: t.points.map(([px, py]): Vec3 => [px - halfW, topY + 0.22, py - halfH]),
        });
      }
    }

    // Gleaming brushed ENIG gold plated vias + dark drill centers + cyan optical via collars
    const barrelGeos: GeometryData[] = [];
    const drillGeos: GeometryData[] = [];
    const haloGeos: GeometryData[] = [];

    for (const v of vias) {
      const vx = v.x - halfW;
      const vz = v.y - halfH;
      const m = mat4ComposeTRS([vx, 0, vz]);
      barrelGeos.push(
        transformGeometry(
          createCylinder(v.outerMm * 0.65, v.outerMm * 0.65, board.thicknessMm + 0.14, 16),
          m,
        ),
      );
      drillGeos.push(
        transformGeometry(
          createCylinder(v.drillMm * 0.5, v.drillMm * 0.5, board.thicknessMm + 0.18, 12),
          m,
        ),
      );
      const hm = mat4ComposeTRS([vx, topY + 0.09, vz]);
      haloGeos.push(
        transformGeometry(
          createCylinder(v.outerMm * 0.96, v.outerMm * 0.96, 0.025, 18, true),
          hm,
        ),
      );
    }

    if (barrelGeos.length > 0) {
      items.push({
        mesh: engine.createMesh(mergeGeometries(barrelGeos)),
        mat: {
          color: [0.98, 0.74, 0.22],
          metallic: 0.96,
          roughness: 0.16,
          emissive: [0.75, 0.44, 0.06],
          emissiveIntensity: 0.36,
        },
        model: ident,
      });
    }
    if (drillGeos.length > 0) {
      items.push({
        mesh: engine.createMesh(mergeGeometries(drillGeos)),
        mat: { color: [0.008, 0.009, 0.012], metallic: 0.08, roughness: 0.92 },
        model: ident,
      });
    }
    if (haloGeos.length > 0) {
      items.push({
        mesh: engine.createMesh(mergeGeometries(haloGeos)),
        mat: {
          color: [0.35, 0.85, 0.98],
          emissive: [0.35, 0.85, 0.98],
          emissiveIntensity: 0.9,
          opacity: 0.72,
          blend: 'additive',
          depthWrite: false,
          doubleSided: true,
        },
        model: ident,
      });
    }

    const pulseMesh = pulses.length > 0 ? engine.createMesh(createSphere(0.24, 12, 10)) : null;
    copperRef.current = { items, pulses, pulseMesh };
  };

  // Helper to rebuild the canopy-level 166-cell glowing cyan Capacity-Mesh wireframe + junction dots!
  const rebuildMeshOverlay = (engine: Gl3dEngine) => {
    for (const item of meshOverlayRef.current.items) item.mesh.dispose();
    const items: DrawItem[] = [];
    if (meshCells.length === 0) {
      meshOverlayRef.current = { items };
      return;
    }

    const halfW = board.widthMm * 0.5;
    const halfH = board.heightMm * 0.5;
    const canopyY = board.thicknessMm * 0.5 + 0.55;
    const ident = mat4Identity();

    const idleSegs: Array<[Vec3, Vec3]> = [];
    const activeSegs: Array<[Vec3, Vec3]> = [];
    const hotSegs: Array<[Vec3, Vec3]> = [];
    const activeFillGeos: GeometryData[] = [];
    const hotFillGeos: GeometryData[] = [];
    const vertexSet = new Map<string, [number, number]>();

    const recordVertex = (vx: number, vz: number) => {
      const key = `${Math.round(vx * 20)},${Math.round(vz * 20)}`;
      if (!vertexSet.has(key)) vertexSet.set(key, [vx, vz]);
    };

    for (const cell of meshCells) {
      const x0 = cell.x0 - halfW;
      const x1 = cell.x1 - halfW;
      const z0 = cell.y0 - halfH;
      const z1 = cell.y1 - halfH;
      const ratio = cell.capacity > 0 ? cell.demand / cell.capacity : 0;

      const target = ratio >= 0.62 ? hotSegs : cell.demand > 0 ? activeSegs : idleSegs;
      const p00: Vec3 = [x0, canopyY, z0];
      const p10: Vec3 = [x1, canopyY, z0];
      const p11: Vec3 = [x1, canopyY, z1];
      const p01: Vec3 = [x0, canopyY, z1];
      target.push([p00, p10], [p10, p11], [p11, p01], [p01, p00]);

      if (cell.demand > 0) {
        recordVertex(x0, z0);
        recordVertex(x1, z0);
        recordVertex(x1, z1);
        recordVertex(x0, z1);
      }

      if (cell.demand > 0 && !cell.blocked) {
        const wc = Math.max(0.1, x1 - x0) * 0.90;
        const hc = Math.max(0.1, z1 - z0) * 0.90;
        const fm = mat4ComposeTRS([(x0 + x1) * 0.5, canopyY - 0.02, (z0 + z1) * 0.5]);
        const geo = transformGeometry(createPlane(wc, hc, 1, 1, 'xz'), fm);
        if (ratio >= 0.62) hotFillGeos.push(geo);
        else activeFillGeos.push(geo);
      }
    }

    if (activeFillGeos.length > 0) {
      items.push({
        mesh: engine.createMesh(mergeGeometries(activeFillGeos)),
        mat: {
          color: [0.22, 0.78, 0.94],
          emissive: [0.22, 0.78, 0.94],
          emissiveIntensity: 0.45,
          opacity: 0.055,
          blend: 'additive',
          depthWrite: false,
          doubleSided: true,
        },
        model: ident,
      });
    }
    if (hotFillGeos.length > 0) {
      items.push({
        mesh: engine.createMesh(mergeGeometries(hotFillGeos)),
        mat: {
          color: [0.96, 0.74, 0.28],
          emissive: [0.96, 0.74, 0.28],
          emissiveIntensity: 0.55,
          opacity: 0.085,
          blend: 'additive',
          depthWrite: false,
          doubleSided: true,
        },
        model: ident,
      });
    }
    if (idleSegs.length > 0) {
      items.push({
        mesh: engine.createMesh(createLines(idleSegs)),
        mat: {
          color: [0.30, 0.72, 0.86],
          opacity: 0.18,
          blend: 'additive',
          depthWrite: false,
        },
        model: ident,
      });
    }
    if (activeSegs.length > 0) {
      items.push({
        mesh: engine.createMesh(createLines(activeSegs)),
        mat: {
          color: [0.38, 0.88, 1.0],
          opacity: 0.78,
          blend: 'additive',
          depthWrite: false,
        },
        model: ident,
      });
    }
    if (hotSegs.length > 0) {
      items.push({
        mesh: engine.createMesh(createLines(hotSegs)),
        mat: {
          color: [1.0, 0.84, 0.44],
          opacity: 0.94,
          blend: 'additive',
          depthWrite: false,
        },
        model: ident,
      });
    }

    // Instanced luminous cyan junction dots at active Capacity-Mesh intersections
    if (vertexSet.size > 0) {
      const dotMesh = engine.createMesh(createSphere(0.11, 8, 6));
      const matrices = new Float32Array(vertexSet.size * 16);
      const colors = new Float32Array(vertexSet.size * 4);
      let idx = 0;
      for (const [vx, vz] of vertexSet.values()) {
        const m = mat4ComposeTRS([vx, canopyY + 0.03, vz]);
        matrices.set(m, idx * 16);
        colors[idx * 4] = 0.65;
        colors[idx * 4 + 1] = 1.25;
        colors[idx * 4 + 2] = 1.45;
        colors[idx * 4 + 3] = 0.95;
        idx += 1;
      }
      dotMesh.setInstances(matrices, colors, vertexSet.size);
      items.push({
        mesh: dotMesh,
        mat: {
          color: [0.65, 0.95, 1.0],
          emissive: [0.55, 1.15, 1.35],
          emissiveIntensity: 1.25,
          opacity: 0.92,
          blend: 'additive',
          depthWrite: false,
        },
        model: ident,
      });
    }

    // 4 crisp corner vertical calibration ticks anchoring the canopy mesh to the PCB outline
    const baseY = board.thicknessMm * 0.5 + 0.04;
    const cornerTicks: Array<[Vec3, Vec3]> = [
      [[-halfW, baseY, -halfH], [-halfW, canopyY + 0.35, -halfH]],
      [[halfW, baseY, -halfH], [halfW, canopyY + 0.35, -halfH]],
      [[halfW, baseY, halfH], [halfW, canopyY + 0.35, halfH]],
      [[-halfW, baseY, halfH], [-halfW, canopyY + 0.35, halfH]],
    ];
    items.push({
      mesh: engine.createMesh(createLines(cornerTicks)),
      mat: {
        color: [0.45, 0.90, 1.0],
        opacity: 0.72,
        blend: 'additive',
        depthWrite: false,
      },
      model: ident,
    });

    meshOverlayRef.current = { items };
  };

  // Main @vein/gl3d engine lifecycle + static board + 9 real KiCad 8.0.8 .wrl models.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    host.appendChild(canvas);

    const engine = new Gl3dEngine(canvas, {
      antialias: true,
      maxDpr: 2,
      bloom: {
        enabled: true,
        threshold: 0.98,
        strength: 0.24,
        radius: 1.4,
      },
      lighting: {
        background: [0.008, 0.010, 0.016],
        backgroundTop: [0.015, 0.019, 0.030],
        exposure: 1.12,
        fogDensity: 0.0038,
        fogColor: [0.008, 0.010, 0.016],
        keyDir: [-0.40, 0.80, 0.44],
        keyColor: [1.0, 0.95, 0.87],
        keyIntensity: 2.35,
        rimDir: [0.72, 0.24, -0.65],
        rimColor: [0.42, 0.78, 0.94],
        rimIntensity: 0.78,
        ambientSky: [0.36, 0.40, 0.48],
        ambientGround: [0.16, 0.04, 0.06],
        ambientIntensity: 0.52,
        softboxIntensity: 0.92,
      },
    });
    engineRef.current = engine;

    // Elevated ~42° front-left 3/4 macro camera matching Wave 16 Round 2 unobstructed central valley!
    const camera = new OrbitCamera({
      yaw: cinematic ? -0.48 : -0.46,
      pitch: cinematic ? 0.65 : 0.62,
      dist: cinematic ? 78 : 80,
      target: [-1.2, 0.9, 0.4],
      fovDeg: cinematic ? 28 : 33,
      near: 0.5,
      far: 450,
      minDist: 16,
      maxDist: 160,
      damping: 9,
      enableOrbit: !cinematic,
      enableZoom: !cinematic,
      enablePan: !cinematic,
    });
    cameraRef.current = camera;
    const detachCam = camera.attach(canvas);

    const halfW = board.widthMm * 0.5;
    const halfH = board.heightMm * 0.5;
    const topY = board.thicknessMm * 0.5;
    const ident = mat4Identity();

    // 1. Studio table custom shader program (deep obsidian-crimson micro-dot darkroom tabletop)
    const tableProg: CustomProgramHandle = engine.createCustomProgram(STUDIO_TABLE_VS, STUDIO_TABLE_FS);
    const tableMesh = engine.createMesh(createPlane(340, 340, 1, 1, 'xz'));
    const tableModel = mat4ComposeTRS([0, -4.2, 0]);

    // 2. Chamfered matte obsidian FR-4 PCB body (`createBeveledBox`) + high-res top/bottom silkscreen planes
    const pcbBodyMesh = engine.createMesh(
      createBeveledBox(board.widthMm, board.thicknessMm, board.heightMm, 0.18, 2),
    );
    const pcbBodyMat: PbrMaterial = {
      color: [0.015, 0.015, 0.018],
      metallic: 0.12,
      roughness: 0.60,
    };

    const topCanvas = buildPcbSurfaceCanvas(board, true);
    const botCanvas = buildPcbSurfaceCanvas(board, false);
    const topTex: TextureHandle = engine.createTextureFromCanvas(topCanvas);
    const botTex: TextureHandle = engine.createTextureFromCanvas(botCanvas);
    const topPlaneMesh = engine.createMesh(createPlane(board.widthMm - 0.1, board.heightMm - 0.1, 1, 1, 'xz'));
    const topPlaneModel = mat4ComposeTRS([0, topY + 0.008, 0]);
    const botPlaneModel = mat4ComposeTRS([0, -topY - 0.008, 0], [Math.PI, 0, 0]);
    const topPlaneMat: PbrMaterial = {
      color: [1, 1, 1],
      colorMap: topTex,
      metallic: 0.06,
      roughness: 0.58,
    };
    const botPlaneMat: PbrMaterial = {
      color: [1, 1, 1],
      colorMap: botTex,
      metallic: 0.06,
      roughness: 0.58,
    };

    // Subtle hairline gold rim frame around PCB edges
    const hx = halfW + 0.05;
    const hz = halfH + 0.05;
    const hy = topY + 0.02;
    const rimSegs: Array<[Vec3, Vec3]> = [
      [[-hx, hy, -hz], [hx, hy, -hz]],
      [[hx, hy, -hz], [hx, hy, hz]],
      [[hx, hy, hz], [-hx, hy, hz]],
      [[-hx, hy, hz], [-hx, hy, -hz]],
      [[-hx, -hy, -hz], [hx, -hy, -hz]],
      [[hx, -hy, -hz], [hx, -hy, hz]],
      [[hx, -hy, hz], [-hx, -hy, hz]],
      [[-hx, -hy, hz], [-hx, -hy, -hz]],
    ];
    const rimMesh = engine.createMesh(createLines(rimSegs));
    const rimMat: PbrMaterial = { color: [0.52, 0.40, 0.22], opacity: 0.52, blend: 'alpha' };

    // 3. Merged brushed ENIG gold SMD pads & THT header rings + dark drill holes
    const goldPadGeos: GeometryData[] = [];
    const drillGeos: GeometryData[] = [];
    for (const c of board.components) {
      for (const p of c.pins) {
        const px = c.pcbX + p.padDx - halfW;
        const pz = c.pcbY + p.padDy - halfH;
        if (p.drillMm) {
          const m = mat4ComposeTRS([px, 0, pz]);
          goldPadGeos.push(
            transformGeometry(
              createCylinder(p.padW * 0.5, p.padW * 0.5, board.thicknessMm + 0.11, 14),
              m,
            ),
          );
          drillGeos.push(
            transformGeometry(
              createCylinder(p.drillMm * 0.5, p.drillMm * 0.5, board.thicknessMm + 0.15, 12),
              m,
            ),
          );
        } else {
          const m = mat4ComposeTRS([px, topY + 0.038, pz]);
          goldPadGeos.push(transformGeometry(createBox(p.padW, 0.075, p.padH), m));
        }
      }
    }
    const goldPadsMesh = engine.createMesh(mergeGeometries(goldPadGeos));
    const goldPadsMat: PbrMaterial = {
      color: [0.96, 0.72, 0.20],
      metallic: 0.94,
      roughness: 0.22,
    };
    const drillsMesh = engine.createMesh(mergeGeometries(drillGeos));
    const drillsMat: PbrMaterial = { color: [0.008, 0.009, 0.012], metallic: 0.08, roughness: 0.92 };

    // 4. Brushed-aluminum laser-etched VEIN-S3 RF shield cap + raised ENIG gold 2.4 GHz meander antenna
    const rfTex = engine.createTextureFromCanvas(createRfShieldCanvas());
    const rfCapMesh = engine.createMesh(createPlane(16.4, 16.2, 1, 1, 'xz'));
    const rfCapMat: PbrMaterial = {
      color: [1, 1, 1],
      colorMap: rfTex,
      metallic: 0.88,
      roughness: 0.30,
    };
    let rfCapModel = mat4ComposeTRS([37.6 - halfW, topY + 3.24, 14.0 - halfH]);

    const antennaMesh = engine.createMesh(buildGoldMeanderAntennaGeo(board, topY + 1.02));
    const antennaMat: PbrMaterial = {
      color: [0.98, 0.76, 0.22],
      metallic: 0.96,
      roughness: 0.16,
      emissive: [0.78, 0.48, 0.08],
      emissiveIntensity: 0.48,
    };

    // Selection highlight frame for interactive click-to-inspect
    const selBoxSegs: Array<[Vec3, Vec3]> = [
      [[-0.5, 0, -0.5], [0.5, 0, -0.5]],
      [[0.5, 0, -0.5], [0.5, 0, 0.5]],
      [[0.5, 0, 0.5], [-0.5, 0, 0.5]],
      [[-0.5, 0, 0.5], [-0.5, 0, -0.5]],
    ];
    const selRingMesh = engine.createMesh(createLines(selBoxSegs));
    const selRingMat: PbrMaterial = { color: [0.96, 0.74, 0.34], opacity: 0.95, blend: 'alpha' };

    // Populate initial copper & Capacity-Mesh overlay
    rebuildCopper(engine);
    rebuildMeshOverlay(engine);

    // 5. Load ALL 9 official KiCad 8.0.8 `.wrl` models via `@vein/gl3d` `parseWrlGeometry`!
    const componentDraws: ComponentDrawItem[] = [];
    const pickBoxes: PickBox[] = [];
    const ownedWrlMeshes: MeshHandle[] = [];
    let disposed = false;

    const uniqueKeys = Object.keys(MODEL_FILES) as ModelKey[];
    Promise.allSettled(
      uniqueKeys.map((k) => loadKiCadModel(k).then((asset) => [k, asset] as const)),
    ).then((results) => {
      if (disposed) return;
      const assets = new Map<ModelKey, LoadedModelAsset>();
      const failed: string[] = [];
      let loaded = 0;

      for (let i = 0; i < results.length; i++) {
        const r = results[i];
        const key = uniqueKeys[i];
        if (!r || !key) continue;
        if (r.status === 'fulfilled') {
          assets.set(r.value[0], r.value[1]);
          loaded += 1;
        } else {
          failed.push(key);
        }
      }

      // Upload each unique WRL asset's parts once, then draw all 20 component instances!
      const uploadedByModel = new Map<
        ModelKey,
        Array<{ name: string; mesh: MeshHandle; raw: LoadedModelAsset['parts'][number]['rawMaterial'] }>
      >();
      for (const [key, asset] of assets.entries()) {
        const list = asset.parts.map((part) => {
          const mesh = engine.createMesh(part.geometry);
          ownedWrlMeshes.push(mesh);
          return { name: part.name, mesh, raw: part.rawMaterial };
        });
        uploadedByModel.set(key, list);
      }

      let totalTriangles = 0;
      for (const comp of board.components) {
        const asset = assets.get(comp.modelKey);
        const uploaded = uploadedByModel.get(comp.modelKey);
        if (!asset || !uploaded) continue;

        const ox = comp.modelOffsetX ?? 0;
        const oy = comp.modelOffsetY ?? 0;
        const cx = comp.pcbX + ox - halfW;
        const cz = comp.pcbY + oy - halfH;
        const rotRad = (comp.rot3dDeg * Math.PI) / 180;
        const model = mat4ComposeTRS([cx, topY, cz], [0, rotRad, 0]);

        for (const u of uploaded) {
          const mat = buildKiCadPbrMaterial(comp.id, u.name, u.raw, comp.ledColor);
          componentDraws.push({ compId: comp.id, mesh: u.mesh, mat, model });
        }

        if (comp.id === 'U1') {
          rfCapModel = mat4ComposeTRS([37.6 - halfW, topY + asset.max[1] + 0.025, 14.0 - halfH]);
        }

        pickBoxes.push({
          compId: comp.id,
          min: [comp.pcbX - comp.bodyW * 0.5 - halfW, topY, comp.pcbY - comp.bodyH * 0.5 - halfH],
          max: [
            comp.pcbX + comp.bodyW * 0.5 - halfW,
            topY + Math.max(1.2, asset.max[1]),
            comp.pcbY + comp.bodyH * 0.5 - halfH,
          ],
        });
        totalTriangles += asset.triangles;
      }

      onStatsChange({
        loaded,
        total: uniqueKeys.length,
        triangles: totalTriangles,
        failed,
      });
    });

    let boardYaw = 0;
    const boardRot = mat4Identity();
    const tmpModel = mat4Identity();
    const tmpPulseMat = mat4Identity();
    const selModelMat = mat4Identity();
    let pulseMats = new Float32Array(0);
    let pulseCols = new Float32Array(0);
    const pulseMat: PbrMaterial = {
      color: [1, 1, 1],
      emissive: [1, 1, 1],
      emissiveIntensity: 1.35,
      opacity: 0.95,
      blend: 'additive',
      depthWrite: false,
    };

    // Click-to-inspect ray-box picking across all 20 mounted KiCad 3D components.
    // Rotates world ray into board-local space by -boardYaw around Y so Auto-Orbit picking is exact.
    let downX = 0;
    let downY = 0;
    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };
    const onPointerUp = (e: PointerEvent) => {
      if (cinematicRef.current) return;
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 4) return;
      const rect = canvas.getBoundingClientRect();
      const worldRay = camera.screenRay(e.clientX, e.clientY, rect);
      let ray = worldRay;
      if (boardYaw !== 0) {
        const c = Math.cos(boardYaw);
        const s = Math.sin(boardYaw);
        const [ox, oy, oz] = worldRay.origin;
        const [dx, dy, dz] = worldRay.dir;
        ray = {
          origin: [ox * c - oz * s, oy, ox * s + oz * c],
          dir: [dx * c - dz * s, dy, dx * s + dz * c],
        };
      }
      let bestDist = Infinity;
      let bestId: string | null = null;
      for (const box of pickBoxes) {
        const hit = rayBox(ray, box.min, box.max);
        if (hit !== null && hit < bestDist) {
          bestDist = hit;
          bestId = box.compId;
        }
      }
      onSelectComponent(bestId);
    };
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerup', onPointerUp);

    let rafId = 0;
    const startTime = performance.now();
    let prevTime = startTime;

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const elapsed = Math.max(0, (now - startTime) * 0.001);
      const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) * 0.001));
      prevTime = now;

      if (cinematicRef.current) {
        // Silky elevated ~42° macro hardware orbit framing 100% of board + unobstructed gold-trace valley
        const yaw = -0.48 + Math.sin(elapsed * 0.20) * 0.18;
        const pitch = 0.65 + Math.cos(elapsed * 0.18) * 0.03;
        const dist = 78 + Math.sin(elapsed * 0.15) * 2.0;
        camera.setImmediate(yaw, pitch, dist, [-1.2 + Math.sin(elapsed * 0.17) * 0.9, 0.9, 0.4]);
      } else {
        if (autoSpinRef.current) boardYaw += 0.3 * dt;
        camera.update(dt);
      }

      mat4ComposeTRS([0, 0, 0], [0, boardYaw, 0], [1, 1, 1], boardRot);
      const applyBoard = (local: Mat4): Mat4 =>
        boardYaw === 0 ? local : mat4Mul(boardRot, local, tmpModel);

      engine.beginFrame(camera);

      // 1. Custom obsidian-crimson micro-dot studio table
      const vp = camera.viewProjMatrix(engine.width / Math.max(1, engine.height));
      engine.drawMeshWithProgram(tableMesh, tableProg, {
        uViewProj: vp,
        uModel: tableModel,
        uTime: elapsed,
        uCrimsonMix: bloodSurfaceRef.current ? 1.0 : 0.22,
      });

      // 2. Matte obsidian chamfered FR-4 PCB + crisp silkscreens + hairline rim + ENIG gold pads
      engine.drawMesh(pcbBodyMesh, applyBoard(ident), pcbBodyMat);
      engine.drawMesh(topPlaneMesh, applyBoard(topPlaneModel), topPlaneMat);
      engine.drawMesh(topPlaneMesh, applyBoard(botPlaneModel), botPlaneMat);
      engine.drawMesh(rimMesh, applyBoard(ident), rimMat);
      engine.drawMesh(goldPadsMesh, applyBoard(ident), goldPadsMat);
      engine.drawMesh(drillsMesh, applyBoard(ident), drillsMat);

      // 3. Live Blood WASM 45-degree gold F.Cu traces, molten USB trombone, sapphire B.Cu & plated vias
      const activeNet = selectedNetRef.current;
      for (const item of copperRef.current.items) {
        if (activeNet && item.net === activeNet) {
          engine.drawMesh(item.mesh, applyBoard(item.model), {
            ...item.mat,
            emissive: [1.0, 0.84, 0.42],
            emissiveIntensity: 1.5,
          });
        } else {
          engine.drawMesh(item.mesh, applyBoard(item.model), item.mat);
        }
      }

      const mcuComp = board.components.find((c) => c.schKind === 'mcu');
      for (const draw of componentDraws) {
        engine.drawMesh(draw.mesh, applyBoard(draw.model), draw.mat);
      }
      if (mcuComp) {
        rfCapModel = mat4ComposeTRS([mcuComp.pcbX - 3.6 - halfW, topY + 3.24, mcuComp.pcbY - halfH]);
        engine.drawMesh(rfCapMesh, applyBoard(rfCapModel), rfCapMat);
        engine.drawMesh(antennaMesh, applyBoard(ident), antennaMat);
      }

      // 5. Interactive selection ring (hidden in ?cinematic=1)
      if (!cinematicRef.current && selectedCompRef.current) {
        const comp = board.components.find((c) => c.id === selectedCompRef.current);
        if (comp) {
          mat4ComposeTRS(
            [comp.pcbX - halfW, topY + 0.18, comp.pcbY - halfH],
            [0, 0, 0],
            [comp.bodyW + 1.2, 1, comp.bodyH + 1.2],
            selModelMat,
          );
          engine.drawMesh(selRingMesh, applyBoard(selModelMat), selRingMat);
        }
      }

      // 6. Instanced molten-gold & ice-cyan travelling signal pulse beads along F.Cu & USB trombone traces
      const { pulses, pulseMesh } = copperRef.current;
      if (pulseMesh && pulses.length > 0) {
        const neededMats = pulses.length * 16;
        const neededCols = pulses.length * 4;
        if (pulseMats.length !== neededMats) pulseMats = new Float32Array(neededMats);
        if (pulseCols.length !== neededCols) pulseCols = new Float32Array(neededCols);
        for (let i = 0; i < pulses.length; i++) {
          const info = pulses[i]!;
          const speed = info.isUsb ? 0.34 : 0.22;
          const t = (elapsed * speed + i * 0.19) % 1;
          const scaled = t * (info.pts.length - 1);
          const segIdx = Math.min(info.pts.length - 2, Math.floor(scaled));
          const localT = scaled - segIdx;
          const pA = info.pts[segIdx]!;
          const pB = info.pts[segIdx + 1]!;
          const px = pA[0] + (pB[0] - pA[0]) * localT;
          const py = pA[1] + (pB[1] - pA[1]) * localT;
          const pz = pA[2] + (pB[2] - pA[2]) * localT;
          const sc = info.isUsb ? 1.15 : 0.78;
          mat4ComposeTRS([px, py, pz], [0, 0, 0], [sc, sc, sc], tmpPulseMat);
          pulseMats.set(boardYaw === 0 ? tmpPulseMat : mat4Mul(boardRot, tmpPulseMat, tmpModel), i * 16);
          if (info.isUsb) {
            pulseCols[i * 4] = 1.65;
            pulseCols[i * 4 + 1] = 1.25;
            pulseCols[i * 4 + 2] = 0.45;
            pulseCols[i * 4 + 3] = 0.98;
          } else {
            pulseCols[i * 4] = 0.75;
            pulseCols[i * 4 + 1] = 1.32;
            pulseCols[i * 4 + 2] = 1.55;
            pulseCols[i * 4 + 3] = 0.80;
          }
        }
        pulseMesh.setInstances(pulseMats, pulseCols, pulses.length);
        engine.drawMesh(pulseMesh, ident, pulseMat);
      }

      // 7. Canopy-level glowing cyan 166-cell Blood WASM Capacity-Mesh wireframe + junction dots
      if (showMeshOverlayRef.current) {
        for (const item of meshOverlayRef.current.items) {
          engine.drawMesh(item.mesh, applyBoard(item.model), item.mat);
        }
      }

      engine.endFrame();
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      detachCam();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerup', onPointerUp);
      for (const item of copperRef.current.items) item.mesh.dispose();
      copperRef.current.pulseMesh?.dispose();
      for (const item of meshOverlayRef.current.items) item.mesh.dispose();
      for (const m of ownedWrlMeshes) m.dispose();
      engine.dispose();
      engineRef.current = null;
      cameraRef.current = null;
      if (canvas.parentNode === host) host.removeChild(canvas);
    };
  }, [board, cinematic, onSelectComponent, onStatsChange]);

  // Live Blood WASM copper sync (autoroute -> optimize -> matchUsb)
  useEffect(() => {
    const engine = engineRef.current;
    if (engine) rebuildCopper(engine);
  }, [board, traces, vias]);

  // Live Blood WASM 166-cell Capacity-Mesh sync
  useEffect(() => {
    const engine = engineRef.current;
    if (engine) rebuildMeshOverlay(engine);
  }, [board, meshCells]);

  const applyPreset = (p: CameraPreset) => {
    setPreset(p);
    const cam = cameraRef.current;
    if (!cam) return;
    if (p === 'hero') {
      cam.targetYaw = -0.46;
      cam.targetPitch = 0.62;
      cam.targetDist = 76;
      cam.targetFocus = [-0.8, 0.9, 0.4];
    } else if (p === 'macro') {
      cam.targetYaw = -0.48;
      cam.targetPitch = 0.65;
      cam.targetDist = 71;
      cam.targetFocus = [-0.8, 0.9, 0.4];
    } else if (p === 'top') {
      cam.targetYaw = 0;
      cam.targetPitch = 1.46;
      cam.targetDist = 66;
      cam.targetFocus = [0, 0, 0];
    } else if (p === 'usbc') {
      cam.targetYaw = -1.05;
      cam.targetPitch = 0.48;
      cam.targetDist = 42;
      cam.targetFocus = [-12, 1.0, 0];
    } else {
      cam.targetYaw = 0.58;
      cam.targetPitch = -0.68;
      cam.targetDist = 56;
      cam.targetFocus = [0, -1, 0];
    }
  };

  return (
    <div className="canvas-stage">
      <div ref={hostRef} className="gl3d-host" />
      {!cinematic && (
        <>
          <div className="layer-bar">
            {(['hero', 'macro', 'top', 'usbc', 'bottom'] as const).map((p) => (
              <button
                key={p}
                type="button"
                className={`layer-chip ${preset === p ? 'on' : ''}`}
                onClick={() => applyPreset(p)}
              >
                {p === 'hero'
                  ? '3/4 HERO'
                  : p === 'macro'
                    ? 'MACRO'
                    : p === 'top'
                      ? 'TOP'
                      : p === 'usbc'
                        ? 'USB-C'
                        : 'BOTTOM'}
              </button>
            ))}
            <button
              type="button"
              className={`layer-chip ${showMeshOverlay ? 'on' : ''}`}
              onClick={onToggleMeshOverlay}
            >
              3D MESH OVERLAY
            </button>
            <button
              type="button"
              className={`layer-chip ${autoSpin ? 'on' : ''}`}
              onClick={() => setAutoSpin((v) => !v)}
            >
              {autoSpin ? 'SPINNING' : 'AUTO-ORBIT'}
            </button>
          </div>
          <div className="stage-legend">
            <span className="legend-pill">
              Drag to orbit · Scroll to zoom · Click any KiCad 3D part · {meshCells.length} Capacity-Mesh cells live · @vein/gl3d
            </span>
          </div>
        </>
      )}
    </div>
  );
}
