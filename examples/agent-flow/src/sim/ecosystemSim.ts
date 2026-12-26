// Live 60fps 2D Procedural Ecosystem Simulation driven by the Simulation Zone feedback loop:
// Terrain Height -> Simulation Input(t) -> Seed Scatter -> Flora Growth -> Creature Forage -> Energy & Mitosis -> Simulation Output(t+1)
// Cinematic renderer: smooth Marching-Squares glowing topographic isolines, bioluminescent flora bloom rings,
// tapered silky creature light trails, airborne golden seed arcs, and obsidian studio vignette.

import type { StudioTheme } from '../model/agentFlowModel.ts'

export interface EcosystemParams {
  readonly terrainScale: number // 0.5 .. 2.0
  readonly seedRadius: number // 24 .. 120 px
  readonly growthRate: number // 0.3 .. 2.2
  readonly creatureSpeed: number // 22 .. 110 px/s
  readonly metabolism: number // 0.3 .. 1.8
}

export interface FloraEntity {
  id: number
  x: number
  y: number
  energy: number // 0 .. 1
  age: number
  seedCooldown: number
  hueShift: number
}

export interface SeedMote {
  x: number
  y: number
  tx: number
  ty: number
  t: number // 0 .. 1
}

export interface CreatureEntity {
  id: number
  x: number
  y: number
  vx: number
  vy: number
  energy: number // 0 .. 1.6 (reproduces at > 1.32)
  pulse: number
  trail: { x: number; y: number }[]
}

export interface EcosystemStats {
  readonly tick: number
  readonly floraCount: number
  readonly creatureCount: number
  readonly seedEvents: number
  readonly births: number
  readonly avgEnergy: number
}

export class EcosystemWorld {
  public readonly width = 1000
  public readonly height = 420
  public tick = 0
  public seedEvents = 0
  public births = 0
  public flora: FloraEntity[] = []
  public seeds: SeedMote[] = []
  public creatures: CreatureEntity[] = []

  private nextId = 1
  private rngState = 0x51a7f319
  private terrainSeed = 17.3

  constructor(seed = 0x51a7f319) {
    this.rngState = seed >>> 0
    this.reset(seed)
  }

  private rand(): number {
    let t = (this.rngState += 0x6d2b79f5)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  public terrainHeightAt(x: number, y: number, scale: number): number {
    const nx = (x / this.width) * 4.4 * scale + this.terrainSeed
    const ny = (y / this.height) * 2.5 * scale + this.terrainSeed * 0.7
    const h1 = Math.sin(nx * 1.15) * Math.cos(ny * 1.35)
    const h2 = 0.52 * Math.sin(nx * 2.3 - ny * 1.7 + 1.4)
    const h3 = 0.28 * Math.cos(nx * 4.1 + ny * 3.2 - 0.8)
    return Math.max(0, Math.min(1, 0.5 + 0.34 * (h1 + h2 + h3)))
  }

  public fertilityAt(x: number, y: number, scale: number): number {
    const h = this.terrainHeightAt(x, y, scale)
    const dist = Math.abs(h - 0.52)
    return Math.max(0.12, Math.min(1, 1 - dist * 2.15))
  }

  public reset(seed = (Date.now() & 0xffffff) ^ 0x9e3779b9, newTerrain = false): void {
    this.rngState = (seed || 0x51a7f319) >>> 0
    if (newTerrain) {
      this.terrainSeed = 4 + this.rand() * 40
    }
    this.tick = 0
    this.seedEvents = 0
    this.births = 0
    this.flora = []
    this.seeds = []
    this.creatures = []

    for (let i = 0; i < 46; i += 1) {
      const x = 44 + this.rand() * (this.width - 88)
      const y = 38 + this.rand() * (this.height - 76)
      if (this.fertilityAt(x, y, 1.0) > 0.3) {
        this.flora.push({
          id: this.nextId++,
          x,
          y,
          energy: 0.45 + this.rand() * 0.55,
          age: this.rand() * 8,
          seedCooldown: 0.8 + this.rand() * 2.4,
          hueShift: (this.rand() - 0.5) * 26,
        })
      }
    }

    for (let i = 0; i < 18; i += 1) {
      const ang = this.rand() * Math.PI * 2
      this.creatures.push({
        id: this.nextId++,
        x: 90 + this.rand() * (this.width - 180),
        y: 65 + this.rand() * (this.height - 130),
        vx: Math.cos(ang) * 42,
        vy: Math.sin(ang) * 42,
        energy: 0.72 + this.rand() * 0.44,
        pulse: this.rand() * Math.PI * 2,
        trail: [],
      })
    }

    const defaultParams: EcosystemParams = {
      terrainScale: 1.0,
      seedRadius: 68,
      growthRate: 1.2,
      creatureSpeed: 60,
      metabolism: 0.72,
    }
    for (let i = 0; i < 28; i += 1) {
      this.step(0.032, defaultParams)
    }
  }

  public plantBurst(nx: number, ny: number): void {
    const cx = Math.max(24, Math.min(this.width - 24, nx * this.width))
    const cy = Math.max(24, Math.min(this.height - 24, ny * this.height))
    for (let i = 0; i < 7; i += 1) {
      const a = (i / 7) * Math.PI * 2 + this.rand() * 0.38
      const r = 12 + this.rand() * 42
      const tx = Math.max(20, Math.min(this.width - 20, cx + Math.cos(a) * r))
      const ty = Math.max(20, Math.min(this.height - 20, cy + Math.sin(a) * r))
      this.seeds.push({ x: cx, y: cy, tx, ty, t: 0 })
      this.seedEvents += 1
    }
  }

  public step(dt: number, params: EcosystemParams): void {
    this.tick += 1

    const maxFlora = 140
    for (let i = this.flora.length - 1; i >= 0; i -= 1) {
      const f = this.flora[i]!
      const fert = this.fertilityAt(f.x, f.y, params.terrainScale)
      f.age += dt
      f.energy = Math.min(1, f.energy + dt * 0.24 * params.growthRate * (0.35 + fert))
      f.seedCooldown -= dt * params.growthRate

      if (f.energy > 0.78 && f.seedCooldown <= 0 && this.flora.length + this.seeds.length < maxFlora) {
        f.seedCooldown = 2.4 + this.rand() * 2.6
        const ang = this.rand() * Math.PI * 2
        const dist = 16 + this.rand() * params.seedRadius
        const tx = Math.max(22, Math.min(this.width - 22, f.x + Math.cos(ang) * dist))
        const ty = Math.max(22, Math.min(this.height - 22, f.y + Math.sin(ang) * dist))
        if (this.fertilityAt(tx, ty, params.terrainScale) > 0.22) {
          this.seeds.push({ x: f.x, y: f.y, tx, ty, t: 0 })
          this.seedEvents += 1
        }
      }

      if (f.energy <= 0.04) {
        this.flora.splice(i, 1)
      }
    }

    if (this.flora.length < 20 && this.rand() < dt * 2.5 * params.growthRate) {
      const x = 40 + this.rand() * (this.width - 80)
      const y = 36 + this.rand() * (this.height - 72)
      this.flora.push({
        id: this.nextId++,
        x,
        y,
        energy: 0.25,
        age: 0,
        seedCooldown: 2.0,
        hueShift: (this.rand() - 0.5) * 24,
      })
    }

    for (let i = this.seeds.length - 1; i >= 0; i -= 1) {
      const s = this.seeds[i]!
      s.t += dt * 1.4
      if (s.t >= 1) {
        let crowded = false
        for (const f of this.flora) {
          const dx = f.x - s.tx
          const dy = f.y - s.ty
          if (dx * dx + dy * dy < 225) {
            crowded = true
            break
          }
        }
        if (!crowded && this.flora.length < maxFlora) {
          this.flora.push({
            id: this.nextId++,
            x: s.tx,
            y: s.ty,
            energy: 0.24,
            age: 0,
            seedCooldown: 2.2 + this.rand() * 2.2,
            hueShift: (this.rand() - 0.5) * 26,
          })
        }
        this.seeds.splice(i, 1)
      }
    }

    const maxCreatures = 34
    const newborns: CreatureEntity[] = []

    for (let i = this.creatures.length - 1; i >= 0; i -= 1) {
      const c = this.creatures[i]!
      c.pulse += dt * 4.5

      let bestFlora: FloraEntity | null = null
      let bestDistSq = 270 * 270
      for (const f of this.flora) {
        if (f.energy < 0.28) continue
        const dx = f.x - c.x
        const dy = f.y - c.y
        const d2 = dx * dx + dy * dy
        if (d2 < bestDistSq) {
          bestDistSq = d2
          bestFlora = f
        }
      }

      let ax = (this.rand() - 0.5) * 44
      let ay = (this.rand() - 0.5) * 44

      if (bestFlora !== null) {
        const dx = bestFlora.x - c.x
        const dy = bestFlora.y - c.y
        const d = Math.max(1, Math.hypot(dx, dy))
        ax += (dx / d) * params.creatureSpeed * 3.15
        ay += (dy / d) * params.creatureSpeed * 3.15

        if (d < 16) {
          const bite = Math.min(bestFlora.energy, dt * 1.15)
          bestFlora.energy -= bite
          c.energy = Math.min(1.65, c.energy + bite * 0.94)
        }
      }

      for (const other of this.creatures) {
        if (other.id === c.id) continue
        const dx = c.x - other.x
        const dy = c.y - other.y
        const d2 = dx * dx + dy * dy
        if (d2 > 0.1 && d2 < 700) {
          const d = Math.sqrt(d2)
          ax += (dx / d) * 62
          ay += (dy / d) * 62
        }
      }

      const margin = 36
      if (c.x < margin) ax += 110
      if (c.x > this.width - margin) ax -= 110
      if (c.y < margin) ay += 110
      if (c.y > this.height - margin) ay -= 110

      c.vx += ax * dt
      c.vy += ay * dt
      const spd = Math.hypot(c.vx, c.vy)
      const maxSpd = params.creatureSpeed
      if (spd > maxSpd) {
        c.vx = (c.vx / spd) * maxSpd
        c.vy = (c.vy / spd) * maxSpd
      }

      c.x = Math.max(14, Math.min(this.width - 14, c.x + c.vx * dt))
      c.y = Math.max(14, Math.min(this.height - 14, c.y + c.vy * dt))

      if (this.tick % 2 === 0) {
        c.trail.push({ x: c.x, y: c.y })
        if (c.trail.length > 20) c.trail.shift()
      }

      const burn = dt * (0.085 + 0.00085 * params.creatureSpeed) * params.metabolism
      c.energy -= burn

      if (c.energy > 1.32 && this.creatures.length + newborns.length < maxCreatures) {
        c.energy *= 0.56
        this.births += 1
        const ang = this.rand() * Math.PI * 2
        newborns.push({
          id: this.nextId++,
          x: c.x + Math.cos(ang) * 10,
          y: c.y + Math.sin(ang) * 10,
          vx: Math.cos(ang) * params.creatureSpeed * 0.72,
          vy: Math.sin(ang) * params.creatureSpeed * 0.72,
          energy: 0.7,
          pulse: 0,
          trail: [{ x: c.x, y: c.y }],
        })
      }

      if (c.energy <= 0.05 && this.creatures.length > 6) {
        this.creatures.splice(i, 1)
      } else if (c.energy < 0.14) {
        c.energy = 0.14
      }
    }

    for (const nb of newborns) {
      this.creatures.push(nb)
    }
  }

  public stats(): EcosystemStats {
    let sumE = 0
    for (const c of this.creatures) sumE += c.energy
    return {
      tick: this.tick,
      floraCount: this.flora.length,
      creatureCount: this.creatures.length,
      seedEvents: this.seedEvents,
      births: this.births,
      avgEnergy: this.creatures.length > 0 ? sumE / this.creatures.length : 0,
    }
  }
}

// Smooth Marching-Squares contour segment interpolation on a single grid cell
function drawContourLevel(
  ctx: CanvasRenderingContext2D,
  grid: Float32Array,
  cols: number,
  rows: number,
  cssW: number,
  cssH: number,
  level: number,
): void {
  const dx = cssW / cols
  const dy = cssH / rows
  const interp = (a: number, b: number): number => {
    const denom = b - a
    if (Math.abs(denom) < 1e-6) return 0.5
    return Math.max(0, Math.min(1, (level - a) / denom))
  }

  ctx.beginPath()
  for (let r = 0; r < rows; r += 1) {
    const y0 = r * dy
    const y1 = (r + 1) * dy
    const rowOff = r * (cols + 1)
    const nextOff = (r + 1) * (cols + 1)
    for (let c = 0; c < cols; c += 1) {
      const v00 = grid[rowOff + c]!
      const v10 = grid[rowOff + c + 1]!
      const v11 = grid[nextOff + c + 1]!
      const v01 = grid[nextOff + c]!

      const mask =
        (v00 >= level ? 1 : 0) |
        (v10 >= level ? 2 : 0) |
        (v11 >= level ? 4 : 0) |
        (v01 >= level ? 8 : 0)
      if (mask === 0 || mask === 15) continue

      const x0 = c * dx
      const x1 = (c + 1) * dx
      const pts: [number, number][] = []
      if ((v00 >= level) !== (v10 >= level)) pts.push([x0 + interp(v00, v10) * dx, y0])
      if ((v10 >= level) !== (v11 >= level)) pts.push([x1, y0 + interp(v10, v11) * dy])
      if ((v11 >= level) !== (v01 >= level)) pts.push([x0 + interp(v01, v11) * dx, y1])
      if ((v01 >= level) !== (v00 >= level)) pts.push([x0, y0 + interp(v00, v01) * dy])

      if (pts.length >= 2) {
        ctx.moveTo(pts[0]![0], pts[0]![1])
        ctx.lineTo(pts[1]![0], pts[1]![1])
        if (pts.length === 4) {
          ctx.moveTo(pts[2]![0], pts[2]![1])
          ctx.lineTo(pts[3]![0], pts[3]![1])
        }
      }
    }
  }
  ctx.stroke()
}

export function renderEcosystemCanvas(
  ctx: CanvasRenderingContext2D,
  world: EcosystemWorld,
  params: EcosystemParams,
  theme: StudioTheme,
  cssW: number,
  cssH: number,
): void {
  const dark = theme === 'blackboard'
  const sx = cssW / world.width
  const sy = cssH / world.height

  // 1. Rich obsidian studio backdrop with subtle warm/cool depth vignette
  const bgGrad = ctx.createRadialGradient(cssW * 0.5, cssH * 0.45, 40, cssW * 0.5, cssH * 0.5, Math.max(cssW, cssH) * 0.72)
  if (dark) {
    bgGrad.addColorStop(0, '#111A2B')
    bgGrad.addColorStop(0.55, '#0B101E')
    bgGrad.addColorStop(1, '#060811')
  } else {
    bgGrad.addColorStop(0, '#FBF9F4')
    bgGrad.addColorStop(0.65, '#F2EFE6')
    bgGrad.addColorStop(1, '#E7E2D6')
  }
  ctx.fillStyle = bgGrad
  ctx.fillRect(0, 0, cssW, cssH)

  // 2. Sample elevation grid & paint smooth dark teal/emerald bathymetric elevation shading + Marching-Squares isolines
  const cols = 64
  const rows = 28
  const grid = new Float32Array((cols + 1) * (rows + 1))
  const cellW = cssW / cols
  const cellH = cssH / rows

  for (let r = 0; r <= rows; r += 1) {
    const wy = (r / rows) * world.height
    for (let c = 0; c <= cols; c += 1) {
      const wx = (c / cols) * world.width
      grid[r * (cols + 1) + c] = world.terrainHeightAt(wx, wy, params.terrainScale)
    }
  }

  // Smooth bathymetric topographic basins (velvety midnight indigo troughs -> luminous deep teal/emerald valleys -> cool slate-cyan ridges)
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const h =
        (grid[r * (cols + 1) + c]! +
          grid[r * (cols + 1) + c + 1]! +
          grid[(r + 1) * (cols + 1) + c]! +
          grid[(r + 1) * (cols + 1) + c + 1]!) *
        0.25
      const fert = Math.max(0, 1 - Math.abs(h - 0.52) * 2.2)
      if (dark) {
        const rr = Math.round(9 + fert * 10 + h * 7)
        const gg = Math.round(16 + fert * 32 + h * 10)
        const bb = Math.round(28 + (1 - h) * 18 + fert * 16)
        ctx.fillStyle = `rgba(${rr}, ${gg}, ${bb}, 0.72)`
      } else {
        const rr = Math.round(240 - fert * 16 - h * 6)
        const gg = Math.round(242 - (1 - fert) * 14)
        const bb = Math.round(230 - h * 12)
        ctx.fillStyle = `rgba(${rr}, ${gg}, ${bb}, 0.65)`
      }
      ctx.fillRect(c * cellW - 0.5, r * cellH - 0.5, cellW + 1.2, cellH + 1.2)
    }
  }

  // Soft directional studio key-light wash across terrain bathymetry
  if (dark) {
    const keyWash = ctx.createLinearGradient(0, 0, cssW, cssH)
    keyWash.addColorStop(0, 'rgba(130, 210, 255, 0.065)')
    keyWash.addColorStop(0.5, 'rgba(82, 199, 136, 0.03)')
    keyWash.addColorStop(1, 'rgba(0, 0, 0, 0.32)')
    ctx.fillStyle = keyWash
    ctx.fillRect(0, 0, cssW, cssH)
  }

  // Subtle precision micro-dot bathymetry grid
  ctx.fillStyle = dark ? 'rgba(186, 212, 245, 0.16)' : 'rgba(28, 32, 38, 0.12)'
  const step = 28
  for (let y = step * 0.5; y < cssH; y += step) {
    for (let x = step * 0.5; x < cssW; x += step) {
      ctx.fillRect(x, y, 1.15, 1.15)
    }
  }

  // Smooth glowing topographic contour isolines (8 elevation levels with crisp index contours)
  const levels = [0.22, 0.31, 0.4, 0.49, 0.58, 0.67, 0.76, 0.85]
  for (let i = 0; i < levels.length; i += 1) {
    const lv = levels[i]!
    const isFertileBand = lv >= 0.4 && lv <= 0.67
    ctx.strokeStyle = dark
      ? isFertileBand
        ? 'rgba(82, 224, 160, 0.34)'
        : 'rgba(88, 196, 221, 0.25)'
      : isFertileBand
        ? 'rgba(38, 125, 79, 0.28)'
        : 'rgba(28, 124, 156, 0.22)'
    ctx.lineWidth = isFertileBand ? 1.35 : 0.95
    drawContourLevel(ctx, grid, cols, rows, cssW, cssH, lv)
  }

  // 3. Airborne seed scatter parabolic arcs with glowing golden spore tips
  for (const s of world.seeds) {
    const x0 = s.x * sx
    const y0 = s.y * sy
    const x1 = s.tx * sx
    const y1 = s.ty * sy
    const mx = (x0 + x1) * 0.5
    const my = (y0 + y1) * 0.5 - 22
    const u = 1 - s.t
    const px = u * u * x0 + 2 * u * s.t * mx + s.t * s.t * x1
    const py = u * u * y0 + 2 * u * s.t * my + s.t * s.t * y1

    ctx.strokeStyle = dark ? 'rgba(82, 199, 136, 0.42)' : 'rgba(38, 125, 79, 0.36)'
    ctx.lineWidth = 1.2
    ctx.setLineDash([3, 3.5])
    ctx.beginPath()
    ctx.moveTo(x0, y0)
    ctx.quadraticCurveTo(mx, my, px, py)
    ctx.stroke()
    ctx.setLineDash([])

    // Glowing seed halo
    const sg = ctx.createRadialGradient(px, py, 0.5, px, py, 7)
    sg.addColorStop(0, dark ? 'rgba(240, 196, 81, 0.95)' : 'rgba(184, 124, 20, 0.9)')
    sg.addColorStop(1, 'rgba(240, 196, 81, 0)')
    ctx.fillStyle = sg
    ctx.beginPath()
    ctx.arc(px, py, 7, 0, Math.PI * 2)
    ctx.fill()
  }

  // 4. Bioluminescent flora bloom rings (multi-layer optical glass botanical discs)
  for (const f of world.flora) {
    const fx = f.x * sx
    const fy = f.y * sy
    const rad = (3.8 + f.energy * 7.2) * Math.min(sx, sy) * 1.08

    // Wide bioluminescent meadow pool + warm ground caustic bounce
    const glow = ctx.createRadialGradient(fx, fy, 1, fx, fy, rad * 3.6)
    if (dark) {
      glow.addColorStop(0, `rgba(82, 224, 158, ${0.44 * f.energy})`)
      glow.addColorStop(0.38, `rgba(79, 209, 197, ${0.2 * f.energy})`)
      glow.addColorStop(1, 'rgba(82, 199, 136, 0)')
    } else {
      glow.addColorStop(0, `rgba(38, 125, 79, ${0.28 * f.energy})`)
      glow.addColorStop(1, 'rgba(38, 125, 79, 0)')
    }
    ctx.fillStyle = glow
    ctx.beginPath()
    ctx.arc(fx, fy, rad * 3.6, 0, Math.PI * 2)
    ctx.fill()

    // Outer translucent botanical bloom ring
    ctx.strokeStyle = dark
      ? `hsla(${152 + f.hueShift}, 68%, 62%, ${0.55 + f.energy * 0.35})`
      : `hsla(${152 + f.hueShift}, 56%, 36%, ${0.5 + f.energy * 0.35})`
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.arc(fx, fy, rad * 1.28, 0, Math.PI * 2)
    ctx.stroke()

    // Core luminous disc
    ctx.fillStyle = dark
      ? `hsl(${150 + f.hueShift}, 64%, ${46 + f.energy * 22}%)`
      : `hsl(${150 + f.hueShift}, 54%, ${34 + f.energy * 14}%)`
    ctx.beginPath()
    ctx.arc(fx, fy, rad * 0.86, 0, Math.PI * 2)
    ctx.fill()

    // Golden ripe seed nucleus + specular glint
    if (f.energy > 0.68) {
      ctx.fillStyle = dark ? '#F6D365' : '#D49A1A'
      ctx.beginPath()
      ctx.arc(fx, fy, Math.max(1.8, rad * 0.34), 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#FFFFFF'
      ctx.globalAlpha = 0.72
      ctx.beginPath()
      ctx.arc(fx - rad * 0.16, fy - rad * 0.16, Math.max(0.8, rad * 0.12), 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = 1
    }
  }

  // 5. Autonomous creatures with silky tapering light-fiber trails & mitosis halos
  for (const c of world.creatures) {
    const cx = c.x * sx
    const cy = c.y * sy

    // Smooth tapering velocity light-trail
    if (c.trail.length >= 2) {
      for (let i = 1; i < c.trail.length; i += 1) {
        const p0 = c.trail[i - 1]!
        const p1 = c.trail[i]!
        const frac = i / c.trail.length
        ctx.strokeStyle = dark
          ? `rgba(240, 196, 81, ${(frac * 0.56).toFixed(3)})`
          : `rgba(184, 124, 20, ${(frac * 0.48).toFixed(3)})`
        ctx.lineWidth = 0.7 + frac * 2.1
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(p0.x * sx, p0.y * sy)
        ctx.lineTo(p1.x * sx, p1.y * sy)
        ctx.stroke()
      }
      const last = c.trail[c.trail.length - 1]!
      ctx.strokeStyle = dark ? 'rgba(240, 196, 81, 0.62)' : 'rgba(184, 124, 20, 0.52)'
      ctx.lineWidth = 2.6
      ctx.beginPath()
      ctx.moveTo(last.x * sx, last.y * sy)
      ctx.lineTo(cx, cy)
      ctx.stroke()
    }

    // Creature glow pool
    const heading = Math.atan2(c.vy, c.vx)
    const size = 5.4 + Math.min(1, c.energy) * 3.4
    const cg = ctx.createRadialGradient(cx, cy, 0.5, cx, cy, size * 2.6)
    cg.addColorStop(0, dark ? 'rgba(240, 196, 81, 0.34)' : 'rgba(184, 124, 20, 0.22)')
    cg.addColorStop(1, 'rgba(240, 196, 81, 0)')
    ctx.fillStyle = cg
    ctx.beginPath()
    ctx.arc(cx, cy, size * 2.6, 0, Math.PI * 2)
    ctx.fill()

    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(heading)

    // Cyan bioluminescent mitosis ring when ready to reproduce
    if (c.energy > 1.02) {
      ctx.strokeStyle = dark ? 'rgba(88, 196, 221, 0.78)' : 'rgba(28, 124, 156, 0.68)'
      ctx.lineWidth = 1.4
      ctx.beginPath()
      ctx.arc(0, 0, size * 1.62 + Math.sin(c.pulse) * 1.3, 0, Math.PI * 2)
      ctx.stroke()
    }

    // Sleek organic gold-amber dart body with specular highlight
    ctx.fillStyle = dark ? '#F5CB5C' : '#C98512'
    ctx.beginPath()
    ctx.moveTo(size * 1.3, 0)
    ctx.quadraticCurveTo(-size * 0.2, size * 0.88, -size * 1.08, size * 0.44)
    ctx.quadraticCurveTo(-size * 0.65, 0, -size * 1.08, -size * 0.44)
    ctx.quadraticCurveTo(-size * 0.2, -size * 0.88, size * 1.3, 0)
    ctx.closePath()
    ctx.fill()

    ctx.fillStyle = '#FFFFFF'
    ctx.globalAlpha = 0.68
    ctx.beginPath()
    ctx.ellipse(size * 0.15, -size * 0.14, size * 0.48, size * 0.15, -0.1, 0, Math.PI * 2)
    ctx.fill()
    ctx.globalAlpha = 1

    ctx.fillStyle = dark ? '#0B0E18' : '#FAF8F3'
    ctx.beginPath()
    ctx.arc(size * 0.45, 0, 1.45, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  // 6. Subtle inner optical-glass vignette border inside viewport
  if (dark) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)'
    ctx.lineWidth = 1.5
    ctx.strokeRect(0.75, 0.75, cssW - 1.5, cssH - 1.5)
  }
}
