// Typed `.vn` Graph DSL AST, strict admission validator (matching `packages/schema/dsl.blood`),
// atomic patch engine, structural diff, and Kahn cycle validator (zero `any`).

export type VnShape =
  | 'rect'
  | 'rounded_rect'
  | 'circle'
  | 'diamond'
  | 'pill'
  | 'frame'
  | 'gate'
  | 'pin'
  | 'state'

export const VALID_SHAPES: ReadonlySet<string> = new Set([
  'rect',
  'rounded_rect',
  'circle',
  'diamond',
  'pill',
  'frame',
  'gate',
  'pin',
  'state',
])

export interface VnProp {
  readonly key: string
  readonly value: string
}

export interface VnNode {
  readonly id: string
  readonly kind: string
  readonly x: number
  readonly y: number
  readonly shape: VnShape | null
  readonly props: readonly VnProp[]
}

export interface VnWire {
  readonly srcNode: string
  readonly srcPort: string
  readonly dstNode: string
  readonly dstPort: string
  readonly net: string | null
}

export interface VnGraph {
  readonly nodes: readonly VnNode[]
  readonly wires: readonly VnWire[]
}

export type VnPatchOp =
  | { readonly op: 'add_node'; readonly id: string; readonly kind: string; readonly x: number; readonly y: number; readonly shape?: string; readonly props?: readonly VnProp[] }
  | { readonly op: 'remove_node'; readonly id: string }
  | { readonly op: 'move_node'; readonly id: string; readonly x: number; readonly y: number }
  | { readonly op: 'set_prop'; readonly id: string; readonly key: string; readonly value: string }
  | { readonly op: 'add_wire'; readonly src_node: string; readonly src_port: string; readonly dst_node: string; readonly dst_port: string; readonly net?: string }
  | { readonly op: 'remove_wire'; readonly src_node: string; readonly src_port: string; readonly dst_node: string; readonly dst_port: string }

export interface VnDiff {
  readonly identical: boolean
  readonly addedNodes: readonly string[]
  readonly removedNodes: readonly string[]
  readonly modifiedNodes: readonly string[]
  readonly addedWires: readonly string[]
  readonly removedWires: readonly string[]
}

export interface ValidationIssue {
  readonly code: string
  readonly target: string
  readonly message: string
}

export interface ValidationReport {
  readonly valid: boolean
  readonly hasCycle: boolean
  readonly nodeCount: number
  readonly wireCount: number
  readonly issues: readonly ValidationIssue[]
}

export const SIMPLE_IDENT_RE = /^[A-Za-z0-9_-]+$/
export const FULL_IDENT_RE = /^[A-Za-z0-9_./-]+$/

export function isValidSimpleIdent(s: string): boolean {
  return s.length > 0 && SIMPLE_IDENT_RE.test(s)
}

export function isValidIdent(s: string): boolean {
  return s.length > 0 && FULL_IDENT_RE.test(s)
}

export function wireSignature(w: VnWire): string {
  const base = `${w.srcNode}.${w.srcPort}->${w.dstNode}.${w.dstPort}`
  return w.net !== null ? `${base}[${w.net}]` : base
}

/** Strict client-side AST parser mirroring `packages/schema/dsl.blood` (always paired with Blood WASM validation). */
export function parseVnAst(src: string): { readonly ok: true; readonly graph: VnGraph } | { readonly ok: false; readonly line: number; readonly col: number; readonly message: string } {
  const nodes: VnNode[] = []
  const wires: VnWire[] = []
  const seenIds = new Set<string>()
  let pos = 0
  let line = 1
  let col = 1
  const len = src.length

  const skipHws = () => {
    while (pos < len) {
      const ch = src[pos]
      if (ch === ' ' || ch === '\t' || ch === '\r') {
        pos++
        col++
      } else break
    }
  }

  const skipWsAndComments = () => {
    while (pos < len) {
      const ch = src[pos]
      if (ch === ' ' || ch === '\t' || ch === '\r') {
        pos++
        col++
      } else if (ch === '\n') {
        pos++
        line++
        col = 1
      } else if (ch === '#' || (ch === '/' && src[pos + 1] === '/')) {
        while (pos < len && src[pos] !== '\n') {
          pos++
          col++
        }
      } else break
    }
  }

  const readIdent = (allowDot: boolean): string | null => {
    skipHws()
    const start = pos
    while (pos < len) {
      const ch = src[pos] ?? ''
      const ok = allowDot ? /[A-Za-z0-9_./-]/.test(ch) : /[A-Za-z0-9_-]/.test(ch)
      if (ok) {
        pos++
        col++
      } else break
    }
    return pos > start ? src.slice(start, pos) : null
  }

  const readNumber = (): number | null => {
    skipHws()
    const start = pos
    while (pos < len && /[0-9.+\-eE]/.test(src[pos] ?? '')) {
      pos++
      col++
    }
    if (pos === start) return null
    const val = Number(src.slice(start, pos))
    return Number.isFinite(val) ? val : null
  }

  const readPropVal = (): { ok: true; val: string } | { ok: false; msg: string } => {
    skipHws()
    if (pos >= len) return { ok: false, msg: 'Unexpected EOF while reading property value' }
    if (src[pos] === '"') {
      pos++
      col++
      let out = ''
      while (pos < len) {
        const ch = src[pos]
        if (ch === '"') {
          pos++
          col++
          return { ok: true, val: out }
        }
        if (ch === '\n') return { ok: false, msg: 'Unterminated quoted string' }
        if (ch === '\\') {
          pos++
          col++
          if (pos >= len) return { ok: false, msg: 'Unterminated escape sequence' }
          const esc = src[pos]
          out += esc === 'n' ? '\n' : esc === 't' ? '\t' : esc === 'r' ? '\r' : (esc ?? '')
          pos++
          col++
        } else {
          out += ch
          pos++
          col++
        }
      }
      return { ok: false, msg: 'Unterminated quoted string' }
    }
    const id = readIdent(true)
    if (id === null) return { ok: false, msg: 'Invalid property value token' }
    return { ok: true, val: id }
  }

  const expectChar = (want: string): boolean => {
    skipHws()
    if (pos < len && src[pos] === want) {
      pos++
      col++
      return true
    }
    return false
  }

  while (true) {
    skipWsAndComments()
    if (pos >= len) break
    const stmtLine = line
    const stmtCol = col
    const kw = readIdent(false)
    if (kw === 'node') {
      const id = readIdent(false)
      if (id === null) return { ok: false, line, col, message: 'Expected node identifier after `node`' }
      if (seenIds.has(id)) return { ok: false, line: stmtLine, col: stmtCol, message: `Duplicate node id '${id}'` }
      seenIds.add(id)
      if (!expectChar(':')) return { ok: false, line, col, message: `Expected ':' after node '${id}'` }
      const kind = readIdent(true)
      if (kind === null) return { ok: false, line, col, message: `Expected node kind for '${id}'` }
      if (!expectChar('@') || !expectChar('(')) return { ok: false, line, col, message: `Expected '@(x,y)' coordinates for '${id}'` }
      const x = readNumber()
      if (x === null || !expectChar(',')) return { ok: false, line, col, message: `Invalid X coordinate for '${id}'` }
      const y = readNumber()
      if (y === null || !expectChar(')')) return { ok: false, line, col, message: `Invalid Y coordinate for '${id}'` }

      let shape: VnShape | null = null
      skipHws()
      if (src[pos] === '[') {
        pos++
        col++
        const attr = readIdent(false)
        if (attr !== 'shape' || !expectChar('=')) return { ok: false, line, col, message: "Expected '[shape=<hint>]'" }
        const sh = readIdent(false)
        if (sh === null || !VALID_SHAPES.has(sh)) return { ok: false, line, col, message: `Unknown shape '${sh ?? ''}'` }
        if (!expectChar(']')) return { ok: false, line, col, message: "Expected closing ']' after shape" }
        shape = sh as VnShape
      }

      const props: VnProp[] = []
      skipHws()
      if (src[pos] === '{') {
        const openLine = line
        const openCol = col
        pos++
        col++
        let closed = false
        while (pos < len) {
          skipHws()
          if (pos >= len) break
          if (src[pos] === '}') {
            pos++
            col++
            closed = true
            break
          }
          if (src[pos] === '\n') {
            return { ok: false, line: openLine, col: openCol, message: "Unclosed '{' property block before newline" }
          }
          const k = readIdent(true)
          if (k === null || !expectChar('=')) return { ok: false, line, col, message: "Expected 'key=value' inside '{...}'" }
          const pv = readPropVal()
          if (!pv.ok) return { ok: false, line, col, message: pv.msg }
          props.push({ key: k, value: pv.val })
          skipHws()
          if (src[pos] === ',') {
            pos++
            col++
          }
        }
        if (!closed) {
          return { ok: false, line: openLine, col: openCol, message: "UnexpectedEof: unclosed '{' block" }
        }
      }
      nodes.push({ id, kind, x, y, shape, props })
    } else if (kw === 'wire') {
      const srcNode = readIdent(false)
      if (srcNode === null || !expectChar('.')) return { ok: false, line, col, message: "Expected '<src>.<port>' after 'wire'" }
      const srcPort = readIdent(false)
      if (srcPort === null) return { ok: false, line, col, message: 'Expected source port name' }
      skipHws()
      if (src.slice(pos, pos + 2) !== '->') return { ok: false, line, col, message: "Expected '->' in wire statement" }
      pos += 2
      col += 2
      const dstNode = readIdent(false)
      if (dstNode === null || !expectChar('.')) return { ok: false, line, col, message: "Expected '<dst>.<port>' after '->'" }
      const dstPort = readIdent(false)
      if (dstPort === null) return { ok: false, line, col, message: 'Expected destination port name' }
      let net: string | null = null
      skipHws()
      if (src[pos] === '[') {
        pos++
        col++
        const attr = readIdent(false)
        if (attr !== 'net' || !expectChar('=')) return { ok: false, line, col, message: "Expected '[net=<name>]'" }
        const nVal = readIdent(true)
        if (nVal === null || !expectChar(']')) return { ok: false, line, col, message: "Expected closing ']' after net name" }
        net = nVal
      }
      wires.push({ srcNode, srcPort, dstNode, dstPort, net })
    } else {
      return { ok: false, line: stmtLine, col: stmtCol, message: `Unknown keyword '${kw ?? src[pos] ?? ''}' (expected 'node' or 'wire')` }
    }
  }

  return { ok: true, graph: { nodes, wires } }
}

function formatPropValue(v: string): string {
  if (v.length > 0 && FULL_IDENT_RE.test(v)) return v
  const escaped = v
    .replaceAll('\\', '\\\\')
    .replaceAll('"', '\\"')
    .replaceAll('\n', '\\n')
    .replaceAll('\t', '\\t')
    .replaceAll('\r', '\\r')
  return `"${escaped}"`
}

export function printVnAst(graph: VnGraph): string {
  const lines: string[] = []
  for (const n of graph.nodes) {
    const xStr = Number.isInteger(n.x) ? String(n.x) : n.x.toFixed(1)
    const yStr = Number.isInteger(n.y) ? String(n.y) : n.y.toFixed(1)
    let line = `node ${n.id}: ${n.kind} @(${xStr},${yStr})`
    if (n.shape !== null) line += ` [shape=${n.shape}]`
    if (n.props.length > 0) {
      const kv = n.props.map((p) => `${p.key}=${formatPropValue(p.value)}`).join(', ')
      line += ` { ${kv} }`
    }
    lines.push(line)
  }
  for (const w of graph.wires) {
    let line = `wire ${w.srcNode}.${w.srcPort} -> ${w.dstNode}.${w.dstPort}`
    if (w.net !== null) line += ` [net=${w.net}]`
    lines.push(line)
  }
  return lines.join('\n') + (lines.length > 0 ? '\n' : '')
}

export function diffGraphs(before: VnGraph, after: VnGraph): VnDiff {
  const beforeMap = new Map(before.nodes.map((n) => [n.id, n]))
  const afterMap = new Map(after.nodes.map((n) => [n.id, n]))

  const addedNodes: string[] = []
  const removedNodes: string[] = []
  const modifiedNodes: string[] = []

  const nodeEqual = (a: VnNode, b: VnNode): boolean => {
    if (a.kind !== b.kind || a.x !== b.x || a.y !== b.y || a.shape !== b.shape) return false
    if (a.props.length !== b.props.length) return false
    for (let i = 0; i < a.props.length; i++) {
      if (a.props[i]?.key !== b.props[i]?.key || a.props[i]?.value !== b.props[i]?.value) return false
    }
    return true
  }

  for (const n of after.nodes) {
    const prev = beforeMap.get(n.id)
    if (prev === undefined) addedNodes.push(n.id)
    else if (!nodeEqual(prev, n)) modifiedNodes.push(n.id)
  }
  for (const n of before.nodes) {
    if (!afterMap.has(n.id)) removedNodes.push(n.id)
  }

  const beforeWires = new Set(before.wires.map(wireSignature))
  const afterWires = new Set(after.wires.map(wireSignature))
  const addedWires: string[] = []
  const removedWires: string[] = []
  for (const w of after.wires) {
    const sig = wireSignature(w)
    if (!beforeWires.has(sig)) addedWires.push(sig)
  }
  for (const w of before.wires) {
    const sig = wireSignature(w)
    if (!afterWires.has(sig)) removedWires.push(sig)
  }

  const identical =
    addedNodes.length === 0 &&
    removedNodes.length === 0 &&
    modifiedNodes.length === 0 &&
    addedWires.length === 0 &&
    removedWires.length === 0

  return { identical, addedNodes, removedNodes, modifiedNodes, addedWires, removedWires }
}

/** Apply a typed patch batch atomically with strict admission validation (matching Plan 015 `packages/mcp`). */
export function applyPatchAtomic(
  base: VnGraph,
  ops: readonly VnPatchOp[],
): { readonly ok: true; readonly graph: VnGraph; readonly applied: number } | { readonly ok: false; readonly code: string; readonly message: string } {
  const nodes: VnNode[] = base.nodes.map((n) => ({
    ...n,
    props: n.props.map((p) => ({ ...p })),
  }))
  let wires: VnWire[] = base.wires.map((w) => ({ ...w }))

  const findIdx = (id: string): number => nodes.findIndex((n) => n.id === id)

  for (let i = 0; i < ops.length; i++) {
    const op = ops[i]
    if (op === undefined) continue

    if (op.op === 'add_node') {
      if (!isValidSimpleIdent(op.id)) {
        return {
          ok: false,
          code: 'INVALID_IDENT',
          message: `op[${i}] add_node rejected hostile/invalid id ${JSON.stringify(op.id)} (allowed: [A-Za-z0-9_-]+; rolled back)`,
        }
      }
      if (!isValidIdent(op.kind)) {
        return {
          ok: false,
          code: 'INVALID_IDENT',
          message: `op[${i}] add_node rejected invalid kind ${JSON.stringify(op.kind)} (rolled back)`,
        }
      }
      if (findIdx(op.id) >= 0) {
        return { ok: false, code: 'DUPLICATE_NODE', message: `op[${i}] duplicate node id '${op.id}' (rolled back)` }
      }
      if (!Number.isFinite(op.x) || !Number.isFinite(op.y)) {
        return { ok: false, code: 'INVALID_COORD', message: `op[${i}] non-finite coordinates (rolled back)` }
      }
      let shape: VnShape | null = null
      if (op.shape !== undefined) {
        if (!VALID_SHAPES.has(op.shape)) {
          return { ok: false, code: 'UNKNOWN_SHAPE', message: `op[${i}] unknown shape '${op.shape}' (rolled back)` }
        }
        shape = op.shape as VnShape
      }
      const props: VnProp[] = []
      for (const p of op.props ?? []) {
        if (!isValidIdent(p.key)) {
          return { ok: false, code: 'INVALID_IDENT', message: `op[${i}] invalid prop key ${JSON.stringify(p.key)} (rolled back)` }
        }
        props.push({ key: p.key, value: p.value })
      }
      nodes.push({ id: op.id, kind: op.kind, x: op.x, y: op.y, shape, props })
    } else if (op.op === 'remove_node') {
      const idx = findIdx(op.id)
      if (idx < 0) return { ok: false, code: 'NODE_NOT_FOUND', message: `op[${i}] remove_node unknown id '${op.id}' (rolled back)` }
      nodes.splice(idx, 1)
      wires = wires.filter((w) => w.srcNode !== op.id && w.dstNode !== op.id)
    } else if (op.op === 'move_node') {
      const idx = findIdx(op.id)
      if (idx < 0) return { ok: false, code: 'NODE_NOT_FOUND', message: `op[${i}] move_node unknown id '${op.id}' (rolled back)` }
      if (!Number.isFinite(op.x) || !Number.isFinite(op.y)) {
        return { ok: false, code: 'INVALID_COORD', message: `op[${i}] non-finite coordinates (rolled back)` }
      }
      const cur = nodes[idx]!
      nodes[idx] = { ...cur, x: op.x, y: op.y }
    } else if (op.op === 'set_prop') {
      if (!isValidIdent(op.key)) {
        return { ok: false, code: 'INVALID_IDENT', message: `op[${i}] set_prop invalid key ${JSON.stringify(op.key)} (rolled back)` }
      }
      const idx = findIdx(op.id)
      if (idx < 0) return { ok: false, code: 'NODE_NOT_FOUND', message: `op[${i}] set_prop unknown id '${op.id}' (rolled back)` }
      const cur = nodes[idx]!
      const nextProps = cur.props.filter((p) => p.key !== op.key)
      nextProps.push({ key: op.key, value: op.value })
      nodes[idx] = { ...cur, props: nextProps }
    } else if (op.op === 'add_wire') {
      if (!isValidSimpleIdent(op.src_port) || !isValidSimpleIdent(op.dst_port)) {
        return { ok: false, code: 'INVALID_IDENT', message: `op[${i}] add_wire invalid port identifier (rolled back)` }
      }
      if (op.net !== undefined && !isValidIdent(op.net)) {
        return { ok: false, code: 'INVALID_IDENT', message: `op[${i}] add_wire invalid net identifier (rolled back)` }
      }
      if (findIdx(op.src_node) < 0 || findIdx(op.dst_node) < 0) {
        return { ok: false, code: 'DANGLING_WIRE', message: `op[${i}] wire endpoint missing (${op.src_node} -> ${op.dst_node}; rolled back)` }
      }
      wires.push({
        srcNode: op.src_node,
        srcPort: op.src_port,
        dstNode: op.dst_node,
        dstPort: op.dst_port,
        net: op.net ?? null,
      })
    } else if (op.op === 'remove_wire') {
      const idx = wires.findIndex(
        (w) =>
          w.srcNode === op.src_node &&
          w.srcPort === op.src_port &&
          w.dstNode === op.dst_node &&
          w.dstPort === op.dst_port,
      )
      if (idx < 0) return { ok: false, code: 'WIRE_NOT_FOUND', message: `op[${i}] wire not found (rolled back)` }
      wires.splice(idx, 1)
    }
  }

  return { ok: true, graph: { nodes, wires }, applied: ops.length }
}

/** Audit graph for duplicate IDs, dangling wires, and directed cycles (Kahn topological sort). */
export function validateGraph(graph: VnGraph, checkAcyclic: boolean): ValidationReport {
  const issues: ValidationIssue[] = []
  const idxMap = new Map<string, number>()
  graph.nodes.forEach((n, i) => {
    if (idxMap.has(n.id)) {
      issues.push({ code: 'DUPLICATE_NODE_ID', target: n.id, message: `Duplicate node '${n.id}'` })
    } else {
      idxMap.set(n.id, i)
    }
    if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) {
      issues.push({ code: 'NON_FINITE_POS', target: n.id, message: `Non-finite position on '${n.id}'` })
    }
  })

  const nCount = graph.nodes.length
  const adj: number[][] = Array.from({ length: nCount }, () => [])
  const inDeg = new Int32Array(nCount)
  for (const w of graph.wires) {
    const u = idxMap.get(w.srcNode)
    const v = idxMap.get(w.dstNode)
    if (u === undefined) issues.push({ code: 'DANGLING_SRC', target: w.srcNode, message: `Missing source node '${w.srcNode}'` })
    if (v === undefined) issues.push({ code: 'DANGLING_DST', target: w.dstNode, message: `Missing destination node '${w.dstNode}'` })
    if (u !== undefined && v !== undefined) {
      adj[u]?.push(v)
      inDeg[v] = (inDeg[v] ?? 0) + 1
    }
  }

  const queue: number[] = []
  for (let i = 0; i < nCount; i++) {
    if ((inDeg[i] ?? 0) === 0) queue.push(i)
  }
  let visited = 0
  for (let h = 0; h < queue.length; h++) {
    const u = queue[h]!
    visited++
    for (const v of adj[u] ?? []) {
      inDeg[v] = (inDeg[v] ?? 0) - 1
      if (inDeg[v] === 0) queue.push(v)
    }
  }

  const hasCycle = visited < nCount
  if (checkAcyclic && hasCycle) {
    issues.push({ code: 'CYCLE_DETECTED', target: 'graph', message: 'Directed cycle detected in acyclic graph check' })
  }
  return {
    valid: issues.length === 0,
    hasCycle,
    nodeCount: nCount,
    wireCount: graph.wires.length,
    issues,
  }
}
