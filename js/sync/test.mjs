import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BroadcastChannelTransport,
  DeterministicChaosHub,
  PRESENCE_FRAME_LEN,
  VGP_KIND_CHECKPOINT_V2,
  VGP_KIND_DELTA_V2,
  WebSocketTransport,
  buildCellFilter,
  cellOf,
  decodeCellKey,
  decodePresenceFrame,
  decodeVgp2Frame,
  encodeCellKey,
  encodePresenceFrame,
  encodePresenceInto,
  encodeVgp2Frame,
  planViewport,
  runChaosSimulation,
  settleViewport,
} from "./src/index.ts";

// 1. Exact 32-byte binary `vein.presence` layout & fail-closed rejection
{
  const frame = {
    replicaId: 42,
    seq: 7,
    x: 128.5,
    y: -64.25,
    vx: 12.0,
    vy: -4.5,
    selectedNode: 77,
    cellLevel: 12,
    cellX: -5,
    cellY: 9,
    active: true,
  };
  const raw = encodePresenceFrame(frame);
  assert.equal(raw.byteLength, PRESENCE_FRAME_LEN);
  assert.equal(raw[0], 0x56); // 'V'
  assert.equal(raw[1], 0x50); // 'P'
  assert.equal(raw[2], 1);    // version 1
  assert.equal(raw[3], (12 << 2) | 1 | 2); // level=12, active=1, hasSel=1
  const dec = decodePresenceFrame(raw);
  assert.deepEqual(dec, frame);

  // Scratch-buffer zero-alloc encode_into
  const scratch = new Uint8Array(64);
  assert.equal(encodePresenceInto(frame, scratch, 16), 32);
  assert.deepEqual(decodePresenceFrame(scratch.subarray(16, 48)), frame);

  // Fail-closed corruption checks
  assert.throws(() => decodePresenceFrame(raw.subarray(0, 31)), /vein: presence frame truncated/);
  const badMagic = raw.slice();
  badMagic[0] = 0x58;
  assert.throws(() => decodePresenceFrame(badMagic), /vein: presence frame bad magic/);
  const badFlags = raw.slice();
  badFlags[3] &= 0xfd;
  assert.throws(() => decodePresenceFrame(badFlags), /vein: inconsistent presence selection/);

  // Fail-closed cell key decoding
  assert.deepEqual(decodeCellKey("l12:-5:9"), { level: 12, x: -5, y: 9 });
  for (const badKey of ["l::", "l0: :1", "l-1:0:0", "l0:1.5:0", "l64:0:0", "l0:1", "x0:0:0"]) {
    assert.throws(() => decodeCellKey(badKey), /vein:/, `must reject invalid cell key "${badKey}"`);
  }
}

// 2. Exact VGP2 checkpoint & delta framing + fail-closed checks
{
  const meta = {
    docId: 0x0123_4567_89ab_cdefn,
    shardId: 3,
    epoch: 7,
    atSeq: 1000n,
    cell: { level: 12, x: 3, y: -4 },
  };
  const body = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
  const cpRaw = encodeVgp2Frame(VGP_KIND_CHECKPOINT_V2, meta, body);
  const decCp = decodeVgp2Frame(cpRaw);
  assert.equal(decCp.kind, VGP_KIND_CHECKPOINT_V2);
  assert.deepEqual(decCp.meta, meta);
  assert.deepEqual(decCp.body, body);

  const deltaRaw = encodeVgp2Frame(VGP_KIND_DELTA_V2, meta, body);
  assert.equal(decodeVgp2Frame(deltaRaw).kind, VGP_KIND_DELTA_V2);

  // Corrupt payload -> checksum mismatch; truncate -> truncated; bad magic -> bad magic
  const flipped = cpRaw.slice();
  flipped[20] ^= 0x80;
  assert.throws(() => decodeVgp2Frame(flipped), /vein: VGP2 checksum mismatch/);
  assert.throws(() => decodeVgp2Frame(cpRaw.subarray(0, cpRaw.byteLength - 1)), /vein: VGP2 payload length mismatch/);
  const badM = cpRaw.slice();
  badM[3] = 0x31;
  assert.throws(() => decodeVgp2Frame(badM), /vein: VGP2 bad magic/);
}

// 3. Viewport planner & pan hysteresis suppress redundant re-subscriptions
{
  const levels = [12, 8, 4];
  const cov0 = settleViewport(null, { minX: 100, minY: 100, maxX: 200, maxY: 200 }, 12, levels, 64, 1);
  assert.equal(cov0.level, 12);
  assert.equal(cov0.cells.length, 9);

  // Small pan inside ring-1 -> MUST return exact same committed coverage (zero churn!)
  const cov1 = settleViewport(cov0, { minX: 260, minY: 100, maxX: 480, maxY: 200 }, 12, levels, 64, 1);
  assert.equal(cov1, cov0);
  assert.equal(cov1.keyHash, cov0.keyHash);

  // Large pan outside ring -> re-plans around new cells
  const cov2 = settleViewport(cov0, { minX: 520, minY: 100, maxX: 620, maxY: 200 }, 12, levels, 64, 1);
  assert.notEqual(cov2.keyHash, cov0.keyHash);

  // Wide viewport automatically drops from level 12 -> level 8
  const wide = planViewport({ minX: 0, minY: 0, maxX: 20_000, maxY: 20_000 }, 12, levels, 64, 1);
  assert.equal(wide.level, 8);
  assert.ok(wide.cells.length <= 64);
}

// 4. BroadcastChannelTransport multi-peer spatial filter & binary presence delivery
{
  const ch = `vein-sync-test-${Date.now()}`;
  const t1 = new BroadcastChannelTransport({ channelName: ch, clientId: "tab-1" });
  const t2 = new BroadcastChannelTransport({ channelName: ch, clientId: "tab-2" });
  await t1.connect();
  await t2.connect();

  const cov = planViewport({ minX: 0, minY: 0, maxX: 100, maxY: 100 }, 12, [12, 8], 64, 0);
  t2.subscribe(buildCellFilter("doc:1", cov));

  const receivedEnvs = [];
  const receivedPres = [];
  t2.onEnvelope((e) => receivedEnvs.push(e));
  t2.onPresence((p) => receivedPres.push(p));

  const inCell = encodeCellKey(cellOf(50, 50, 12));
  const farCell = encodeCellKey(cellOf(9000, 9000, 12));
  t1.publish({ kind: "vein.cell", payload: { cell12: inCell, nodeId: 1 }, id: "e1" });
  t1.publish({ kind: "vein.cell", payload: { cell12: farCell, nodeId: 2 }, id: "e2" });
  t1.sendPresence({
    replicaId: 1,
    seq: 1,
    x: 50,
    y: 50,
    vx: 1,
    vy: 2,
    selectedNode: 1,
    cellLevel: 12,
    cellX: 0,
    cellY: 0,
    active: true,
  });

  // Malformed 32-byte presence frame from an untrusted peer must fail closed without throwing
  const rogue = new BroadcastChannel(ch);
  const corruptPres = new Uint8Array(PRESENCE_FRAME_LEN);
  corruptPres[0] = 0x56;
  corruptPres[1] = 0x50;
  corruptPres[2] = 99; // unsupported version
  rogue.postMessage({ t: "pres", sender: "rogue-peer", bytes: corruptPres });
  rogue.close();

  await new Promise((r) => setTimeout(r, 40));
  t1.disconnect();
  t2.disconnect();

  assert.equal(receivedEnvs.length, 1);
  assert.equal(receivedEnvs[0].id, "e1");
  assert.equal(receivedPres.length, 1);
  assert.equal(receivedPres[0].replicaId, 1);
}

// 5. WebSocketTransport outbox queuing, reconnect flush, and binary presence fast-path
{
  const sentFrames = [];
  let activeSock = null;
  let createCount = 0;
  const ws = new WebSocketTransport({
    url: "wss://sync.invalid/vein",
    heartbeatMs: 0,
    baseBackoffMs: 10,
    createSocket: () => {
      createCount += 1;
      const sock = {
        readyState: 0,
        binaryType: "arraybuffer",
        onopen: null,
        onclose: null,
        onerror: null,
        onmessage: null,
        send: (d) => sentFrames.push(d),
        close: () => {
          sock.readyState = 3;
          sock.onclose?.({ code: 1000 });
        },
      };
      activeSock = sock;
      queueMicrotask(() => {
        sock.readyState = 1;
        sock.onopen?.();
      });
      return sock;
    },
  });

  // Publish while offline -> queued in outbox
  ws.publish({ kind: "vein.cell", payload: { nodeId: 9 }, id: "queued-1" });
  assert.equal(ws.outboxLength(), 1);

  const rxPres = [];
  ws.onPresence((p) => rxPres.push(p));
  // Concurrent connect() while CONNECTING must not leak a second socket
  await Promise.all([ws.connect(), ws.connect()]);
  assert.equal(createCount, 1, "concurrent connect() must reuse in-flight CONNECTING socket");
  assert.equal(ws.outboxLength(), 0);
  assert.ok(sentFrames.some((f) => typeof f === "string" && f.includes("queued-1")));

  // Binary presence fast-path roundtrip through WebSocketTransport
  const pBytes = encodePresenceFrame({
    replicaId: 7,
    seq: 3,
    x: 10,
    y: 20,
    vx: 0,
    vy: 0,
    selectedNode: 0,
    cellLevel: 12,
    cellX: 0,
    cellY: 0,
    active: false,
  });
  activeSock.onmessage?.({ data: pBytes.buffer });
  assert.equal(rxPres.length, 1);
  assert.equal(rxPres[0].replicaId, 7);

  // Malformed binary presence frames (ArrayBuffer and Uint8Array) must fail closed silently
  const badVer = pBytes.slice();
  badVer[2] = 99;
  activeSock.onmessage?.({ data: badVer.buffer });
  activeSock.onmessage?.({ data: badVer });
  assert.equal(rxPres.length, 1, "malformed binary presence frames must be dropped");
  ws.disconnect();
}

// 6. DeterministicChaosHub endpoint partition/heal + 1,000-Replica Chaos Convergence!
{
  const hub = new DeterministicChaosHub({ seed: 1337, dropRate: 0.25, duplicateRate: 0.35, reorderWindow: 6 });
  const a = hub.createEndpoint(1);
  const b = hub.createEndpoint(2);
  await a.connect();
  await b.connect();
  hub.setPartition(2, 1); // Partition b away from a
  const rxB = [];
  b.onEnvelope((e) => rxB.push(e));
  a.publish({ kind: "vein.cell", payload: { n: 1 }, id: "p1" });
  hub.drainAll();
  assert.equal(rxB.length, 0, "partitioned peer must not receive op before heal");
  hub.healAllPartitions();
  hub.drainAll();
  assert.ok(rxB.length >= 1 && rxB[0].id === "p1", "healed peer must receive retransmitted op");

  // Full 1,000-replica deterministic chaos run under 15% drops, reordering & 25% duplicates!
  const sim = runChaosSimulation({ replicaCount: 1000, seed: 2026, dropRate: 0.15, duplicateRate: 0.25 });
  assert.equal(sim.replicaCount, 1000);
  assert.equal(sim.totalOps, 1000);
  assert.ok(sim.droppedAndRetransmitted > 0);
  assert.ok(sim.duplicatesSuppressed > 0);
  assert.equal(sim.cyclesDetected, 0, "Kleppmann MoveTree must remain 100% cycle-free");
  assert.equal(sim.allDigestsEqual, true, "all 1,000 replicas must converge to identical digest");

  // 7. Compiled ESM dist/index.js smoke check.
  const distSync = await import("./dist/index.js");
  const distPresence = distSync.encodePresenceFrame({
    replicaId: 9,
    seq: 11,
    x: 3.5,
    y: -2.25,
    vx: 0,
    vy: 0,
    selectedNode: 4,
    cellKey: 12,
    flags: 1,
  });
  assert.equal(distPresence.byteLength, 32);
  assert.equal(distSync.decodePresenceFrame(distPresence).replicaId, 9);

  console.log(
    JSON.stringify(
      {
        status: "PASS",
        presenceBytes: PRESENCE_FRAME_LEN,
        chaosReplicas: sim.replicaCount,
        chaosOps: sim.totalOps,
        droppedAndRetransmitted: sim.droppedAndRetransmitted,
        duplicatesSuppressed: sim.duplicatesSuppressed,
        cyclesDetected: sim.cyclesDetected,
        allDigestsEqual: sim.allDigestsEqual,
      },
      null,
      2,
    ),
  );
}
