// Shared TypeScript contracts for all three in-browser benchmark runners and receipts.

import type { BenchScale, CameraTarget, RunnerId } from './scene';

export interface RunnerHandle {
  /** Apply camera viewport synchronously and redraw. Returns visible drawn item count. */
  readonly setViewport: (cam: CameraTarget) => number;
  /** Mutate node 0's numeric value to `nextValue` and trigger render. */
  readonly editNodeZero: (nextValue: number) => void;
  /** Read back current rendered value for node 0 (semantic anti-DCE verification). */
  readonly readNodeZeroValue: () => number;
  /** Optional Blood WASM metadata when runner === 'vein-wasm'. */
  readonly wasmInfo?: () => {
    readonly byteLength: number;
    readonly memoryBytes: number;
    readonly abiVersion: number;
    readonly layoutHash: string;
    readonly zeroCopyVerified: boolean;
    readonly lastLodCutNodes: number;
  };
}

export interface SingleRunMetrics {
  readonly runner: RunnerId;
  readonly scale: BenchScale;
  readonly status: 'ok' | 'error';
  readonly error?: string;
  readonly mountToPaintMs: number;
  readonly panP50Ms: number;
  readonly panP95Ms: number;
  readonly panP99Ms: number;
  readonly panWorkP50Ms: number;
  readonly panFrames: number;
  readonly editToPaintMs: number;
  readonly domNodes: number;
  readonly jsHeapMb: number | null;
  readonly wasmMemoryMb: number | null;
  readonly wasmBytes: number | null;
  readonly wasmZeroCopy: boolean | null;
  readonly checksum: number;
  readonly visibleAvg: number;
}
