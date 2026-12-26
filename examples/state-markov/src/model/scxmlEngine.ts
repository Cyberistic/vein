// SCXML-compatible Hierarchical & Orthogonal Parallel Statechart engine
// mirroring `packages/state/statechart.blood` LCA exit -> transition -> enter semantics.

export type ScxmlKind = 'atomic' | 'compound' | 'parallel' | 'final'

export interface ScxmlStateDef {
  readonly id: string
  readonly label: string
  readonly kind: ScxmlKind
  readonly parent: string | null
  readonly initial: string | null
  /** Layout rectangle in virtual 1000x620 statechart coordinates. */
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}

export interface ScxmlGuard {
  readonly op: 'always' | 'gte' | 'lt'
  readonly threshold: number
  readonly label?: string
}

export interface ScxmlTransitionDef {
  readonly id: string
  readonly source: string
  readonly target: string
  readonly event: string
  readonly guard: ScxmlGuard
  readonly priority: number
}

export interface ScxmlActionEntry {
  readonly kind: 'exit' | 'transition' | 'enter'
  readonly stateId: string
  readonly detail: string
}

export interface ScxmlStepTrace {
  readonly step: number
  readonly event: string
  readonly lcaId: string
  readonly firedTransitionIds: readonly string[]
  readonly actions: readonly ScxmlActionEntry[]
  readonly activeLeaves: readonly string[]
}

export interface ScxmlChartDef {
  readonly name: string
  readonly rootId: string
  readonly states: readonly ScxmlStateDef[]
  readonly transitions: readonly ScxmlTransitionDef[]
  readonly events: readonly { readonly id: string; readonly label: string; readonly group: 'motion' | 'telemetry' | 'system' }[]
}

export const ROVER_SCXML_CHART: ScxmlChartDef = {
  name: 'AUTONOMOUS ROVER',
  rootId: 'rover',
  states: [
    { id: 'rover', label: 'AUTONOMOUS ROVER', kind: 'compound', parent: null, initial: 'operational', x: 18, y: 18, w: 964, h: 584 },

    // Orthogonal parallel container (both MOTION and TELEMETRY active simultaneously!)
    { id: 'operational', label: 'OPERATIONAL', kind: 'parallel', parent: 'rover', initial: null, x: 38, y: 66, w: 694, h: 516 },

    // Region A: Motion
    { id: 'motion', label: 'REGION A // MOTION', kind: 'compound', parent: 'operational', initial: 'idle', x: 56, y: 112, w: 658, h: 256 },
    { id: 'idle', label: 'IDLE', kind: 'atomic', parent: 'motion', initial: null, x: 76, y: 176, w: 120, h: 116 },
    { id: 'driving', label: 'DRIVING', kind: 'compound', parent: 'motion', initial: 'cruise', x: 238, y: 150, w: 288, h: 196 },
    { id: 'cruise', label: 'CRUISE', kind: 'atomic', parent: 'driving', initial: null, x: 258, y: 204, w: 114, h: 112 },
    { id: 'boost', label: 'BOOST', kind: 'atomic', parent: 'driving', initial: null, x: 394, y: 204, w: 114, h: 112 },
    { id: 'braking', label: 'BRAKING', kind: 'atomic', parent: 'motion', initial: null, x: 566, y: 176, w: 128, h: 116 },

    // Region B: Telemetry (orthogonal to Motion)
    { id: 'telemetry', label: 'REGION B // TELEMETRY', kind: 'compound', parent: 'operational', initial: 'connected', x: 56, y: 386, w: 658, h: 178 },
    { id: 'connected', label: 'CONNECTED', kind: 'atomic', parent: 'telemetry', initial: null, x: 86, y: 442, w: 162, h: 92 },
    { id: 'buffering', label: 'BUFFERING', kind: 'atomic', parent: 'telemetry', initial: null, x: 304, y: 442, w: 162, h: 92 },
    { id: 'syncing', label: 'SYNCING', kind: 'atomic', parent: 'telemetry', initial: null, x: 522, y: 442, w: 162, h: 92 },

    // Safe Mode Compound (exits BOTH parallel regions cleanly via LCA = rover!)
    { id: 'safe_mode', label: 'SAFE MODE', kind: 'compound', parent: 'rover', initial: 'diagnostics', x: 758, y: 66, w: 204, h: 516 },
    { id: 'diagnostics', label: 'DIAGNOSTICS', kind: 'atomic', parent: 'safe_mode', initial: null, x: 782, y: 166, w: 156, h: 126 },
    { id: 'halted', label: 'HALTED', kind: 'final', parent: 'safe_mode', initial: null, x: 782, y: 374, w: 156, h: 126 },
  ],
  transitions: [
    // Motion region transitions
    { id: 't_start', source: 'idle', target: 'driving', event: 'START', guard: { op: 'always', threshold: 0 }, priority: 10 },
    { id: 't_boost', source: 'cruise', target: 'boost', event: 'BOOST', guard: { op: 'gte', threshold: 25, label: 'BAT >= 25%' }, priority: 10 },
    { id: 't_cruise', source: 'boost', target: 'cruise', event: 'CRUISE', guard: { op: 'always', threshold: 0 }, priority: 10 },
    { id: 't_brake', source: 'driving', target: 'braking', event: 'BRAKE', guard: { op: 'always', threshold: 0 }, priority: 10 },
    { id: 't_stop', source: 'braking', target: 'idle', event: 'STOP', guard: { op: 'always', threshold: 0 }, priority: 10 },
    { id: 't_resume', source: 'braking', target: 'driving', event: 'START', guard: { op: 'always', threshold: 0 }, priority: 8 },

    // Telemetry region transitions (orthogonal!)
    { id: 't_drop', source: 'connected', target: 'buffering', event: 'NET_DROP', guard: { op: 'always', threshold: 0 }, priority: 10 },
    { id: 't_heal', source: 'buffering', target: 'syncing', event: 'NET_HEAL', guard: { op: 'always', threshold: 0 }, priority: 10 },
    { id: 't_sync', source: 'syncing', target: 'connected', event: 'SYNC_DONE', guard: { op: 'always', threshold: 0 }, priority: 10 },
    { id: 't_drop2', source: 'syncing', target: 'buffering', event: 'NET_DROP', guard: { op: 'always', threshold: 0 }, priority: 10 },

    // Cross-hierarchy system transitions (LCA = rover)
    { id: 't_fault', source: 'operational', target: 'safe_mode', event: 'FAULT', guard: { op: 'always', threshold: 0 }, priority: 20 },
    { id: 't_halt', source: 'diagnostics', target: 'halted', event: 'HALT', guard: { op: 'always', threshold: 0 }, priority: 10 },
    { id: 't_reset_diag', source: 'diagnostics', target: 'operational', event: 'RESET', guard: { op: 'always', threshold: 0 }, priority: 10 },
    { id: 't_reset_halt', source: 'halted', target: 'operational', event: 'RESET', guard: { op: 'always', threshold: 0 }, priority: 10 },
  ],
  events: [
    { id: 'START', label: 'START', group: 'motion' },
    { id: 'BOOST', label: 'BOOST', group: 'motion' },
    { id: 'CRUISE', label: 'CRUISE', group: 'motion' },
    { id: 'BRAKE', label: 'BRAKE', group: 'motion' },
    { id: 'STOP', label: 'STOP', group: 'motion' },
    { id: 'NET_DROP', label: 'NET_DROP', group: 'telemetry' },
    { id: 'NET_HEAL', label: 'NET_HEAL', group: 'telemetry' },
    { id: 'SYNC_DONE', label: 'SYNC_DONE', group: 'telemetry' },
    { id: 'FAULT', label: 'FAULT', group: 'system' },
    { id: 'HALT', label: 'HALT', group: 'system' },
    { id: 'RESET', label: 'RESET', group: 'system' },
  ],
}

export class ScxmlRuntime {
  readonly chart: ScxmlChartDef
  readonly #byId: Map<string, ScxmlStateDef>
  readonly #children: Map<string, ScxmlStateDef[]>
  #active: Set<string> = new Set()
  #step = 0
  #history: ScxmlStepTrace[] = []

  constructor(chart: ScxmlChartDef) {
    this.chart = chart
    this.#byId = new Map(chart.states.map((s) => [s.id, s]))
    this.#children = new Map()
    for (const s of chart.states) {
      if (s.parent !== null) {
        const list = this.#children.get(s.parent) ?? []
        list.push(s)
        this.#children.set(s.parent, list)
      }
    }
    this.reset()
  }

  reset(): ScxmlStepTrace {
    this.#active.clear()
    this.#step = 0
    const actions: ScxmlActionEntry[] = []
    this.#enterSubtree(this.chart.rootId, actions)
    const initTrace: ScxmlStepTrace = {
      step: 0,
      event: 'INIT',
      lcaId: this.chart.rootId,
      firedTransitionIds: [],
      actions,
      activeLeaves: this.activeLeaves(),
    }
    this.#history = [initTrace]
    return initTrace
  }

  activeStates(): ReadonlySet<string> {
    return new Set(this.#active)
  }

  activeLeaves(): string[] {
    const leaves: string[] = []
    for (const s of this.chart.states) {
      if (this.#active.has(s.id) && (s.kind === 'atomic' || s.kind === 'final')) {
        leaves.push(s.id)
      }
    }
    return leaves
  }

  history(): readonly ScxmlStepTrace[] {
    return this.#history
  }

  evalGuard(guard: ScxmlGuard, batteryPct: number): boolean {
    if (guard.op === 'always') return true
    if (guard.op === 'gte') return batteryPct >= guard.threshold
    return batteryPct < guard.threshold
  }

  canFireEvent(eventId: string, batteryPct: number): boolean {
    return this.#selectTransitions(eventId, batteryPct).length > 0
  }

  #ancestors(id: string): string[] {
    const chain: string[] = []
    let cur: string | null = id
    while (cur !== null) {
      chain.push(cur)
      cur = this.#byId.get(cur)?.parent ?? null
    }
    return chain
  }

  #depth(id: string): number {
    return this.#ancestors(id).length
  }

  computeLca(srcId: string, dstId: string): string {
    const srcAnc = new Set(this.#ancestors(srcId))
    let cur: string | null = dstId
    while (cur !== null) {
      if (srcAnc.has(cur)) return cur
      cur = this.#byId.get(cur)?.parent ?? null
    }
    return this.chart.rootId
  }

  #selectTransitions(eventId: string, batteryPct: number): ScxmlTransitionDef[] {
    const candidates = this.chart.transitions
      .filter(
        (t) =>
          t.event === eventId &&
          this.#active.has(t.source) &&
          this.evalGuard(t.guard, batteryPct),
      )
      .sort((a, b) => {
        const dDiff = this.#depth(b.source) - this.#depth(a.source)
        if (dDiff !== 0) return dDiff
        return b.priority - a.priority
      })

    if (candidates.length === 0) return []
    const top = candidates[0]
    if (top === undefined) return []
    return [top]
  }

  #exitSubtree(stateId: string, actions: ScxmlActionEntry[]): void {
    if (!this.#active.has(stateId)) return
    const kids = this.#children.get(stateId) ?? []
    for (let i = kids.length - 1; i >= 0; i--) {
      const k = kids[i]
      if (k !== undefined && this.#active.has(k.id)) {
        this.#exitSubtree(k.id, actions)
      }
    }
    this.#active.delete(stateId)
    actions.push({ kind: 'exit', stateId, detail: `exit(${stateId})` })
  }

  #enterSubtree(stateId: string, actions: ScxmlActionEntry[], skipDescendFor?: Set<string>): void {
    const st = this.#byId.get(stateId)
    if (st === undefined) return
    if (!this.#active.has(stateId)) {
      this.#active.add(stateId)
      actions.push({ kind: 'enter', stateId, detail: `enter(${stateId})` })
    }
    if (skipDescendFor !== undefined && skipDescendFor.has(stateId)) {
      return
    }
    if (st.kind === 'compound' && st.initial !== null) {
      this.#enterSubtree(st.initial, actions)
    } else if (st.kind === 'parallel') {
      const regions = this.#children.get(stateId) ?? []
      for (const r of regions) {
        this.#enterSubtree(r.id, actions)
      }
    }
  }

  sendEvent(eventId: string, batteryPct: number): ScxmlStepTrace | null {
    const chosen = this.#selectTransitions(eventId, batteryPct)
    if (chosen.length === 0) return null
    const tr = chosen[0]
    if (tr === undefined) return null

    const actions: ScxmlActionEntry[] = []
    let lcaId = this.computeLca(tr.source, tr.target)
    if (lcaId === tr.source || lcaId === tr.target) {
      lcaId = this.#byId.get(lcaId)?.parent ?? this.chart.rootId
    }

    // 1. Exit all active descendants strictly below LCA (inner-to-outer).
    const lcaKids = this.#children.get(lcaId) ?? []
    const lcaNode = this.#byId.get(lcaId)
    if (lcaNode?.kind === 'parallel') {
      // Only exit the region containing tr.source.
      const srcAnc = new Set(this.#ancestors(tr.source))
      for (const kid of lcaKids) {
        if (srcAnc.has(kid.id) && this.#active.has(kid.id)) {
          this.#exitSubtree(kid.id, actions)
        }
      }
    } else {
      for (let i = lcaKids.length - 1; i >= 0; i--) {
        const kid = lcaKids[i]
        if (kid !== undefined && this.#active.has(kid.id)) {
          this.#exitSubtree(kid.id, actions)
        }
      }
    }

    // 2. Fire transition action.
    actions.push({
      kind: 'transition',
      stateId: tr.target,
      detail: `${tr.source} --[${tr.event}]--> ${tr.target}`,
    })

    // 3. Enter path from LCA down to target (outer-to-inner), then enter target's initial/parallel subtree.
    const targetChain = this.#ancestors(tr.target)
    const enterPath: string[] = []
    for (const id of targetChain) {
      if (id === lcaId) break
      enterPath.push(id)
    }
    enterPath.reverse()
    const pathSet = new Set(enterPath.slice(0, -1))
    for (let i = 0; i < enterPath.length; i++) {
      const id = enterPath[i]
      if (id === undefined) continue
      const isTarget = i === enterPath.length - 1
      if (isTarget) {
        this.#enterSubtree(id, actions)
      } else {
        this.#enterSubtree(id, actions, pathSet)
        // If an intermediate node is parallel, also enter its sibling regions not on enterPath.
        const st = this.#byId.get(id)
        if (st?.kind === 'parallel') {
          const nextOnPath = enterPath[i + 1]
          for (const reg of this.#children.get(id) ?? []) {
            if (reg.id !== nextOnPath && !this.#active.has(reg.id)) {
              this.#enterSubtree(reg.id, actions)
            }
          }
        }
      }
    }

    this.#step += 1
    const trace: ScxmlStepTrace = {
      step: this.#step,
      event: eventId,
      lcaId,
      firedTransitionIds: [tr.id],
      actions,
      activeLeaves: this.activeLeaves(),
    }
    this.#history = [trace, ...this.#history.slice(0, 24)]
    return trace
  }
}
