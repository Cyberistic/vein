// Stochastic Markov chain presets & exact row-stochastic normalization utilities.

export interface MarkovStateDef {
  readonly id: string
  readonly code: string
  readonly label: string
  readonly role: string
  /** Normalized initial coordinates in [0.08, 0.92]. */
  readonly nx: number
  readonly ny: number
  readonly accent: string
}

export interface MarkovPreset {
  readonly id: string
  readonly name: string
  readonly subtitle: string
  readonly states: readonly MarkovStateDef[]
  /** Row-major N*N transition matrix; each row sums strictly to 1.0. */
  readonly matrix: readonly number[]
}

export const MARKOV_PRESETS: readonly MarkovPreset[] = [
  {
    id: 'agent-retry',
    name: 'AI AGENT RETRY LOOP',
    subtitle: 'Autonomous tool execution with verification gates and exponential backoff',
    states: [
      { id: 'plan', code: 'S0', label: 'PLAN', role: 'Prompt Synthesis', nx: 0.16, ny: 0.48, accent: '#f75c40' },
      { id: 'tool', code: 'S1', label: 'TOOL CALL', role: 'Sandbox Dispatch', nx: 0.42, ny: 0.22, accent: '#dc1f3a' },
      { id: 'verify', code: 'S2', label: 'VERIFY', role: 'Schema & Tests', nx: 0.72, ny: 0.28, accent: '#ff2e4c' },
      { id: 'retry', code: 'S3', label: 'BACKOFF', role: 'Self-Repair Loop', nx: 0.46, ny: 0.78, accent: '#e08b3e' },
      { id: 'ship', code: 'S4', label: 'SHIPPED', role: 'Verified Commit', nx: 0.84, ny: 0.68, accent: '#2dd4a0' },
    ],
    matrix: [
      // S0 PLAN     -> PLAN, TOOL, VERIFY, RETRY, SHIP
      0.08, 0.78, 0.04, 0.10, 0.00,
      // S1 TOOL     -> PLAN, TOOL, VERIFY, RETRY, SHIP
      0.06, 0.14, 0.62, 0.18, 0.00,
      // S2 VERIFY   -> PLAN, TOOL, VERIFY, RETRY, SHIP
      0.08, 0.12, 0.06, 0.24, 0.50,
      // S3 BACKOFF  -> PLAN, TOOL, VERIFY, RETRY, SHIP
      0.34, 0.46, 0.05, 0.15, 0.00,
      // S4 SHIPPED  -> PLAN (new task), TOOL, VERIFY, RETRY, SHIP
      0.64, 0.12, 0.04, 0.00, 0.20,
    ],
  },
  {
    id: 'consensus',
    name: 'DISTRIBUTED CONSENSUS',
    subtitle: 'Raft-style leader election, log replication, and network partition recovery',
    states: [
      { id: 'follower', code: 'S0', label: 'FOLLOWER', role: 'AppendEntries Rx', nx: 0.18, ny: 0.50, accent: '#f75c40' },
      { id: 'candidate', code: 'S1', label: 'CANDIDATE', role: 'Quorum Vote', nx: 0.44, ny: 0.20, accent: '#e08b3e' },
      { id: 'leader', code: 'S2', label: 'LEADER', role: 'Term Authority', nx: 0.76, ny: 0.26, accent: '#dc1f3a' },
      { id: 'sync', code: 'S3', label: 'SYNC LOG', role: 'Commit Index', nx: 0.78, ny: 0.74, accent: '#2dd4a0' },
      { id: 'partition', code: 'S4', label: 'PARTITION', role: 'Split Brain Risk', nx: 0.42, ny: 0.80, accent: '#ff2e4c' },
    ],
    matrix: [
      0.52, 0.22, 0.00, 0.16, 0.10,
      0.18, 0.14, 0.56, 0.00, 0.12,
      0.06, 0.04, 0.42, 0.40, 0.08,
      0.18, 0.00, 0.46, 0.30, 0.06,
      0.44, 0.26, 0.00, 0.06, 0.24,
    ],
  },
  {
    id: 'traffic-funnel',
    name: 'TRAFFIC FUNNEL',
    subtitle: 'Product conversion flow from discovery through checkout and retention return',
    states: [
      { id: 'landing', code: 'S0', label: 'LANDING', role: 'Organic Entry', nx: 0.15, ny: 0.50, accent: '#f75c40' },
      { id: 'explore', code: 'S1', label: 'EXPLORE', role: 'Interactive Demo', nx: 0.39, ny: 0.24, accent: '#dc1f3a' },
      { id: 'cart', code: 'S2', label: 'EVALUATE', role: 'Pricing & Bench', nx: 0.63, ny: 0.50, accent: '#ff2e4c' },
      { id: 'checkout', code: 'S3', label: 'ADOPT', role: 'CLI Install', nx: 0.85, ny: 0.28, accent: '#2dd4a0' },
      { id: 'retained', code: 'S4', label: 'RETAINED', role: 'Active Builder', nx: 0.80, ny: 0.78, accent: '#e08b3e' },
    ],
    matrix: [
      0.18, 0.64, 0.14, 0.04, 0.00,
      0.14, 0.26, 0.46, 0.10, 0.04,
      0.12, 0.20, 0.18, 0.42, 0.08,
      0.08, 0.08, 0.04, 0.16, 0.64,
      0.16, 0.22, 0.10, 0.12, 0.40,
    ],
  },
]

export function cloneMatrix(src: readonly number[]): Float64Array {
  return Float64Array.from(src)
}

/**
 * Update entry (row, col) to `clampedTarget` in [0, 0.98] while auto-normalizing
 * the remaining entries in `row` so the row strictly sums to 1.0000000000.
 */
export function updateRowStochastic(
  matrix: Float64Array,
  n: number,
  row: number,
  col: number,
  targetVal: number,
): Float64Array {
  const next = new Float64Array(matrix)
  const clamped = Math.max(0.0, Math.min(0.98, targetVal))
  const rowBase = row * n
  next[rowBase + col] = clamped

  const remainBudget = 1.0 - clamped
  let otherSum = 0.0
  let activeOthers = 0
  for (let j = 0; j < n; j++) {
    if (j === col) continue
    const v = matrix[rowBase + j] ?? 0
    otherSum += v
    if (v > 1e-6) activeOthers++
  }

  if (otherSum > 1e-9) {
    const scale = remainBudget / otherSum
    for (let j = 0; j < n; j++) {
      if (j === col) continue
      next[rowBase + j] = (matrix[rowBase + j] ?? 0) * scale
    }
  } else {
    // Distribute evenly across other states if all others were zero.
    const count = activeOthers > 0 ? activeOthers : Math.max(1, n - 1)
    const share = remainBudget / count
    for (let j = 0; j < n; j++) {
      if (j === col) continue
      next[rowBase + j] = share
    }
  }

  // Exact IEEE-754 row-sum cleanup on the largest remaining entry.
  let sum = 0.0
  let maxIdx = col === 0 ? 1 : 0
  let maxVal = -1
  for (let j = 0; j < n; j++) {
    const v = Math.max(0, next[rowBase + j] ?? 0)
    next[rowBase + j] = v
    sum += v
    if (j !== col && v > maxVal) {
      maxVal = v
      maxIdx = j
    }
  }
  const diff = 1.0 - sum
  next[rowBase + maxIdx] = Math.max(0, (next[rowBase + maxIdx] ?? 0) + diff)
  return next
}

/** Deterministic small perturbation of all active edges for quick exploration. */
export function perturbMatrix(matrix: Float64Array, n: number, seed: number): Float64Array {
  const next = new Float64Array(n * n)
  let s = (seed >>> 0) || 1
  const rand = (): number => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return ((s >>> 0) % 1000) / 1000
  }
  for (let r = 0; r < n; r++) {
    let rowSum = 0
    for (let c = 0; c < n; c++) {
      const orig = matrix[r * n + c] ?? 0
      const v = orig > 0.005 ? Math.max(0.02, orig * (0.55 + rand() * 0.95)) : 0
      next[r * n + c] = v
      rowSum += v
    }
    if (rowSum <= 1e-9) {
      next[r * n + r] = 1.0
    } else {
      for (let c = 0; c < n; c++) {
        next[r * n + c] = (next[r * n + c] ?? 0) / rowSum
      }
    }
  }
  return next
}
