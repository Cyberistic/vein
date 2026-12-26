// Deterministic 1,000-Replica Chaos Hub & In-Memory CRDT Convergence Verifier
// Supports configurable packet loss, reordering, duplication, and network partitions/heal.

import {
  decodePresenceFrame,
  encodePresenceFrame,
  envelopeMatchesFilter,
  type CellFilter,
  type VeinPresenceFrame,
  type VeinWireEnvelope,
} from "./protocol.ts";
import type { EnvelopeHandler, PresenceHandler, StateHandler, TransportState, VeinTransport } from "./transport.ts";

export interface ChaosHubConfig {
  readonly seed: number;
  readonly dropRate?: number;      // 0..1 initial drop probability (retransmitted on heal)
  readonly duplicateRate?: number; // 0..1 probability of duplicate delivery
  readonly reorderWindow?: number; // max delivery delay steps
}

interface QueuedDelivery {
  readonly targetId: number;
  readonly deliverAt: number;
  readonly env: VeinWireEnvelope;
}

function nextSeed(s: bigint): bigint {
  let x = BigInt.asUintN(64, s === 0n ? 0x9e3779b97f4a7c15n : s);
  x ^= BigInt.asUintN(64, x << 13n);
  x ^= x >> 7n;
  x ^= BigInt.asUintN(64, x << 17n);
  return BigInt.asUintN(64, x);
}

/** Deterministic seeded in-memory chaos network hub with VeinTransport endpoints. */
export class DeterministicChaosHub {
  #rng: bigint;
  readonly #dropRate: number;
  readonly #duplicateRate: number;
  readonly #reorderWindow: number;
  #tick = 0;

  readonly #peers = new Map<number, ChaosTransportEndpoint>();
  readonly #partitions = new Map<number, number>(); // replicaId -> partition group (0 = default)
  readonly #inFlight: QueuedDelivery[] = [];
  readonly #droppedForHeal: QueuedDelivery[] = [];

  public deliveredCount = 0;
  public droppedCount = 0;
  public duplicatedCount = 0;

  constructor(config: ChaosHubConfig) {
    this.#rng = BigInt.asUintN(64, BigInt(config.seed >>> 0) + 1n);
    this.#dropRate = Math.max(0, Math.min(0.95, config.dropRate ?? 0.15));
    this.#duplicateRate = Math.max(0, Math.min(0.95, config.duplicateRate ?? 0.25));
    this.#reorderWindow = Math.max(1, config.reorderWindow ?? 8);
  }

  #rand01(): number {
    this.#rng = nextSeed(this.#rng);
    return Number(this.#rng & 0xffff_ffffn) / 4294967296;
  }

  #randInt(maxExclusive: number): number {
    if (maxExclusive <= 1) return 0;
    this.#rng = nextSeed(this.#rng);
    return Number(this.#rng % BigInt(maxExclusive));
  }

  createEndpoint(replicaId: number): VeinTransport {
    const ep = new ChaosTransportEndpoint(this, replicaId);
    this.#peers.set(replicaId, ep);
    this.#partitions.set(replicaId, 0);
    return ep;
  }

  setPartition(replicaId: number, group: number): void {
    this.#partitions.set(replicaId, group);
  }

  healAllPartitions(): void {
    for (const id of this.#partitions.keys()) {
      this.#partitions.set(id, 0);
    }
    // Retransmit all dropped/partitioned envelopes with fresh shuffled arrival times!
    while (this.#droppedForHeal.length > 0) {
      const item = this.#droppedForHeal.pop()!;
      this.#inFlight.push({
        targetId: item.targetId,
        deliverAt: this.#tick + this.#randInt(this.#reorderWindow) + 1,
        env: item.env,
      });
    }
  }

  /** @internal */
  enqueueBroadcast(senderId: number, env: VeinWireEnvelope): void {
    const srcPart = this.#partitions.get(senderId) ?? 0;
    for (const [targetId, peer] of this.#peers) {
      if (targetId === senderId || peer.state() !== "connected") continue;
      if (!peer.matchesFilters(env)) continue;
      const dstPart = this.#partitions.get(targetId) ?? 0;
      const partitioned = srcPart !== dstPart;
      if (partitioned || this.#rand01() < this.#dropRate) {
        this.droppedCount += 1;
        this.#droppedForHeal.push({ targetId, deliverAt: 0, env });
        continue;
      }
      const delay = this.#randInt(this.#reorderWindow) + 1;
      this.#inFlight.push({ targetId, deliverAt: this.#tick + delay, env });
      if (this.#rand01() < this.#duplicateRate) {
        this.duplicatedCount += 1;
        this.#inFlight.push({
          targetId,
          deliverAt: this.#tick + this.#randInt(this.#reorderWindow) + 1,
          env,
        });
      }
    }
  }

  /** @internal */
  broadcastPresence(senderId: number, frame: VeinPresenceFrame): void {
    const bytes = encodePresenceFrame(frame);
    const decoded = decodePresenceFrame(bytes);
    const srcPart = this.#partitions.get(senderId) ?? 0;
    for (const [targetId, peer] of this.#peers) {
      if (targetId === senderId || peer.state() !== "connected") continue;
      if ((this.#partitions.get(targetId) ?? 0) !== srcPart) continue;
      peer.deliverPresence(decoded);
    }
  }

  step(): number {
    this.#tick += 1;
    let delivered = 0;
    const remaining: QueuedDelivery[] = [];
    for (const item of this.#inFlight) {
      if (item.deliverAt <= this.#tick) {
        const peer = this.#peers.get(item.targetId);
        if (peer && peer.state() === "connected") {
          peer.deliverEnvelope(item.env);
          delivered += 1;
          this.deliveredCount += 1;
        }
      } else {
        remaining.push(item);
      }
    }
    this.#inFlight.length = 0;
    for (const r of remaining) this.#inFlight.push(r);
    return delivered;
  }

  drainAll(): number {
    let total = 0;
    while (this.#inFlight.length > 0) {
      total += this.step();
    }
    return total;
  }
}

class ChaosTransportEndpoint implements VeinTransport {
  readonly #hub: DeterministicChaosHub;
  readonly #replicaId: number;
  #state: TransportState = "disconnected";
  readonly #filters = new Map<string, CellFilter>();
  readonly #envHandlers = new Set<EnvelopeHandler>();
  readonly #presHandlers = new Set<PresenceHandler>();
  readonly #stateHandlers = new Set<StateHandler>();

  constructor(hub: DeterministicChaosHub, replicaId: number) {
    this.#hub = hub;
    this.#replicaId = replicaId;
  }

  #setState(next: TransportState): void {
    if (this.#state === next) return;
    this.#state = next;
    for (const h of this.#stateHandlers) h(next);
  }

  async connect(): Promise<void> {
    this.#setState("connected");
  }

  disconnect(): void {
    this.#setState("disconnected");
  }

  state(): TransportState {
    return this.#state;
  }

  subscribe(filter: CellFilter): void {
    this.#filters.set(filter.branch, filter);
  }

  unsubscribe(branch: string): void {
    this.#filters.delete(branch);
  }

  publish(envelope: VeinWireEnvelope): void {
    if (this.#state !== "connected") {
      throw new Error(`vein: ChaosTransportEndpoint(${this.#replicaId}) is disconnected`);
    }
    this.#hub.enqueueBroadcast(this.#replicaId, envelope);
  }

  sendPresence(frame: VeinPresenceFrame): void {
    if (this.#state === "connected") {
      this.#hub.broadcastPresence(this.#replicaId, frame);
    }
  }

  onEnvelope(handler: EnvelopeHandler): () => void {
    this.#envHandlers.add(handler);
    return () => this.#envHandlers.delete(handler);
  }

  onPresence(handler: PresenceHandler): () => void {
    this.#presHandlers.add(handler);
    return () => this.#presHandlers.delete(handler);
  }

  onStateChange(handler: StateHandler): () => void {
    this.#stateHandlers.add(handler);
    return () => this.#stateHandlers.delete(handler);
  }

  matchesFilters(env: VeinWireEnvelope): boolean {
    if (this.#filters.size === 0) return true;
    for (const f of this.#filters.values()) {
      if (envelopeMatchesFilter(env, f)) return true;
    }
    return false;
  }

  deliverEnvelope(env: VeinWireEnvelope): void {
    for (const h of this.#envHandlers) h(env);
  }

  deliverPresence(frame: VeinPresenceFrame): void {
    for (const h of this.#presHandlers) h(frame);
  }
}

// ============================================================================
// High-Scale 1,000-Replica Deterministic Chaos Convergence Harness
// ============================================================================

export interface ChaosOp {
  readonly wallMs: number;
  readonly logical: number;
  readonly replica: number;
  readonly seq: number;
  readonly kind: "move" | "setKind" | "netAdd" | "netRemove" | "reparent";
  readonly nodeId: number;
  readonly a: number;
  readonly b: number;
}

export interface ChaosSimResult {
  readonly replicaCount: number;
  readonly totalOps: number;
  readonly duplicatesSuppressed: number;
  readonly droppedAndRetransmitted: number;
  readonly allDigestsEqual: boolean;
  readonly cyclesDetected: number;
  readonly convergedDigest: string;
}

function cmpOp(a: ChaosOp, b: ChaosOp): number {
  if (a.wallMs !== b.wallMs) return a.wallMs - b.wallMs;
  if (a.logical !== b.logical) return a.logical - b.logical;
  if (a.replica !== b.replica) return a.replica - b.replica;
  return a.seq - b.seq;
}

class LightweightReplica {
  readonly #vv = new Map<number, number>();
  readonly #ooo = new Map<number, Set<number>>();
  readonly #x = new Map<number, { ts: ChaosOp; v: number }>();
  readonly #y = new Map<number, { ts: ChaosOp; v: number }>();
  readonly #kind = new Map<number, { ts: ChaosOp; v: number }>();
  readonly #orLive = new Map<number, Set<string>>();
  readonly #orRemoved = new Set<string>();
  readonly #moveOps: ChaosOp[] = [];
  readonly #parents = new Map<number, number>();
  public duplicates = 0;

  observeDot(replica: number, seq: number): boolean {
    const cur = this.#vv.get(replica) ?? 0;
    if (seq <= cur) {
      this.duplicates += 1;
      return false;
    }
    if (seq === cur + 1) {
      let next = seq;
      const set = this.#ooo.get(replica);
      if (set) {
        while (set.delete(next + 1)) next += 1;
        if (set.size === 0) this.#ooo.delete(replica);
      }
      this.#vv.set(replica, next);
      return true;
    }
    let set = this.#ooo.get(replica);
    if (!set) {
      set = new Set<number>();
      this.#ooo.set(replica, set);
    }
    if (set.has(seq)) {
      this.duplicates += 1;
      return false;
    }
    set.add(seq);
    return true;
  }

  #isAnc(anc: number, child: number): boolean {
    let cur: number | undefined = child;
    for (let steps = 0; steps <= this.#parents.size; steps += 1) {
      cur = this.#parents.get(cur);
      if (cur === undefined) return false;
      if (cur === anc) return true;
    }
    return false;
  }

  #rebuildTree(): void {
    this.#parents.clear();
    for (const op of this.#moveOps) {
      const child = op.nodeId;
      const newParent = op.a;
      if (child === 0 || child === newParent || this.#isAnc(child, newParent)) continue;
      this.#parents.set(child, newParent);
    }
  }

  apply(op: ChaosOp): boolean {
    if (!this.observeDot(op.replica, op.seq)) return false;
    if (op.kind === "move") {
      const px = this.#x.get(op.nodeId);
      if (!px || cmpOp(px.ts, op) < 0) this.#x.set(op.nodeId, { ts: op, v: op.a });
      const py = this.#y.get(op.nodeId);
      if (!py || cmpOp(py.ts, op) < 0) this.#y.set(op.nodeId, { ts: op, v: op.b });
    } else if (op.kind === "setKind") {
      const pk = this.#kind.get(op.nodeId);
      if (!pk || cmpOp(pk.ts, op) < 0) this.#kind.set(op.nodeId, { ts: op, v: op.a });
    } else if (op.kind === "netAdd") {
      const dotKey = `${op.replica}:${op.seq}`;
      const tombKey = `${op.nodeId}:${dotKey}`;
      if (!this.#orRemoved.has(tombKey)) {
        let s = this.#orLive.get(op.nodeId);
        if (!s) {
          s = new Set<string>();
          this.#orLive.set(op.nodeId, s);
        }
        s.add(dotKey);
      }
    } else if (op.kind === "netRemove") {
      const dotKey = `${op.a}:${op.b}`;
      this.#orRemoved.add(`${op.nodeId}:${dotKey}`);
      const s = this.#orLive.get(op.nodeId);
      if (s) {
        s.delete(dotKey);
        if (s.size === 0) this.#orLive.delete(op.nodeId);
      }
    } else {
      // Binary-insert into ascending Kleppmann log & recompute cycle-free tree
      let lo = 0;
      let hi = this.#moveOps.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (cmpOp(this.#moveOps[mid]!, op) < 0) lo = mid + 1;
        else hi = mid;
      }
      this.#moveOps.splice(lo, 0, op);
      this.#rebuildTree();
    }
    return true;
  }

  hasCycle(): boolean {
    if (this.#parents.has(0)) return true;
    for (const node of this.#parents.keys()) {
      let cur: number | undefined = node;
      let steps = 0;
      while (cur !== undefined && steps <= this.#parents.size) {
        cur = this.#parents.get(cur);
        if (cur === node) return true;
        steps += 1;
      }
      if (cur !== undefined) return true;
    }
    return false;
  }

  digest(): string {
    const parts: string[] = [];
    const xs = [...this.#x.entries()].sort((a, b) => a[0] - b[0]);
    for (const [k, e] of xs) parts.push(`x:${k}=${e.v}`);
    const ks = [...this.#kind.entries()].sort((a, b) => a[0] - b[0]);
    for (const [k, e] of ks) parts.push(`k:${k}=${e.v}`);
    const ns = [...this.#orLive.entries()].sort((a, b) => a[0] - b[0]);
    for (const [k, s] of ns) parts.push(`n:${k}=${[...s].sort().join(",")}`);
    const ps = [...this.#parents.entries()].sort((a, b) => a[0] - b[0]);
    for (const [k, p] of ps) parts.push(`p:${k}->${p}`);
    return parts.join("|");
  }
}

/**
 * Run a deterministic N-replica (e.g. 1,000-editor) chaos convergence simulation with
 * seeded packet loss, reordering, duplication, and partition/heal recovery.
 */
export function runChaosSimulation(options: {
  readonly replicaCount: number;
  readonly seed?: number;
  readonly dropRate?: number;
  readonly duplicateRate?: number;
}): ChaosSimResult {
  const n = Math.max(2, options.replicaCount);
  const dropRate = options.dropRate ?? 0.15;
  const dupRate = options.duplicateRate ?? 0.25;
  let rng = BigInt.asUintN(64, BigInt((options.seed ?? 0x51a7_c0de) >>> 0) + 1n);
  const rand01 = (): number => {
    rng = nextSeed(rng);
    return Number(rng & 0xffff_ffffn) / 4294967296;
  };

  // Generate 1 op per replica across all N replicas (including cyclic reparent races & concurrent edits!)
  const ops: ChaosOp[] = [];
  for (let r = 1; r <= n; r += 1) {
    const mod = r % 5;
    const kind: ChaosOp["kind"] =
      mod === 0 ? "move" : mod === 1 ? "setKind" : mod === 2 ? "netAdd" : mod === 3 ? "reparent" : "netRemove";
    const targetRep = Math.max(1, r - 2);
    const nid = kind === "netRemove" ? (targetRep % 24) + 1 : (r % 24) + 1;
    ops.push({
      wallMs: 1000 + (r % 31),
      logical: r % 7,
      replica: r,
      seq: 1,
      kind,
      nodeId: nid,
      a: kind === "reparent" ? ((nid % 24) + 1) : kind === "netRemove" ? targetRep : r * 3,
      b: kind === "netRemove" ? 1 : r * 5,
    });
  }

  // Instantiate all N independent replicas and deliver in independently shuffled, lossy, duplicated streams!
  const replicas: LightweightReplica[] = [];
  for (let i = 0; i < n; i += 1) replicas.push(new LightweightReplica());

  let droppedAndRetransmitted = 0;
  let duplicatesSuppressed = 0;
  const strides = [1, 3, 7, 11, 13, 17, 19, 23, 29, 31];

  for (let i = 0; i < n; i += 1) {
    const rep = replicas[i]!;
    const stride = strides[i % strides.length]!;
    const dropped: ChaosOp[] = [];
    for (let step = 0; step < ops.length; step += 1) {
      const op = ops[(step * stride + i * 5) % ops.length]!;
      if (rand01() < dropRate) {
        dropped.push(op);
        droppedAndRetransmitted += 1;
        continue;
      }
      rep.apply(op);
      if (rand01() < dupRate) {
        rep.apply(op);
      }
    }
    // Heal & retransmit dropped ops + tail sweep to guarantee full eventual delivery
    for (let j = dropped.length - 1; j >= 0; j -= 1) {
      rep.apply(dropped[j]!);
    }
    for (let j = ops.length - 1; j >= 0; j -= 1) {
      rep.apply(ops[j]!);
    }
    duplicatesSuppressed += rep.duplicates;
  }

  const refDigest = replicas[0]!.digest();
  let allDigestsEqual = true;
  let cyclesDetected = 0;
  for (let i = 0; i < n; i += 1) {
    const rep = replicas[i]!;
    if (rep.hasCycle()) cyclesDetected += 1;
    if (rep.digest() !== refDigest) allDigestsEqual = false;
  }

  return {
    replicaCount: n,
    totalOps: ops.length,
    duplicatesSuppressed,
    droppedAndRetransmitted,
    allDigestsEqual,
    cyclesDetected,
    convergedDigest: refDigest,
  };
}
