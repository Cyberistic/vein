// Real freestanding Blood WebAssembly bridge for `vein-pcb.wasm` (0 host imports).
// Exact Float32Array wire ABI matching `packages/pcb/README.md` & `packages/pcb/wasm_abi.blood`.

import type { CopperLayer, Esp32Board, ModelKey, PcbTrace, PcbVia } from '../esp32Board';

export type PcbTheme = 'blackboard' | 'paper';
export type PcbPipelineStage = 'initial' | 'autorouted' | 'optimized' | 'matched';

export interface CapacityMeshCell {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly layer: CopperLayer;
  readonly capacity: number;
  readonly demand: number;
  readonly blocked: boolean;
}

export interface PcbStageMetrics {
  readonly boardW: number;
  readonly boardH: number;
  readonly totalCopperMm: number;
  readonly copperBeforeMm: number;
  readonly traceCount: number;
  readonly viaCount: number;
  readonly viasBefore: number;
  readonly bend90Now: number;
  readonly bend90Before: number;
  readonly usbSkewBeforeMm: number;
  readonly usbSkewAfterMm: number;
  readonly meandersAdded: number;
  readonly drcViolations: number;
  readonly meshCellCount: number;
  readonly elapsedMs: number;
}

export interface PcbWasmSnapshot {
  readonly stage: PcbPipelineStage;
  readonly traces: readonly PcbTrace[];
  readonly vias: readonly PcbVia[];
  readonly meshCells: readonly CapacityMeshCell[];
  readonly metrics: PcbStageMetrics;
  readonly baseline: PcbStageMetrics | null;
}

export type PcbWasmBootState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly engine: PcbWasmEngine; readonly rawBytes: number }
  | { readonly status: 'error'; readonly message: string };

interface PcbWasmExports {
  readonly memory: WebAssembly.Memory;
  readonly __wasm_call_ctors?: () => void;
  readonly blood_alloc: (byteLen: number, align: number) => number;
  readonly blood_free: (ptr: number, byteLen: number) => void;
  readonly vein_pcb_abi_version?: () => number;
  readonly vein_pcb_create_esp32: () => bigint;
  readonly vein_pcb_create_custom?: (wMm: number, hMm: number) => bigint;
  readonly vein_pcb_add_component?: (handle: bigint, kindTag: number, xMm: number, yMm: number, rotDeg: number) => number;
  readonly vein_pcb_move_component?: (handle: bigint, compIdx: number, xMm: number, yMm: number, rotDeg: number) => number;
  readonly vein_pcb_add_net?: (handle: bigint, kindFlag: number) => number;
  readonly vein_pcb_connect_pin?: (handle: bigint, netIdx: number, compIdx: number, pinNum: number) => number;
  readonly vein_pcb_destroy: (handle: bigint) => number;
  readonly vein_pcb_autoroute: (handle: bigint, depth: number) => number;
  readonly vein_pcb_optimize: (handle: bigint) => number;
  readonly vein_pcb_match_usb: (handle: bigint) => number;
  readonly vein_pcb_read_summary: (handle: bigint, ptr: number, capFloats: number) => number;
  readonly vein_pcb_read_mesh: (handle: bigint, ptr: number, capFloats: number) => number;
  readonly vein_pcb_read_traces: (handle: bigint, ptr: number, capFloats: number) => number;
  readonly vein_pcb_read_vias: (handle: bigint, ptr: number, capFloats: number) => number;
}

const NET_NAMES: readonly string[] = [
  'VBUS_5V',
  '3V3',
  'USB_DP',
  'USB_DN',
  'EN',
  'IO0_BOOT',
  'IO48_LED',
  'PWR_LED_A',
  'GND',
  'UART_TX',
  'UART_RX',
];

const MODEL_FOOTPRINT_TAG: Readonly<Record<ModelKey, { readonly tag: number; readonly maxPins: number }>> = {
  'esp32-s3-wroom-1': { tag: 10, maxPins: 40 },
  'usb-c-receptacle': { tag: 7, maxPins: 6 },
  'qfn-28-cp2102n': { tag: 1, maxPins: 32 },
  'sot-223-ams1117': { tag: 11, maxPins: 4 },
  'sw-tact-smd': { tag: 12, maxPins: 4 },
  'pinheader-1x14': { tag: 9, maxPins: 4 },
  'r-0603': { tag: 3, maxPins: 2 },
  'c-0603': { tag: 4, maxPins: 2 },
  'led-0603': { tag: 5, maxPins: 2 },
};

const SUMMARY_FLOATS = 32;
const MESH_FLOATS = 512 * 8; // up to 512 CapacityCells
const TRACES_FLOATS = 2048 * 7; // up to 2048 copper segments
const VIAS_FLOATS = 256 * 5; // up to 256 plated vias

export class PcbWasmEngine {
  readonly #exports: PcbWasmExports;
  #handle: bigint;
  #netNames: readonly string[] = NET_NAMES;
  readonly #sumPtr: number;
  readonly #meshPtr: number;
  readonly #tracePtr: number;
  readonly #viaPtr: number;
  #baseline: PcbStageMetrics | null = null;
  #stage: PcbPipelineStage = 'initial';
  #disposed = false;

  public constructor(exports: PcbWasmExports, handle: bigint) {
    this.#exports = exports;
    this.#handle = handle;
    this.#sumPtr = exports.blood_alloc(SUMMARY_FLOATS * 4, 4);
    this.#meshPtr = exports.blood_alloc(MESH_FLOATS * 4, 4);
    this.#tracePtr = exports.blood_alloc(TRACES_FLOATS * 4, 4);
    this.#viaPtr = exports.blood_alloc(VIAS_FLOATS * 4, 4);
    if (this.#sumPtr <= 0 || this.#meshPtr <= 0 || this.#tracePtr <= 0 || this.#viaPtr <= 0) {
      throw new Error('vein: blood_alloc failed during vein-pcb.wasm init');
    }
  }

  /** Compile any live user-edited schematic board into pure-Blood `vein-pcb.wasm` and autoroute it! */
  public compileCustomBoard(board: Esp32Board, depth = 4): PcbWasmSnapshot {
    this.#assertAlive();
    const ex = this.#exports;
    if (
      !ex.vein_pcb_create_custom ||
      !ex.vein_pcb_add_component ||
      !ex.vein_pcb_add_net ||
      !ex.vein_pcb_connect_pin
    ) {
      return this.autoroute(depth, board.widthMm, board.heightMm);
    }

    const t0 = performance.now();
    const nextHandle = ex.vein_pcb_create_custom(board.widthMm, board.heightMm);
    if (nextHandle === 0n) {
      throw new Error(`vein: vein_pcb_create_custom(${board.widthMm}, ${board.heightMm}) failed`);
    }

    // Add every placed component with exact millimetre coordinates & FootprintKind tag.
    const compIndexById = new Map<string, { readonly idx: number; readonly maxPins: number }>();
    for (const c of board.components) {
      const spec = MODEL_FOOTPRINT_TAG[c.modelKey];
      const idx = ex.vein_pcb_add_component(nextHandle, spec.tag, c.pcbX, c.pcbY, c.rot3dDeg);
      if (idx >= 0) {
        compIndexById.set(c.id, { idx, maxPins: spec.maxPins });
      }
    }

    // Collect every electrical net connecting >= 2 pins across placed components.
    const pinsByNet = new Map<string, { readonly compIdx: number; readonly pinNum: number }[]>();
    for (const c of board.components) {
      const entry = compIndexById.get(c.id);
      if (!entry) continue;
      for (let pi = 0; pi < c.pins.length; pi += 1) {
        const pin = c.pins[pi];
        if (!pin || !pin.net || pin.net === 'NC') continue;
        const parsed = Number.parseInt(pin.num, 10);
        const rawPin = Number.isFinite(parsed) && parsed >= 1 ? parsed : pi + 1;
        const pinNum = ((rawPin - 1) % entry.maxPins) + 1;
        const list = pinsByNet.get(pin.net);
        if (list) list.push({ compIdx: entry.idx, pinNum });
        else pinsByNet.set(pin.net, [{ compIdx: entry.idx, pinNum }]);
      }
    }

    const nextNetNames: string[] = [];
    for (const [netName, endpoints] of pinsByNet) {
      if (endpoints.length < 2) continue;
      const flag = netName === 'USB_DP' ? 1 : netName === 'USB_DN' ? 2 : 0;
      const netIdx = ex.vein_pcb_add_net(nextHandle, flag);
      if (netIdx < 0) continue;
      nextNetNames[netIdx] = netName;
      for (const ep of endpoints) {
        ex.vein_pcb_connect_pin(nextHandle, netIdx, ep.compIdx, ep.pinNum);
      }
    }

    // Swap live handle atomically (zero leak).
    ex.vein_pcb_destroy(this.#handle);
    this.#handle = nextHandle;
    this.#netNames = nextNetNames.length > 0 ? nextNetNames : NET_NAMES;

    const rc = ex.vein_pcb_autoroute(this.#handle, depth);
    const elapsedMs = performance.now() - t0;
    if (rc < 0) {
      throw new Error(`vein: vein_pcb_autoroute on custom board failed (${rc})`);
    }
    this.#stage = 'autorouted';
    const snap = this.readSnapshot(elapsedMs, board.widthMm, board.heightMm);
    this.#baseline = snap.metrics;
    return { ...snap, baseline: this.#baseline };
  }

  /** Reset engine back to the built-in high-density ESP32-S3 DevKit Blood model. */
  public resetToEsp32Preset(depth = 4, targetW = 54.0, targetH = 28.0): PcbWasmSnapshot {
    this.#assertAlive();
    const nextHandle = this.#exports.vein_pcb_create_esp32();
    if (nextHandle === 0n) throw new Error('vein: vein_pcb_create_esp32 failed');
    this.#exports.vein_pcb_destroy(this.#handle);
    this.#handle = nextHandle;
    this.#netNames = NET_NAMES;
    return this.autoroute(depth, targetW, targetH);
  }

  public autoroute(depth = 4, targetW = 54.0, targetH = 28.0): PcbWasmSnapshot {
    this.#assertAlive();
    const t0 = performance.now();
    const rc = this.#exports.vein_pcb_autoroute(this.#handle, depth);
    const elapsedMs = performance.now() - t0;
    if (rc < 0) throw new Error(`vein: vein_pcb_autoroute failed (${rc})`);
    this.#stage = 'autorouted';
    const snap = this.readSnapshot(elapsedMs, targetW, targetH);
    this.#baseline = snap.metrics;
    return { ...snap, baseline: this.#baseline };
  }

  public optimize(targetW = 54.0, targetH = 28.0): PcbWasmSnapshot {
    this.#assertAlive();
    const t0 = performance.now();
    const rc = this.#exports.vein_pcb_optimize(this.#handle);
    const elapsedMs = performance.now() - t0;
    if (rc < 0) throw new Error(`vein: vein_pcb_optimize failed (${rc})`);
    this.#stage = 'optimized';
    return this.readSnapshot(elapsedMs, targetW, targetH);
  }

  public matchUsb(targetW = 54.0, targetH = 28.0): PcbWasmSnapshot {
    this.#assertAlive();
    const t0 = performance.now();
    const rc = this.#exports.vein_pcb_match_usb(this.#handle);
    const elapsedMs = performance.now() - t0;
    if (rc < 0) throw new Error(`vein: vein_pcb_match_usb failed (${rc})`);
    this.#stage = 'matched';
    return this.readSnapshot(elapsedMs, targetW, targetH);
  }

  public readSnapshot(elapsedMs = 0, targetW = 54.0, targetH = 28.0): PcbWasmSnapshot {
    this.#assertAlive();
    const sumWritten = this.#exports.vein_pcb_read_summary(this.#handle, this.#sumPtr, SUMMARY_FLOATS);
    const cellCount = this.#exports.vein_pcb_read_mesh(this.#handle, this.#meshPtr, MESH_FLOATS);
    const segCount = this.#exports.vein_pcb_read_traces(this.#handle, this.#tracePtr, TRACES_FLOATS);
    const viaCount = this.#exports.vein_pcb_read_vias(this.#handle, this.#viaPtr, VIAS_FLOATS);
    if (sumWritten < 20 || cellCount < 0 || segCount < 0 || viaCount < 0) {
      throw new Error(`vein: vein_pcb_read_* failed (${sumWritten}, ${cellCount}, ${segCount}, ${viaCount})`);
    }

    const mem = this.#exports.memory.buffer;
    const s = new Float32Array(mem, this.#sumPtr, sumWritten);
    const boardW = s[0] || 76.0;
    const boardH = s[1] || 44.0;
    const traceCount = Math.round(s[4] ?? 0);
    const totalVias = Math.round(s[5] ?? viaCount);
    const meshCellCount = Math.round(s[6] ?? cellCount);
    const totalCopperMm = s[8] ?? 0;
    const copperBeforeMm = s[9] ?? totalCopperMm;
    const viasBefore = Math.round(s[10] ?? totalVias);
    const bend90Now = Math.round(s[11] ?? 0);
    const bend90Before = Math.round(s[12] ?? bend90Now);
    const drcViolations = Math.round(s[13] ?? 0);
    const usbSkewBeforeMm = s[14] ?? 0;
    const usbSkewAfterMm = s[15] ?? usbSkewBeforeMm;
    const meandersAdded = Math.round(s[16] ?? 0);

    const sx = targetW / boardW;
    const sy = targetH / boardH;

    // Decode CapacityMesh cells (8 f32/cell: [x0, y0, x1, y1, wire_cap_total, demand_total, via_cap, obstacle_mask])
    const meshCells: CapacityMeshCell[] = [];
    const mArr = new Float32Array(mem, this.#meshPtr, cellCount * 8);
    for (let i = 0; i < cellCount; i += 1) {
      const o = i * 8;
      const obsMask = Math.round(mArr[o + 7] ?? 0);
      meshCells.push({
        x0: (mArr[o + 0] ?? 0) * sx,
        y0: (mArr[o + 1] ?? 0) * sy,
        x1: (mArr[o + 2] ?? 0) * sx,
        y1: (mArr[o + 3] ?? 0) * sy,
        layer: 'F.Cu',
        capacity: mArr[o + 4] ?? 0,
        demand: mArr[o + 5] ?? 0,
        blocked: (obsMask & 1) !== 0,
      });
    }

    // Decode copper segments (7 f32/seg: [net_idx, layer_id, width_mm, x0, y0, x1, y1])
    // Stitch contiguous same-(net, layer) segments into clean polylines!
    const traces: PcbTrace[] = [];
    const tArr = new Float32Array(mem, this.#tracePtr, segCount * 7);
    let curPoints: [number, number][] | null = null;
    let curNet = '';
    let curLayer: CopperLayer = 'F.Cu';
    let curWidth = 0.25;

    const flushTrace = () => {
      if (curPoints !== null && curPoints.length >= 2) {
        traces.push({
          net: curNet,
          layer: curLayer,
          widthMm: curWidth,
          points: curPoints,
        });
      }
      curPoints = null;
    };

    for (let i = 0; i < segCount; i += 1) {
      const o = i * 7;
      const netIdx = Math.round(tArr[o + 0] ?? 0);
      const net = this.#netNames[netIdx] ?? `NET_${netIdx}`;
      const layer: CopperLayer = Math.round(tArr[o + 1] ?? 0) === 1 ? 'B.Cu' : 'F.Cu';
      const widthMm = Math.max(0.2, (tArr[o + 2] ?? 0.25) * Math.min(sx, sy) * 1.15);
      const x0 = (tArr[o + 3] ?? 0) * sx;
      const y0 = (tArr[o + 4] ?? 0) * sy;
      const x1 = (tArr[o + 5] ?? 0) * sx;
      const y1 = (tArr[o + 6] ?? 0) * sy;

      if (curPoints !== null && curNet === net && curLayer === layer) {
        const prevEnd = curPoints[curPoints.length - 1]!;
        if (Math.hypot(prevEnd[0] - x0, prevEnd[1] - y0) < 0.05) {
          curPoints.push([x1, y1]);
          continue;
        }
      }
      flushTrace();
      curNet = net;
      curLayer = layer;
      curWidth = widthMm;
      curPoints = [
        [x0, y0],
        [x1, y1],
      ];
    }
    flushTrace();

    // Decode plated vias (5 f32/via: [net_idx, x_mm, y_mm, drill_mm, pad_mm])
    const vias: PcbVia[] = [];
    const vArr = new Float32Array(mem, this.#viaPtr, viaCount * 5);
    for (let i = 0; i < viaCount; i += 1) {
      const o = i * 5;
      const netIdx = Math.round(vArr[o + 0] ?? 0);
      vias.push({
        net: this.#netNames[netIdx] ?? `NET_${netIdx}`,
        x: (vArr[o + 1] ?? 0) * sx,
        y: (vArr[o + 2] ?? 0) * sy,
        drillMm: Math.max(0.3, (vArr[o + 3] ?? 0.35) * Math.min(sx, sy)),
        outerMm: Math.max(0.65, (vArr[o + 4] ?? 0.75) * Math.min(sx, sy)),
      });
    }

    return {
      stage: this.#stage,
      traces,
      vias,
      meshCells,
      metrics: {
        boardW,
        boardH,
        totalCopperMm,
        copperBeforeMm,
        traceCount,
        viaCount: totalVias,
        viasBefore,
        bend90Now,
        bend90Before,
        usbSkewBeforeMm,
        usbSkewAfterMm,
        meandersAdded,
        drcViolations,
        meshCellCount,
        elapsedMs,
      },
      baseline: this.#baseline,
    };
  }

  public dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#exports.blood_free(this.#sumPtr, SUMMARY_FLOATS * 4);
    this.#exports.blood_free(this.#meshPtr, MESH_FLOATS * 4);
    this.#exports.blood_free(this.#tracePtr, TRACES_FLOATS * 4);
    this.#exports.blood_free(this.#viaPtr, VIAS_FLOATS * 4);
    this.#exports.vein_pcb_destroy(this.#handle);
    this.#handle = 0n;
  }

  #assertAlive(): void {
    if (this.#disposed || this.#handle === 0n) {
      throw new Error('vein: PcbWasmEngine has been disposed');
    }
  }
}

export async function bootPcbWasm(url = './vein-pcb.wasm'): Promise<PcbWasmBootState> {
  try {
    const resp = await fetch(url);
    if (!resp.ok) {
      return { status: 'error', message: `HTTP ${resp.status} fetching ${url}` };
    }
    const bytes = await resp.arrayBuffer();
    const instantiated = await WebAssembly.instantiate(bytes, {});
    const exports = instantiated.instance.exports as unknown as PcbWasmExports;
    exports.__wasm_call_ctors?.();
    const handle = exports.vein_pcb_create_esp32();
    if (handle === 0n) {
      return { status: 'error', message: 'vein_pcb_create_esp32 returned null handle (0n)' };
    }
    return {
      status: 'ready',
      engine: new PcbWasmEngine(exports, handle),
      rawBytes: bytes.byteLength,
    };
  } catch (err) {
    return {
      status: 'error',
      message: err instanceof Error ? err.message : String(err),
    };
  }
}
