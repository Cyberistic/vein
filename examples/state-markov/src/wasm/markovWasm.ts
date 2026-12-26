// Live Blood WebAssembly bridge for `vein_state` Markov stationary solver & Monte Carlo sampler.

import { VeinWasmEngine } from '../../../../js/wasm/src/index.ts'

export interface WasmRuntimeHandle {
  readonly engine: VeinWasmEngine
  readonly wasmBytes: number
  readonly abiVersionHex: string
  readonly profile: 'full' | 'core' | 'v1'
}

export interface MarkovSolution {
  readonly states: number
  readonly stationary: Float64Array
  readonly visits: Uint32Array
  readonly empirical: Float64Array
  readonly solveMs: number
  readonly l1Residual: number
  readonly maxMcError: number
  readonly mcSteps: number
}

export async function loadMarkovWasm(wasmUrl = './vein.wasm'): Promise<WasmRuntimeHandle> {
  const res = await fetch(wasmUrl)
  if (!res.ok) {
    throw new Error(`vein: failed to fetch ${wasmUrl} (HTTP ${res.status})`)
  }
  const buf = await res.arrayBuffer()
  const engine = await VeinWasmEngine.fromBytes(buf)
  const abiVer = engine.abiVersion()
  return {
    engine,
    wasmBytes: buf.byteLength,
    abiVersionHex: `0x${abiVer.toString(16)}`,
    profile: engine.profile,
  }
}

/**
 * Invoke real Blood WASM `vein_markov_step` to compute:
 *  - Exact stationary distribution pi satisfying pi * P = pi
 *  - Zero-alloc Monte Carlo visitation counts over `mcSteps` steps
 *  - Verified residual ||pi*P - pi||_1 and L_inf Monte Carlo convergence delta
 */
export function solveMarkovWasm(
  engine: VeinWasmEngine,
  matrix: Float64Array,
  states: number,
  mcSteps: number,
  seed: bigint,
): MarkovSolution {
  const t0 = performance.now()
  const out = engine.stepMarkov({
    states,
    matrix,
    startState: 0,
    steps: mcSteps,
    seed,
  })
  const solveMs = performance.now() - t0

  const empirical = new Float64Array(states)
  let totalVisits = 0
  for (let i = 0; i < states; i++) {
    totalVisits += out.visits[i] ?? 0
  }
  const denom = totalVisits > 0 ? totalVisits : 1
  let maxMcError = 0
  for (let i = 0; i < states; i++) {
    const emp = (out.visits[i] ?? 0) / denom
    empirical[i] = emp
    const err = Math.abs((out.stationary[i] ?? 0) - emp)
    if (err > maxMcError) maxMcError = err
  }

  // Exact residual ||pi * P - pi||_1 verifying Blood stationary equilibrium.
  let l1Residual = 0
  for (let j = 0; j < states; j++) {
    let nextJ = 0
    for (let i = 0; i < states; i++) {
      nextJ += (out.stationary[i] ?? 0) * (matrix[i * states + j] ?? 0)
    }
    l1Residual += Math.abs(nextJ - (out.stationary[j] ?? 0))
  }

  return {
    states: out.states,
    stationary: out.stationary,
    visits: out.visits,
    empirical,
    solveMs,
    l1Residual,
    maxMcError,
    mcSteps,
  }
}
