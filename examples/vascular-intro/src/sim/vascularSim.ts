// 3D vascular hub physics, 72 BPM physiological lub-dub cardiac peristalsis, and Manim smooth easing.

export interface VascularNodeDef {
  readonly id: string
  readonly name: string
  readonly symbol: string
  readonly pressureLabel: string
  readonly accentHex: string
  readonly restX: number
  readonly restY: number
  readonly restZ: number
  readonly radius: number
  readonly phaseDelay: number
  readonly isFocalReticle?: boolean
}

export interface VascularEdgeDef {
  readonly id: string
  readonly from: number
  readonly to: number
  readonly baseThickness: number
  readonly bowX: number
  readonly bowY: number
  readonly bowZ: number
  readonly label: string
  readonly isPrimaryHero?: boolean
}

export interface SimNode {
  readonly def: VascularNodeDef
  x: number
  y: number
  z: number
  vx: number
  vy: number
  pulse: number
}

export interface SimTendril {
  readonly def: VascularEdgeDef
  readonly restLen: number
  stretchRatio: number
  pulsePos: number
}

export interface VascularSimState {
  readonly nodes: SimNode[]
  readonly tendrils: SimTendril[]
  timeSec: number
  bpm: number
  draggedIndex: number | null
  dragTargetX: number
  dragTargetY: number
}

// 6 Hero 3D Arterial Hubs matching the cinematic edge-to-edge macro composition
export const VASCULAR_NODES: readonly VascularNodeDef[] = [
  {
    id: 'aortic',
    name: 'Aortic Arch',
    symbol: 'A₀',
    pressureLabel: '122/80 mmHg',
    accentHex: '#FC6255',
    restX: -1.82,
    restY: 0.78,
    restZ: 0.18,
    radius: 0.42,
    phaseDelay: 0.0,
  },
  {
    id: 'thoracic',
    name: 'Thoracic Trunk',
    symbol: 'T₃',
    pressureLabel: '110/72 mmHg',
    accentHex: '#FC6255',
    restX: -1.58,
    restY: -1.04,
    restZ: 0.14,
    radius: 0.4,
    phaseDelay: 0.14,
  },
  {
    id: 'carotid',
    name: 'Carotid Plexus',
    symbol: 'C₁',
    pressureLabel: '114/76 mmHg',
    accentHex: '#9A72AC',
    restX: 1.02,
    restY: 1.18,
    restZ: 0.06,
    radius: 0.37,
    phaseDelay: 0.2,
  },
  {
    id: 'coronary',
    name: 'Coronary Hub',
    symbol: 'H₂',
    pressureLabel: '118/78 mmHg',
    accentHex: '#7FE8C9',
    restX: 2.12,
    restY: -0.02,
    restZ: 0.26,
    radius: 0.46,
    phaseDelay: 0.28,
    isFocalReticle: true,
  },
  {
    id: 'capillary',
    name: 'Capillary Bed',
    symbol: 'K₄',
    pressureLabel: '34/18 mmHg',
    accentHex: '#83C167',
    restX: 1.46,
    restY: -1.32,
    restZ: -0.26,
    radius: 0.32,
    phaseDelay: 0.36,
  },
  {
    id: 'vena',
    name: 'Vena Return',
    symbol: 'V₅',
    pressureLabel: '12/6 mmHg',
    accentHex: '#58C4DD',
    restX: -0.82,
    restY: 1.1,
    restZ: -0.95,
    radius: 0.3,
    phaseDelay: 0.44,
  },
]

// Sweeping foreground & crossing hero arteries
export const VASCULAR_EDGES: readonly VascularEdgeDef[] = [
  // Primary sweeping foreground S-artery from Upper-Left -> Right Focal Hub
  {
    id: 'e0',
    from: 0,
    to: 3,
    baseThickness: 0.128,
    bowX: 0.04,
    bowY: -0.58,
    bowZ: 0.34,
    label: 'coronary main',
    isPrimaryHero: true,
  },
  // Vertical-left sinuous trunk connecting Upper-Left -> Lower-Left
  {
    id: 'e1',
    from: 0,
    to: 1,
    baseThickness: 0.095,
    bowX: 0.24,
    bowY: -0.04,
    bowZ: 0.12,
    label: 'descending aorta',
  },
  // Diagonal crossing artery from Lower-Left -> Upper-Right (passes behind primary S-artery!)
  {
    id: 'e2',
    from: 1,
    to: 2,
    baseThickness: 0.106,
    bowX: 0.08,
    bowY: -0.18,
    bowZ: -0.16,
    label: 'brachiocephalic',
    isPrimaryHero: true,
  },
  // Graceful upper-right arc from Upper-Right -> Right Focal Hub
  {
    id: 'e3',
    from: 2,
    to: 3,
    baseThickness: 0.094,
    bowX: -0.12,
    bowY: -0.14,
    bowZ: 0.08,
    label: 'carotid bridge',
  },
  // Lower-right arterial return from Right Focal Hub -> Capillary Bed
  {
    id: 'e4',
    from: 3,
    to: 4,
    baseThickness: 0.088,
    bowX: 0.06,
    bowY: -0.05,
    bowZ: -0.05,
    label: 'arteriole trunk',
  },
  // Deep mid-crossing artery from Upper-Right -> Lower-Right Capillary Bed
  {
    id: 'e5',
    from: 2,
    to: 4,
    baseThickness: 0.072,
    bowX: -0.52,
    bowY: -0.22,
    bowZ: -0.32,
    label: 'collateral vein',
  },
  // Deep background bridge from Upper-Left -> Deep Vena Hub -> Upper-Right
  {
    id: 'e6',
    from: 0,
    to: 5,
    baseThickness: 0.068,
    bowX: -0.04,
    bowY: 0.14,
    bowZ: -0.15,
    label: 'vena superior',
  },
  {
    id: 'e7',
    from: 5,
    to: 2,
    baseThickness: 0.064,
    bowX: 0.04,
    bowY: -0.24,
    bowZ: -0.24,
    label: 'deep plexus',
  },
]

/** Physiological dual-peak lub-dub cardiac wave (S1 systolic ejection + S2 dicrotic notch). */
export function cardiacWave(timeSec: number, bpm: number, phaseDelaySec: number): number {
  const period = 60 / Math.max(30, bpm)
  const raw = (timeSec - phaseDelaySec) / period
  const phase = raw - Math.floor(raw)
  const d1 = (phase - 0.14) / 0.065
  const lub = Math.exp(-d1 * d1)
  const d2 = (phase - 0.34) / 0.055
  const dub = 0.52 * Math.exp(-d2 * d2)
  return Math.min(1, lub + dub)
}

export function createVascularSim(): VascularSimState {
  const nodes: SimNode[] = VASCULAR_NODES.map((def) => ({
    def,
    x: def.restX,
    y: def.restY,
    z: def.restZ,
    vx: 0,
    vy: 0,
    pulse: 0,
  }))

  const tendrils: SimTendril[] = VASCULAR_EDGES.map((def) => {
    const a = nodes[def.from]!
    const b = nodes[def.to]!
    const restLen = Math.max(0.2, Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z))
    return { def, restLen, stretchRatio: 1, pulsePos: 0 }
  })

  return {
    nodes,
    tendrils,
    timeSec: 0,
    bpm: 72,
    draggedIndex: null,
    dragTargetX: 0,
    dragTargetY: 0,
  }
}

export function resetVascularPositions(sim: VascularSimState): void {
  for (const n of sim.nodes) {
    n.vx += (n.def.restX - n.x) * 5.0
    n.vy += (n.def.restY - n.y) * 5.0
  }
}

export function stepVascularSim(
  sim: VascularSimState,
  dtSecRaw: number,
  crystallize: number,
): void {
  const dt = Math.min(0.032, Math.max(0.001, dtSecRaw))
  sim.timeSec += dt
  const gooWeight = 1 - Math.min(1, Math.max(0, crystallize))
  const period = 60 / Math.max(30, sim.bpm)

  for (let i = 0; i < sim.nodes.length; i++) {
    const n = sim.nodes[i]!
    n.pulse = cardiacWave(sim.timeSec, sim.bpm, n.def.phaseDelay)

    if (sim.draggedIndex === i) {
      const tx = Math.max(-2.75, Math.min(2.75, sim.dragTargetX))
      const ty = Math.max(-1.65, Math.min(1.65, sim.dragTargetY))
      n.vx = (tx - n.x) * 16
      n.vy = (ty - n.y) * 16
      n.x += n.vx * dt
      n.y += n.vy * dt
    } else {
      const breatheX = Math.sin(sim.timeSec * 0.72 + i * 1.9) * 0.024 * gooWeight
      const breatheY = Math.cos(sim.timeSec * 0.88 + i * 2.3) * 0.02 * gooWeight
      const homeK = 3.0 + crystallize * 14.0
      const ax = (n.def.restX + breatheX - n.x) * homeK
      const ay = (n.def.restY + breatheY - n.y) * homeK
      const damp = Math.exp(-(4.8 + crystallize * 4.5) * dt)
      n.vx = (n.vx + ax * dt) * damp
      n.vy = (n.vy + ay * dt) * damp
      n.x += n.vx * dt
      n.y += n.vy * dt
    }
    n.z = n.def.restZ * (1 - crystallize * 0.85)
  }

  for (const t of sim.tendrils) {
    const a = sim.nodes[t.def.from]!
    const b = sim.nodes[t.def.to]!
    const dist = Math.max(0.15, Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z))
    t.stretchRatio = dist / t.restLen

    if (sim.draggedIndex !== null && gooWeight > 0.05) {
      const pull = (dist - t.restLen) * 1.5 * gooWeight * dt
      const ux = (b.x - a.x) / dist
      const uy = (b.y - a.y) / dist
      if (sim.draggedIndex !== t.def.from) {
        a.vx += ux * pull
        a.vy += uy * pull
      }
      if (sim.draggedIndex !== t.def.to) {
        b.vx -= ux * pull
        b.vy -= uy * pull
      }
    }

    const rawPhase = (sim.timeSec - a.def.phaseDelay) / period
    const frac = rawPhase - Math.floor(rawPhase)
    t.pulsePos = Math.min(1.2, frac * 1.35)
  }
}

export function manimSmooth(t: number): number {
  const u = Math.max(0, Math.min(1, t))
  if (u <= 0) return 0
  if (u >= 1) return 1
  const s = (x: number) => 1 / (1 + Math.exp(-x))
  const lo = s(-5)
  const hi = s(5)
  return (s(10 * (u - 0.5)) - lo) / (hi - lo)
}
