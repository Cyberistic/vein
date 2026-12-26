// Physical Verlet Patch Cable Simulation + Studio Loom Octilinear Tidying & Rope-Cinch Bundler

export interface VerletCableState {
  readonly id: string
  readonly count: number
  readonly xs: Float32Array
  readonly ys: Float32Array
  readonly prevXs: Float32Array
  readonly prevYs: Float32Array
  readonly targetXs: Float32Array
  readonly targetYs: Float32Array
  tidyBlend: number // 0 = hanging gravity cable, 1 = crisp studio loom
  targetTidy: number
  slackRatio: number
  laneOffset: number
}

export function createVerletCable(
  id: string,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  laneOffset = 0,
  segments = 15,
): VerletCableState {
  const count = segments + 1
  const xs = new Float32Array(count)
  const ys = new Float32Array(count)
  const prevXs = new Float32Array(count)
  const prevYs = new Float32Array(count)
  const targetXs = new Float32Array(count)
  const targetYs = new Float32Array(count)

  const chord = Math.hypot(x1 - x0, y1 - y0)
  const isBottomRow = y0 > 500 && y1 > 500
  const initSag = isBottomRow ? Math.min(20, 8 + chord * 0.03) : Math.min(92, 30 + chord * 0.15)

  for (let i = 0; i < count; i += 1) {
    const t = i / segments
    const sag = Math.sin(t * Math.PI) * initSag
    const px = x0 + (x1 - x0) * t
    const py = Math.min(600, y0 + (y1 - y0) * t + sag)
    xs[i] = px
    ys[i] = py
    prevXs[i] = px
    prevYs[i] = py
    targetXs[i] = px
    targetYs[i] = py
  }

  return {
    id,
    count,
    xs,
    ys,
    prevXs,
    prevYs,
    targetXs,
    targetYs,
    tidyBlend: 0,
    targetTidy: 0,
    slackRatio: 1.2,
    laneOffset,
  }
}

/** Compute tidy 45°/90° studio cable loom corridor points resampled evenly across the chain. */
export function computeLoomTargets(
  cable: VerletCableState,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  corridorY?: number,
): void {
  const busY = corridorY ?? (Math.abs(y0 - y1) < 120 ? Math.max(y0, y1) + 26 + cable.laneOffset : 313 + cable.laneOffset)
  const pts: { x: number; y: number }[] = [{ x: x0, y: y0 }]
  const drop1 = busY - y0
  const c1 = Math.min(18, Math.abs(drop1) * 0.45)
  const s1 = drop1 >= 0 ? 1 : -1
  const dxDir = x1 >= x0 ? 1 : -1

  pts.push({ x: x0, y: busY - s1 * c1 })
  pts.push({ x: x0 + dxDir * c1, y: busY })

  const drop2 = busY - y1
  const c2 = Math.min(18, Math.abs(drop2) * 0.45)
  const s2 = drop2 >= 0 ? 1 : -1
  pts.push({ x: x1 - dxDir * c2, y: busY })
  pts.push({ x: x1, y: busY - s2 * c2 })
  pts.push({ x: x1, y: y1 })

  const segLens: number[] = []
  let total = 0
  for (let i = 1; i < pts.length; i += 1) {
    const l = Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y)
    segLens.push(l)
    total += l
  }
  const n = cable.count
  if (total < 1e-4) {
    for (let i = 0; i < n; i += 1) {
      cable.targetXs[i] = x0
      cable.targetYs[i] = y0
    }
    return
  }

  for (let i = 0; i < n; i += 1) {
    const want = (i / (n - 1)) * total
    let acc = 0
    for (let s = 0; s < segLens.length; s += 1) {
      const l = segLens[s]!
      if (acc + l >= want || s === segLens.length - 1) {
        const u = l > 1e-5 ? Math.max(0, Math.min(1, (want - acc) / l)) : 0
        const a = pts[s]!
        const b = pts[s + 1]!
        cable.targetXs[i] = a.x + (b.x - a.x) * u
        cable.targetYs[i] = a.y + (b.y - a.y) * u
        break
      }
      acc += l
    }
  }
}

export function stepVerletCable(
  cable: VerletCableState,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  dt: number,
  audioKick = 0,
): void {
  const safeDt = Math.min(Math.max(dt, 0.001), 0.025)
  const n = cable.count
  const last = n - 1

  const kBlend = 1 - Math.exp(-safeDt * 10)
  cable.tidyBlend += (cable.targetTidy - cable.tidyBlend) * kBlend

  // Pin both jack endpoints
  cable.xs[0] = x0
  cable.ys[0] = y0
  cable.prevXs[0] = x0
  cable.prevYs[0] = y0
  cable.xs[last] = x1
  cable.ys[last] = y1
  cable.prevXs[last] = x1
  cable.prevYs[last] = y1

  const isBottomRow = y0 > 500 && y1 > 500
  const damping = 0.935
  const baseGravity = isBottomRow ? 290 : 680
  const gravity = (baseGravity + audioKick * (isBottomRow ? 35 : 85)) * (1 - cable.tidyBlend * 0.92)
  const dt2 = safeDt * safeDt

  for (let i = 1; i < last; i += 1) {
    const cx = cable.xs[i]!
    const cy = cable.ys[i]!
    const vx = (cx - cable.prevXs[i]!) * damping
    const vy = (cy - cable.prevYs[i]!) * damping
    cable.prevXs[i] = cx
    cable.prevYs[i] = cy
    let nx = cx + vx
    let ny = cy + vy + gravity * dt2

    if (cable.tidyBlend > 0.01) {
      const pull = Math.min(1, safeDt * 18 * cable.tidyBlend)
      nx += (cable.targetXs[i]! - nx) * pull
      ny += (cable.targetYs[i]! - ny) * pull
    }
    if (ny > 600) {
      ny = 600
    }
    cable.xs[i] = nx
    cable.ys[i] = ny
  }

  const chord = Math.hypot(x1 - x0, y1 - y0)
  const effectiveSlack = isBottomRow ? 1.016 : cable.slackRatio
  const minSlack = Math.max(chord * effectiveSlack, chord + (isBottomRow ? 7 : 32))
  const segLen = Math.max(8, minSlack / (n - 1))
  const iters = cable.tidyBlend > 0.85 ? 2 : 8
  const relax = 1 - cable.tidyBlend * 0.85

  for (let it = 0; it < iters; it += 1) {
    cable.xs[0] = x0
    cable.ys[0] = y0
    cable.xs[last] = x1
    cable.ys[last] = y1
    for (let i = 0; i < last; i += 1) {
      const ax = cable.xs[i]!
      const ay = cable.ys[i]!
      const bx = cable.xs[i + 1]!
      const by = cable.ys[i + 1]!
      const dx = bx - ax
      const dy = by - ay
      const dist = Math.hypot(dx, dy)
      if (dist < 1e-4) continue
      const diff = ((dist - segLen) / dist) * relax
      const pinA = i === 0
      const pinB = i + 1 === last
      if (!pinA && !pinB) {
        cable.xs[i] = ax + dx * 0.5 * diff
        cable.ys[i] = ay + dy * 0.5 * diff
        cable.xs[i + 1] = bx - dx * 0.5 * diff
        cable.ys[i + 1] = by - dy * 0.5 * diff
      } else if (!pinA && pinB) {
        cable.xs[i] = ax + dx * diff
        cable.ys[i] = ay + dy * diff
      } else if (pinA && !pinB) {
        cable.xs[i + 1] = bx - dx * diff
        cable.ys[i + 1] = by - dy * diff
      }
      if (cable.ys[i]! > 600) cable.ys[i] = 600
      if (cable.ys[i + 1]! > 600) cable.ys[i + 1] = 600
    }
  }
}

export function cableToSmoothSvgPath(cable: VerletCableState): string {
  const n = cable.count
  if (n < 2) return ''
  let d = `M ${cable.xs[0]!.toFixed(1)} ${cable.ys[0]!.toFixed(1)}`
  for (let i = 1; i < n - 1; i += 1) {
    const cx = cable.xs[i]!
    const cy = cable.ys[i]!
    const mx = (cx + cable.xs[i + 1]!) * 0.5
    const my = (cy + cable.ys[i + 1]!) * 0.5
    d += ` Q ${cx.toFixed(1)} ${cy.toFixed(1)}, ${mx.toFixed(1)} ${my.toFixed(1)}`
  }
  d += ` L ${cable.xs[n - 1]!.toFixed(1)} ${cable.ys[n - 1]!.toFixed(1)}`
  return d
}

function segmentsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): boolean {
  const cross = (ux: number, uy: number, vx: number, vy: number): number => ux * vy - uy * vx
  const d1 = cross(dx - cx, dy - cy, ax - cx, ay - cy)
  const d2 = cross(dx - cx, dy - cy, bx - cx, by - cy)
  const d3 = cross(bx - ax, by - ay, cx - ax, cy - ay)
  const d4 = cross(bx - ax, by - ay, dx - ax, dy - ay)
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
}

export function cableCrossesSegment(
  cable: VerletCableState,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): boolean {
  for (let i = 0; i < cable.count - 1; i += 1) {
    if (segmentsIntersect(cable.xs[i]!, cable.ys[i]!, cable.xs[i + 1]!, cable.ys[i + 1]!, ax, ay, bx, by)) {
      return true
    }
  }
  return false
}
