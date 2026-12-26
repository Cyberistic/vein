// Vein Sync Wire Protocol:
// - Ordered-branch `{ kind, payload, id? }` envelopes & spatial `CellFilter` (`where.in`)
// - Viewport planner & pan hysteresis matching `packages/sync/viewport.blood`
// - Exact 32-byte binary `VeinPresenceFrame` codec matching `packages/sync/presence.blood`
// - Fail-closed `VGP2` segmented checkpoint & delta WAL framing matching `packages/sync/vgp.blood`

export interface VeinWireEnvelope<TPayload = unknown> {
  readonly kind: string;
  readonly payload: TPayload;
  readonly id?: string;
}

export interface CellKey {
  readonly level: number;
  readonly x: number;
  readonly y: number;
}

export interface Aabb {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export interface CellFilter {
  readonly branch: string;
  readonly field: string;
  readonly in: readonly string[];
  readonly kinds?: readonly string[];
}

export interface ViewportCoverage {
  readonly level: number;
  readonly cells: readonly CellKey[];
  readonly encodedCells: readonly string[];
  readonly keyHash: bigint;
}

export const MAX_FALLBACK_CELLS = 4096 as const;

export function cellField(level: number): string {
  return `cell${level}`;
}

export function encodeCellKey(cell: CellKey): string {
  return `l${cell.level}:${cell.x}:${cell.y}`;
}

const CELL_LEVEL_RE = /^\d+$/;
const CELL_COORD_RE = /^-?\d+$/;

export function decodeCellKey(raw: string): CellKey {
  if (!raw.startsWith("l")) {
    throw new Error(`vein: invalid cell key "${raw}"`);
  }
  const parts = raw.slice(1).split(":");
  if (parts.length !== 3) {
    throw new Error(`vein: malformed cell key "${raw}"`);
  }
  const [rawLevel, rawX, rawY] = parts as [string, string, string];
  if (!CELL_LEVEL_RE.test(rawLevel) || !CELL_COORD_RE.test(rawX) || !CELL_COORD_RE.test(rawY)) {
    throw new Error(`vein: malformed cell key "${raw}"`);
  }
  const level = Number(rawLevel);
  const x = Number(rawX);
  const y = Number(rawY);
  if (
    !Number.isSafeInteger(level) ||
    level < 0 ||
    level > 63 ||
    !Number.isSafeInteger(x) ||
    !Number.isSafeInteger(y)
  ) {
    throw new Error(`vein: out-of-range cell key "${raw}"`);
  }
  return { level, x, y };
}

export function cellSize(level: number): number {
  if (level <= 20) {
    return Math.pow(2, 20 - level);
  }
  const extra = level > 40 ? 20 : level - 20;
  return 1 / Math.pow(2, extra);
}

export function cellOf(x: number, y: number, level: number): CellKey {
  const sz = cellSize(level);
  return {
    level,
    x: Math.floor(x / sz),
    y: Math.floor(y / sz),
  };
}

export function buildCellFilter(branch: string, coverage: ViewportCoverage, kinds?: readonly string[]): CellFilter {
  const base: CellFilter = {
    branch,
    field: cellField(coverage.level),
    in: coverage.encodedCells,
  };
  return kinds !== undefined ? { ...base, kinds } : base;
}

export function envelopeMatchesFilter(env: VeinWireEnvelope, filter: CellFilter): boolean {
  if (filter.kinds !== undefined && !filter.kinds.includes(env.kind)) {
    return false;
  }
  if (typeof env.payload !== "object" || env.payload === null) {
    return false;
  }
  const rec = env.payload as Record<string, unknown>;
  const val = rec[filter.field];
  if (typeof val !== "string") {
    return false;
  }
  return filter.in.includes(val);
}

const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK_U64 = 0xffff_ffff_ffff_ffffn;

/** Deterministic FNV-1a/64 matching `packages/sync/vgp.blood::fnv1a_64`. */
export function fnv1a64(bytes: Uint8Array): bigint {
  let h = FNV_OFFSET;
  for (let i = 0; i < bytes.length; i += 1) {
    h = ((h ^ BigInt(bytes[i]!)) * FNV_PRIME) & MASK_U64;
  }
  return h;
}

function hashCoverage(level: number, cells: readonly CellKey[]): bigint {
  let h = ((FNV_OFFSET ^ BigInt(level)) * FNV_PRIME) & MASK_U64;
  for (const c of cells) {
    h = ((h ^ BigInt.asUintN(64, BigInt(c.x))) * FNV_PRIME) & MASK_U64;
    h = ((h ^ BigInt.asUintN(64, BigInt(c.y))) * FNV_PRIME) & MASK_U64;
  }
  return h;
}

function computeSpan(bounds: Aabb, level: number, ring: number) {
  const sz = cellSize(level);
  const minX = Math.floor(bounds.minX / sz) - ring;
  const maxX = Math.floor(bounds.maxX / sz) + ring;
  const minY = Math.floor(bounds.minY / sz) - ring;
  const maxY = Math.floor(bounds.maxY / sz) + ring;
  const nx = maxX - minX + 1;
  const ny = maxY - minY + 1;
  const count = nx <= 0 || ny <= 0 || nx > 100_000 || ny > 100_000 ? Number.MAX_SAFE_INTEGER : nx * ny;
  return { minX, maxX, minY, maxY, count };
}

/** Plan spatial cell coverage for `bounds` & `zoom` across declared levels under `maxCells`. */
export function planViewport(
  bounds: Aabb,
  zoom: number,
  levels: readonly number[],
  maxCells = 64,
  ring = 1,
): ViewportCoverage {
  if (levels.length === 0) {
    throw new Error("vein: planViewport requires at least one declared level");
  }
  if (
    !Number.isFinite(bounds.minX) ||
    !Number.isFinite(bounds.minY) ||
    !Number.isFinite(bounds.maxX) ||
    !Number.isFinite(bounds.maxY) ||
    bounds.minX > bounds.maxX ||
    bounds.minY > bounds.maxY ||
    !Number.isFinite(zoom)
  ) {
    throw new Error("vein: planViewport received invalid bounds or zoom");
  }

  const desc = [...new Set(levels)].sort((a, b) => b - a);
  let start = desc[desc.length - 1]!;
  for (const lv of desc) {
    if (lv <= zoom) {
      start = lv;
      break;
    }
  }

  let chosenLevel = desc[desc.length - 1]!;
  let chosenSpan = computeSpan(bounds, chosenLevel, ring);
  for (const lv of desc) {
    if (lv <= start) {
      const sp = computeSpan(bounds, lv, ring);
      if (sp.count <= maxCells) {
        chosenLevel = lv;
        chosenSpan = sp;
        break;
      }
    }
  }

  if (chosenSpan.count > MAX_FALLBACK_CELLS) {
    throw new Error(`vein: planViewport exceeded MAX_FALLBACK_CELLS (${chosenSpan.count})`);
  }

  const cells: CellKey[] = [];
  const encodedCells: string[] = [];
  for (let x = chosenSpan.minX; x <= chosenSpan.maxX; x += 1) {
    for (let y = chosenSpan.minY; y <= chosenSpan.maxY; y += 1) {
      const c: CellKey = { level: chosenLevel, x, y };
      cells.push(c);
      encodedCells.push(encodeCellKey(c));
    }
  }

  return {
    level: chosenLevel,
    cells,
    encodedCells,
    keyHash: hashCoverage(chosenLevel, cells),
  };
}

/** Pan hysteresis: keeps `prev` unchanged while ring-0 required cells remain inside `prev`. */
export function settleViewport(
  prev: ViewportCoverage | null,
  bounds: Aabb,
  zoom: number,
  levels: readonly number[],
  maxCells = 64,
  ring = 1,
): ViewportCoverage {
  const next = planViewport(bounds, zoom, levels, maxCells, ring);
  if (prev === null || prev.level !== next.level) {
    return next;
  }
  const required = planViewport(bounds, zoom, [prev.level], Number.MAX_SAFE_INTEGER, 0);
  const covered = new Set(prev.encodedCells);
  for (const code of required.encodedCells) {
    if (!covered.has(code)) {
      return next;
    }
  }
  return prev;
}

// ============================================================================
// Exact 32-Byte Binary `vein.presence` Codec (matches packages/sync/presence.blood)
// ============================================================================

export const PRESENCE_FRAME_LEN = 32 as const;
export const PRESENCE_VERSION = 1 as const;

export interface VeinPresenceFrame {
  readonly replicaId: number;
  readonly seq: number;
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly selectedNode: number;
  readonly cellLevel: number;
  readonly cellX: number;
  readonly cellY: number;
  readonly active: boolean;
}

function clampI16(v: number): number {
  return Math.max(-32767, Math.min(32767, Math.trunc(v)));
}

/** Encode a `VeinPresenceFrame` into a caller-owned `>= 32`-byte buffer (zero allocations). */
export function encodePresenceInto(frame: VeinPresenceFrame, out: Uint8Array, byteOffset = 0): number {
  if (out.byteLength - byteOffset < PRESENCE_FRAME_LEN) {
    throw new Error(`vein: presence output buffer too small (${out.byteLength - byteOffset} < 32)`);
  }
  const dv = new DataView(out.buffer, out.byteOffset + byteOffset, PRESENCE_FRAME_LEN);
  const lv = Math.max(0, Math.min(63, frame.cellLevel | 0));
  const flags = (lv << 2) | (frame.active ? 1 : 0) | (frame.selectedNode !== 0 ? 2 : 0);

  dv.setUint8(0, 0x56); // 'V'
  dv.setUint8(1, 0x50); // 'P'
  dv.setUint8(2, PRESENCE_VERSION);
  dv.setUint8(3, flags);
  dv.setUint32(4, frame.replicaId >>> 0, true);
  dv.setUint32(8, frame.seq >>> 0, true);
  dv.setFloat32(12, frame.x, true);
  dv.setFloat32(16, frame.y, true);
  dv.setInt16(20, clampI16(frame.vx * 16), true);
  dv.setInt16(22, clampI16(frame.vy * 16), true);
  dv.setUint32(24, frame.selectedNode >>> 0, true);
  dv.setInt16(28, clampI16(frame.cellX), true);
  dv.setInt16(30, clampI16(frame.cellY), true);
  return PRESENCE_FRAME_LEN;
}

/** Encode a `VeinPresenceFrame` into a fresh 32-byte `Uint8Array`. */
export function encodePresenceFrame(frame: VeinPresenceFrame): Uint8Array {
  const out = new Uint8Array(PRESENCE_FRAME_LEN);
  encodePresenceInto(frame, out, 0);
  return out;
}

/** Fail-closed decoder for a 32-byte binary `vein.presence` frame. */
export function decodePresenceFrame(raw: Uint8Array): VeinPresenceFrame {
  if (raw.byteLength !== PRESENCE_FRAME_LEN) {
    throw new Error(`vein: presence frame truncated (expected 32 bytes, got ${raw.byteLength})`);
  }
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  if (dv.getUint8(0) !== 0x56 || dv.getUint8(1) !== 0x50) {
    throw new Error("vein: presence frame bad magic");
  }
  const ver = dv.getUint8(2);
  if (ver !== PRESENCE_VERSION) {
    throw new Error(`vein: unsupported presence version ${ver}`);
  }
  const flags = dv.getUint8(3);
  const active = (flags & 1) !== 0;
  const hasSel = (flags & 2) !== 0;
  const cellLevel = flags >>> 2;
  const selectedNode = dv.getUint32(24, true);
  if (!hasSel && selectedNode !== 0) {
    throw new Error(`vein: inconsistent presence selection flags=0x${flags.toString(16)}`);
  }
  return {
    replicaId: dv.getUint32(4, true),
    seq: dv.getUint32(8, true),
    x: dv.getFloat32(12, true),
    y: dv.getFloat32(16, true),
    vx: dv.getInt16(20, true) / 16,
    vy: dv.getInt16(22, true) / 16,
    selectedNode,
    cellLevel,
    cellX: dv.getInt16(28, true),
    cellY: dv.getInt16(30, true),
    active,
  };
}

// ============================================================================
// Fail-Closed `VGP2` Segmented Checkpoint & Delta Wire Framing
// ============================================================================

export const VGP2_VERSION = 2 as const;
export const VGP_KIND_CHECKPOINT_V2 = 3 as const;
export const VGP_KIND_DELTA_V2 = 4 as const;

const VGP2_HEADER_LEN = 12;
const VGP2_META_LEN = 31; // doc_id(8) + shard_id(2) + epoch(4) + at_seq(8) + cell(9)
const VGP2_TRAILER_LEN = 8;

export interface CheckpointMeta {
  readonly docId: bigint;
  readonly shardId: number;
  readonly epoch: number;
  readonly atSeq: bigint;
  readonly cell: CellKey;
}

export interface DecodedVgp2Frame {
  readonly kind: typeof VGP_KIND_CHECKPOINT_V2 | typeof VGP_KIND_DELTA_V2;
  readonly meta: CheckpointMeta;
  readonly body: Uint8Array;
}

/** Encode a `VGP2` checksummed checkpoint or delta frame matching `packages/sync/vgp.blood`. */
export function encodeVgp2Frame(
  kind: typeof VGP_KIND_CHECKPOINT_V2 | typeof VGP_KIND_DELTA_V2,
  meta: CheckpointMeta,
  body: Uint8Array,
): Uint8Array {
  const payloadLen = VGP2_META_LEN + body.byteLength;
  const total = VGP2_HEADER_LEN + payloadLen + VGP2_TRAILER_LEN;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);

  // Header: "VGP2" + version(2) + kind(1) + flags(1) + payloadLen(4)
  out[0] = 0x56; // V
  out[1] = 0x47; // G
  out[2] = 0x50; // P
  out[3] = 0x32; // 2
  dv.setUint16(4, VGP2_VERSION, true);
  dv.setUint8(6, kind);
  dv.setUint8(7, 0);
  dv.setUint32(8, payloadLen >>> 0, true);

  // CheckpointMeta (31 bytes, matching packages/sync/vgp.blood::push_meta)
  dv.setBigUint64(12, BigInt.asUintN(64, meta.docId), true);
  dv.setUint16(20, meta.shardId & 0xffff, true);
  dv.setUint32(22, meta.epoch >>> 0, true);
  dv.setBigUint64(26, BigInt.asUintN(64, meta.atSeq), true);
  dv.setUint8(34, meta.cell.level & 0xff);
  dv.setInt32(35, meta.cell.x | 0, true);
  dv.setInt32(39, meta.cell.y | 0, true);

  out.set(body, VGP2_HEADER_LEN + VGP2_META_LEN);
  const bodyEnd = total - VGP2_TRAILER_LEN;
  const csum = fnv1a64(out.subarray(0, bodyEnd));
  dv.setBigUint64(bodyEnd, csum, true);
  return out;
}

/** Fail-closed decoder for a `VGP2` checkpoint or delta frame. */
export function decodeVgp2Frame(raw: Uint8Array): DecodedVgp2Frame {
  if (raw.byteLength < VGP2_HEADER_LEN + VGP2_META_LEN + VGP2_TRAILER_LEN) {
    throw new Error(`vein: VGP2 frame truncated (${raw.byteLength} bytes)`);
  }
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  if (raw[0] !== 0x56 || raw[1] !== 0x47 || raw[2] !== 0x50 || raw[3] !== 0x32) {
    throw new Error("vein: VGP2 bad magic");
  }
  const bodyEnd = raw.byteLength - VGP2_TRAILER_LEN;
  const payloadLen = dv.getUint32(8, true);
  if (VGP2_HEADER_LEN + payloadLen !== bodyEnd) {
    throw new Error(`vein: VGP2 payload length mismatch (${payloadLen})`);
  }
  const expected = dv.getBigUint64(bodyEnd, true);
  const actual = fnv1a64(raw.subarray(0, bodyEnd));
  if (actual !== expected) {
    throw new Error(`vein: VGP2 checksum mismatch (expected=0x${expected.toString(16)}, actual=0x${actual.toString(16)})`);
  }
  const ver = dv.getUint16(4, true);
  if (ver !== VGP2_VERSION) {
    throw new Error(`vein: VGP2 unsupported version ${ver}`);
  }
  const kind = dv.getUint8(6);
  if (kind !== VGP_KIND_CHECKPOINT_V2 && kind !== VGP_KIND_DELTA_V2) {
    throw new Error(`vein: VGP2 invalid kind tag ${kind}`);
  }
  if (dv.getUint8(7) !== 0) {
    throw new Error(`vein: VGP2 non-zero reserved flags ${dv.getUint8(7)}`);
  }

  const meta: CheckpointMeta = {
    docId: dv.getBigUint64(12, true),
    shardId: dv.getUint16(20, true),
    epoch: dv.getUint32(22, true),
    atSeq: dv.getBigUint64(26, true),
    cell: {
      level: dv.getUint8(34),
      x: dv.getInt32(35, true),
      y: dv.getInt32(39, true),
    },
  };
  const body = raw.slice(VGP2_HEADER_LEN + VGP2_META_LEN, bodyEnd);
  return { kind, meta, body };
}
