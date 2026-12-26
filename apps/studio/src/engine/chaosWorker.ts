// Off-thread 1,000-replica @vein/sync deterministic chaos verifier (keeps 120 FPS UI silky smooth).

import {
  fnv1a64,
  runChaosSimulation,
  type ChaosSimResult,
} from "../../../../js/sync/src/index.ts";

export interface ChaosWorkerRequest {
  readonly jobId: number;
  readonly replicaCount: number;
  readonly seed: number;
  readonly dropRate: number;
  readonly duplicateRate: number;
}

export interface ChaosWorkerResponse {
  readonly jobId: number;
  readonly result: ChaosSimResult;
  readonly digestHex: string;
  readonly durationMs: number;
}

const encoder = new TextEncoder();

self.onmessage = (ev: MessageEvent<ChaosWorkerRequest>): void => {
  const req = ev.data;
  const t0 = performance.now();
  const result = runChaosSimulation({
    replicaCount: req.replicaCount,
    seed: req.seed,
    dropRate: req.dropRate,
    duplicateRate: req.duplicateRate,
  });
  const durationMs = performance.now() - t0;
  const digestHash = fnv1a64(encoder.encode(result.convergedDigest));
  const digestHex = digestHash.toString(16).padStart(16, "0").slice(0, 12);
  const resp: ChaosWorkerResponse = {
    jobId: req.jobId,
    result,
    digestHex,
    durationMs,
  };
  self.postMessage(resp);
};
