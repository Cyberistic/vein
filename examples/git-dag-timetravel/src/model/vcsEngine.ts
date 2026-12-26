// Pure immutable Git / Jujutsu commit DAG model + Manim choreographed transition descriptors.
// Enriched with realistic diff sparkbar stats (+/-), author badges, 4 signature branch rails,
// and Commit / Branch / Rebase / Merge / Cherry-Pick / Squash immutable operations.

export type BranchTone = 'cyan' | 'gold' | 'emerald' | 'coral' | 'purple' | 'teal'

export interface CommitNode {
  readonly id: string
  readonly symbol: string
  readonly hash: string
  readonly message: string
  readonly author: string
  readonly additions: number
  readonly deletions: number
  readonly parents: readonly string[]
  readonly branchOrigin: string
  readonly lane: number
  readonly tone: BranchTone
  readonly isMerge?: boolean
  readonly isRebased?: boolean
  readonly isSquashed?: boolean
  readonly isCherryPicked?: boolean
}

export interface BranchRef {
  readonly name: string
  readonly tip: string
  readonly lane: number
  readonly tone: BranchTone
}

export interface GhostCommit {
  readonly id: string
  readonly symbol: string
  readonly hash: string
  readonly message: string
  readonly parentId: string | null
  readonly replacedById: string
  readonly laneHint: number
  readonly tone: BranchTone
}

export type TransitionKind =
  | 'init'
  | 'commit'
  | 'branch'
  | 'merge'
  | 'rebase'
  | 'cherry-pick'
  | 'squash'
  | 'scrub'

export interface TransitionCue {
  readonly kind: TransitionKind
  readonly label: string
  readonly equation: string
  readonly durationMs: number
  readonly createdIds: readonly string[]
  readonly flashEdges: readonly (readonly [string, string])[]
  readonly liftFromMap: Readonly<Record<string, string>>
  readonly collapseIntoMap: Readonly<Record<string, string>>
  readonly cherryPickArc?: readonly [string, string]
}

export interface RepoState {
  readonly commits: readonly CommitNode[]
  readonly branches: readonly BranchRef[]
  readonly headBranch: string
  readonly ghosts: readonly GhostCommit[]
  readonly nextCommitSeq: number
  readonly nextMergeSeq: number
  readonly nextSquashSeq: number
  readonly nextBranchSeq: number
  readonly cue: TransitionCue
}

const SUBSCRIPTS: readonly string[] = ['₀', '₁', '₂', '₃', '₄', '₅', '₆', '₇', '₈', '₉']

export function toSubscript(n: number): string {
  return String(n)
    .split('')
    .map((ch) => SUBSCRIPTS[Number(ch)] ?? ch)
    .join('')
}

/** Manim's canonical smooth cubic-sigmoid rate function. */
export function manimSmooth(t: number): number {
  const x = Math.max(0, Math.min(1, t))
  const s = 1 / (1 + Math.exp(-10 * (x - 0.5)))
  const s0 = 1 / (1 + Math.exp(5))
  const s1 = 1 / (1 + Math.exp(-5))
  return (s - s0) / (s1 - s0)
}

function deterministicHash(seedStr: string): string {
  let h = 2166136261
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return ((h >>> 0) & 0xffff).toString(16).padStart(4, '0')
}

const COMMIT_MESSAGES: readonly string[] = [
  'vpsc solver pass',
  'tune bend weights',
  'zero-alloc sweep',
  'pack soa slab',
  'verify crdt fence',
  'fold jump bridges',
  'clamp fillet arcs',
  'cache dirty bands',
  'emit crisp glyphs',
]

const AUTHORS: readonly string[] = ['AK', 'MR', 'JL', 'SR']

const NEW_BRANCH_NAMES: readonly { readonly name: string; readonly tone: BranchTone }[] = [
  { name: 'feat/gl3d', tone: 'purple' },
  { name: 'exp/vpsc', tone: 'teal' },
  { name: 'fix/arena', tone: 'coral' },
  { name: 'feat/morph', tone: 'gold' },
]

export function createInitialRepo(): RepoState {
  const commits: CommitNode[] = [
    {
      id: 'c0',
      symbol: 'c₀',
      hash: '7a1b',
      message: 'init core arena',
      author: 'AK',
      additions: 184,
      deletions: 12,
      parents: [],
      branchOrigin: 'main',
      lane: 0,
      tone: 'cyan',
    },
    {
      id: 'c1',
      symbol: 'c₁',
      hash: '9c4e',
      message: 'soa graph ir',
      author: 'MR',
      additions: 246,
      deletions: 38,
      parents: ['c0'],
      branchOrigin: 'main',
      lane: 0,
      tone: 'cyan',
    },
    {
      id: 'c2',
      symbol: 'c₂',
      hash: '3f82',
      message: 'bvh spatial index',
      author: 'AK',
      additions: 312,
      deletions: 54,
      parents: ['c1'],
      branchOrigin: 'main',
      lane: 0,
      tone: 'cyan',
    },
    {
      id: 'c3',
      symbol: 'c₃',
      hash: 'd1a5',
      message: 'sugiyama layers',
      author: 'JL',
      additions: 198,
      deletions: 41,
      parents: ['c2'],
      branchOrigin: 'main',
      lane: 0,
      tone: 'cyan',
    },
    {
      id: 'c6',
      symbol: 'c₆',
      hash: 'e4b0',
      message: 'strict ortho a*',
      author: 'AK',
      additions: 274,
      deletions: 62,
      parents: ['c3'],
      branchOrigin: 'main',
      lane: 0,
      tone: 'cyan',
    },
    {
      id: 'c4',
      symbol: 'c₄',
      hash: 'b209',
      message: 'wasm32 zero-import',
      author: 'MR',
      additions: 340,
      deletions: 28,
      parents: ['c1'],
      branchOrigin: 'feat/blood-wasm',
      lane: 1,
      tone: 'emerald',
    },
    {
      id: 'c5',
      symbol: 'c₅',
      hash: 'f612',
      message: 'thinlto 44kb br',
      author: 'MR',
      additions: 128,
      deletions: 94,
      parents: ['c4'],
      branchOrigin: 'feat/blood-wasm',
      lane: 1,
      tone: 'emerald',
    },
    {
      id: 'c7',
      symbol: 'c₇',
      hash: '5e31',
      message: 'simd128 bvh step',
      author: 'JL',
      additions: 215,
      deletions: 48,
      parents: ['c2'],
      branchOrigin: 'perf/simd-bvh',
      lane: 2,
      tone: 'gold',
    },
    {
      id: 'c8',
      symbol: 'c₈',
      hash: 'a8c7',
      message: '1.62ms pan p95',
      author: 'JL',
      additions: 164,
      deletions: 71,
      parents: ['c7'],
      branchOrigin: 'perf/simd-bvh',
      lane: 2,
      tone: 'gold',
    },
    {
      id: 'c9',
      symbol: 'c₉',
      hash: '4d2a',
      message: 'fix cycle guard',
      author: 'SR',
      additions: 64,
      deletions: 19,
      parents: ['c3'],
      branchOrigin: 'hotfix/crdt',
      lane: 3,
      tone: 'coral',
    },
  ]

  const branches: BranchRef[] = [
    { name: 'main', tip: 'c6', lane: 0, tone: 'cyan' },
    { name: 'feat/blood-wasm', tip: 'c5', lane: 1, tone: 'emerald' },
    { name: 'perf/simd-bvh', tip: 'c8', lane: 2, tone: 'gold' },
    { name: 'hotfix/crdt', tip: 'c9', lane: 3, tone: 'coral' },
  ]

  return {
    commits,
    branches,
    headBranch: 'perf/simd-bvh',
    ghosts: [],
    nextCommitSeq: 10,
    nextMergeSeq: 1,
    nextSquashSeq: 1,
    nextBranchSeq: 0,
    cue: {
      kind: 'init',
      label: '4-Branch Immutable Commit DAG',
      equation: 'G = (V, E)  ·  4 rails  ·  10 immutable commits',
      durationMs: 700,
      createdIds: [],
      flashEdges: [
        ['c2', 'c7'],
        ['c7', 'c8'],
      ],
      liftFromMap: {},
      collapseIntoMap: {},
    },
  }
}

export function getBranch(repo: RepoState, name: string): BranchRef | undefined {
  return repo.branches.find((b) => b.name === name)
}

export function computeAncestors(commits: readonly CommitNode[], startId: string): Set<string> {
  const byId = new Map<string, CommitNode>()
  for (const c of commits) byId.set(c.id, c)

  const visited = new Set<string>()
  const queue: string[] = [startId]
  while (queue.length > 0) {
    const cur = queue.pop()
    if (!cur || visited.has(cur)) continue
    visited.add(cur)
    const node = byId.get(cur)
    if (!node) continue
    for (const p of node.parents) {
      if (!visited.has(p)) queue.push(p)
    }
  }
  return visited
}

export function findUniqueChain(
  commits: readonly CommitNode[],
  branchTip: string,
  baseTip: string,
): CommitNode[] {
  const baseAnc = computeAncestors(commits, baseTip)
  const byId = new Map<string, CommitNode>()
  for (const c of commits) byId.set(c.id, c)

  const chain: CommitNode[] = []
  let cur: string | undefined = branchTip
  const seen = new Set<string>()
  while (cur && !baseAnc.has(cur) && !seen.has(cur)) {
    seen.add(cur)
    const node = byId.get(cur)
    if (!node) break
    chain.push(node)
    cur = node.parents[0]
  }
  chain.reverse()
  return chain
}

function symbolOf(commits: readonly CommitNode[], id: string): string {
  return commits.find((c) => c.id === id)?.symbol ?? id
}

export function applyCommit(repo: RepoState): RepoState {
  const head = getBranch(repo, repo.headBranch) ?? repo.branches[0]
  if (!head) return repo

  const seq = repo.nextCommitSeq
  const id = `c${seq}`
  const symbol = `c${toSubscript(seq)}`
  const tipSym = symbolOf(repo.commits, head.tip)
  const msg = COMMIT_MESSAGES[seq % COMMIT_MESSAGES.length] ?? 'refine pass'
  const newNode: CommitNode = {
    id,
    symbol,
    hash: deterministicHash(`${id}:${head.name}:${head.tip}`),
    message: msg,
    author: AUTHORS[seq % AUTHORS.length] ?? 'AK',
    additions: 78 + ((seq * 47) % 210),
    deletions: 14 + ((seq * 23) % 68),
    parents: [head.tip],
    branchOrigin: head.name,
    lane: head.lane,
    tone: head.tone,
  }

  return {
    ...repo,
    commits: [...repo.commits, newNode],
    branches: repo.branches.map((b) => (b.name === head.name ? { ...b, tip: id } : b)),
    ghosts: [],
    nextCommitSeq: seq + 1,
    cue: {
      kind: 'commit',
      label: `Commit ${symbol} on ${head.name}`,
      equation: `commit(${head.name}) : ${tipSym} → ${symbol}  ·  "${msg}"`,
      durationMs: 760,
      createdIds: [id],
      flashEdges: [[head.tip, id]],
      liftFromMap: {},
      collapseIntoMap: {},
    },
  }
}

export function applyBranch(repo: RepoState): RepoState {
  const head = getBranch(repo, repo.headBranch) ?? repo.branches[0]
  if (!head) return repo

  const spec = NEW_BRANCH_NAMES[repo.nextBranchSeq % NEW_BRANCH_NAMES.length]
  const baseName = spec?.name ?? 'feat/dev'
  const suffix = repo.nextBranchSeq >= NEW_BRANCH_NAMES.length ? `-${repo.nextBranchSeq}` : ''
  const name = `${baseName}${suffix}`
  const tone: BranchTone = spec?.tone ?? 'purple'
  const maxLane = repo.branches.reduce((acc, b) => Math.max(acc, b.lane), 0)
  const lane = maxLane + 1

  const seq = repo.nextCommitSeq
  const id = `c${seq}`
  const symbol = `c${toSubscript(seq)}`
  const msg = `fork ${name}`
  const forkNode: CommitNode = {
    id,
    symbol,
    hash: deterministicHash(`branch:${name}:${seq}`),
    message: msg,
    author: AUTHORS[seq % AUTHORS.length] ?? 'MR',
    additions: 92,
    deletions: 8,
    parents: [head.tip],
    branchOrigin: name,
    lane,
    tone,
  }

  return {
    ...repo,
    commits: [...repo.commits, forkNode],
    branches: [...repo.branches, { name, tip: id, lane, tone }],
    headBranch: name,
    ghosts: [],
    nextCommitSeq: seq + 1,
    nextBranchSeq: repo.nextBranchSeq + 1,
    cue: {
      kind: 'branch',
      label: `Branch ${name} from ${head.name}`,
      equation: `branch(${name}) ← ${symbolOf(repo.commits, head.tip)}  ·  forked ${symbol}`,
      durationMs: 820,
      createdIds: [id],
      flashEdges: [[head.tip, id]],
      liftFromMap: {},
      collapseIntoMap: {},
    },
  }
}

export function findCherryPickCandidate(repo: RepoState): {
  readonly sourceCommit: CommitNode
  readonly main: BranchRef
} | null {
  const main = getBranch(repo, 'main')
  if (!main) return null
  const mainAnc = computeAncestors(repo.commits, main.tip)
  // Prefer `hotfix/crdt` tip first so cherry-pick demonstrates hotfix backport onto main!
  const hotfix = getBranch(repo, 'hotfix/crdt')
  if (hotfix && !mainAnc.has(hotfix.tip)) {
    const src = repo.commits.find((c) => c.id === hotfix.tip)
    if (src && !repo.commits.some((c) => c.isCherryPicked && c.message === src.message)) {
      return { sourceCommit: src, main }
    }
  }
  for (const b of repo.branches) {
    if (b.name === 'main' || mainAnc.has(b.tip)) continue
    const src = repo.commits.find((c) => c.id === b.tip)
    if (src && !repo.commits.some((c) => c.isCherryPicked && c.message === src.message)) {
      return { sourceCommit: src, main }
    }
  }
  return null
}

export function applyCherryPick(repo: RepoState): RepoState {
  const cand = findCherryPickCandidate(repo)
  if (!cand) return repo

  const { sourceCommit, main } = cand
  const seq = repo.nextCommitSeq
  const id = `cp${seq}`
  const symbol = `${sourceCommit.symbol}∗`
  const pickedNode: CommitNode = {
    id,
    symbol,
    hash: deterministicHash(`cp:${sourceCommit.hash}:${main.tip}`),
    message: sourceCommit.message,
    author: sourceCommit.author,
    additions: sourceCommit.additions,
    deletions: sourceCommit.deletions,
    parents: [main.tip],
    branchOrigin: 'main',
    lane: 0,
    tone: sourceCommit.tone,
    isCherryPicked: true,
  }

  return {
    ...repo,
    commits: [...repo.commits, pickedNode],
    branches: repo.branches.map((b) => (b.name === 'main' ? { ...b, tip: id, lane: 0 } : b)),
    headBranch: 'main',
    ghosts: [],
    nextCommitSeq: seq + 1,
    cue: {
      kind: 'cherry-pick',
      label: `Cherry-Pick ${sourceCommit.symbol} → main`,
      equation: `cherry-pick(${sourceCommit.symbol} → main) : ${sourceCommit.hash} ↦ ${symbol}`,
      durationMs: 900,
      createdIds: [id],
      flashEdges: [[main.tip, id]],
      liftFromMap: { [id]: sourceCommit.id },
      collapseIntoMap: {},
      cherryPickArc: [sourceCommit.id, id],
    },
  }
}

export function findMergeCandidate(repo: RepoState): BranchRef | undefined {
  const main = getBranch(repo, 'main')
  if (!main) return undefined
  const mainAnc = computeAncestors(repo.commits, main.tip)

  const isUnmerged = (b: BranchRef): boolean => b.name !== 'main' && !mainAnc.has(b.tip)
  const isTrueDiverged = (b: BranchRef): boolean => {
    if (!isUnmerged(b)) return false
    const featAnc = computeAncestors(repo.commits, b.tip)
    return !featAnc.has(main.tip)
  }

  const preferred = getBranch(repo, repo.headBranch)
  if (preferred && isTrueDiverged(preferred)) return preferred
  const diverged = repo.branches.find(isTrueDiverged)
  if (diverged) return diverged

  if (preferred && isUnmerged(preferred)) return preferred
  return repo.branches.find(isUnmerged)
}

export function applyMerge(repo: RepoState): RepoState {
  const main = getBranch(repo, 'main')
  const feat = findMergeCandidate(repo)
  if (!main || !feat) return repo

  const mSeq = repo.nextMergeSeq
  const id = `m${mSeq}`
  const symbol = `m${toSubscript(mSeq)}`
  const mainSym = symbolOf(repo.commits, main.tip)
  const featSym = symbolOf(repo.commits, feat.tip)

  const mainAnc = computeAncestors(repo.commits, main.tip)
  const updatedCommits = repo.commits.map((c) => {
    if (c.lane === 0 && c.branchOrigin !== 'main' && !mainAnc.has(c.id)) {
      return { ...c, lane: 1 }
    }
    return c
  })
  const updatedBranches = repo.branches.map((b) => {
    if (b.name === 'main') return { ...b, tip: id, lane: 0 }
    if (b.lane === 0 && b.name !== 'main' && !mainAnc.has(b.tip)) {
      return { ...b, lane: 1 }
    }
    return b
  })

  const mergeNode: CommitNode = {
    id,
    symbol,
    hash: deterministicHash(`merge:${main.tip}:${feat.tip}:${mSeq}`),
    message: `merge ${feat.name}`,
    author: 'AK',
    additions: 468,
    deletions: 122,
    parents: [main.tip, feat.tip],
    branchOrigin: 'main',
    lane: 0,
    tone: 'cyan',
    isMerge: true,
  }

  return {
    ...repo,
    commits: [...updatedCommits, mergeNode],
    branches: updatedBranches,
    headBranch: 'main',
    ghosts: [],
    nextMergeSeq: mSeq + 1,
    cue: {
      kind: 'merge',
      label: `Merge ${feat.name} → main`,
      equation: `merge(${feat.name} → main) : (${mainSym}, ${featSym}) ↦ ${symbol}`,
      durationMs: 940,
      createdIds: [id],
      flashEdges: [
        [main.tip, id],
        [feat.tip, id],
      ],
      liftFromMap: {},
      collapseIntoMap: {},
    },
  }
}

export function findRebaseCandidate(repo: RepoState): {
  readonly branch: BranchRef
  readonly main: BranchRef
  readonly chain: readonly CommitNode[]
} | null {
  const main = getBranch(repo, 'main')
  if (!main) return null
  const mainAnc = computeAncestors(repo.commits, main.tip)

  const tryBranch = (b: BranchRef | undefined): CommitNode[] | null => {
    if (!b || b.name === 'main') return null
    if (mainAnc.has(b.tip)) return null
    const chain = findUniqueChain(repo.commits, b.tip, main.tip)
    if (chain.length === 0) return null
    const firstParent = chain[0]?.parents[0]
    if (firstParent === main.tip) return null
    return chain
  }

  const headRef = getBranch(repo, repo.headBranch)
  const headChain = tryBranch(headRef)
  if (headRef && headChain) return { branch: headRef, main, chain: headChain }

  for (const b of repo.branches) {
    const c = tryBranch(b)
    if (c) return { branch: b, main, chain: c }
  }
  return null
}

export function applyRebase(repo: RepoState): RepoState {
  const cand = findRebaseCandidate(repo)
  if (!cand) return repo

  const { branch, main, chain } = cand
  const oldIdSet = new Set(chain.map((c) => c.id))
  const remaining = repo.commits.filter((c) => !oldIdSet.has(c.id))

  const liftFromMap: Record<string, string> = {}
  const flashEdges: [string, string][] = []
  const newCommits: CommitNode[] = []
  const ghosts: GhostCommit[] = []
  const createdIds: string[] = []

  let parentId = main.tip
  const origSymList: string[] = []
  const newSymList: string[] = []

  for (const old of chain) {
    const newId = old.id.endsWith('p') ? `${old.id}2` : `${old.id}p`
    const newSym = `${old.symbol}′`
    origSymList.push(old.symbol)
    newSymList.push(newSym)

    newCommits.push({
      id: newId,
      symbol: newSym,
      hash: deterministicHash(`rebase:${old.hash}:${parentId}`),
      message: old.message,
      author: old.author,
      additions: old.additions,
      deletions: old.deletions,
      parents: [parentId],
      branchOrigin: branch.name,
      lane: 0,
      tone: branch.tone,
      isRebased: true,
    })

    ghosts.push({
      id: `ghost:${old.id}`,
      symbol: old.symbol,
      hash: old.hash,
      message: old.message,
      parentId: old.parents[0] ?? null,
      replacedById: newId,
      laneHint: old.lane,
      tone: old.tone,
    })

    liftFromMap[newId] = old.id
    flashEdges.push([parentId, newId])
    createdIds.push(newId)
    parentId = newId
  }

  const newTip = newCommits[newCommits.length - 1]?.id ?? branch.tip

  return {
    ...repo,
    commits: [...remaining, ...newCommits],
    branches: repo.branches.map((b) =>
      b.name === branch.name ? { ...b, tip: newTip, lane: 0 } : b,
    ),
    headBranch: branch.name,
    ghosts,
    cue: {
      kind: 'rebase',
      label: `Rebase ${branch.name} onto main`,
      equation: `rebase(${branch.name} → main) : {${origSymList.join(', ')}} ↦ {${newSymList.join(', ')}}`,
      durationMs: 1120,
      createdIds,
      flashEdges,
      liftFromMap,
      collapseIntoMap: {},
    },
  }
}

export function findSquashCandidate(repo: RepoState): {
  readonly branch: BranchRef
  readonly chain: readonly CommitNode[]
} | null {
  const main = getBranch(repo, 'main')
  if (!main) return null

  const tryBranch = (b: BranchRef | undefined): CommitNode[] | null => {
    if (!b || b.name === 'main') return null
    const chain = findUniqueChain(repo.commits, b.tip, main.tip)
    if (chain.length < 2) return null
    return chain
  }

  const headRef = getBranch(repo, repo.headBranch)
  const hc = tryBranch(headRef)
  if (headRef && hc) return { branch: headRef, chain: hc }

  for (const b of repo.branches) {
    const c = tryBranch(b)
    if (c) return { branch: b, chain: c }
  }
  return null
}

export function applySquash(repo: RepoState): RepoState {
  const cand = findSquashCandidate(repo)
  if (!cand) return repo

  const { branch, chain } = cand
  const baseParent = chain[0]?.parents[0]
  if (!baseParent) return repo

  const oldIds = new Set(chain.map((c) => c.id))
  const remaining = repo.commits.filter((c) => !oldIds.has(c.id))
  const sSeq = repo.nextSquashSeq
  const id = `s${sSeq}`
  const symbol = `s${toSubscript(sSeq)}`
  const firstMsg = chain[0]?.message ?? branch.name
  const totalAdd = chain.reduce((acc, c) => acc + c.additions, 0)
  const totalDel = chain.reduce((acc, c) => acc + c.deletions, 0)

  const squashedNode: CommitNode = {
    id,
    symbol,
    hash: deterministicHash(`squash:${branch.name}:${sSeq}:${chain.map((c) => c.id).join(',')}`),
    message: `squash: ${firstMsg}`,
    author: chain[0]?.author ?? 'AK',
    additions: totalAdd,
    deletions: totalDel,
    parents: [baseParent],
    branchOrigin: branch.name,
    lane: branch.lane,
    tone: branch.tone,
    isSquashed: true,
  }

  const collapseIntoMap: Record<string, string> = {}
  for (const c of chain) {
    collapseIntoMap[c.id] = id
  }

  return {
    ...repo,
    commits: [...remaining, squashedNode],
    branches: repo.branches.map((b) => (b.name === branch.name ? { ...b, tip: id } : b)),
    headBranch: branch.name,
    ghosts: [],
    nextSquashSeq: sSeq + 1,
    cue: {
      kind: 'squash',
      label: `Squash ${branch.name} (${chain.length} → 1)`,
      equation: `squash(${branch.name}) : {${chain.map((c) => c.symbol).join(', ')}} ↦ ${symbol}`,
      durationMs: 960,
      createdIds: [id],
      flashEdges: [[baseParent, id]],
      liftFromMap: { [id]: chain[chain.length - 1]?.id ?? baseParent },
      collapseIntoMap,
    },
  }
}

export function switchHeadBranch(repo: RepoState, branchName: string): RepoState {
  if (!getBranch(repo, branchName) || repo.headBranch === branchName) return repo
  return {
    ...repo,
    headBranch: branchName,
  }
}
