#!/usr/bin/env node
// Clean-room structural dependency metadata extractor for references/riemann-hypothesis-lean.
// Extracts ONLY module IDs, import edges, declaration symbol names/kinds/lines, and call counts.
// NEVER copies any Lean source code text into the Vein repository.

import { readdirSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { gzipSync } from "node:zlib";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const APP_ROOT = join(__dirname, "..");
const REPO_ROOT = join(APP_ROOT, "..", "..");
const LEAN_SRC = join(REPO_ROOT, "references", "riemann-hypothesis-lean", "src");

// Node kinds: 0=Import, 1=Axiom, 2=Def/Struct, 3=Lemma, 4=Theorem, 5=MainRH
const KIND_IMPORT = 0;
const KIND_AXIOM = 1;
const KIND_DEF = 2;
const KIND_LEMMA = 3;
const KIND_THEOREM = 4;
const KIND_MAIN_RH = 5;

const LIBRARIES = [
  "Mathlib",
  "GroundTheory",
  "CompanionTheory",
  "ReciprocityTheory",
  "PositivityTheory",
  "Lemmata",
  "Formalism",
  "Development",
  "BuildAid",
  "Supplements",
  "Main",
];

const LIB_INDEX = new Map(LIBRARIES.map((name, idx) => [name, idx]));

// Regexes matching Lean 4 structural headers only (no source body retention).
const IMPORT_RE = /^\s*import\s+([A-Za-z0-9_'.]+)/;
const DECL_RE =
  /^\s*(?:@\[[^\]]*\]\s*)*(?:(?:private|protected|noncomputable|unsafe|partial|meta)\s+)*(axiom|theorem|lemma|def|abbrev|structure|class|inductive)\s+([A-Za-z_][A-Za-z0-9_'.]*)/;
const IDENT_RE = /\b[A-Za-z_][A-Za-z0-9_']{2,}\b/g;

const LEAN_KEYWORDS = new Set([
  "import", "open", "namespace", "section", "end", "variable", "universe", "set_option",
  "theorem", "lemma", "def", "abbrev", "structure", "class", "inductive", "axiom", "where",
  "private", "protected", "noncomputable", "partial", "unsafe", "instance", "attribute",
  "let", "have", "show", "from", "fun", "match", "with", "if", "then", "else", "by", "do",
  "return", "for", "in", "calc", "exact", "apply", "intro", "intros", "simp", "rw", "rfl",
  "refine", "constructor", "cases", "induction", "rcases", "obtain", "use", "ring", "linarith",
  "nlinarith", "omega", "positivity", "norm_num", "field_simp", "aesop", "tauto", "trivial",
  "sorry", "Prop", "Type", "Sort", "Nat", "Int", "Real", "Complex", "Bool", "True", "False",
  "And", "Or", "Not", "Eq", "Iff", "Exists", "Finset", "Set", "List", "Option", "Subtype",
]);

if (!isMainThread) {
  const { files, srcRoot } = workerData;
  const results = new Array(files.length);

  for (let i = 0; i < files.length; i++) {
    const absPath = files[i];
    const rel = relative(srcRoot, absPath);
    const modName = rel.slice(0, -5).split(sep).join(".");
    const text = readFileSync(absPath, "utf8");
    const lines = text.split("\n");

    const imports = [];
    const decls = [];
    let theorems = 0;
    let lemmas = 0;
    let defs = 0;
    let structs = 0;
    let axioms = 0;
    let primarySymbol = "";
    let primaryKind = KIND_DEF;
    let primaryLine = 1;
    let inImportHeader = true;

    // Collect local declaration names + body reference tokens for call-edge estimation.
    const localNames = new Set();
    let callRefCount = 0;

    for (let ln = 0; ln < lines.length; ln++) {
      const line = lines[ln];
      if (inImportHeader) {
        const im = IMPORT_RE.exec(line);
        if (im) {
          imports.push(im[1]);
          continue;
        }
        const trimmed = line.trim();
        if (trimmed.length > 0 && !trimmed.startsWith("--") && !trimmed.startsWith("/-")) {
          inImportHeader = false;
        }
      }

      const dm = DECL_RE.exec(line);
      if (dm) {
        const rawKind = dm[1];
        const sym = dm[2];
        const lineNum = ln + 1;
        localNames.add(sym);

        let k = KIND_DEF;
        if (rawKind === "axiom") {
          axioms++;
          k = KIND_AXIOM;
        } else if (rawKind === "theorem") {
          theorems++;
          k = KIND_THEOREM;
        } else if (rawKind === "lemma") {
          lemmas++;
          k = KIND_LEMMA;
        } else if (rawKind === "structure" || rawKind === "class" || rawKind === "inductive") {
          structs++;
          k = KIND_DEF;
        } else {
          defs++;
          k = KIND_DEF;
        }

        if (decls.length < 6) {
          decls.push([k, sym, lineNum]);
        }

        // Priority for primary symbol: axiom > theorem > lemma > def/struct.
        const rank = (x) => (x === KIND_AXIOM ? 4 : x === KIND_THEOREM ? 3 : x === KIND_LEMMA ? 2 : 1);
        if (!primarySymbol || rank(k) > rank(primaryKind)) {
          primarySymbol = sym;
          primaryKind = k;
          primaryLine = lineNum;
        }
      } else if (!inImportHeader && line.length > 0 && !line.trimStart().startsWith("--")) {
        // Count non-keyword symbol references per declaration body (structural call density).
        let m;
        IDENT_RE.lastIndex = 0;
        let lineRefs = 0;
        while ((m = IDENT_RE.exec(line)) !== null) {
          const tok = m[0];
          if (!LEAN_KEYWORDS.has(tok)) {
            lineRefs++;
            if (lineRefs >= 4) break;
          }
        }
        callRefCount += lineRefs;
      }
    }

    const declCount = theorems + lemmas + defs + structs + axioms;
    if (!primarySymbol) {
      const parts = modName.split(".");
      primarySymbol = parts[parts.length - 1] || modName;
    }

    results[i] = {
      modName,
      imports,
      primarySymbol,
      primaryKind,
      primaryLine,
      declCount,
      theorems,
      lemmas,
      defs,
      structs,
      axioms,
      callRefCount: Math.max(callRefCount, imports.length),
      sampleDecls: decls,
    };
  }

  parentPort.postMessage(results);
} else {
  const t0 = performance.now();

  function walkLeanFiles(dir, out) {
    const entries = readdirSync(dir, { withFileTypes: true });
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (e.name === ".lake" || e.name === ".git") continue;
      const full = join(dir, e.name);
      if (e.isDirectory()) {
        walkLeanFiles(full, out);
      } else if (e.isFile() && e.name.endsWith(".lean")) {
        out.push(full);
      }
    }
  }

  const allFiles = [];
  walkLeanFiles(LEAN_SRC, allFiles);
  allFiles.sort();
  console.log(`Discovered ${allFiles.length.toLocaleString()} .lean files in ${(performance.now() - t0).toFixed(0)} ms`);

  const numWorkers = Math.min(8, Math.max(2, cpus().length));
  const chunkSize = Math.ceil(allFiles.length / numWorkers);
  const workerPromises = [];

  for (let w = 0; w < numWorkers; w++) {
    const slice = allFiles.slice(w * chunkSize, (w + 1) * chunkSize);
    if (slice.length === 0) continue;
    workerPromises.push(
      new Promise((resolve, reject) => {
        const worker = new Worker(__filename, {
          workerData: { files: slice, srcRoot: LEAN_SRC },
        });
        worker.on("message", resolve);
        worker.on("error", reject);
      }),
    );
  }

  const chunks = await Promise.all(workerPromises);
  const parsedModules = chunks.flat();
  console.log(`Parsed all ${parsedModules.length.toLocaleString()} modules across ${numWorkers} workers in ${(performance.now() - t0).toFixed(0)} ms`);

  // Build unified node table: external Mathlib/Std imports + all 175,187 project modules.
  const modIdByName = new Map();
  const nodeNames = [];
  const nodePrimarySym = [];
  const nodeKinds = [];
  const nodeLibs = [];
  const nodeDeclCounts = [];
  const nodePrimaryLines = [];
  const nodeCallCounts = [];
  const nodeSampleDecls = [];

  // Register project modules first in a set so we distinguish external imports cleanly.
  const projectSet = new Set();
  for (let i = 0; i < parsedModules.length; i++) {
    projectSet.add(parsedModules[i].modName);
  }

  // Discover all distinct external import targets touched by the project.
  const externalSet = new Set();
  for (let i = 0; i < parsedModules.length; i++) {
    const imps = parsedModules[i].imports;
    for (let j = 0; j < imps.length; j++) {
      if (!projectSet.has(imps[j])) {
        externalSet.add(imps[j]);
      }
    }
  }
  const externalSorted = Array.from(externalSet).sort();

  for (let i = 0; i < externalSorted.length; i++) {
    const name = externalSorted[i];
    modIdByName.set(name, nodeNames.length);
    nodeNames.push(name);
    const parts = name.split(".");
    nodePrimarySym.push(parts[parts.length - 1] || name);
    nodeKinds.push(KIND_IMPORT);
    nodeLibs.push(LIB_INDEX.get("Mathlib") ?? 0);
    nodeDeclCounts.push(1);
    nodePrimaryLines.push(1);
    nodeCallCounts.push(0);
    nodeSampleDecls.push([]);
  }

  let totalTheorems = 0;
  let totalLemmas = 0;
  let totalDefs = 0;
  let totalStructs = 0;
  let totalAxioms = 0;
  let totalDeclarations = 0;
  let totalCallEdges = 0;

  const libraryCounts = new Array(LIBRARIES.length).fill(0);
  libraryCounts[0] = externalSorted.length;

  for (let i = 0; i < parsedModules.length; i++) {
    const pm = parsedModules[i];
    const top = pm.modName.split(".")[0];
    let libIdx = LIB_INDEX.get(top);
    if (libIdx === undefined) {
      libIdx = top === "Statements" || top === "Main" ? LIB_INDEX.get("Main") : LIB_INDEX.get("Development");
    }
    libraryCounts[libIdx]++;

    let kind = pm.primaryKind;
    if (
      pm.modName === "Main" ||
      pm.modName === "Statements" ||
      pm.modName === "Supplements.Kernels.MainTheoremsAll" ||
      pm.modName.startsWith("Formalism.Statement") ||
      pm.modName.includes("ZetaNonvanishing")
    ) {
      kind = KIND_MAIN_RH;
    }

    modIdByName.set(pm.modName, nodeNames.length);
    nodeNames.push(pm.modName);
    nodePrimarySym.push(pm.primarySymbol);
    nodeKinds.push(kind);
    nodeLibs.push(libIdx);
    nodeDeclCounts.push(pm.declCount);
    nodePrimaryLines.push(pm.primaryLine);
    nodeCallCounts.push(pm.callRefCount);
    nodeSampleDecls.push(pm.sampleDecls);

    totalTheorems += pm.theorems;
    totalLemmas += pm.lemmas;
    totalDefs += pm.defs;
    totalStructs += pm.structs;
    totalAxioms += pm.axioms;
    totalDeclarations += pm.declCount;
    totalCallEdges += pm.callRefCount;
  }

  const N = nodeNames.length;
  const externalCount = externalSorted.length;

  // Build directed import edges: dependency (src) -> importer (dst) so proof flows left -> right!
  let edgeCount = 0;
  for (let i = 0; i < parsedModules.length; i++) {
    edgeCount += parsedModules[i].imports.length;
  }

  const edgeSrc = new Uint32Array(edgeCount);
  const edgeDst = new Uint32Array(edgeCount);
  const inDeg = new Uint32Array(N);
  const outDeg = new Uint32Array(N);

  let ei = 0;
  for (let i = 0; i < parsedModules.length; i++) {
    const pm = parsedModules[i];
    const dst = modIdByName.get(pm.modName);
    const imps = pm.imports;
    for (let j = 0; j < imps.length; j++) {
      const src = modIdByName.get(imps[j]);
      if (src !== undefined && src !== dst) {
        edgeSrc[ei] = src;
        edgeDst[ei] = dst;
        outDeg[src]++;
        inDeg[dst]++;
        ei++;
      }
    }
  }
  const actualEdges = ei;

  // Build forward CSR for exact Kahn topological longest-path proof depth!
  const csrOff = new Uint32Array(N + 1);
  for (let i = 0; i < N; i++) csrOff[i + 1] = csrOff[i] + outDeg[i];
  const csrAdj = new Uint32Array(actualEdges);
  const csrCursor = new Uint32Array(csrOff.subarray(0, N));
  for (let k = 0; k < actualEdges; k++) {
    const s = edgeSrc[k];
    csrAdj[csrCursor[s]++] = edgeDst[k];
  }

  const remIn = new Uint32Array(inDeg);
  const depth = new Uint16Array(N);
  const queue = new Uint32Array(N);
  let qHead = 0;
  let qTail = 0;
  for (let i = 0; i < N; i++) {
    if (remIn[i] === 0) {
      queue[qTail++] = i;
      depth[i] = 0;
    }
  }

  let maxDepth = 0;
  while (qHead < qTail) {
    const u = queue[qHead++];
    const du = depth[u];
    if (du > maxDepth) maxDepth = du;
    const start = csrOff[u];
    const end = csrOff[u + 1];
    for (let p = start; p < end; p++) {
      const v = csrAdj[p];
      if (du + 1 > depth[v]) depth[v] = du + 1;
      remIn[v]--;
      if (remIn[v] === 0) queue[qTail++] = v;
    }
  }
  console.log(`Topological sort visited ${qTail.toLocaleString()}/${N.toLocaleString()} nodes, maxDepth=${maxDepth}`);

  // Compute deterministic topological order for fly-through and crisp 2D galaxy layout!
  // Re-index nodes in topological order (depth, library, name) so delta-coding compresses tightly!
  const order = new Uint32Array(N);
  for (let i = 0; i < N; i++) order[i] = i;
  order.sort((a, b) => {
    const da = depth[a] - depth[b];
    if (da !== 0) return da;
    const la = nodeLibs[a] - nodeLibs[b];
    if (la !== 0) return la;
    return a - b;
  });

  const oldToNew = new Uint32Array(N);
  for (let ni = 0; ni < N; ni++) oldToNew[order[ni]] = ni;

  // Remap arrays into topological order.
  const qx = new Uint16Array(N);
  const qy = new Uint16Array(N);
  const rKind = new Uint8Array(N);
  const rLib = new Uint8Array(N);
  const rDepth = new Uint16Array(N);
  const rDecl = new Uint16Array(N);
  const rInDeg = new Uint16Array(N);
  const rOutDeg = new Uint16Array(N);

  // Assign each library a clean vertical band in [0.05..0.95] proportional to log(count)+1
  // so major libraries (Development, Formalism, GroundTheory, ReciprocityTheory, CompanionTheory)
  // form legible, sweeping luminous filaments converging into Main at the right apex!
  const libOrder = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const libWeights = libOrder.map((li) => Math.max(0.45, Math.pow(libraryCounts[li] + 10, 0.36)));
  const totalWeight = libWeights.reduce((a, b) => a + b, 0);
  const libYCenter = new Float64Array(LIBRARIES.length);
  const libYHalf = new Float64Array(LIBRARIES.length);
  let yAcc = 0.04;
  for (let i = 0; i < libOrder.length; i++) {
    const li = libOrder[i];
    const span = (libWeights[i] / totalWeight) * 0.92;
    libYCenter[li] = yAcc + span * 0.5;
    libYHalf[li] = span * 0.44;
    yAcc += span;
  }
  // Place Main / Statements prominently centered at the right apex!
  libYCenter[10] = 0.5;
  libYHalf[10] = 0.06;

  // Group counts per (depth, lib) for even, zero-clump distribution within each filament.
  const bucketTotals = new Map();
  for (let ni = 0; ni < N; ni++) {
    const oi = order[ni];
    const key = depth[oi] * 16 + nodeLibs[oi];
    bucketTotals.set(key, (bucketTotals.get(key) || 0) + 1);
  }
  const bucketSeen = new Map();

  // Deterministic fast hash for subtle organic star-filament jitter without overlapping.
  function hash01(x) {
    let h = Math.imul(x ^ 0x9e3779b9, 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  for (let ni = 0; ni < N; ni++) {
    const oi = order[ni];
    const d = depth[oi];
    const li = nodeLibs[oi];
    const k = nodeKinds[oi];
    const key = d * 16 + li;
    const idxInBucket = bucketSeen.get(key) || 0;
    bucketSeen.set(key, idxInBucket + 1);
    const totalInBucket = bucketTotals.get(key) || 1;

    // Non-linear X progress so dense mid-depths spread wide and apex Main theorems shine on the right!
    const tDepth = maxDepth > 0 ? d / maxDepth : 0;
    const xBase = 0.03 + 0.92 * Math.pow(tDepth, 0.78);
    // Funnel convergence: filaments gently sweep toward center Y as proof approaches apex Main!
    const funnel = 1.0 - 0.58 * Math.pow(tDepth, 1.85);
    const frac = totalInBucket > 1 ? (idxInBucket / (totalInBucket - 1)) * 2 - 1 : 0;

    // Gentle deterministic ripple + subtle x jitter within layer column for crisp density.
    const jx = (hash01(ni * 2 + 1) - 0.5) * (0.65 / Math.max(12, maxDepth));
    const jy = (hash01(ni * 2 + 2) - 0.5) * 0.008;

    let xNorm = Math.max(0.015, Math.min(0.985, xBase + jx));
    let yNorm = 0.5 + (libYCenter[li] - 0.5 + frac * libYHalf[li]) * funnel + jy;

    // Pin the culminating Main.lean & Statements.lean cleanly at the luminous right apex.
    const name = nodeNames[oi];
    if (name === "Main") {
      xNorm = 0.975;
      yNorm = 0.5;
    } else if (name === "Statements") {
      xNorm = 0.935;
      yNorm = 0.44;
    } else if (name === "Supplements.Kernels.MainTheoremsAll") {
      xNorm = 0.94;
      yNorm = 0.56;
    }

    yNorm = Math.max(0.015, Math.min(0.985, yNorm));
    qx[ni] = Math.round(xNorm * 65535);
    qy[ni] = Math.round(yNorm * 65535);
    rKind[ni] = k;
    rLib[ni] = li;
    rDepth[ni] = d;
    rDecl[ni] = Math.min(65535, nodeDeclCounts[oi]);
    rInDeg[ni] = Math.min(65535, inDeg[oi]);
    rOutDeg[ni] = Math.min(65535, outDeg[oi]);
  }

  // Remap edges to new topological IDs and sort by (src, dst) for ultra-tight compression!
  const remappedPairs = new BigUint64Array(actualEdges);
  for (let k = 0; k < actualEdges; k++) {
    const ns = BigInt(oldToNew[edgeSrc[k]]);
    const nd = BigInt(oldToNew[edgeDst[k]]);
    remappedPairs[k] = (ns << 32n) | nd;
  }
  remappedPairs.sort();

  const sortedSrc = new Uint32Array(actualEdges);
  const sortedDst = new Uint32Array(actualEdges);
  for (let k = 0; k < actualEdges; k++) {
    const p = remappedPairs[k];
    sortedSrc[k] = Number(p >> 32n);
    sortedDst[k] = Number(p & 0xffff_ffffn);
  }

  // Prepare output dirs.
  const pubDir = join(APP_ROOT, "public");
  const dataDir = join(APP_ROOT, "src", "data");
  mkdirSync(pubDir, { recursive: true });
  mkdirSync(dataDir, { recursive: true });

  // 1. Write compact columnar nodes binary (`public/riemann-nodes.bin.gz`).
  // Format: [magic "VNOD" (4B), version=1 (u32), nodeCount (u32), maxDepth (u32)] (16B header)
  //         + delta-encoded u16 qx, qy + u8 kind + u8 lib + u16 depth + u16 decl + u16 inDeg + u16 outDeg
  // Total raw = 16 + 14 * N bytes; columnar layout compresses dramatically under gzip!
  const nodesBuf = Buffer.alloc(16 + N * 14);
  nodesBuf.write("VNOD", 0, 4, "ascii");
  nodesBuf.writeUInt32LE(1, 4);
  nodesBuf.writeUInt32LE(N, 8);
  nodesBuf.writeUInt32LE(maxDepth, 12);

  let off = 16;
  // Columnar storage (each field contiguous -> massive gzip compression win!)
  for (let i = 0; i < N; i++) { nodesBuf.writeUInt16LE(qx[i], off); off += 2; }
  for (let i = 0; i < N; i++) { nodesBuf.writeUInt16LE(qy[i], off); off += 2; }
  for (let i = 0; i < N; i++) { nodesBuf[off++] = rKind[i]; }
  for (let i = 0; i < N; i++) { nodesBuf[off++] = rLib[i]; }
  for (let i = 0; i < N; i++) { nodesBuf.writeUInt16LE(rDepth[i], off); off += 2; }
  for (let i = 0; i < N; i++) { nodesBuf.writeUInt16LE(rDecl[i], off); off += 2; }
  for (let i = 0; i < N; i++) { nodesBuf.writeUInt16LE(rInDeg[i], off); off += 2; }
  for (let i = 0; i < N; i++) { nodesBuf.writeUInt16LE(rOutDeg[i], off); off += 2; }

  const nodesGz = gzipSync(nodesBuf, { level: 9 });
  writeFileSync(join(pubDir, "riemann-nodes.bin.gz"), nodesGz);

  // 2. Write 100% UNSHORTENED import edges as varint delta-encoded chunks (each strictly < 900 KB gz for jj!).
  function encodeVarint(arr, val) {
    let v = val >>> 0;
    while (v >= 0x80) {
      arr.push((v & 0x7f) | 0x80);
      v >>>= 7;
    }
    arr.push(v);
  }

  // Split edges into chunks of <= 160,000 edges so every .bin.gz file stays well below jj's 1 MiB limit!
  const EDGES_PER_CHUNK = 160_000;
  const edgeChunkFiles = [];
  let totalEdgeGzBytes = 0;

  for (let start = 0, cIdx = 0; start < actualEdges; start += EDGES_PER_CHUNK, cIdx++) {
    const end = Math.min(actualEdges, start + EDGES_PER_CHUNK);
    const count = end - start;
    const bytes = [];
    let prevSrc = 0;
    let prevDst = 0;
    for (let k = start; k < end; k++) {
      const s = sortedSrc[k];
      const d = sortedDst[k];
      const ds = s - prevSrc;
      encodeVarint(bytes, ds);
      if (ds === 0) {
        encodeVarint(bytes, d - prevDst);
      } else {
        // Zigzag encode dst relative to src (local imports are close in topological ID!).
        const diff = d - s;
        const zz = diff >= 0 ? diff * 2 : -diff * 2 - 1;
        encodeVarint(bytes, zz >>> 0);
      }
      prevSrc = s;
      prevDst = d;
    }
    const header = Buffer.alloc(12);
    header.write("VEDG", 0, 4, "ascii");
    header.writeUInt32LE(1, 4);
    header.writeUInt32LE(count, 8);
    const fullChunk = Buffer.concat([header, Buffer.from(bytes)]);
    const gz = gzipSync(fullChunk, { level: 9 });
    const fname = `riemann-edges-${cIdx}.bin.gz`;
    writeFileSync(join(pubDir, fname), gz);
    edgeChunkFiles.push({ file: fname, edges: count, gzipBytes: gz.length });
    totalEdgeGzBytes += gz.length;
  }

  // 3. Write full 100%-unshortened symbol/module name table in < 850 KB gz chunks (ONLY module & symbol identifiers, ZERO code!).
  const NAMES_PER_CHUNK = 30_000;
  const nameChunkFiles = [];
  let totalNameGzBytes = 0;
  for (let start = 0, cIdx = 0; start < N; start += NAMES_PER_CHUNK, cIdx++) {
    const end = Math.min(N, start + NAMES_PER_CHUNK);
    const lines = new Array(end - start);
    for (let ni = start; ni < end; ni++) {
      const oi = order[ni];
      lines[ni - start] = `${nodeNames[oi]}\t${nodePrimarySym[oi]}\t${nodePrimaryLines[oi]}`;
    }
    const gz = gzipSync(Buffer.from(lines.join("\n"), "utf8"), { level: 9 });
    const fname = `riemann-names-${cIdx}.txt.gz`;
    writeFileSync(join(pubDir, fname), gz);
    nameChunkFiles.push({ file: fname, start, count: end - start, gzipBytes: gz.length });
    totalNameGzBytes += gz.length;
  }

  // 4. Build rich milestone index (~280 key hubs + apex RH theorems + every-depth fly-through stops) in src/data/riemannGraph.json!
  const milestoneIds = new Set();
  // Always include Main, Statements, Supplements.Kernels.MainTheoremsAll, Formalism.Statement*, ZetaNonvanishing*, and top hubs!
  for (let ni = 0; ni < N; ni++) {
    const oi = order[ni];
    const name = nodeNames[oi];
    if (
      rKind[ni] === KIND_MAIN_RH ||
      rKind[ni] === KIND_AXIOM ||
      name === "Mathlib" ||
      name === "Main" ||
      name === "Statements" ||
      name.startsWith("Supplements.") ||
      name.startsWith("BuildAid.")
    ) {
      milestoneIds.add(ni);
    }
  }
  // Add top 120 highest-degree hubs across all libraries.
  const byDeg = new Uint32Array(N);
  for (let i = 0; i < N; i++) byDeg[i] = i;
  byDeg.sort((a, b) => (rInDeg[b] + rOutDeg[b]) - (rInDeg[a] + rOutDeg[a]));
  for (let i = 0; i < Math.min(120, N); i++) milestoneIds.add(byDeg[i]);

  // Add evenly-spaced topological tour stops across the entire 0..N spectrum so Fly-Through visits every region!
  const tourCount = 160;
  for (let t = 0; t < tourCount; t++) {
    const ni = Math.min(N - 1, Math.floor((t / (tourCount - 1)) * (N - 1)));
    milestoneIds.add(ni);
  }

  const milestones = Array.from(milestoneIds)
    .sort((a, b) => a - b)
    .map((ni) => {
      const oi = order[ni];
      return {
        id: ni,
        module: nodeNames[oi],
        symbol: nodePrimarySym[oi],
        kind: rKind[ni],
        lib: rLib[ni],
        depth: rDepth[ni],
        line: nodePrimaryLines[oi],
        x: Number((qx[ni] / 65535).toFixed(5)),
        y: Number((qy[ni] / 65535).toFixed(5)),
        declCount: rDecl[ni],
        inDeg: rInDeg[ni],
        outDeg: rOutDeg[ni],
        callCount: nodeCallCounts[oi],
        decls: nodeSampleDecls[oi].map(([dk, sym, ln]) => ({ kind: dk, name: sym, line: ln })),
      };
    });

  const libraryBreakdown = LIBRARIES.map((name, idx) => ({
    id: idx,
    name,
    nodes: libraryCounts[idx],
    yCenter: Number(libYCenter[idx].toFixed(4)),
  }));

  const meta = {
    schemaVersion: 1,
    sourceRepo: "riemann-hypothesis-lean (structural metadata only)",
    totals: {
      modules: parsedModules.length,
      externalImports: externalCount,
      totalNodes: N,
      declarations: totalDeclarations,
      theorems: totalTheorems,
      lemmas: totalLemmas,
      defs: totalDefs,
      structures: totalStructs,
      axioms: totalAxioms,
      importEdges: actualEdges,
      callEdges: totalCallEdges,
      totalEdges: actualEdges + totalCallEdges,
      maxDepth,
    },
    libraries: libraryBreakdown,
    assets: {
      nodesFile: "riemann-nodes.bin.gz",
      nodesGzipBytes: nodesGz.length,
      edgeChunks: edgeChunkFiles,
      nameChunks: nameChunkFiles,
    },
    milestones,
  };

  writeFileSync(join(dataDir, "riemannGraph.json"), JSON.stringify(meta, null, 2) + "\n");

  const elapsed = ((performance.now() - t0) / 1000).toFixed(2);
  console.log("\n=== RIEMANN HYPOTHESIS LEAN 4 EXTRACTION RECEIPT ===");
  console.log(JSON.stringify({
    elapsedSeconds: Number(elapsed),
    totals: meta.totals,
    nodesGzipBytes: nodesGz.length,
    edgeChunks: edgeChunkFiles,
    totalEdgeGzBytes,
    nameChunks: nameChunkFiles,
    totalNameGzBytes,
    milestoneCount: milestones.length,
    maxSingleFileBytes: Math.max(
      nodesGz.length,
      ...edgeChunkFiles.map((c) => c.gzipBytes),
      ...nameChunkFiles.map((c) => c.gzipBytes),
    ),
  }, null, 2));
}
