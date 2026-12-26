# `@vein/sync`

White-labeled, zero-dependency viewport-scoped realtime multiplayer SDK for Vein.

## What's Inside

- **Pluggable `VeinTransport` interface** speaking Vein's ordered-branch `{ kind, payload, id? }` envelope and spatial `CellFilter` (`where.in` quadkey cell subscriptions).
- **Viewport planner & pan hysteresis** (`planViewport`, `settleViewport`, `buildCellFilter`) matching `packages/sync/viewport.blood`.
- **Exact 32-byte binary `vein.presence` codec** (`encodePresenceInto`, `decodePresenceFrame`) matching `packages/sync/presence.blood` byte-for-byte with zero JSON overhead.
- **Fail-closed `VGP2` checkpoint & delta framing** (`encodeVgp2Frame`, `decodeVgp2Frame`) matching `packages/sync/vgp.blood`.
- **Three ready-to-use transports:**
  - `BroadcastChannelTransport` — instant multi-tab browser multiplayer with zero server setup.
  - `WebSocketTransport` — reconnecting client with exponential backoff, heartbeat, bounded FIFO outbox, filter re-subscription, and binary presence fast-path.
  - `DeterministicChaosHub` & `runChaosSimulation` — seeded in-memory chaos network supporting 1,000+ concurrent virtual replicas with configurable drop, reorder, duplicate, and partition/heal injection.

## Quick Start

```ts
import {
  WebSocketTransport,
  buildCellFilter,
  planViewport,
  type VeinPresenceFrame,
} from "@vein/sync";

const transport = new WebSocketTransport({ url: "wss://sync.example.com/vein" });
await transport.connect();

const cov = planViewport({ minX: 0, minY: 0, maxX: 1200, maxY: 800 }, 12, [12, 8, 4], 64, 1);
transport.subscribe(buildCellFilter("doc:main", cov));

transport.onEnvelope((env) => {
  console.log("remote op", env.kind, env.payload);
});
```
