// Clean-room deterministic integer-only Living City Graph Simulation.
// Every building is a typed Vein graph node; Power, Water, Goods, and Commute
// propagate along explicit graph edges with zero floating-point drift.

export type BuildingKind =
  | 'home'
  | 'farm'
  | 'solar'
  | 'water'
  | 'factory'
  | 'market'
  | 'clinic'
  | 'park'

export type EdgeKind = 'power' | 'water' | 'goods' | 'commute'

export type CameraMode = 'blueprint' | 'city3d' | 'street'

export type LightingPreset = 'auto' | 'day' | 'sunset' | 'night'

export interface BuildingSpec {
  readonly kind: BuildingKind
  readonly label: string
  readonly shortCode: string
  readonly colorHex: string
  readonly buildCost: number
  readonly popCap: number
  readonly powerDelta: number
  readonly waterDelta: number
  readonly foodDelta: number
  readonly creditDelta: number
  readonly happinessDelta: number
}

export const BUILDING_SPECS: Readonly<Record<BuildingKind, BuildingSpec>> = {
  home: {
    kind: 'home',
    label: 'Home',
    shortCode: 'RES',
    colorHex: '#58C4DD',
    buildCost: 40,
    popCap: 14,
    powerDelta: -2,
    waterDelta: -2,
    foodDelta: -1,
    creditDelta: 2,
    happinessDelta: 1,
  },
  farm: {
    kind: 'farm',
    label: 'Farm',
    shortCode: 'AGR',
    colorHex: '#83C167',
    buildCost: 50,
    popCap: 2,
    powerDelta: -1,
    waterDelta: -3,
    foodDelta: 8,
    creditDelta: 3,
    happinessDelta: 2,
  },
  solar: {
    kind: 'solar',
    label: 'Solar Plant',
    shortCode: 'PWR',
    colorHex: '#F0AC5F',
    buildCost: 70,
    popCap: 0,
    powerDelta: 16,
    waterDelta: 0,
    foodDelta: 0,
    creditDelta: -1,
    happinessDelta: 1,
  },
  water: {
    kind: 'water',
    label: 'Water Tower',
    shortCode: 'H2O',
    colorHex: '#29ABCA',
    buildCost: 60,
    popCap: 0,
    powerDelta: -1,
    waterDelta: 22,
    foodDelta: 0,
    creditDelta: -1,
    happinessDelta: 1,
  },
  factory: {
    kind: 'factory',
    label: 'Factory',
    shortCode: 'FAB',
    colorHex: '#A57CE8',
    buildCost: 85,
    popCap: 0,
    powerDelta: -4,
    waterDelta: -2,
    foodDelta: 0,
    creditDelta: 12,
    happinessDelta: -2,
  },
  market: {
    kind: 'market',
    label: 'Market',
    shortCode: 'MKT',
    colorHex: '#F8C854',
    buildCost: 65,
    popCap: 2,
    powerDelta: -2,
    waterDelta: -1,
    foodDelta: -1,
    creditDelta: 8,
    happinessDelta: 5,
  },
  clinic: {
    kind: 'clinic',
    label: 'Clinic',
    shortCode: 'MED',
    colorHex: '#FC6255',
    buildCost: 90,
    popCap: 0,
    powerDelta: -3,
    waterDelta: -2,
    foodDelta: 0,
    creditDelta: -2,
    happinessDelta: 8,
  },
  park: {
    kind: 'park',
    label: 'Park',
    shortCode: 'PRK',
    colorHex: '#5CD693',
    buildCost: 35,
    popCap: 0,
    powerDelta: 0,
    waterDelta: -1,
    foodDelta: 0,
    creditDelta: 0,
    happinessDelta: 7,
  },
}

export const BUILDING_ORDER: readonly BuildingKind[] = [
  'home',
  'farm',
  'solar',
  'water',
  'factory',
  'market',
  'clinic',
  'park',
]

export const EDGE_COLORS: Readonly<Record<EdgeKind, string>> = {
  power: '#F0AC5F',
  water: '#58C4DD',
  goods: '#83C167',
  commute: '#A57CE8',
}

// Grid spans [-5..+5] in integer tile coordinates; tile x=0 and z=0 form the main illuminated boulevard.
export const GRID_MIN = -5
export const GRID_MAX = 5
export const TILE_WORLD_SIZE = 3.4

export interface BuildingNode {
  readonly id: number
  readonly kind: BuildingKind
  readonly gx: number
  readonly gz: number
  readonly heightTier: number
  readonly offline: boolean
  readonly powered: boolean
  readonly watered: boolean
  readonly bornTick: number
}

export interface CityEdge {
  readonly id: string
  readonly fromId: number
  readonly toId: number
  readonly kind: EdgeKind
  readonly active: boolean
  readonly bornTick: number
}

export interface CitizenAgent {
  readonly id: number
  readonly routeEdgeIds: readonly string[]
  readonly speedPermille: number // Integer progress per tick in [0..1000]
  readonly phasePermille: number
  readonly legIndex: number
  readonly roleTone: EdgeKind
}

export interface CityMetrics {
  readonly population: number
  readonly powerMw: number
  readonly powerDemandMw: number
  readonly waterMl: number
  readonly waterDemandMl: number
  readonly food: number
  readonly credits: number
  readonly happiness: number
  readonly dayTick: number
  readonly timeOfDayTicks: number // Integer 0..239 (day -> sunset -> night -> dawn)
  readonly brownoutCount: number
  readonly onlineSolars: number
  readonly totalSolars: number
}

export interface CityState {
  readonly nodes: readonly BuildingNode[]
  readonly edges: readonly CityEdge[]
  readonly citizens: readonly CitizenAgent[]
  readonly metrics: CityMetrics
  readonly nextNodeId: number
  readonly tickSeq: number
  readonly lastEvent: string
}

export function gridToWorld(gx: number, gz: number): { readonly x: number; readonly z: number } {
  return {
    x: gx * TILE_WORLD_SIZE,
    z: gz * TILE_WORLD_SIZE,
  }
}

export function isBoulevardTile(gx: number, gz: number): boolean {
  return gx === 0 || gz === 0
}

function manhattanDist(a: BuildingNode, b: BuildingNode): number {
  return Math.abs(a.gx - b.gx) + Math.abs(a.gz - b.gz)
}

function sqDist(a: BuildingNode, b: BuildingNode): number {
  const dx = a.gx - b.gx
  const dz = a.gz - b.gz
  return dx * dx + dz * dz
}

function nearestOfKind(
  node: BuildingNode,
  nodes: readonly BuildingNode[],
  kinds: readonly BuildingKind[],
  maxCount: number,
): readonly BuildingNode[] {
  const candidates = nodes
    .filter((other) => other.id !== node.id && kinds.includes(other.kind))
    .sort((a, b) => {
      const da = sqDist(node, a)
      const db = sqDist(node, b)
      if (da !== db) return da - db
      return a.id - b.id
    })
  return candidates.slice(0, maxCount)
}

function rebuildGraphAndMetrics(
  rawNodes: readonly BuildingNode[],
  prevMetrics: CityMetrics,
  tickSeq: number,
  prevBornEdges: ReadonlyMap<string, number>,
  lastEvent: string,
): CityState {
  // 1. Build clean typed infrastructure & commute edges.
  const edgeMap = new Map<string, CityEdge>()
  const addEdge = (fromId: number, toId: number, kind: EdgeKind, active: boolean) => {
    if (fromId === toId) return
    const key = `${kind}:${fromId}->${toId}`
    if (edgeMap.has(key)) return
    edgeMap.set(key, {
      id: key,
      fromId,
      toId,
      kind,
      active,
      bornTick: prevBornEdges.get(key) ?? tickSeq,
    })
  }

  const onlineSolars = rawNodes.filter((n) => n.kind === 'solar' && !n.offline)
  const totalSolars = rawNodes.filter((n) => n.kind === 'solar').length
  const onlineWaters = rawNodes.filter((n) => n.kind === 'water' && !n.offline)

  // Power edges: every Solar Plant connects to nearby consumers (within grid radius 6) & nearest substation peers.
  // Also every consumer links to its nearest Solar Plant so brownouts visibly trace back to the offline plant!
  for (const n of rawNodes) {
    if (n.kind === 'solar') continue
    const nearSolars = nearestOfKind(n, rawNodes, ['solar'], 1)
    for (const s of nearSolars) {
      addEdge(s.id, n.id, 'power', !s.offline)
    }
  }
  // Inter-solar backbone links for visual power grid clarity
  for (let i = 0; i < rawNodes.length; i++) {
    const a = rawNodes[i]
    if (!a || a.kind !== 'solar') continue
    const peer = nearestOfKind(a, rawNodes, ['solar'], 1)[0]
    if (peer && a.id < peer.id) {
      addEdge(a.id, peer.id, 'power', !a.offline && !peer.offline)
    }
  }

  // Water edges: Water Towers -> Farms, Homes, Clinics, Parks, Factories
  for (const n of rawNodes) {
    if (n.kind === 'water' || n.kind === 'solar') continue
    const nearW = nearestOfKind(n, rawNodes, ['water'], 1)
    for (const w of nearW) {
      addEdge(w.id, n.id, 'water', !w.offline)
    }
  }

  // Goods edges: Farm & Factory -> nearest Market; Market -> nearest Homes
  for (const n of rawNodes) {
    if (n.kind === 'farm' || n.kind === 'factory') {
      const m = nearestOfKind(n, rawNodes, ['market'], 1)[0]
      if (m) addEdge(n.id, m.id, 'goods', true)
    } else if (n.kind === 'market') {
      const homes = nearestOfKind(n, rawNodes, ['home'], 2)
      for (const h of homes) {
        addEdge(n.id, h.id, 'goods', true)
      }
    }
  }

  // Commute edges: Home -> Factory/Farm, Factory/Farm -> Market, Market -> Park, Park -> Home
  for (const n of rawNodes) {
    if (n.kind === 'home') {
      const work = nearestOfKind(n, rawNodes, ['factory', 'farm', 'clinic'], 1)[0]
      if (work) addEdge(n.id, work.id, 'commute', true)
      const park = nearestOfKind(n, rawNodes, ['park', 'market'], 1)[0]
      if (park) addEdge(n.id, park.id, 'commute', true)
    } else if (n.kind === 'market') {
      const park = nearestOfKind(n, rawNodes, ['park'], 1)[0]
      if (park) addEdge(n.id, park.id, 'commute', true)
    }
  }

  // 2. Compute integer Power & Water propagation (brownout cascade when Solar offline or overloaded!).
  let powerSupply = 0
  let powerDemand = 0
  let waterSupply = 0
  let waterDemand = 0
  for (const n of rawNodes) {
    const sp = BUILDING_SPECS[n.kind]
    if (sp.powerDelta > 0 && !n.offline) powerSupply += sp.powerDelta
    if (sp.powerDelta < 0) powerDemand += -sp.powerDelta
    if (sp.waterDelta > 0 && !n.offline) waterSupply += sp.waterDelta
    if (sp.waterDelta < 0) waterDemand += -sp.waterDelta
  }

  // Determine which nodes are powered:
  // A consumer is powered iff its assigned nearest Solar Plant is online AND grid supply covers its priority rank.
  const consumersByDist = rawNodes
    .filter((n) => BUILDING_SPECS[n.kind].powerDelta < 0)
    .map((n) => {
      const nearestOnline = onlineSolars
        .slice()
        .sort((a, b) => sqDist(n, a) - sqDist(n, b))[0]
      const assigned = nearestOfKind(n, rawNodes, ['solar'], 1)[0]
      const assignedOnline = assigned !== undefined && !assigned.offline
      const dist = nearestOnline ? manhattanDist(n, nearestOnline) : 999
      return { node: n, assignedOnline, dist }
    })
    .sort((a, b) => {
      if (a.assignedOnline !== b.assignedOnline) return a.assignedOnline ? -1 : 1
      if (a.dist !== b.dist) return a.dist - b.dist
      return a.node.id - b.node.id
    })

  const poweredSet = new Set<number>()
  let remainingMw = powerSupply
  for (const item of consumersByDist) {
    const need = -BUILDING_SPECS[item.node.kind].powerDelta
    if (item.assignedOnline && remainingMw >= need) {
      poweredSet.add(item.node.id)
      remainingMw -= need
    }
  }

  const wateredSet = new Set<number>()
  let remainingMl = waterSupply
  for (const n of rawNodes) {
    const need = -BUILDING_SPECS[n.kind].waterDelta
    if (need <= 0) {
      wateredSet.add(n.id)
    } else if (onlineWaters.length > 0 && remainingMl >= need) {
      wateredSet.add(n.id)
      remainingMl -= need
    }
  }

  const nodes: BuildingNode[] = rawNodes.map((n) => {
    const sp = BUILDING_SPECS[n.kind]
    const powered = sp.powerDelta >= 0 ? !n.offline : poweredSet.has(n.id)
    const watered = sp.waterDelta >= 0 ? !n.offline : wateredSet.has(n.id)
    return { ...n, powered, watered }
  })

  const nodeById = new Map<number, BuildingNode>()
  for (const n of nodes) nodeById.set(n.id, n)

  // Update edge active status based on live node power/water state!
  const edges: CityEdge[] = Array.from(edgeMap.values()).map((e) => {
    const a = nodeById.get(e.fromId)
    const b = nodeById.get(e.toId)
    if (!a || !b) return { ...e, active: false }
    if (e.kind === 'power') {
      return { ...e, active: !a.offline && b.powered }
    }
    if (e.kind === 'water') {
      return { ...e, active: !a.offline && b.watered }
    }
    return { ...e, active: a.powered && b.powered }
  })

  // 3. Pure integer aggregate city metrics (zero floating-point drift).
  let population = 0
  let foodNet = 0
  let happyBase = 58
  let brownoutCount = 0

  for (const n of nodes) {
    const sp = BUILDING_SPECS[n.kind]
    if (sp.powerDelta < 0 && !n.powered) {
      brownoutCount += 1
      happyBase -= 4
    }
    if (n.powered && n.watered) {
      population += sp.popCap
      foodNet += sp.foodDelta
      happyBase += sp.happinessDelta
    } else {
      population += Math.trunc(sp.popCap / 2)
    }
  }

  const happiness = Math.max(10, Math.min(100, happyBase))
  const food = Math.max(0, 60 + foodNet * 4)

  // 4. Spawn 68 deterministic autonomous citizens commuting along real graph edges!
  const citizens = buildCitizens(edges)

  const nextNodeId = nodes.reduce((m, n) => Math.max(m, n.id + 1), 1)
  return {
    nodes,
    edges,
    citizens,
    metrics: {
      population,
      powerMw: powerSupply,
      powerDemandMw: powerDemand,
      waterMl: waterSupply,
      waterDemandMl: waterDemand,
      food,
      credits: prevMetrics.credits,
      happiness,
      dayTick: prevMetrics.dayTick,
      timeOfDayTicks: prevMetrics.timeOfDayTicks,
      brownoutCount,
      onlineSolars: onlineSolars.length,
      totalSolars,
    },
    nextNodeId,
    tickSeq,
    lastEvent,
  }
}

function buildCitizens(edges: readonly CityEdge[]): readonly CitizenAgent[] {
  const commuteEdges = edges.filter((e) => e.kind === 'commute' || e.kind === 'goods')
  const pool = commuteEdges.length > 0 ? commuteEdges : edges
  if (pool.length === 0) return []

  // Build adjacency for multi-hop loops (Home -> Work -> Market -> Park -> Home)
  const outByNode = new Map<number, CityEdge[]>()
  for (const e of pool) {
    const list = outByNode.get(e.fromId) ?? []
    list.push(e)
    outByNode.set(e.fromId, list)
  }

  const agents: CitizenAgent[] = []
  const totalCitizens = 68
  for (let i = 0; i < totalCitizens; i++) {
    const startEdge = pool[i % pool.length]
    if (!startEdge) continue
    const route: string[] = [startEdge.id]
    let curNode = startEdge.toId
    for (let hop = 0; hop < 3; hop++) {
      const nexts = outByNode.get(curNode)
      if (!nexts || nexts.length === 0) break
      const pick = nexts[(i + hop) % nexts.length]
      if (!pick) break
      route.push(pick.id)
      curNode = pick.toId
    }
    const speedPermille = 16 + ((i * 7) % 15) // Integer 16..30 per sim tick
    const phasePermille = (i * 149) % 1000
    agents.push({
      id: i,
      routeEdgeIds: route,
      speedPermille,
      phasePermille,
      legIndex: i % route.length,
      roleTone: startEdge.kind,
    })
  }
  return agents
}

export function createInitialCity(): CityState {
  // Thoughtfully zoned 26-building living city leaving central avenue (gx=0, gz=0) open for Street Explorer!
  const seeds: readonly { readonly kind: BuildingKind; readonly gx: number; readonly gz: number; readonly h: number }[] = [
    // NW Quadrant — Clean Energy & Hydroponics + Residential Avenue Front
    { kind: 'solar', gx: -4, gz: -4, h: 1 },
    { kind: 'water', gx: -2, gz: -4, h: 2 },
    { kind: 'farm', gx: -4, gz: -2, h: 1 },
    { kind: 'home', gx: -1, gz: -4, h: 3 },
    { kind: 'home', gx: -1, gz: -2, h: 4 },
    { kind: 'park', gx: -2, gz: -2, h: 1 },
    { kind: 'market', gx: -1, gz: -1, h: 2 },

    // NE Quadrant — High-Rise Residences, Clinic & Civic Plaza
    { kind: 'home', gx: 1, gz: -4, h: 4 },
    { kind: 'clinic', gx: 3, gz: -4, h: 3 },
    { kind: 'home', gx: 1, gz: -2, h: 5 },
    { kind: 'park', gx: 2, gz: -2, h: 1 },
    { kind: 'home', gx: 4, gz: -2, h: 3 },
    { kind: 'market', gx: 1, gz: -1, h: 2 },
    { kind: 'solar', gx: 4, gz: -4, h: 1 },

    // SW Quadrant — Tech Fabrication, Water & Transit Hub
    { kind: 'factory', gx: -4, gz: 2, h: 2 },
    { kind: 'factory', gx: -2, gz: 3, h: 3 },
    { kind: 'home', gx: -1, gz: 1, h: 4 },
    { kind: 'home', gx: -1, gz: 3, h: 3 },
    { kind: 'farm', gx: -4, gz: 4, h: 1 },
    { kind: 'solar', gx: -2, gz: 5, h: 1 },

    // SE Quadrant — Downtown Towers, Market, Water Tower & Park
    { kind: 'home', gx: 1, gz: 1, h: 5 },
    { kind: 'park', gx: 2, gz: 1, h: 1 },
    { kind: 'home', gx: 1, gz: 3, h: 4 },
    { kind: 'factory', gx: 3, gz: 2, h: 2 },
    { kind: 'water', gx: 4, gz: 4, h: 2 },
    { kind: 'market', gx: 2, gz: 4, h: 2 },
  ]

  const nodes: BuildingNode[] = seeds.map((s, idx) => ({
    id: idx + 1,
    kind: s.kind,
    gx: s.gx,
    gz: s.gz,
    heightTier: s.h,
    offline: false,
    powered: true,
    watered: true,
    bornTick: 0,
  }))

  const initMetrics: CityMetrics = {
    population: 0,
    powerMw: 0,
    powerDemandMw: 0,
    waterMl: 0,
    waterDemandMl: 0,
    food: 80,
    credits: 420,
    happiness: 84,
    dayTick: 1,
    timeOfDayTicks: 152, // Dramatic luminous twilight/night where glowing windows & arcs shine!
    brownoutCount: 0,
    onlineSolars: 3,
    totalSolars: 3,
  }

  return rebuildGraphAndMetrics(
    nodes,
    initMetrics,
    0,
    new Map(),
    '26 building nodes online · 68 citizens commuting across 4 typed utility networks',
  )
}

/** Deterministic integer simulation tick (zero floating-point state drift). */
export function stepCityTick(state: CityState, advanceClock: boolean): CityState {
  const nextTickSeq = state.tickSeq + 1
  const nextTime = advanceClock ? (state.metrics.timeOfDayTicks + 1) % 240 : state.metrics.timeOfDayTicks
  const wrappedDay = advanceClock && nextTime === 0
  const nextDay = wrappedDay ? state.metrics.dayTick + 1 : state.metrics.dayTick

  // Integer credit income every 12 ticks from powered buildings.
  let nextCredits = state.metrics.credits
  if (nextTickSeq % 12 === 0) {
    let delta = 0
    for (const n of state.nodes) {
      if (n.powered) delta += BUILDING_SPECS[n.kind].creditDelta
    }
    nextCredits = Math.max(0, nextCredits + delta)
  }

  // Advance all 68 citizens using pure integer permille arithmetic [0..999].
  const citizens: CitizenAgent[] = state.citizens.map((a) => {
    const raw = a.phasePermille + a.speedPermille
    if (raw >= 1000) {
      return {
        ...a,
        phasePermille: raw - 1000,
        legIndex: (a.legIndex + 1) % Math.max(1, a.routeEdgeIds.length),
      }
    }
    return { ...a, phasePermille: raw }
  })

  return {
    ...state,
    citizens,
    tickSeq: nextTickSeq,
    metrics: {
      ...state.metrics,
      credits: nextCredits,
      dayTick: nextDay,
      timeOfDayTicks: nextTime,
    },
  }
}

export function placeBuildingNode(
  state: CityState,
  kind: BuildingKind,
  gx: number,
  gz: number,
): CityState {
  if (gx < GRID_MIN || gx > GRID_MAX || gz < GRID_MIN || gz > GRID_MAX) return state
  if (isBoulevardTile(gx, gz)) return state
  if (state.nodes.some((n) => n.gx === gx && n.gz === gz)) return state

  const spec = BUILDING_SPECS[kind]
  const nextCredits = Math.max(0, state.metrics.credits - spec.buildCost)
  const heightTier =
    kind === 'home'
      ? 2 + ((Math.abs(gx * 3 + gz * 5) + state.nextNodeId) % 4)
      : kind === 'factory' || kind === 'clinic'
        ? 2 + (state.nextNodeId % 2)
        : 1

  const prevBorn = new Map<string, number>()
  for (const e of state.edges) prevBorn.set(e.id, e.bornTick)

  const newNode: BuildingNode = {
    id: state.nextNodeId,
    kind,
    gx,
    gz,
    heightTier,
    offline: false,
    powered: true,
    watered: true,
    bornTick: state.tickSeq + 1,
  }

  return rebuildGraphAndMetrics(
    [...state.nodes, newNode],
    { ...state.metrics, credits: nextCredits },
    state.tickSeq + 1,
    prevBorn,
    `Placed ${spec.label} at (${gx}, ${gz}) · auto-wired to nearby infrastructure`,
  )
}

export function toggleNodeOffline(state: CityState, nodeId: number): CityState {
  const target = state.nodes.find((n) => n.id === nodeId)
  if (!target) return state
  if (target.kind !== 'solar' && target.kind !== 'water') return state

  const prevBorn = new Map<string, number>()
  for (const e of state.edges) prevBorn.set(e.id, e.bornTick)

  const nextOffline = !target.offline
  const nextNodes = state.nodes.map((n) => (n.id === nodeId ? { ...n, offline: nextOffline } : n))
  const label = BUILDING_SPECS[target.kind].label
  const msg = nextOffline
    ? `${label} #${nodeId} switched OFFLINE · brownout cascading across grid`
    : `${label} #${nodeId} restored ONLINE · power & utility edges re-energized`

  return rebuildGraphAndMetrics(nextNodes, state.metrics, state.tickSeq + 1, prevBorn, msg)
}

export function setLightingTicks(state: CityState, preset: LightingPreset): CityState {
  if (preset === 'auto') return state
  const targetTicks = preset === 'day' ? 48 : preset === 'sunset' ? 116 : 168
  return {
    ...state,
    metrics: {
      ...state.metrics,
      timeOfDayTicks: targetTicks,
    },
  }
}
