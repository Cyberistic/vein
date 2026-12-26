// Loads the 100% unshortened 175,557-node / 909,821-edge Riemann Hypothesis Lean 4 DAG
// from compact gzipped columnar binaries via native DecompressionStream("gzip"),
// builds CSR proof-cone adjacency + O(log N) non-overlapping DAG card layout, and boots Blood vein.wasm.

import rawMeta from "./riemannGraph.json";
import { VeinWasmEngine } from "../../../../js/wasm/src/index.ts";
import { buildDagLayout, type DagLayout } from "./dagLayout.ts";

export const KIND_IMPORT = 0;
export const KIND_AXIOM = 1;
export const KIND_DEF = 2;
export const KIND_LEMMA = 3;
export const KIND_THEOREM = 4;
export const KIND_MAIN_RH = 5;

export const KIND_LABELS = [
  "Import",
  "Axiom",
  "Def / Struct",
  "Lemma",
  "Theorem",
  "Main RH",
] as const;

export interface DeclEntry {
  readonly kind: number;
  readonly name: string;
  readonly line: number;
}

export interface MilestoneNode {
  readonly id: number;
  readonly module: string;
  readonly symbol: string;
  readonly kind: number;
  readonly lib: number;
  readonly depth: number;
  readonly line: number;
  readonly x: number;
  readonly y: number;
  readonly declCount: number;
  readonly inDeg: number;
  readonly outDeg: number;
  readonly callCount: number;
  readonly decls: readonly DeclEntry[];
}

export interface LibraryInfo {
  readonly id: number;
  readonly name: string;
  readonly nodes: number;
  readonly yCenter: number;
}

export interface RiemannMeta {
  readonly schemaVersion: number;
  readonly sourceRepo: string;
  readonly totals: {
    readonly modules: number;
    readonly externalImports: number;
    readonly totalNodes: number;
    readonly declarations: number;
    readonly theorems: number;
    readonly lemmas: number;
    readonly defs: number;
    readonly structures: number;
    readonly axioms: number;
    readonly importEdges: number;
    readonly callEdges: number;
    readonly totalEdges: number;
    readonly maxDepth: number;
  };
  readonly libraries: readonly LibraryInfo[];
  readonly assets: {
    readonly nodesFile: string;
    readonly nodesGzipBytes: number;
    readonly edgeChunks: ReadonlyArray<{
      readonly file: string;
      readonly edges: number;
      readonly gzipBytes: number;
    }>;
    readonly nameChunks: ReadonlyArray<{
      readonly file: string;
      readonly start: number;
      readonly count: number;
      readonly gzipBytes: number;
    }>;
  };
  readonly milestones: readonly MilestoneNode[];
}

export interface LoadedRiemannGraph {
  readonly meta: RiemannMeta;
  readonly nodeCount: number;
  readonly edgeCount: number;
  readonly maxDepth: number;
  readonly kind: Uint8Array;
  readonly lib: Uint8Array;
  readonly depth: Uint16Array;
  readonly declCount: Uint16Array;
  readonly inDeg: Uint16Array;
  readonly outDeg: Uint16Array;
  // Forward CSR (dependency -> importer) and Reverse CSR (importer -> dependency)
  readonly outOff: Uint32Array;
  readonly outAdj: Uint32Array;
  readonly inOff: Uint32Array;
  readonly inAdj: Uint32Array;
  // Full 175,557-entry Lean 4 module/symbol/line table (100% loaded before first render)
  readonly modules: string[];
  readonly symbols: string[];
  readonly lines: Uint32Array;
  readonly milestoneById: Map<number, MilestoneNode>;
  readonly mainRhNodeId: number;
  readonly layout: DagLayout;
  readonly loadMs: number;
  readonly wasmReady: boolean;
  readonly wasmAbiLabel: string;
  readonly wasmEngine: VeinWasmEngine | null;
}

export const RIEMANN_META: RiemannMeta = rawMeta as unknown as RiemannMeta;

async function fetchGunzipBytes(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`vein: HTTP ${res.status} fetching ${url}`);
  }
  if (typeof DecompressionStream === "undefined" || res.body === null) {
    return new Uint8Array(await res.arrayBuffer());
  }
  const ds = new DecompressionStream("gzip");
  const decompressed = res.body.pipeThrough(ds);
  const buf = await new Response(decompressed).arrayBuffer();
  return new Uint8Array(buf);
}

function decodeEdgesChunk(
  bytes: Uint8Array,
  outSrc: Uint32Array,
  outDst: Uint32Array,
  writeOffset: number,
): number {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic =
    String.fromCharCode(bytes[0] ?? 0, bytes[1] ?? 0, bytes[2] ?? 0, bytes[3] ?? 0);
  if (magic !== "VEDG") {
    throw new Error(`vein: invalid edge chunk magic "${magic}"`);
  }
  const count = dv.getUint32(8, true);
  let pos = 12;

  const readVarint = (): number => {
    let result = 0;
    let shift = 0;
    while (pos < bytes.length) {
      const b = bytes[pos++] ?? 0;
      result |= (b & 0x7f) << shift;
      if ((b & 0x80) === 0) break;
      shift += 7;
    }
    return result >>> 0;
  };

  let prevSrc = 0;
  let prevDst = 0;
  for (let i = 0; i < count; i++) {
    const ds = readVarint();
    const s = (prevSrc + ds) >>> 0;
    let d: number;
    if (ds === 0) {
      d = (prevDst + readVarint()) >>> 0;
    } else {
      const zz = readVarint();
      const diff = (zz >>> 1) ^ -(zz & 1);
      d = (s + diff) >>> 0;
    }
    outSrc[writeOffset + i] = s;
    outDst[writeOffset + i] = d;
    prevSrc = s;
    prevDst = d;
  }
  return count;
}

export async function loadRiemannGraph(): Promise<LoadedRiemannGraph> {
  const t0 = performance.now();
  const meta = RIEMANN_META;

  // Fetch nodes, all edge chunks, all 175,557 symbol name chunks, and Blood vein.wasm in parallel!
  const [nodesBytes, edgeChunkBuffers, nameChunkBuffers, wasmResult] = await Promise.all([
    fetchGunzipBytes(`./${meta.assets.nodesFile}`),
    Promise.all(meta.assets.edgeChunks.map((c) => fetchGunzipBytes(`./${c.file}`))),
    Promise.all(meta.assets.nameChunks.map((c) => fetchGunzipBytes(`./${c.file}`))),
    fetch("./vein.wasm")
      .then(async (resp) => {
        if (!resp.ok) return null;
        return await VeinWasmEngine.fromBytes(await resp.arrayBuffer());
      })
      .catch(() => null),
  ]);

  const ndv = new DataView(nodesBytes.buffer, nodesBytes.byteOffset, nodesBytes.byteLength);
  const magic = String.fromCharCode(
    nodesBytes[0] ?? 0,
    nodesBytes[1] ?? 0,
    nodesBytes[2] ?? 0,
    nodesBytes[3] ?? 0,
  );
  if (magic !== "VNOD") {
    throw new Error(`vein: invalid nodes binary magic "${magic}"`);
  }
  const N = ndv.getUint32(8, true);
  const maxDepth = ndv.getUint32(12, true);

  const kind = new Uint8Array(N);
  const lib = new Uint8Array(N);
  const depth = new Uint16Array(N);
  const declCount = new Uint16Array(N);
  const inDeg = new Uint16Array(N);
  const outDeg = new Uint16Array(N);

  // Skip legacy quantized x/y (N*4 bytes) and read exact structural metadata columns
  let off = 16 + N * 4;
  kind.set(nodesBytes.subarray(off, off + N));
  off += N;
  lib.set(nodesBytes.subarray(off, off + N));
  off += N;
  for (let i = 0; i < N; i++) {
    depth[i] = ndv.getUint16(off, true);
    off += 2;
  }
  for (let i = 0; i < N; i++) {
    declCount[i] = ndv.getUint16(off, true);
    off += 2;
  }
  for (let i = 0; i < N; i++) {
    inDeg[i] = ndv.getUint16(off, true);
    off += 2;
  }
  for (let i = 0; i < N; i++) {
    outDeg[i] = ndv.getUint16(off, true);
    off += 2;
  }

  // Decode 100% of all 909,821 unshortened import edges into exact Forward & Reverse CSR!
  const totalEdges = meta.totals.importEdges;
  const edgeSrc = new Uint32Array(totalEdges);
  const edgeDst = new Uint32Array(totalEdges);
  let eOff = 0;
  for (let c = 0; c < edgeChunkBuffers.length; c++) {
    eOff += decodeEdgesChunk(edgeChunkBuffers[c]!, edgeSrc, edgeDst, eOff);
  }

  const outCounts = new Uint32Array(N);
  const inCounts = new Uint32Array(N);
  for (let k = 0; k < eOff; k++) {
    outCounts[edgeSrc[k]!]++;
    inCounts[edgeDst[k]!]++;
  }
  const outOff = new Uint32Array(N + 1);
  const inOff = new Uint32Array(N + 1);
  for (let i = 0; i < N; i++) {
    outOff[i + 1] = outOff[i]! + outCounts[i]!;
    inOff[i + 1] = inOff[i]! + inCounts[i]!;
  }
  const outAdj = new Uint32Array(eOff);
  const inAdj = new Uint32Array(eOff);
  const outCur = new Uint32Array(outOff.subarray(0, N));
  const inCur = new Uint32Array(inOff.subarray(0, N));
  for (let k = 0; k < eOff; k++) {
    const s = edgeSrc[k]!;
    const d = edgeDst[k]!;
    outAdj[outCur[s]!++] = d;
    inAdj[inCur[d]!++] = s;
  }

  // Populate 100% of all 175,557 real Lean 4 module & symbol names before first paint!
  const modules = new Array<string>(N).fill("");
  const symbols = new Array<string>(N).fill("");
  const lines = new Uint32Array(N);
  const decoder = new TextDecoder("utf-8");
  for (let c = 0; c < meta.assets.nameChunks.length; c++) {
    const chunk = meta.assets.nameChunks[c]!;
    const txt = decoder.decode(nameChunkBuffers[c]!);
    const rows = txt.split("\n");
    for (let i = 0; i < rows.length && i < chunk.count; i++) {
      const row = rows[i];
      if (!row) continue;
      const t1 = row.indexOf("\t");
      const t2 = row.indexOf("\t", t1 + 1);
      const id = chunk.start + i;
      if (t1 > 0 && t2 > t1) {
        modules[id] = row.slice(0, t1);
        symbols[id] = row.slice(t1 + 1, t2);
        lines[id] = Number(row.slice(t2 + 1)) || 1;
      }
    }
  }

  const milestoneById = new Map<number, MilestoneNode>();
  let mainRhNodeId = N - 1;
  for (const m of meta.milestones) {
    milestoneById.set(m.id, m);
    if (m.module === "Main") {
      mainRhNodeId = m.id;
    }
    if (!modules[m.id]) modules[m.id] = m.module;
    if (!symbols[m.id]) symbols[m.id] = m.symbol;
    if (!lines[m.id]) lines[m.id] = m.line;
  }

  let wasmAbiLabel = "WASM offline";
  if (wasmResult !== null) {
    const v = wasmResult.abiVersion();
    wasmAbiLabel = `Blood WASM · ABI ${(v >>> 16) & 0xffff}.${v & 0xffff}`;
  }

  const partial = {
    meta,
    nodeCount: N,
    edgeCount: eOff,
    maxDepth,
    kind,
    lib,
    depth,
    declCount,
    inDeg,
    outDeg,
    outOff,
    outAdj,
    inOff,
    inAdj,
    modules,
    symbols,
    lines,
    milestoneById,
    mainRhNodeId,
    loadMs: 0,
    wasmReady: wasmResult !== null,
    wasmAbiLabel,
    wasmEngine: wasmResult,
  };

  const layout = buildDagLayout(partial as unknown as LoadedRiemannGraph);
  const loadMs = performance.now() - t0;

  return {
    ...partial,
    layout,
    loadMs,
  };
}

export interface ProofCone {
  readonly rootId: number;
  readonly upstreamCount: number;
  readonly downstreamCount: number;
  readonly directInputs: readonly number[];
  readonly directOutputs: readonly number[];
}

/** Exact full-graph BFS computing total upstream proof cone & downstream dependent counts + direct sockets. */
export function computeProofCone(
  graph: LoadedRiemannGraph,
  rootId: number,
): ProofCone {
  const upVisited = new Uint8Array(graph.nodeCount);
  const upQueue: number[] = [rootId];
  upVisited[rootId] = 1;
  for (let qh = 0; qh < upQueue.length; qh++) {
    const u = upQueue[qh]!;
    const s = graph.inOff[u]!;
    const e = graph.inOff[u + 1]!;
    for (let p = s; p < e; p++) {
      const dep = graph.inAdj[p]!;
      if (upVisited[dep] === 0) {
        upVisited[dep] = 1;
        upQueue.push(dep);
      }
    }
  }

  const dnVisited = new Uint8Array(graph.nodeCount);
  const dnQueue: number[] = [rootId];
  dnVisited[rootId] = 1;
  for (let qh = 0; qh < dnQueue.length; qh++) {
    const u = dnQueue[qh]!;
    const s = graph.outOff[u]!;
    const e = graph.outOff[u + 1]!;
    for (let p = s; p < e; p++) {
      const nxt = graph.outAdj[p]!;
      if (dnVisited[nxt] === 0) {
        dnVisited[nxt] = 1;
        dnQueue.push(nxt);
      }
    }
  }

  const inS = graph.inOff[rootId]!;
  const inE = graph.inOff[rootId + 1]!;
  const directInputs: number[] = [];
  for (let p = inS; p < inE; p++) {
    directInputs.push(graph.layout.sortedInAdj[p]!);
  }

  const outS = graph.outOff[rootId]!;
  const outE = graph.outOff[rootId + 1]!;
  const directOutputs: number[] = [];
  for (let p = outS; p < Math.min(outE, outS + 32); p++) {
    directOutputs.push(graph.outAdj[p]!);
  }

  return {
    rootId,
    upstreamCount: Math.max(0, upQueue.length - 1),
    downstreamCount: Math.max(0, dnQueue.length - 1),
    directInputs,
    directOutputs,
  };
}
