// Unified Vein City Graph & BFS Utility Flow Engine.
// Every building is a Vein node; every Road, PowerLine, and WaterPipe is a Vein edge.

export type BuildingKind =
  | 'House'
  | 'Apartment'
  | 'Skyscraper'
  | 'PowerPlant'
  | 'Substation'
  | 'WaterTower'
  | 'Factory'
  | 'Park'
  | 'RoadHub'

export type InfraKind = 'Road' | 'PowerLine' | 'WaterPipe'

export type ViewMode = '3d' | 'xray' | 'blueprint'

export type HarborTheme = 'blood' | 'ocean'

export interface CityNode {
  id: number
  kind: BuildingKind
  label: string
  x: number
  z: number
  level: number
  powered: boolean
  watered: boolean
  roadConnected: boolean
  population: number
  happiness: number
  placedAt: number
}

export interface CityEdge {
  id: number
  src: number
  dst: number
  kind: InfraKind
  active: boolean
  load: number
}

export interface CityStats {
  tick: number
  population: number
  treasury: number
  netIncome: number
  powerSupplyMw: number
  powerDemandMw: number
  waterSupply: number
  waterDemand: number
  happinessPct: number
  nodeCount: number
  edgeCount: number
  blackoutCount: number
}

export interface CityState {
  nodes: CityNode[]
  edges: CityEdge[]
  stats: CityStats
  nextNodeId: number
  nextEdgeId: number
  bridgeEdgeId: number | null
}

export interface BuildingSpec {
  cost: number
  upgradeCost: number
  radius: number
  powerSupply: number
  powerDemand: number
  waterSupply: number
  waterDemand: number
  basePop: number
  maxPop: number
  taxPerPop: number
  jobs: number
  happinessBonus: number
  needsPower: boolean
  needsWater: boolean
  colorHex: string
  shortLabel: string
}

export const BUILDING_SPECS: Record<BuildingKind, BuildingSpec> = {
  House: {
    cost: 120,
    upgradeCost: 220,
    radius: 2.3,
    powerSupply: 0,
    powerDemand: 4,
    waterSupply: 0,
    waterDemand: 4,
    basePop: 14,
    maxPop: 24,
    taxPerPop: 1.6,
    jobs: 0,
    happinessBonus: 0,
    needsPower: true,
    needsWater: true,
    colorHex: '#f4c27f',
    shortLabel: 'HOUSE',
  },
  Apartment: {
    cost: 280,
    upgradeCost: 480,
    radius: 2.7,
    powerSupply: 0,
    powerDemand: 10,
    waterSupply: 0,
    waterDemand: 9,
    basePop: 42,
    maxPop: 72,
    taxPerPop: 1.8,
    jobs: 0,
    happinessBonus: 0,
    needsPower: true,
    needsWater: true,
    colorHex: '#f08a5d',
    shortLabel: 'APARTMENT',
  },
  Skyscraper: {
    cost: 650,
    upgradeCost: 0,
    radius: 3.1,
    powerSupply: 0,
    powerDemand: 24,
    waterSupply: 0,
    waterDemand: 20,
    basePop: 120,
    maxPop: 210,
    taxPerPop: 2.3,
    jobs: 0,
    happinessBonus: 2,
    needsPower: true,
    needsWater: true,
    colorHex: '#e01e3c',
    shortLabel: 'SKYSCRAPER',
  },
  PowerPlant: {
    cost: 400,
    upgradeCost: 0,
    radius: 3.8,
    powerSupply: 180,
    powerDemand: 0,
    waterSupply: 0,
    waterDemand: 6,
    basePop: 0,
    maxPop: 0,
    taxPerPop: 0,
    jobs: 25,
    happinessBonus: -4,
    needsPower: false,
    needsWater: false,
    colorHex: '#f7091d',
    shortLabel: 'POWER PLANT',
  },
  Substation: {
    cost: 160,
    upgradeCost: 0,
    radius: 2.2,
    powerSupply: 0,
    powerDemand: 2,
    waterSupply: 0,
    waterDemand: 0,
    basePop: 0,
    maxPop: 0,
    taxPerPop: 0,
    jobs: 4,
    happinessBonus: -1,
    needsPower: true,
    needsWater: false,
    colorHex: '#ff4d6d',
    shortLabel: 'SUBSTATION',
  },
  WaterTower: {
    cost: 280,
    upgradeCost: 0,
    radius: 2.5,
    powerSupply: 0,
    powerDemand: 5,
    waterSupply: 160,
    waterDemand: 0,
    basePop: 0,
    maxPop: 0,
    taxPerPop: 0,
    jobs: 6,
    happinessBonus: 1,
    needsPower: false,
    needsWater: false,
    colorHex: '#26c6da',
    shortLabel: 'WATER TOWER',
  },
  Factory: {
    cost: 320,
    upgradeCost: 0,
    radius: 3.3,
    powerSupply: 0,
    powerDemand: 16,
    waterSupply: 0,
    waterDemand: 10,
    basePop: 0,
    maxPop: 0,
    taxPerPop: 0,
    jobs: 60,
    happinessBonus: -5,
    needsPower: true,
    needsWater: true,
    colorHex: '#f59e0b',
    shortLabel: 'FACTORY',
  },
  Park: {
    cost: 150,
    upgradeCost: 0,
    radius: 2.6,
    powerSupply: 0,
    powerDemand: 2,
    waterSupply: 0,
    waterDemand: 4,
    basePop: 0,
    maxPop: 0,
    taxPerPop: 0,
    jobs: 4,
    happinessBonus: 14,
    needsPower: false,
    needsWater: false,
    colorHex: '#ef476f',
    shortLabel: 'PARK',
  },
  RoadHub: {
    cost: 80,
    upgradeCost: 0,
    radius: 1.9,
    powerSupply: 0,
    powerDemand: 1,
    waterSupply: 0,
    waterDemand: 0,
    basePop: 0,
    maxPop: 0,
    taxPerPop: 0,
    jobs: 0,
    happinessBonus: 0,
    needsPower: false,
    needsWater: false,
    colorHex: '#f0b44c',
    shortLabel: 'ROAD HUB',
  },
}

export const ISLAND_HALF = 25.5

export function dist2d(ax: number, az: number, bx: number, bz: number): number {
  const dx = ax - bx
  const dz = az - bz
  return Math.hypot(dx, dz)
}

function buildAdjacency(nodes: CityNode[], edges: CityEdge[], kind: InfraKind): Map<number, number[]> {
  const adj = new Map<number, number[]>()
  for (const n of nodes) {
    adj.set(n.id, [])
  }
  for (const e of edges) {
    if (e.kind !== kind) continue
    adj.get(e.src)?.push(e.dst)
    adj.get(e.dst)?.push(e.src)
  }
  return adj
}

/**
 * Real BFS/wavefront utility flow solver over the Vein city graph.
 * Computes capacity-aware power propagation, water propagation, road reachability,
 * blackout count, happiness, and population/treasury metrics.
 */
export function solveCityUtilities(state: CityState, advanceEconomy: boolean): CityState {
  const nodes = state.nodes.map((n) => ({ ...n }))
  const edges = state.edges.map((e) => ({ ...e }))
  const nodeById = new Map<number, CityNode>()
  for (const n of nodes) {
    nodeById.set(n.id, n)
  }

  // 1. Power BFS from all PowerPlants over PowerLine edges with MW capacity budget.
  const powerAdj = buildAdjacency(nodes, edges, 'PowerLine')
  let totalPowerSupply = 0
  let totalPowerDemand = 0
  const powerVisited = new Set<number>()
  const powerQueue: number[] = []

  for (const n of nodes) {
    const spec = BUILDING_SPECS[n.kind]
    totalPowerSupply += spec.powerSupply
    totalPowerDemand += spec.powerDemand
    n.powered = false
    if (n.kind === 'PowerPlant') {
      n.powered = true
      powerVisited.add(n.id)
      powerQueue.push(n.id)
    }
  }

  let remainingMw = totalPowerSupply
  let qHead = 0
  while (qHead < powerQueue.length) {
    const curId = powerQueue[qHead]
    qHead += 1
    if (curId === undefined) continue
    const neighbors = powerAdj.get(curId) ?? []
    for (const nextId of neighbors) {
      if (powerVisited.has(nextId)) continue
      const target = nodeById.get(nextId)
      if (!target) continue
      const demand = BUILDING_SPECS[target.kind].powerDemand
      if (demand <= remainingMw) {
        remainingMw -= demand
        target.powered = true
        powerVisited.add(nextId)
        powerQueue.push(nextId)
      }
    }
  }

  // 2. Water BFS from all WaterTowers over WaterPipe edges with capacity budget.
  const waterAdj = buildAdjacency(nodes, edges, 'WaterPipe')
  let totalWaterSupply = 0
  let totalWaterDemand = 0
  const waterVisited = new Set<number>()
  const waterQueue: number[] = []

  for (const n of nodes) {
    const spec = BUILDING_SPECS[n.kind]
    totalWaterSupply += spec.waterSupply
    totalWaterDemand += spec.waterDemand
    n.watered = false
    if (n.kind === 'WaterTower') {
      n.watered = true
      waterVisited.add(n.id)
      waterQueue.push(n.id)
    }
  }

  let remainingWater = totalWaterSupply
  qHead = 0
  while (qHead < waterQueue.length) {
    const curId = waterQueue[qHead]
    qHead += 1
    if (curId === undefined) continue
    const neighbors = waterAdj.get(curId) ?? []
    for (const nextId of neighbors) {
      if (waterVisited.has(nextId)) continue
      const target = nodeById.get(nextId)
      if (!target) continue
      const demand = BUILDING_SPECS[target.kind].waterDemand
      if (demand <= remainingWater) {
        remainingWater -= demand
        target.watered = true
        waterVisited.add(nextId)
        waterQueue.push(nextId)
      }
    }
  }

  // 3. Road reachability BFS from RoadHubs & Factories.
  const roadAdj = buildAdjacency(nodes, edges, 'Road')
  const roadVisited = new Set<number>()
  const roadQueue: number[] = []
  for (const n of nodes) {
    n.roadConnected = false
    if (n.kind === 'RoadHub' || n.kind === 'Factory') {
      n.roadConnected = true
      roadVisited.add(n.id)
      roadQueue.push(n.id)
    }
  }
  qHead = 0
  while (qHead < roadQueue.length) {
    const curId = roadQueue[qHead]
    qHead += 1
    if (curId === undefined) continue
    const neighbors = roadAdj.get(curId) ?? []
    for (const nextId of neighbors) {
      if (roadVisited.has(nextId)) continue
      const target = nodeById.get(nextId)
      if (!target) continue
      target.roadConnected = true
      roadVisited.add(nextId)
      roadQueue.push(nextId)
    }
  }

  // 4. Update edge energized / active states.
  for (const e of edges) {
    const a = nodeById.get(e.src)
    const b = nodeById.get(e.dst)
    if (!a || !b) {
      e.active = false
      e.load = 0
      continue
    }
    if (e.kind === 'PowerLine') {
      e.active = a.powered && b.powered
      e.load = e.active ? Math.min(1, totalPowerDemand / Math.max(1, totalPowerSupply)) : 0
    } else if (e.kind === 'WaterPipe') {
      e.active = a.watered && b.watered
      e.load = e.active ? Math.min(1, totalWaterDemand / Math.max(1, totalWaterSupply)) : 0
    } else {
      e.active = a.roadConnected && b.roadConnected
      e.load = e.active ? 0.75 : 0
    }
  }

  // 5. Park proximity + pollution + blackout happiness & economy update.
  const parks = nodes.filter((n) => n.kind === 'Park')
  const polluters = nodes.filter((n) => n.kind === 'Factory' || n.kind === 'PowerPlant')

  let population = 0
  let blackoutCount = 0
  let happinessSum = 0
  let happySubjects = 0
  let grossTax = 0
  let maintenance = 0

  for (const n of nodes) {
    const spec = BUILDING_SPECS[n.kind]
    if (spec.needsPower && !n.powered) {
      blackoutCount += 1
    }

    let localHappy = 74
    if (spec.needsPower) {
      localHappy += n.powered ? 10 : -46
    }
    if (spec.needsWater) {
      localHappy += n.watered ? 8 : -28
    }
    if (n.roadConnected) {
      localHappy += 6
    } else if (spec.basePop > 0) {
      localHappy -= 15
    }

    for (const p of parks) {
      const d = dist2d(n.x, n.z, p.x, p.z)
      if (d < 13) localHappy += 12
    }
    for (const f of polluters) {
      const d = dist2d(n.x, n.z, f.x, f.z)
      if (d < 9 && spec.basePop > 0) localHappy -= 10
    }
    n.happiness = Math.max(5, Math.min(100, localHappy))

    if (spec.basePop > 0) {
      if (advanceEconomy) {
        if (n.powered && n.watered && n.roadConnected) {
          n.population = Math.min(spec.maxPop, n.population + Math.max(1, Math.round((spec.maxPop - n.population) * 0.12)))
        } else {
          n.population = Math.max(Math.round(spec.basePop * 0.35), n.population - 2)
        }
      }
      population += n.population
      grossTax += Math.round(n.population * spec.taxPerPop * (n.powered ? 1 : 0.2))
      happinessSum += n.happiness
      happySubjects += 1
    } else if (n.kind === 'Factory') {
      grossTax += n.powered && n.watered && n.roadConnected ? 52 : 8
      maintenance += 14
    } else if (n.kind === 'PowerPlant') {
      maintenance += 28
    } else if (n.kind === 'WaterTower') {
      maintenance += 16
    } else if (n.kind === 'Park') {
      maintenance += 8
    }
  }

  const netIncome = grossTax - maintenance
  const happinessPct = happySubjects > 0 ? Math.round(happinessSum / happySubjects) : 100
  const nextTick = advanceEconomy ? state.stats.tick + 1 : state.stats.tick
  const nextTreasury = advanceEconomy ? state.stats.treasury + netIncome : state.stats.treasury

  return {
    ...state,
    nodes,
    edges,
    stats: {
      tick: nextTick,
      population,
      treasury: nextTreasury,
      netIncome,
      powerSupplyMw: totalPowerSupply,
      powerDemandMw: totalPowerDemand,
      waterSupply: totalWaterSupply,
      waterDemand: totalWaterDemand,
      happinessPct,
      nodeCount: nodes.length,
      edgeCount: edges.length,
      blackoutCount,
    },
  }
}

export function canPlaceBuilding(
  state: CityState,
  kind: BuildingKind,
  x: number,
  z: number,
): { ok: true } | { ok: false; reason: string } {
  const spec = BUILDING_SPECS[kind]
  if (Math.abs(x) > ISLAND_HALF - spec.radius || Math.abs(z) > ISLAND_HALF - spec.radius) {
    return { ok: false, reason: 'Outside island seawall' }
  }
  if (state.stats.treasury < spec.cost) {
    return { ok: false, reason: `Need $${spec.cost}` }
  }
  for (const n of state.nodes) {
    const minDist = spec.radius + BUILDING_SPECS[n.kind].radius + 0.55
    if (dist2d(x, z, n.x, n.z) < minDist) {
      return { ok: false, reason: `Too close to ${n.label}` }
    }
  }
  return { ok: true }
}

function hasEdge(edges: CityEdge[], a: number, b: number, kind: InfraKind): boolean {
  return edges.some(
    (e) => e.kind === kind && ((e.src === a && e.dst === b) || (e.src === b && e.dst === a)),
  )
}

function findNearestNode(
  nodes: CityNode[],
  x: number,
  z: number,
  excludeId: number,
  predicate: (n: CityNode) => boolean,
  maxDist: number,
): CityNode | null {
  let best: CityNode | null = null
  let bestD = maxDist
  for (const n of nodes) {
    if (n.id === excludeId || !predicate(n)) continue
    const d = dist2d(x, z, n.x, n.z)
    if (d < bestD) {
      bestD = d
      best = n
    }
  }
  return best
}

export function placeBuilding(
  state: CityState,
  kind: BuildingKind,
  x: number,
  z: number,
): { state: CityState; nodeId: number } | { error: string } {
  const check = canPlaceBuilding(state, kind, x, z)
  if (!check.ok) {
    return { error: check.reason }
  }
  const spec = BUILDING_SPECS[kind]
  const id = state.nextNodeId
  const level = kind === 'Skyscraper' ? 3 : kind === 'Apartment' ? 2 : 1
  const newNode: CityNode = {
    id,
    kind,
    label: `${spec.shortLabel} #${id}`,
    x,
    z,
    level,
    powered: false,
    watered: false,
    roadConnected: false,
    population: spec.basePop,
    happiness: 80,
    placedAt: performance.now(),
  }

  const nextNodes = [...state.nodes, newNode]
  const nextEdges = [...state.edges]
  let nextEdgeId = state.nextEdgeId

  const addAutoEdge = (target: CityNode | null, edgeKind: InfraKind): void => {
    if (!target || hasEdge(nextEdges, id, target.id, edgeKind)) return
    nextEdges.push({
      id: nextEdgeId,
      src: target.id,
      dst: id,
      kind: edgeKind,
      active: true,
      load: 0.5,
    })
    nextEdgeId += 1
  }

  // Auto-wire nearest road, power, and water nodes so building feels instant & tactile.
  const nearRoad =
    findNearestNode(state.nodes, x, z, id, (n) => n.kind === 'RoadHub', 18) ??
    findNearestNode(state.nodes, x, z, id, (n) => n.roadConnected, 16)
  addAutoEdge(nearRoad, 'Road')

  if (kind === 'PowerPlant' || kind === 'Substation') {
    const nearSub = findNearestNode(state.nodes, x, z, id, (n) => n.kind === 'Substation' || n.kind === 'PowerPlant', 22)
    addAutoEdge(nearSub, 'PowerLine')
  } else {
    const nearPower =
      findNearestNode(state.nodes, x, z, id, (n) => (n.kind === 'Substation' || n.kind === 'PowerPlant') && n.powered, 20) ??
      findNearestNode(state.nodes, x, z, id, (n) => n.powered, 16)
    addAutoEdge(nearPower, 'PowerLine')
  }

  if (kind === 'WaterTower') {
    const nearAny = findNearestNode(state.nodes, x, z, id, () => true, 18)
    addAutoEdge(nearAny, 'WaterPipe')
  } else if (spec.needsWater || kind === 'Park') {
    const nearWater =
      findNearestNode(state.nodes, x, z, id, (n) => n.kind === 'WaterTower', 24) ??
      findNearestNode(state.nodes, x, z, id, (n) => n.watered, 16)
    addAutoEdge(nearWater, 'WaterPipe')
  }

  const draft: CityState = {
    ...state,
    nodes: nextNodes,
    edges: nextEdges,
    nextNodeId: id + 1,
    nextEdgeId,
    stats: {
      ...state.stats,
      treasury: state.stats.treasury - spec.cost,
    },
  }
  return { state: solveCityUtilities(draft, false), nodeId: id }
}

export function connectInfra(
  state: CityState,
  srcId: number,
  dstId: number,
  kind: InfraKind,
): { state: CityState; edgeId: number } | { error: string } {
  if (srcId === dstId) return { error: 'Cannot connect node to itself' }
  if (hasEdge(state.edges, srcId, dstId, kind)) {
    return { error: `${kind} already connects these nodes` }
  }
  const edgeId = state.nextEdgeId
  const draft: CityState = {
    ...state,
    edges: [...state.edges, { id: edgeId, src: srcId, dst: dstId, kind, active: true, load: 0.5 }],
    nextEdgeId: edgeId + 1,
    stats: { ...state.stats, treasury: Math.max(0, state.stats.treasury - 15) },
  }
  return { state: solveCityUtilities(draft, false), edgeId }
}

export function cutInfra(state: CityState, edgeId: number): CityState {
  const nextEdges = state.edges.filter((e) => e.id !== edgeId)
  if (nextEdges.length === state.edges.length) return state
  const draft: CityState = {
    ...state,
    edges: nextEdges,
    bridgeEdgeId: state.bridgeEdgeId === edgeId ? null : state.bridgeEdgeId,
  }
  return solveCityUtilities(draft, false)
}

export function upgradeBuilding(
  state: CityState,
  nodeId: number,
): { state: CityState } | { error: string } {
  const target = state.nodes.find((n) => n.id === nodeId)
  if (!target) return { error: 'Node not found' }
  const nextKind: BuildingKind | null =
    target.kind === 'House' ? 'Apartment' : target.kind === 'Apartment' ? 'Skyscraper' : null
  if (!nextKind) return { error: `${target.kind} is already max tier` }
  if (!target.powered) return { error: 'Restore power before upgrading' }
  const cost = BUILDING_SPECS[target.kind].upgradeCost
  if (state.stats.treasury < cost) return { error: `Need $${cost} to upgrade` }

  const nextSpec = BUILDING_SPECS[nextKind]
  const nextNodes = state.nodes.map((n) =>
    n.id === nodeId
      ? {
          ...n,
          kind: nextKind,
          label: `${nextSpec.shortLabel} #${n.id}`,
          level: n.level + 1,
          population: Math.max(n.population, nextSpec.basePop),
          placedAt: performance.now(),
        }
      : n,
  )
  const draft: CityState = {
    ...state,
    nodes: nextNodes,
    stats: { ...state.stats, treasury: state.stats.treasury - cost },
  }
  return { state: solveCityUtilities(draft, false) }
}

export function demolishBuilding(state: CityState, nodeId: number): CityState {
  const nextNodes = state.nodes.filter((n) => n.id !== nodeId)
  const nextEdges = state.edges.filter((e) => e.src !== nodeId && e.dst !== nodeId)
  return solveCityUtilities({ ...state, nodes: nextNodes, edges: nextEdges }, false)
}

/**
 * Starter city: VEIN METROPOLIS — 24 interconnected buildings across Utility Ridge,
 * Downtown Core, East Residential Terraces (fed via one dramatic Bridge PowerLine!),
 * and Southwest Industrial Docks.
 */
export function createVeinMetropolis(): CityState {
  const nodes: CityNode[] = []
  const edges: CityEdge[] = []
  let nextNodeId = 1
  let nextEdgeId = 1

  const addNode = (kind: BuildingKind, x: number, z: number, customLabel?: string): number => {
    const spec = BUILDING_SPECS[kind]
    const id = nextNodeId
    nextNodeId += 1
    nodes.push({
      id,
      kind,
      label: customLabel ?? `${spec.shortLabel} #${id}`,
      x,
      z,
      level: kind === 'Skyscraper' ? 3 : kind === 'Apartment' ? 2 : 1,
      powered: true,
      watered: true,
      roadConnected: true,
      population: Math.round((spec.basePop + spec.maxPop) * 0.5),
      happiness: 86,
      placedAt: 0,
    })
    return id
  }

  const addEdge = (src: number, dst: number, kind: InfraKind): number => {
    const id = nextEdgeId
    nextEdgeId += 1
    edges.push({ id, src, dst, kind, active: true, load: 0.5 })
    return id
  }

  // West Utility Ridge
  const plant = addNode('PowerPlant', -17, -13, 'ARTERIAL CORE PLANT')
  const subW = addNode('Substation', -10, -7, 'WEST SUBSTATION')
  const water = addNode('WaterTower', -17, -2, 'RESERVOIR TOWER')

  // Downtown Core
  const hubC = addNode('RoadHub', -2, -2, 'CENTRAL PLAZA HUB')
  const hubN = addNode('RoadHub', -2, -13, 'NORTH GATE HUB')
  const hubS = addNode('RoadHub', -2, 10, 'HARBOR SOUTH HUB')
  const spire = addNode('Skyscraper', -1, -7.5, 'VEIN CITADEL SPIRE')
  const apt1 = addNode('Apartment', -7.5, 2.5, 'CRIMSON TERRACE')
  const apt2 = addNode('Apartment', 3.5, -13, 'OBSIDIAN LOFTS')
  const parkC = addNode('Park', -8.5, -15, 'BLOODWOOD PARK')

  // East Residential Terraces (powered exclusively across the single East Bridge PowerLine!)
  const subE = addNode('Substation', 7.5, -2, 'EAST GRID SUBSTATION')
  const hubE = addNode('RoadHub', 13, -2, 'EAST AVENUE HUB')
  const h1 = addNode('House', 12, -10.5, 'VILLA NORTH-1')
  const h2 = addNode('House', 18.5, -9.5, 'VILLA NORTH-2')
  const h3 = addNode('House', 19.5, -2, 'VILLA HARBOR')
  const h4 = addNode('House', 12, 5.5, 'VILLA SOUTH-1')
  const h5 = addNode('House', 18.5, 6.5, 'VILLA SOUTH-2')
  const h6 = addNode('House', 16.5, 14, 'BAYSIDE COTTAGE')
  const aptE = addNode('Apartment', 6.5, 8.5, 'EASTVIEW HEIGHTS')
  const parkE = addNode('Park', 16.5, -16, 'SCARLET GARDENS')

  // Southwest Industrial Docks
  const hubI = addNode('RoadHub', -12, 11, 'FOUNDRY DOCK HUB')
  const f1 = addNode('Factory', -18.5, 8, 'SILICON FOUNDRY A')
  const f2 = addNode('Factory', -17.5, 16.5, 'CIRCUIT WORKS B')
  const f3 = addNode('Factory', -8.5, 17.5, 'TURBINE PLANT C')

  // === PowerLine Grid ===
  addEdge(plant, subW, 'PowerLine')
  addEdge(subW, spire, 'PowerLine')
  addEdge(subW, apt1, 'PowerLine')
  addEdge(subW, apt2, 'PowerLine')
  addEdge(subW, f1, 'PowerLine')
  addEdge(f1, f2, 'PowerLine')
  addEdge(f2, f3, 'PowerLine')

  // The dramatic single-span East Grid Bridge PowerLine — severing this triggers an instant East blackout!
  const bridgeEdgeId = addEdge(subW, subE, 'PowerLine')
  addEdge(subE, h1, 'PowerLine')
  addEdge(h1, h2, 'PowerLine')
  addEdge(subE, h3, 'PowerLine')
  addEdge(subE, h4, 'PowerLine')
  addEdge(h4, h5, 'PowerLine')
  addEdge(h5, h6, 'PowerLine')
  addEdge(subE, aptE, 'PowerLine')

  // === WaterPipe Network ===
  addEdge(water, hubC, 'WaterPipe')
  addEdge(water, apt1, 'WaterPipe')
  addEdge(water, f1, 'WaterPipe')
  addEdge(f1, f2, 'WaterPipe')
  addEdge(f2, f3, 'WaterPipe')
  addEdge(hubC, spire, 'WaterPipe')
  addEdge(spire, apt2, 'WaterPipe')
  addEdge(hubC, subE, 'WaterPipe')
  addEdge(subE, h1, 'WaterPipe')
  addEdge(h1, h2, 'WaterPipe')
  addEdge(subE, h3, 'WaterPipe')
  addEdge(subE, h4, 'WaterPipe')
  addEdge(h4, h5, 'WaterPipe')
  addEdge(h5, h6, 'WaterPipe')
  addEdge(subE, aptE, 'WaterPipe')

  // === Road Network (carries live animated traffic vehicles!) ===
  addEdge(hubN, hubC, 'Road')
  addEdge(hubC, hubS, 'Road')
  addEdge(hubC, hubE, 'Road')
  addEdge(hubS, hubI, 'Road')
  addEdge(hubN, parkC, 'Road')
  addEdge(hubN, apt2, 'Road')
  addEdge(hubN, plant, 'Road')
  addEdge(hubC, spire, 'Road')
  addEdge(hubC, apt1, 'Road')
  addEdge(hubC, water, 'Road')
  addEdge(hubE, subE, 'Road')
  addEdge(hubE, h1, 'Road')
  addEdge(hubE, h2, 'Road')
  addEdge(hubE, h3, 'Road')
  addEdge(hubE, h4, 'Road')
  addEdge(hubE, h5, 'Road')
  addEdge(h5, h6, 'Road')
  addEdge(hubE, parkE, 'Road')
  addEdge(hubS, aptE, 'Road')
  addEdge(hubI, f1, 'Road')
  addEdge(hubI, f2, 'Road')
  addEdge(hubI, f3, 'Road')

  const initial: CityState = {
    nodes,
    edges,
    nextNodeId,
    nextEdgeId,
    bridgeEdgeId,
    stats: {
      tick: 1,
      population: 0,
      treasury: 2400,
      netIncome: 0,
      powerSupplyMw: 0,
      powerDemandMw: 0,
      waterSupply: 0,
      waterDemand: 0,
      happinessPct: 90,
      nodeCount: nodes.length,
      edgeCount: edges.length,
      blackoutCount: 0,
    },
  }
  return solveCityUtilities(initial, false)
}
