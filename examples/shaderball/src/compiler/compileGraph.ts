import {
  NODE_CATALOG,
  type PortType,
  type ShaderGraph,
  type ShaderNode,
  type ShaderWire,
  getColorParam,
  getNumParam,
  hexToRgbTuple,
} from '../graph/types'

export interface CompileSuccess {
  readonly ok: true
  readonly vertexShader: string
  readonly fragmentShader: string
  readonly glslDisplay: string
  readonly wgslDisplay: string
  readonly compileMs: number
  readonly activeNodeCount: number
  readonly activeWireCount: number
  readonly activeNodeIds: ReadonlySet<string>
  readonly activeWireIds: ReadonlySet<string>
}

export interface CompileFailure {
  readonly ok: false
  readonly error: string
  readonly cycleNodeIds: ReadonlySet<string>
  readonly compileMs: number
  readonly activeNodeCount: number
  readonly activeWireCount: number
}

export type CompileResult = CompileSuccess | CompileFailure

interface ResolvedVal {
  readonly expr: string
  readonly type: PortType
}

type Lang = 'glsl' | 'wgsl'

function f32Lit(n: number): string {
  const fixed = Number.isFinite(n) ? n.toFixed(4) : '0.0000'
  return fixed
}

function vec3Lit(hex: string, lang: Lang): string {
  const [r, g, b] = hexToRgbTuple(hex)
  const ctor = lang === 'glsl' ? 'vec3' : 'vec3<f32>'
  // Convert sRGB picker color into linear lighting space
  const lr = Math.pow(r, 2.2)
  const lg = Math.pow(g, 2.2)
  const lb = Math.pow(b, 2.2)
  return `${ctor}(${f32Lit(lr)}, ${f32Lit(lg)}, ${f32Lit(lb)})`
}

function safeVar(nodeId: string, portId: string): string {
  const cleanId = nodeId.replace(/[^a-zA-Z0-9_]/g, '_')
  const cleanPort = portId.replace(/[^a-zA-Z0-9_]/g, '_')
  return `n_${cleanId}_${cleanPort}`
}

function coerce(val: ResolvedVal, target: PortType, lang: Lang): string {
  if (val.type === target) return val.expr
  if ((val.type === 'vec3' && target === 'color') || (val.type === 'color' && target === 'vec3')) {
    return val.expr
  }
  const v2 = lang === 'glsl' ? 'vec2' : 'vec2<f32>'
  const v3 = lang === 'glsl' ? 'vec3' : 'vec3<f32>'
  if (val.type === 'float') {
    if (target === 'vec2') return `${v2}(${val.expr})`
    if (target === 'vec3' || target === 'color') return `${v3}(${val.expr})`
  }
  if (val.type === 'vec2') {
    if (target === 'float') return `(${val.expr}).x`
    if (target === 'vec3' || target === 'color') return `${v3}(${val.expr}, 0.0)`
  }
  if (val.type === 'vec3' || val.type === 'color') {
    if (target === 'float') return `dot(${val.expr}, ${v3}(0.2126, 0.7152, 0.0722))`
    if (target === 'vec2') return `(${val.expr}).xy`
  }
  return val.expr
}

function detectCycleAndSort(
  nodes: readonly ShaderNode[],
  wires: readonly ShaderWire[],
): { readonly ok: true; readonly order: readonly ShaderNode[] } | { readonly ok: false; readonly error: string; readonly cycleNodeIds: ReadonlySet<string> } {
  const nodeMap = new Map<string, ShaderNode>()
  for (const n of nodes) nodeMap.set(n.id, n)

  // Directed edges: dependency -> consumer (fromNode -> toNode)
  const outgoing = new Map<string, string[]>()
  const indegree = new Map<string, number>()
  for (const n of nodes) {
    outgoing.set(n.id, [])
    indegree.set(n.id, 0)
  }

  for (const w of wires) {
    if (!nodeMap.has(w.fromNode) || !nodeMap.has(w.toNode)) continue
    if (w.fromNode === w.toNode) {
      const n = nodeMap.get(w.fromNode)
      const label = n ? NODE_CATALOG[n.kind].label : w.fromNode
      return {
        ok: false,
        error: `Self-cycle detected on ${label}`,
        cycleNodeIds: new Set([w.fromNode]),
      }
    }
    const list = outgoing.get(w.fromNode)
    if (list) list.push(w.toNode)
    indegree.set(w.toNode, (indegree.get(w.toNode) ?? 0) + 1)
  }

  const queue: string[] = []
  for (const [id, deg] of indegree) {
    if (deg === 0) queue.push(id)
  }

  const order: ShaderNode[] = []
  let head = 0
  while (head < queue.length) {
    const id = queue[head++]
    if (!id) continue
    const node = nodeMap.get(id)
    if (node) order.push(node)
    const nexts = outgoing.get(id)
    if (!nexts) continue
    for (const nxt of nexts) {
      const nextDeg = (indegree.get(nxt) ?? 1) - 1
      indegree.set(nxt, nextDeg)
      if (nextDeg === 0) queue.push(nxt)
    }
  }

  if (order.length !== nodes.length) {
    const sortedIds = new Set(order.map((n) => n.id))
    const cycleIds = new Set<string>()
    const names: string[] = []
    for (const n of nodes) {
      if (!sortedIds.has(n.id)) {
        cycleIds.add(n.id)
        names.push(NODE_CATALOG[n.kind].label)
      }
    }
    return {
      ok: false,
      error: `Cycle detected involving: ${names.slice(0, 4).join(' -> ')}`,
      cycleNodeIds: cycleIds,
    }
  }

  return { ok: true, order }
}

function collectReachable(
  rootId: string,
  wires: readonly ShaderWire[],
): { readonly nodeIds: Set<string>; readonly wireIds: Set<string> } {
  const nodeIds = new Set<string>([rootId])
  const wireIds = new Set<string>()
  const stack: string[] = [rootId]

  while (stack.length > 0) {
    const cur = stack.pop()
    if (!cur) continue
    for (const w of wires) {
      if (w.toNode === cur) {
        wireIds.add(w.id)
        if (!nodeIds.has(w.fromNode)) {
          nodeIds.add(w.fromNode)
          stack.push(w.fromNode)
        }
      }
    }
  }
  return { nodeIds, wireIds }
}

function collectPortSubgraph(
  outputNodeId: string,
  portId: string,
  wires: readonly ShaderWire[],
): Set<string> {
  const rootWires = wires.filter((w) => w.toNode === outputNodeId && w.toPort === portId)
  const visited = new Set<string>()
  const stack: string[] = []
  for (const w of rootWires) {
    if (!visited.has(w.fromNode)) {
      visited.add(w.fromNode)
      stack.push(w.fromNode)
    }
  }
  while (stack.length > 0) {
    const cur = stack.pop()
    if (!cur) continue
    for (const w of wires) {
      if (w.toNode === cur && !visited.has(w.fromNode)) {
        visited.add(w.fromNode)
        stack.push(w.fromNode)
      }
    }
  }
  return visited
}

function emitNodeCode(
  node: ShaderNode,
  incoming: Map<string, ShaderWire>,
  outputs: Map<string, ResolvedVal>,
  lang: Lang,
  stage: 'frag' | 'vert',
): string[] {
  const lines: string[] = []
  const decl = (type: PortType, name: string, expr: string): void => {
    if (lang === 'glsl') {
      const t = type === 'color' ? 'vec3' : type
      lines.push(`  ${t} ${name} = ${expr};`)
    } else {
      const t = type === 'float' ? 'f32' : type === 'vec2' ? 'vec2<f32>' : 'vec3<f32>'
      lines.push(`  let ${name}: ${t} = ${expr};`)
    }
    outputs.set(`${node.id}:${name.slice(`n_${node.id.replace(/[^a-zA-Z0-9_]/g, '_')}_`.length)}`, {
      expr: name,
      type,
    })
  }

  const readIn = (portId: string, expected: PortType, fallbackExpr: string): string => {
    const wire = incoming.get(`${node.id}:${portId}`)
    if (!wire) return fallbackExpr
    const src = outputs.get(`${wire.fromNode}:${wire.fromPort}`)
    if (!src) return fallbackExpr
    return coerce(src, expected, lang)
  }

  const rawIn = (portId: string): ResolvedVal | undefined => {
    const wire = incoming.get(`${node.id}:${portId}`)
    if (!wire) return undefined
    return outputs.get(`${wire.fromNode}:${wire.fromPort}`)
  }

  const v3 = lang === 'glsl' ? 'vec3' : 'vec3<f32>'
  const uTime = lang === 'glsl' ? 'uTime' : 'u.time'
  const posVar = stage === 'frag' ? 'vWorldPos' : 'worldPos'
  const nrmVar = stage === 'frag' ? 'N0' : 'worldNormal'
  const uvVar = stage === 'frag' ? 'vUv' : 'inUv'
  const viewVar = stage === 'frag' ? 'V' : 'viewDir'

  switch (node.kind) {
    case 'UV':
      decl('vec2', safeVar(node.id, 'uv'), uvVar)
      break

    case 'WorldPos': {
      const s = f32Lit(getNumParam(node, 'scale', 1.0))
      decl('vec3', safeVar(node.id, 'pos'), `(${posVar} * ${s})`)
      break
    }

    case 'Normal':
      decl('vec3', safeVar(node.id, 'normal'), nrmVar)
      break

    case 'Time': {
      const sp = f32Lit(getNumParam(node, 'speed', 1.0))
      decl('float', safeVar(node.id, 't'), `(${uTime} * ${sp})`)
      break
    }

    case 'Fresnel': {
      const pw = readIn('power', 'float', f32Lit(getNumParam(node, 'power', 3.0)))
      const bias = f32Lit(getNumParam(node, 'bias', 0.04))
      decl(
        'float',
        safeVar(node.id, 'factor'),
        `clamp(${bias} + (1.0 - ${bias}) * pow(1.0 - clamp(dot(${nrmVar}, ${viewVar}), 0.0, 1.0), max(${pw}, 0.05)), 0.0, 1.0)`,
      )
      break
    }

    case 'SimplexNoise3D': {
      const p = readIn('pos', 'vec3', posVar)
      const t = readIn('time', 'float', uTime)
      const sc = f32Lit(getNumParam(node, 'scale', 3.6))
      const sp = f32Lit(getNumParam(node, 'speed', 0.35))
      decl(
        'float',
        safeVar(node.id, 'value'),
        `(0.5 + 0.5 * snoise3(${p} * ${sc} + ${v3}(0.0, ${t} * ${sp}, ${t} * ${sp} * 0.6)))`,
      )
      break
    }

    case 'Voronoi': {
      const p = readIn('pos', 'vec3', posVar)
      const t = readIn('time', 'float', uTime)
      const sc = f32Lit(getNumParam(node, 'scale', 4.0))
      const jit = f32Lit(getNumParam(node, 'jitter', 0.92))
      const sp = f32Lit(getNumParam(node, 'speed', 0.2))
      const tmp = `vtmp_${node.id.replace(/[^a-zA-Z0-9_]/g, '_')}`
      const v2t = lang === 'glsl' ? 'vec2' : 'let'
      if (lang === 'glsl') {
        lines.push(`  ${v2t} ${tmp} = voronoi3(${p} * ${sc}, ${jit}, ${t} * ${sp});`)
      } else {
        lines.push(`  let ${tmp}: vec2<f32> = voronoi3(${p} * ${sc}, ${jit}, ${t} * ${sp});`)
      }
      decl('float', safeVar(node.id, 'dist'), `${tmp}.x`)
      decl('float', safeVar(node.id, 'edge'), `${tmp}.y`)
      break
    }

    case 'FBM': {
      const p = readIn('pos', 'vec3', posVar)
      const t = readIn('time', 'float', uTime)
      const sc = f32Lit(getNumParam(node, 'scale', 2.8))
      const oct = Math.max(1, Math.min(6, Math.round(getNumParam(node, 'octaves', 4))))
      const gain = f32Lit(getNumParam(node, 'gain', 0.52))
      const sp = f32Lit(getNumParam(node, 'speed', 0.25))
      decl(
        'float',
        safeVar(node.id, 'value'),
        `fbm3(${p} * ${sc} + ${v3}(0.0, ${t} * ${sp}, ${t} * ${sp} * 0.45), ${oct}, ${gain})`,
      )
      break
    }

    case 'WaveBands': {
      const p = readIn('pos', 'vec3', posVar)
      const t = readIn('time', 'float', uTime)
      const freq = f32Lit(getNumParam(node, 'freq', 7.0))
      const warp = f32Lit(getNumParam(node, 'warp', 0.9))
      const sp = f32Lit(getNumParam(node, 'speed', 0.9))
      decl('float', safeVar(node.id, 'value'), `waveBands(${p}, ${freq}, ${warp}, ${t} * ${sp})`)
      break
    }

    case 'Checker': {
      const p = readIn('pos', 'vec3', posVar)
      const sc = f32Lit(getNumParam(node, 'scale', 6.0))
      const sh = f32Lit(getNumParam(node, 'sharpness', 0.92))
      decl('float', safeVar(node.id, 'value'), `checker3(${p} * ${sc}, ${sh})`)
      break
    }

    case 'Mix': {
      const rawA = rawIn('a')
      const rawB = rawIn('b')
      const isVec =
        (rawA && (rawA.type === 'color' || rawA.type === 'vec3')) ||
        (rawB && (rawB.type === 'color' || rawB.type === 'vec3'))
      const outType: PortType = isVec ? 'color' : 'float'
      const fallbackA = isVec ? `${v3}(0.0)` : '0.0'
      const fallbackB = isVec ? `${v3}(1.0)` : '1.0'
      const a = readIn('a', outType, fallbackA)
      const b = readIn('b', outType, fallbackB)
      const t = readIn('t', 'float', f32Lit(getNumParam(node, 'factor', 0.5)))
      decl(outType, safeVar(node.id, 'result'), `mix(${a}, ${b}, clamp(${t}, 0.0, 1.0))`)
      break
    }

    case 'Multiply': {
      const rawA = rawIn('a')
      const rawB = rawIn('b')
      const isVec =
        (rawA && (rawA.type === 'color' || rawA.type === 'vec3')) ||
        (rawB && (rawB.type === 'color' || rawB.type === 'vec3'))
      const outType: PortType = isVec ? 'color' : 'float'
      const a = readIn('a', outType, isVec ? `${v3}(1.0)` : '1.0')
      const bFallback = f32Lit(getNumParam(node, 'b', 1.0))
      const b = readIn('b', outType, isVec ? `${v3}(${bFallback})` : bFallback)
      decl(outType, safeVar(node.id, 'result'), `(${a} * ${b})`)
      break
    }

    case 'Add': {
      const rawA = rawIn('a')
      const rawB = rawIn('b')
      const isVec =
        (rawA && (rawA.type === 'color' || rawA.type === 'vec3')) ||
        (rawB && (rawB.type === 'color' || rawB.type === 'vec3'))
      const outType: PortType = isVec ? 'color' : 'float'
      const a = readIn('a', outType, isVec ? `${v3}(0.0)` : '0.0')
      const bFallback = f32Lit(getNumParam(node, 'b', 0.0))
      const b = readIn('b', outType, isVec ? `${v3}(${bFallback})` : bFallback)
      decl(outType, safeVar(node.id, 'result'), `(${a} + ${b})`)
      break
    }

    case 'Sin': {
      const x = readIn('x', 'float', '0.0')
      const freq = f32Lit(getNumParam(node, 'freq', 3.14))
      const phase = f32Lit(getNumParam(node, 'phase', 0.0))
      decl('float', safeVar(node.id, 'value'), `(0.5 + 0.5 * sin(${x} * ${freq} + ${phase}))`)
      break
    }

    case 'Smoothstep': {
      const x = readIn('x', 'float', '0.5')
      const e0 = getNumParam(node, 'edge0', 0.2)
      const e1 = getNumParam(node, 'edge1', 0.8)
      const inverted = e0 > e1
      const loNum = Math.min(e0, e1)
      const hiNum = Math.max(loNum + 0.001, Math.max(e0, e1))
      const base = `smoothstep(${f32Lit(loNum)}, ${f32Lit(hiNum)}, ${x})`
      decl('float', safeVar(node.id, 'value'), inverted ? `(1.0 - ${base})` : base)
      break
    }

    case 'Power': {
      const b = readIn('base', 'float', '0.5')
      const exp = f32Lit(getNumParam(node, 'exp', 2.2))
      decl('float', safeVar(node.id, 'value'), `pow(max(${b}, 0.0001), ${exp})`)
      break
    }

    case 'ColorRamp': {
      const t = readIn('t', 'float', '0.5')
      const cA = vec3Lit(getColorParam(node, 'colorA', '#1e0308'), lang)
      const cB = vec3Lit(getColorParam(node, 'colorB', '#dc1f3a'), lang)
      const cC = vec3Lit(getColorParam(node, 'colorC', '#f75c40'), lang)
      const mid = f32Lit(getNumParam(node, 'mid', 0.5))
      decl('color', safeVar(node.id, 'color'), `colorRamp3(${t}, ${cA}, ${cB}, ${cC}, ${mid})`)
      break
    }

    case 'ConstantFloat':
      decl('float', safeVar(node.id, 'value'), f32Lit(getNumParam(node, 'value', 0.5)))
      break

    case 'ConstantColor':
      decl('color', safeVar(node.id, 'color'), vec3Lit(getColorParam(node, 'color', '#dc1f3a'), lang))
      break

    case 'BeerLambertBlood': {
      const base = readIn('base', 'color', `${v3}(0.68, 0.03, 0.06)`)
      const depth = readIn('depth', 'float', '0.5')
      const fr = readIn('fresnel', 'float', `pow(1.0 - clamp(dot(${nrmVar}, ${viewVar}), 0.0, 1.0), 3.0)`)
      const thick = f32Lit(getNumParam(node, 'thickness', 2.3))
      const scat = f32Lit(getNumParam(node, 'scatter', 0.9))
      const tmp = `bl_${node.id.replace(/[^a-zA-Z0-9_]/g, '_')}`
      if (lang === 'glsl') {
        lines.push(`  vec3 ${tmp}_col = beerLambertBody(${base}, ${depth}, ${fr}, ${thick}, ${scat});`)
        lines.push(`  vec3 ${tmp}_sss = beerLambertScatter(${depth}, ${fr}, ${thick}, ${scat});`)
      } else {
        lines.push(`  let ${tmp}_col: vec3<f32> = beerLambertBody(${base}, ${depth}, ${fr}, ${thick}, ${scat});`)
        lines.push(`  let ${tmp}_sss: vec3<f32> = beerLambertScatter(${depth}, ${fr}, ${thick}, ${scat});`)
      }
      decl('color', safeVar(node.id, 'color'), `${tmp}_col`)
      decl('color', safeVar(node.id, 'emission'), `${tmp}_sss`)
      break
    }

    case 'WetClearcoat': {
      const col = readIn('color', 'color', `${v3}(0.18, 0.015, 0.025)`)
      const fr = readIn('fresnel', 'float', `pow(1.0 - clamp(dot(${nrmVar}, ${viewVar}), 0.0, 1.0), 4.0)`)
      const wet = f32Lit(getNumParam(node, 'wetness', 0.95))
      const dark = f32Lit(getNumParam(node, 'darken', 0.24))
      decl('color', safeVar(node.id, 'color'), `(${col} * (1.0 - ${dark} * ${wet}) + ${v3}(0.08, 0.008, 0.014) * ${fr} * ${wet})`)
      decl('float', safeVar(node.id, 'coat'), `clamp(${wet}, 0.0, 1.0)`)
      decl('float', safeVar(node.id, 'roughness'), `mix(0.32, 0.055, ${wet})`)
      break
    }

    case 'Iridescence': {
      const fr = readIn('fresnel', 'float', `pow(1.0 - clamp(dot(${nrmVar}, ${viewVar}), 0.0, 1.0), 2.2)`)
      const shift = readIn('shift', 'float', '0.0')
      const str = f32Lit(getNumParam(node, 'strength', 0.9))
      const film = f32Lit(getNumParam(node, 'filmThickness', 2.6))
      decl('color', safeVar(node.id, 'color'), `thinFilmIridescence(${fr}, ${shift}, ${film}, ${str})`)
      break
    }

    case 'MaterialOutput':
      break
  }

  return lines
}

const GLSL_NOISE_LIB = /* glsl */ `
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

float snoise3(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(
    i.z + vec4(0.0, i1.z, i2.z, 1.0))
    + i.y + vec4(0.0, i1.y, i2.y, 1.0))
    + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

float fbm3(vec3 p, int octaves, float gain) {
  float sum = 0.0;
  float amp = 0.5;
  float norm = 0.0;
  for (int i = 0; i < 6; i++) {
    if (i >= octaves) break;
    sum += amp * (0.5 + 0.5 * snoise3(p));
    norm += amp;
    p = p * 2.07 + vec3(13.1, 7.7, 5.3);
    amp *= gain;
  }
  return sum / max(norm, 0.001);
}

vec3 hash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}

vec2 voronoi3(vec3 x, float jitter, float phase) {
  vec3 n = floor(x);
  vec3 f = fract(x);
  float d1 = 8.0;
  float d2 = 8.0;
  for (int k = -1; k <= 1; k++) {
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec3 g = vec3(float(i), float(j), float(k));
        vec3 o = hash33(n + g);
        o = 0.5 + 0.45 * jitter * sin(phase + 6.2831 * o);
        vec3 r = g + o - f;
        float d = dot(r, r);
        if (d < d1) { d2 = d1; d1 = d; }
        else if (d < d2) { d2 = d; }
      }
    }
  }
  float f1 = sqrt(d1);
  float edge = sqrt(d2) - f1;
  return vec2(clamp(f1, 0.0, 1.0), clamp(edge, 0.0, 1.0));
}

float waveBands(vec3 p, float freq, float warp, float t) {
  float w = snoise3(p * 1.45 + vec3(0.0, t * 0.25, t * 0.18)) * warp;
  return 0.5 + 0.5 * sin((p.y * 1.15 + p.x * 0.55 + w) * freq - t * 2.2);
}

float checker3(vec3 p, float sharpness) {
  vec3 q = sin(p * 3.14159265);
  float prod = q.x * q.y * q.z;
  float w = mix(0.45, 0.02, clamp(sharpness, 0.0, 1.0));
  return smoothstep(-w, w, prod);
}

vec3 colorRamp3(float t, vec3 cA, vec3 cB, vec3 cC, float mid) {
  float k = clamp(t, 0.0, 1.0);
  if (k < mid) return mix(cA, cB, k / max(mid, 0.001));
  return mix(cB, cC, (k - mid) / max(1.0 - mid, 0.001));
}

vec3 beerLambertBody(vec3 tint, float depth, float rim, float thickness, float scatter) {
  vec3 sigmaA = vec3(0.55, 5.20, 6.40);
  float optDepth = max(0.18, (0.55 + depth * 1.45) * thickness * (1.0 - rim * 0.52));
  vec3 trans = exp(-optDepth * sigmaA);
  vec3 deepVenous = vec3(0.012, 0.0004, 0.0012);
  vec3 arterial = vec3(0.46, 0.008, 0.022);
  vec3 body = tint * trans * 0.72 + mix(arterial * 0.36, deepVenous, smoothstep(0.2, 3.2, optDepth)) * (1.0 - trans.r);
  return body + arterial * pow(rim, 1.8) * scatter * 0.14;
}

vec3 beerLambertScatter(float depth, float rim, float thickness, float scatter) {
  float thin = exp(-max(0.15, (0.45 + depth * 1.2) * thickness) * 0.85);
  vec3 rubyLit = vec3(0.68, 0.010, 0.024);
  vec3 ember = vec3(0.84, 0.085, 0.038);
  float rimFocus = pow(clamp(rim, 0.0, 1.0), 2.4);
  return mix(rubyLit, ember, rimFocus * 0.55) * (thin * 0.18 + rimFocus * 0.42) * scatter * 0.52;
}

vec3 thinFilmIridescence(float fresnel, float shift, float film, float strength) {
  float phase = (fresnel * 1.45 + shift * 0.65) * film * 3.14159;
  vec3 spectrum = 0.5 + 0.5 * cos(phase + vec3(0.0, 2.094, 4.188));
  vec3 tuned = mix(vec3(0.86, 0.84, 0.82), spectrum, 0.62);
  return tuned * strength;
}
`

const GLSL_PBR_STUDIO = /* glsl */ `
const float PI = 3.14159265359;

float envLobe(vec3 r, vec3 center, vec3 spread) {
  vec3 d = (r - normalize(center)) / spread;
  return exp(-dot(d, d));
}

// Procedural Darkroom Lookdev Studio HDR Environment (crisp softbox strips + bone rim + subtle crimson floor bounce)
vec3 sampleStudioEnv(vec3 R, float rough) {
  float blur = 1.0 + rough * rough * 6.8;
  vec3 colObs = vec3(0.010, 0.010, 0.012);
  vec3 colCyclo = vec3(0.032, 0.024, 0.028);
  vec3 colBone = vec3(0.97, 0.94, 0.88);
  vec3 colCool = vec3(0.76, 0.82, 0.90);
  vec3 colCrimson = vec3(0.42, 0.022, 0.055);

  float horizon = smoothstep(-0.3, 0.35, R.y);
  vec3 base = mix(colObs, colCyclo, horizon * 0.75);

  // Overhead precision lightbank softbox strip
  float stripTop = envLobe(R, vec3(0.10, 0.94, 0.32), vec3(0.46, 0.10, 0.14) * blur);
  // Key warm-bone softbox left-front
  float keyBox = envLobe(R, vec3(-0.66, 0.50, 0.56), vec3(0.16, 0.32, 0.18) * blur);
  // Razor-sharp vertical rim strip right-back
  float rimStrip = envLobe(R, vec3(0.80, 0.28, -0.52), vec3(0.09, 0.44, 0.16) * blur);
  // Subtle cool architectural fill strip
  float coolStrip = envLobe(R, vec3(0.54, 0.18, 0.82), vec3(0.22, 0.08, 0.20) * blur);
  // Low-angle crimson cyclorama bounce (only from below horizon)
  float crimsonFill = envLobe(R, vec3(-0.45, -0.62, -0.35), vec3(0.60, 0.28, 0.60) * blur) * smoothstep(0.1, -0.5, R.y);

  float energyComp = 1.0 / (1.0 + rough * 1.35);
  vec3 env = base
    + colBone * (stripTop * 2.35 + keyBox * 1.95 + rimStrip * 1.85) * energyComp
    + colCool * coolStrip * 0.85 * energyComp
    + colCrimson * crimsonFill * 0.75;
  return env;
}

float D_GGX(float ndh, float a) {
  float a2 = a * a;
  float d = (ndh * ndh) * (a2 - 1.0) + 1.0;
  return a2 / max(PI * d * d, 0.0001);
}

float G_SchlickGGX(float ndv, float k) {
  return ndv / max(ndv * (1.0 - k) + k, 0.0001);
}

float G_Smith(float ndv, float ndl, float rough) {
  float r = rough + 1.0;
  float k = (r * r) / 8.0;
  return G_SchlickGGX(ndv, k) * G_SchlickGGX(ndl, k);
}

vec3 F_Schlick(float cosTheta, vec3 F0) {
  return F0 + (1.0 - F0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}

vec3 evalDirectLight(
  vec3 N, vec3 V, vec3 L, vec3 radiance,
  vec3 albedo, float rough, float metal, float coat, vec3 F0
) {
  vec3 H = normalize(V + L);
  float ndl = max(dot(N, L), 0.0);
  float ndv = max(dot(N, V), 0.001);
  float ndh = max(dot(N, H), 0.0);
  float vdh = max(dot(V, H), 0.0);
  if (ndl <= 0.0) return vec3(0.0);

  float a = max(rough * rough, 0.003);
  float D = D_GGX(ndh, a);
  float G = G_Smith(ndv, ndl, rough);
  vec3 F = F_Schlick(vdh, F0);

  vec3 spec = (D * G * F) / max(4.0 * ndv * ndl, 0.001);
  vec3 kD = (vec3(1.0) - F) * (1.0 - metal);
  vec3 diff = kD * albedo / PI;

  // Dual-lobe crisp clearcoat (IOR 1.5 -> F0 = 0.04, low roughness)
  float coatRough = 0.045;
  float Dc = D_GGX(ndh, coatRough * coatRough);
  float Gc = G_Smith(ndv, ndl, coatRough);
  float Fc = 0.04 + 0.96 * pow(1.0 - vdh, 5.0);
  float coatSpec = (Dc * Gc * Fc) / max(4.0 * ndv * ndl, 0.001) * coat;

  return ((diff + spec) * (1.0 - 0.25 * coat * Fc) + vec3(coatSpec)) * radiance * ndl;
}

vec3 acesToneMap(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}
`

const WGSL_HELPERS = /* wgsl */ `
fn snoise3(v: vec3<f32>) -> f32 {
  let i = floor(v);
  let f = fract(v);
  let u = f * f * (3.0 - 2.0 * f);
  let n = dot(i, vec3<f32>(1.0, 57.0, 113.0));
  return fract(sin(n + dot(u, vec3<f32>(12.9898, 78.233, 37.719))) * 43758.5453) * 2.0 - 1.0;
}

fn fbm3(p_in: vec3<f32>, octaves: i32, gain: f32) -> f32 {
  var p = p_in;
  var sum = 0.0;
  var amp = 0.5;
  var norm = 0.0;
  for (var i = 0; i < 6; i = i + 1) {
    if (i >= octaves) { break; }
    sum = sum + amp * (0.5 + 0.5 * snoise3(p));
    norm = norm + amp;
    p = p * 2.07 + vec3<f32>(13.1, 7.7, 5.3);
    amp = amp * gain;
  }
  return sum / max(norm, 0.001);
}

fn voronoi3(x: vec3<f32>, jitter: f32, phase: f32) -> vec2<f32> {
  let n = floor(x);
  let f = fract(x);
  var d1 = 8.0;
  var d2 = 8.0;
  for (var k = -1; k <= 1; k = k + 1) {
    for (var j = -1; j <= 1; j = j + 1) {
      for (var i = -1; i <= 1; i = i + 1) {
        let g = vec3<f32>(f32(i), f32(j), f32(k));
        let h = fract(sin(vec3<f32>(dot(n + g, vec3<f32>(127.1, 311.7, 74.7)),
                                    dot(n + g, vec3<f32>(269.5, 183.3, 246.1)),
                                    dot(n + g, vec3<f32>(113.5, 271.9, 124.6)))) * 43758.5453);
        let o = 0.5 + 0.45 * jitter * sin(phase + 6.2831 * h);
        let r = g + o - f;
        let d = dot(r, r);
        if (d < d1) { d2 = d1; d1 = d; }
        else if (d < d2) { d2 = d; }
      }
    }
  }
  let f1 = sqrt(d1);
  return vec2<f32>(clamp(f1, 0.0, 1.0), clamp(sqrt(d2) - f1, 0.0, 1.0));
}

fn waveBands(p: vec3<f32>, freq: f32, warp: f32, t: f32) -> f32 {
  let w = snoise3(p * 1.45 + vec3<f32>(0.0, t * 0.25, t * 0.18)) * warp;
  return 0.5 + 0.5 * sin((p.y * 1.15 + p.x * 0.55 + w) * freq - t * 2.2);
}

fn checker3(p: vec3<f32>, sharpness: f32) -> f32 {
  let q = sin(p * 3.14159265);
  let w = mix(0.45, 0.02, clamp(sharpness, 0.0, 1.0));
  return smoothstep(-w, w, q.x * q.y * q.z);
}

fn colorRamp3(t: f32, cA: vec3<f32>, cB: vec3<f32>, cC: vec3<f32>, mid: f32) -> vec3<f32> {
  let k = clamp(t, 0.0, 1.0);
  if (k < mid) { return mix(cA, cB, k / max(mid, 0.001)); }
  return mix(cB, cC, (k - mid) / max(1.0 - mid, 0.001));
}

fn beerLambertBody(tint: vec3<f32>, depth: f32, rim: f32, thickness: f32, scatter: f32) -> vec3<f32> {
  let sigmaA = vec3<f32>(0.38, 4.80, 5.90);
  let optDepth = max(0.05, (0.35 + depth * 1.15) * thickness * (1.0 - rim * 0.45));
  let trans = exp(-optDepth * sigmaA);
  let deepVenous = vec3<f32>(0.015, 0.0005, 0.0015);
  let arterial = vec3<f32>(0.72, 0.012, 0.036);
  let body = tint * trans + mix(arterial * 0.42, deepVenous, smoothstep(0.15, 3.6, optDepth)) * (1.0 - trans.r);
  return body + arterial * rim * scatter * 0.16;
}

fn beerLambertScatter(depth: f32, rim: f32, thickness: f32, scatter: f32) -> vec3<f32> {
  let thin = exp(-max(0.05, (0.25 + depth) * thickness) * 0.55);
  return mix(vec3<f32>(0.92, 0.015, 0.032), vec3<f32>(0.92, 0.11, 0.055), rim * 0.45) * (thin * 0.42 + rim * 0.65) * scatter;
}

fn thinFilmIridescence(fresnel: f32, shift: f32, film: f32, strength: f32) -> vec3<f32> {
  let phase = (fresnel * 1.65 + shift * 0.85) * film * 3.14159;
  let spectrum = 0.5 + 0.5 * cos(phase + vec3<f32>(0.0, 2.094, 4.188));
  return mix(vec3<f32>(0.82, 0.80, 0.78), spectrum, 0.78) * strength;
}
`

export function compileShaderGraph(graph: ShaderGraph): CompileResult {
  const t0 = performance.now()
  const outNode = graph.nodes.find((n) => n.kind === 'MaterialOutput')
  if (!outNode) {
    return {
      ok: false,
      error: 'Missing Material Output node in graph.',
      cycleNodeIds: new Set(),
      compileMs: performance.now() - t0,
      activeNodeCount: 0,
      activeWireCount: 0,
    }
  }

  const sorted = detectCycleAndSort(graph.nodes, graph.wires)
  if (!sorted.ok) {
    return {
      ok: false,
      error: sorted.error,
      cycleNodeIds: sorted.cycleNodeIds,
      compileMs: performance.now() - t0,
      activeNodeCount: 0,
      activeWireCount: 0,
    }
  }

  const reachable = collectReachable(outNode.id, graph.wires)
  const incoming = new Map<string, ShaderWire>()
  for (const w of graph.wires) {
    incoming.set(`${w.toNode}:${w.toPort}`, w)
  }

  const activeOrder = sorted.order.filter((n) => reachable.nodeIds.has(n.id))

  // Displacement subgraph for real vertex displacement
  const dispSubgraph = collectPortSubgraph(outNode.id, 'Displacement', graph.wires)
  const dispOrder = activeOrder.filter((n) => dispSubgraph.has(n.id))
  const dispScale = f32Lit(getNumParam(outNode, 'dispScale', 0.08))

  // Emit GLSL vertex displacement statements
  const glslVertOutputs = new Map<string, ResolvedVal>()
  const glslVertLines: string[] = []
  for (const n of dispOrder) {
    glslVertLines.push(...emitNodeCode(n, incoming, glslVertOutputs, 'glsl', 'vert'))
  }
  const dispWire = incoming.get(`${outNode.id}:Displacement`)
  let glslDispExpr = '0.0'
  if (dispWire) {
    const src = glslVertOutputs.get(`${dispWire.fromNode}:${dispWire.fromPort}`)
    if (src) glslDispExpr = `(${coerce(src, 'float', 'glsl')} * ${dispScale})`
  }

  // Emit GLSL fragment node evaluation
  const glslFragOutputs = new Map<string, ResolvedVal>()
  const glslFragLines: string[] = []
  for (const n of activeOrder) {
    if (n.kind === 'MaterialOutput') continue
    glslFragLines.push(...emitNodeCode(n, incoming, glslFragOutputs, 'glsl', 'frag'))
  }

  const readOutGlsl = (port: string, type: PortType, fallback: string): string => {
    const w = incoming.get(`${outNode.id}:${port}`)
    if (!w) return fallback
    const src = glslFragOutputs.get(`${w.fromNode}:${w.fromPort}`)
    if (!src) return fallback
    return coerce(src, type, 'glsl')
  }

  const gBase = readOutGlsl('BaseColor', 'color', vec3Lit(getColorParam(outNode, 'baseColor', '#3d0610'), 'glsl'))
  const gRough = readOutGlsl('Roughness', 'float', f32Lit(getNumParam(outNode, 'roughness', 0.24)))
  const gMetal = readOutGlsl('Metallic', 'float', f32Lit(getNumParam(outNode, 'metallic', 0.05)))
  const gCoat = readOutGlsl('Clearcoat', 'float', f32Lit(getNumParam(outNode, 'clearcoat', 0.4)))
  const gEmiss = readOutGlsl('Emission', 'color', 'vec3(0.0)')
  const gBump = readOutGlsl('Bump', 'float', '0.0')
  const bumpScale = f32Lit(getNumParam(outNode, 'bumpScale', 0.65))

  const vertexShader = /* glsl */ `
uniform float uTime;
out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec2 vUv;
out float vDisp;
${GLSL_NOISE_LIB}

void main() {
  vec4 wp4 = modelMatrix * vec4(position, 1.0);
  vec3 worldPos = wp4.xyz;
  vec3 worldNormal = normalize(mat3(modelMatrix) * normal);
  vec3 viewDir = normalize(cameraPosition - worldPos);
  vec2 inUv = uv;
${glslVertLines.join('\n')}
  float dispAmt = ${glslDispExpr};
  vec3 displaced = position + normal * dispAmt;
  vec4 finalWorld = modelMatrix * vec4(displaced, 1.0);
  vWorldPos = finalWorld.xyz;
  vWorldNormal = worldNormal;
  vUv = uv;
  vDisp = dispAmt;
  gl_Position = projectionMatrix * viewMatrix * finalWorld;
}
`.trim()

  const fragmentShader = /* glsl */ `
uniform float uTime;
in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec2 vUv;
in float vDisp;
out vec4 fragColor;
${GLSL_NOISE_LIB}
${GLSL_PBR_STUDIO}

void main() {
  vec3 N0 = normalize(vWorldNormal);
  if (!gl_FrontFacing) N0 = -N0;
  vec3 V = normalize(cameraPosition - vWorldPos);

  // --- Compiled Vein Shader Graph ---
${glslFragLines.join('\n')}

  vec3 matBaseColor = max(${gBase}, vec3(0.0));
  float matRoughness = clamp(${gRough}, 0.025, 0.99);
  float matMetallic = clamp(${gMetal}, 0.0, 1.0);
  float matClearcoat = clamp(${gCoat}, 0.0, 1.0);
  vec3 matEmission = max(${gEmiss}, vec3(0.0));
  float matBump = ${gBump};

  // Mikkelsen screen-space derivative bump perturbation (clamped to prevent silhouette faceting)
  vec3 dPosX = dFdx(vWorldPos);
  vec3 dPosY = dFdy(vWorldPos);
  vec3 r1 = cross(dPosY, N0);
  vec3 r2 = cross(N0, dPosX);
  float det = dot(dPosX, r1);
  vec3 surfGrad = sign(det) * (dFdx(matBump) * r1 + dFdy(matBump) * r2);
  float gradLen = length(surfGrad);
  float safeDet = max(abs(det), 1e-6);
  vec3 clampedGrad = surfGrad / max(1.0, gradLen / (safeDet * 2.4));
  vec3 N = normalize(safeDet * N0 - (${bumpScale} * 0.22) * clampedGrad);
  if (length(N) < 0.001) N = N0;

  vec3 F0 = mix(vec3(0.04), matBaseColor, matMetallic);
  float ndv = max(dot(N, V), 0.001);

  // 3-point studio lighting: warm-bone key, bone rim, subtle crimson fill
  vec3 Lo = vec3(0.0);
  Lo += evalDirectLight(N, V, normalize(vec3(-2.6, 3.4, 2.8)), vec3(3.15, 2.98, 2.74), matBaseColor, matRoughness, matMetallic, matClearcoat, F0);
  Lo += evalDirectLight(N, V, normalize(vec3(3.2, 1.6, -2.4)), vec3(2.35, 2.18, 1.98), matBaseColor, matRoughness, matMetallic, matClearcoat, F0);
  Lo += evalDirectLight(N, V, normalize(vec3(-1.8, -1.5, -2.2)), vec3(1.15, 0.09, 0.16), matBaseColor, matRoughness, matMetallic, matClearcoat, F0);

  // Procedural Studio HDR IBL specular + diffuse + clearcoat reflection
  vec3 R = reflect(-V, N);
  vec3 envSpec = sampleStudioEnv(R, matRoughness);
  vec3 envDiff = sampleStudioEnv(N, 0.92);
  vec3 F_ibl = F_Schlick(ndv, F0);
  vec3 kD_ibl = (vec3(1.0) - F_ibl) * (1.0 - matMetallic);

  vec3 coatEnv = sampleStudioEnv(R, 0.04);
  float Fc_ibl = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);

  vec3 ambient = kD_ibl * matBaseColor * envDiff * 0.42
    + envSpec * F_ibl * mix(0.88, 1.25, matMetallic)
    + coatEnv * Fc_ibl * matClearcoat * 1.15;

  // Subtle cavity AO darkening on inner cutaway undersides
  float cavityAO = mix(0.76, 1.0, smoothstep(-1.1, 0.55, vWorldPos.y));
  vec3 color = (Lo + ambient) * cavityAO + matEmission;

  // ACES Filmic tone mapping + sRGB gamma
  color = acesToneMap(color);
  color = pow(color, vec3(1.0 / 2.2));
  fragColor = vec4(color, 1.0);
}
`.trim()

  // Emit matching readable WGSL shader module
  const wgslVertOutputs = new Map<string, ResolvedVal>()
  const wgslVertLines: string[] = []
  for (const n of dispOrder) {
    wgslVertLines.push(...emitNodeCode(n, incoming, wgslVertOutputs, 'wgsl', 'vert'))
  }
  let wgslDispExpr = '0.0'
  if (dispWire) {
    const src = wgslVertOutputs.get(`${dispWire.fromNode}:${dispWire.fromPort}`)
    if (src) wgslDispExpr = `(${coerce(src, 'float', 'wgsl')} * ${dispScale})`
  }

  const wgslFragOutputs = new Map<string, ResolvedVal>()
  const wgslFragLines: string[] = []
  for (const n of activeOrder) {
    if (n.kind === 'MaterialOutput') continue
    wgslFragLines.push(...emitNodeCode(n, incoming, wgslFragOutputs, 'wgsl', 'frag'))
  }

  const readOutWgsl = (port: string, type: PortType, fallback: string): string => {
    const w = incoming.get(`${outNode.id}:${port}`)
    if (!w) return fallback
    const src = wgslFragOutputs.get(`${w.fromNode}:${w.fromPort}`)
    if (!src) return fallback
    return coerce(src, type, 'wgsl')
  }

  const wBase = readOutWgsl('BaseColor', 'color', vec3Lit(getColorParam(outNode, 'baseColor', '#3d0610'), 'wgsl'))
  const wRough = readOutWgsl('Roughness', 'float', f32Lit(getNumParam(outNode, 'roughness', 0.24)))
  const wMetal = readOutWgsl('Metallic', 'float', f32Lit(getNumParam(outNode, 'metallic', 0.05)))
  const wCoat = readOutWgsl('Clearcoat', 'float', f32Lit(getNumParam(outNode, 'clearcoat', 0.4)))
  const wEmiss = readOutWgsl('Emission', 'color', 'vec3<f32>(0.0)')
  const wBump = readOutWgsl('Bump', 'float', '0.0')

  const wgslDisplay = /* wgsl */ `// Generated by Vein Shader Graph Compiler (${activeOrder.length} active nodes, ${reachable.wireIds.size} wires)
struct Uniforms {
  mvp: mat4x4<f32>,
  model: mat4x4<f32>,
  camera_pos: vec3<f32>,
  time: f32,
};
@group(0) @binding(0) var<uniform> u: Uniforms;

struct VsOut {
  @builtin(position) clip_pos: vec4<f32>,
  @location(0) world_pos: vec3<f32>,
  @location(1) world_normal: vec3<f32>,
  @location(2) uv: vec2<f32>,
};
${WGSL_HELPERS}
@vertex
fn vs_main(
  @location(0) position: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) inUv: vec2<f32>,
) -> VsOut {
  let worldPos = (u.model * vec4<f32>(position, 1.0)).xyz;
  let worldNormal = normalize((u.model * vec4<f32>(normal, 0.0)).xyz);
  let viewDir = normalize(u.camera_pos - worldPos);
${wgslVertLines.join('\n')}
  let dispAmt: f32 = ${wgslDispExpr};
  let displaced = position + normal * dispAmt;
  var out: VsOut;
  out.clip_pos = u.mvp * vec4<f32>(displaced, 1.0);
  out.world_pos = (u.model * vec4<f32>(displaced, 1.0)).xyz;
  out.world_normal = worldNormal;
  out.uv = inUv;
  return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
  let vWorldPos = in.world_pos;
  let N0 = normalize(in.world_normal);
  let V = normalize(u.camera_pos - vWorldPos);
  let vUv = in.uv;
${wgslFragLines.join('\n')}
  let mat_base_color: vec3<f32> = max(${wBase}, vec3<f32>(0.0));
  let mat_roughness: f32 = clamp(${wRough}, 0.025, 0.99);
  let mat_metallic: f32 = clamp(${wMetal}, 0.0, 1.0);
  let mat_clearcoat: f32 = clamp(${wCoat}, 0.0, 1.0);
  let mat_emission: vec3<f32> = max(${wEmiss}, vec3<f32>(0.0));
  let mat_bump: f32 = ${wBump};

  // Screen-space derivative normal perturbation + Cook-Torrance GGX studio shading
  let dpx = dpdx(vWorldPos);
  let dpy = dpdy(vWorldPos);
  let grad = dpdx(mat_bump) * cross(dpy, N0) + dpdy(mat_bump) * cross(N0, dpx);
  let N = normalize(N0 - (${bumpScale} * 0.28) * grad);
  let ndl = max(dot(N, normalize(vec3<f32>(-2.6, 3.4, 2.8))), 0.0);
  let fres = pow(1.0 - max(dot(N, V), 0.0), 5.0);
  let lit = mat_base_color * (0.22 + 0.85 * ndl) * (1.0 - mat_metallic * 0.5)
    + vec3<f32>(0.97, 0.951, 0.912) * fres * (0.35 + 0.65 * mat_clearcoat) * (1.0 - mat_roughness * 0.6)
    + mat_emission;
  return vec4<f32>(pow(clamp(lit, vec3<f32>(0.0), vec3<f32>(1.0)), vec3<f32>(1.0 / 2.2)), 1.0);
}
`.trim()

  const glslDisplay = `// Generated by Vein Shader Graph Compiler (${activeOrder.length} active nodes, ${reachable.wireIds.size} wires)\n// === VERTEX SHADER (GLSL ES 3.00) ===\n#version 300 es\nprecision highp float;\n${vertexShader}\n\n// === FRAGMENT SHADER (GLSL ES 3.00) ===\n#version 300 es\nprecision highp float;\n${fragmentShader}`

  return {
    ok: true,
    vertexShader,
    fragmentShader,
    glslDisplay,
    wgslDisplay,
    compileMs: performance.now() - t0,
    activeNodeCount: activeOrder.length,
    activeWireCount: reachable.wireIds.size,
    activeNodeIds: reachable.nodeIds,
    activeWireIds: reachable.wireIds,
  }
}
