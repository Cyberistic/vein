// Pluggable white-labeled VeinTransport interface + BroadcastChannel & WebSocket transports.

import {
  decodePresenceFrame,
  encodePresenceFrame,
  envelopeMatchesFilter,
  PRESENCE_FRAME_LEN,
  type CellFilter,
  type VeinPresenceFrame,
  type VeinWireEnvelope,
} from "./protocol.ts";

export type TransportState = "disconnected" | "connecting" | "connected" | "reconnecting";

export type EnvelopeHandler = (envelope: VeinWireEnvelope) => void;
export type PresenceHandler = (frame: VeinPresenceFrame) => void;
export type StateHandler = (state: TransportState) => void;

export interface VeinTransport {
  connect(): Promise<void>;
  disconnect(): void;
  state(): TransportState;
  subscribe(filter: CellFilter): void;
  unsubscribe(branch: string): void;
  publish(envelope: VeinWireEnvelope): void;
  sendPresence(frame: VeinPresenceFrame): void;
  onEnvelope(handler: EnvelopeHandler): () => void;
  onPresence(handler: PresenceHandler): () => void;
  onStateChange(handler: StateHandler): () => void;
}

// ============================================================================
// 1. BroadcastChannelTransport (Zero-Dep Multi-Tab Browser Multiplayer)
// ============================================================================

interface BcEnvelopePacket {
  readonly t: "env";
  readonly sender: string;
  readonly env: VeinWireEnvelope;
}

interface BcPresencePacket {
  readonly t: "pres";
  readonly sender: string;
  readonly bytes: Uint8Array;
}

type BcPacket = BcEnvelopePacket | BcPresencePacket;

export interface BroadcastChannelOptions {
  readonly channelName: string;
  readonly clientId?: string;
}

export class BroadcastChannelTransport implements VeinTransport {
  readonly #channelName: string;
  readonly #clientId: string;
  #channel: BroadcastChannel | null = null;
  #state: TransportState = "disconnected";
  readonly #filters = new Map<string, CellFilter>();
  readonly #envHandlers = new Set<EnvelopeHandler>();
  readonly #presHandlers = new Set<PresenceHandler>();
  readonly #stateHandlers = new Set<StateHandler>();

  constructor(options: BroadcastChannelOptions) {
    if (!options.channelName) {
      throw new Error("vein: BroadcastChannelTransport requires a non-empty channelName");
    }
    this.#channelName = options.channelName;
    this.#clientId = options.clientId ?? `bc-${Math.random().toString(36).slice(2, 10)}`;
  }

  #setState(next: TransportState): void {
    if (this.#state === next) return;
    this.#state = next;
    for (const h of this.#stateHandlers) h(next);
  }

  async connect(): Promise<void> {
    if (this.#channel !== null) return;
    if (typeof BroadcastChannel === "undefined") {
      throw new Error("vein: BroadcastChannel API unavailable in this runtime");
    }
    const ch = new BroadcastChannel(this.#channelName);
    ch.onmessage = (ev: MessageEvent<unknown>) => {
      const data = ev.data;
      if (typeof data !== "object" || data === null) return;
      const pkt = data as Partial<BcPacket>;
      if (pkt.sender === this.#clientId) return;
      if (pkt.t === "env" && pkt.env !== undefined) {
        if (this.#filters.size === 0) {
          for (const h of this.#envHandlers) h(pkt.env);
        } else {
          for (const f of this.#filters.values()) {
            if (envelopeMatchesFilter(pkt.env, f)) {
              for (const h of this.#envHandlers) h(pkt.env);
              break;
            }
          }
        }
      } else if (pkt.t === "pres" && pkt.bytes instanceof Uint8Array && pkt.bytes.byteLength === PRESENCE_FRAME_LEN) {
        try {
          const frame = decodePresenceFrame(pkt.bytes);
          for (const h of this.#presHandlers) h(frame);
        } catch {
          // Fail closed on malformed binary presence frames from untrusted peers
        }
      }
    };
    this.#channel = ch;
    this.#setState("connected");
  }

  disconnect(): void {
    if (this.#channel !== null) {
      this.#channel.close();
      this.#channel = null;
    }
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
    if (this.#channel === null) {
      throw new Error("vein: BroadcastChannelTransport.publish called while disconnected");
    }
    const pkt: BcEnvelopePacket = { t: "env", sender: this.#clientId, env: envelope };
    this.#channel.postMessage(pkt);
  }

  sendPresence(frame: VeinPresenceFrame): void {
    if (this.#channel === null) return;
    const pkt: BcPresencePacket = {
      t: "pres",
      sender: this.#clientId,
      bytes: encodePresenceFrame(frame),
    };
    this.#channel.postMessage(pkt);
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
}

// ============================================================================
// 2. WebSocketTransport (Reconnecting Client, Exponential Backoff, Heartbeat, Outbox, Binary Presence)
// ============================================================================

export interface SocketLike {
  readonly readyState: number;
  binaryType: string;
  onopen: (() => void) | null;
  onclose: ((ev: { readonly code?: number }) => void) | null;
  onerror: (() => void) | null;
  onmessage: ((ev: { readonly data: unknown }) => void) | null;
  send(data: string | Uint8Array): void;
  close(code?: number): void;
}

export interface WebSocketTransportOptions {
  readonly url: string;
  readonly maxOutbox?: number;
  readonly baseBackoffMs?: number;
  readonly maxBackoffMs?: number;
  readonly heartbeatMs?: number;
  readonly createSocket?: (url: string) => SocketLike;
}

const WS_CONNECTING = 0;
const WS_OPEN = 1;

export class WebSocketTransport implements VeinTransport {
  readonly #url: string;
  readonly #maxOutbox: number;
  readonly #baseBackoffMs: number;
  readonly #maxBackoffMs: number;
  readonly #heartbeatMs: number;
  readonly #createSocket: (url: string) => SocketLike;

  #socket: SocketLike | null = null;
  #state: TransportState = "disconnected";
  #manualClose = false;
  #attempt = 0;
  #reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  #heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  readonly #filters = new Map<string, CellFilter>();
  readonly #outbox: VeinWireEnvelope[] = [];
  readonly #envHandlers = new Set<EnvelopeHandler>();
  readonly #presHandlers = new Set<PresenceHandler>();
  readonly #stateHandlers = new Set<StateHandler>();

  constructor(options: WebSocketTransportOptions) {
    if (!options.url) {
      throw new Error("vein: WebSocketTransport requires a non-empty url");
    }
    this.#url = options.url;
    this.#maxOutbox = options.maxOutbox ?? 1024;
    this.#baseBackoffMs = options.baseBackoffMs ?? 150;
    this.#maxBackoffMs = options.maxBackoffMs ?? 10_000;
    this.#heartbeatMs = options.heartbeatMs ?? 15_000;
    this.#createSocket =
      options.createSocket ??
      ((u: string): SocketLike => {
        const ws = new WebSocket(u);
        ws.binaryType = "arraybuffer";
        return ws as unknown as SocketLike;
      });
  }

  #setState(next: TransportState): void {
    if (this.#state === next) return;
    this.#state = next;
    for (const h of this.#stateHandlers) h(next);
  }

  #clearTimers(): void {
    if (this.#reconnectTimer !== null) {
      clearTimeout(this.#reconnectTimer);
      this.#reconnectTimer = null;
    }
    if (this.#heartbeatTimer !== null) {
      clearInterval(this.#heartbeatTimer);
      this.#heartbeatTimer = null;
    }
  }

  async connect(): Promise<void> {
    this.#manualClose = false;
    if (
      this.#socket !== null &&
      (this.#socket.readyState === WS_CONNECTING || this.#socket.readyState === WS_OPEN)
    ) {
      return;
    }
    this.#setState(this.#attempt > 0 ? "reconnecting" : "connecting");

    await new Promise<void>((resolve) => {
      let settled = false;
      const done = (): void => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };

      const sock = this.#createSocket(this.#url);
      sock.binaryType = "arraybuffer";
      this.#socket = sock;

      sock.onopen = () => {
        this.#attempt = 0;
        this.#setState("connected");
        // Re-subscribe active cell filters on reconnect
        for (const f of this.#filters.values()) {
          sock.send(JSON.stringify({ kind: "sync.subscribe", payload: f }));
        }
        // Flush queued outbox envelopes in strict FIFO order
        while (this.#outbox.length > 0 && sock.readyState === WS_OPEN) {
          const env = this.#outbox.shift()!;
          sock.send(JSON.stringify(env));
        }
        // Start heartbeat loop (clearing any prior interval defensively)
        if (this.#heartbeatTimer !== null) {
          clearInterval(this.#heartbeatTimer);
          this.#heartbeatTimer = null;
        }
        if (this.#heartbeatMs > 0) {
          this.#heartbeatTimer = setInterval(() => {
            if (this.#socket !== null && this.#socket.readyState === WS_OPEN) {
              this.#socket.send(JSON.stringify({ kind: "sync.ping", payload: { ts: Date.now() } }));
            }
          }, this.#heartbeatMs);
        }
        done();
      };

      sock.onmessage = (ev) => {
        const d = ev.data;
        if (d instanceof ArrayBuffer || d instanceof Uint8Array) {
          const bytes = d instanceof ArrayBuffer ? new Uint8Array(d) : d;
          if (bytes.byteLength === PRESENCE_FRAME_LEN && bytes[0] === 0x56 && bytes[1] === 0x50) {
            try {
              const frame = decodePresenceFrame(bytes);
              for (const h of this.#presHandlers) h(frame);
            } catch {
              // Fail closed on malformed binary presence frames from untrusted peers
            }
          }
          return;
        }
        if (typeof d === "string") {
          try {
            const parsed = JSON.parse(d) as Partial<VeinWireEnvelope>;
            if (typeof parsed.kind === "string" && parsed.kind !== "sync.pong") {
              const env: VeinWireEnvelope =
                parsed.id !== undefined
                  ? { kind: parsed.kind, payload: parsed.payload, id: parsed.id }
                  : { kind: parsed.kind, payload: parsed.payload };
              for (const h of this.#envHandlers) h(env);
            }
          } catch {
            // Fail closed on malformed JSON frames from untrusted peers
          }
        }
      };

      sock.onerror = () => {
        done();
      };

      sock.onclose = () => {
        this.#clearTimers();
        this.#socket = null;
        done();
        if (!this.#manualClose) {
          this.#setState("reconnecting");
          const delay = Math.min(this.#maxBackoffMs, this.#baseBackoffMs * Math.pow(2, this.#attempt));
          this.#attempt += 1;
          this.#reconnectTimer = setTimeout(() => {
            void this.connect();
          }, delay);
        } else {
          this.#setState("disconnected");
        }
      };
    });
  }

  disconnect(): void {
    this.#manualClose = true;
    this.#clearTimers();
    if (this.#socket !== null) {
      this.#socket.close(1000);
      this.#socket = null;
    }
    this.#setState("disconnected");
  }

  state(): TransportState {
    return this.#state;
  }

  outboxLength(): number {
    return this.#outbox.length;
  }

  subscribe(filter: CellFilter): void {
    this.#filters.set(filter.branch, filter);
    if (this.#socket !== null && this.#socket.readyState === WS_OPEN) {
      this.#socket.send(JSON.stringify({ kind: "sync.subscribe", payload: filter }));
    }
  }

  unsubscribe(branch: string): void {
    this.#filters.delete(branch);
    if (this.#socket !== null && this.#socket.readyState === WS_OPEN) {
      this.#socket.send(JSON.stringify({ kind: "sync.unsubscribe", payload: { branch } }));
    }
  }

  publish(envelope: VeinWireEnvelope): void {
    if (this.#socket !== null && this.#socket.readyState === WS_OPEN) {
      this.#socket.send(JSON.stringify(envelope));
      return;
    }
    if (this.#outbox.length >= this.#maxOutbox) {
      throw new Error(`vein: WebSocketTransport outbox capacity exceeded (${this.#maxOutbox})`);
    }
    this.#outbox.push(envelope);
  }

  sendPresence(frame: VeinPresenceFrame): void {
    // Presence is ephemeral: drop silently when offline instead of bloating the durable outbox.
    if (this.#socket !== null && this.#socket.readyState === WS_OPEN) {
      this.#socket.send(encodePresenceFrame(frame));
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
}
