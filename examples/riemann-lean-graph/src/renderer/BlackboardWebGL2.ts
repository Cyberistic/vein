// Pure WebGL2 hardware-accelerated Manim Blackboard / Paper background AND full-scale
// 175,557-node / 909,821-edge GPU proof graph renderer:
// - Crisp zoom-synced hairline coordinate grid & micro-dots.
// - Live WebGL2 rendering of ALL 909,821 real Lean 4 import edges + ALL 175,557 real nodes
//   with spine-invariant multi-scale unfolding (u_ySpread) and kinetic topological energy waves.
// - Seamless cross-fade into Canvas2D vector theorem cards as camera dives into close-up scale.
// - Zero WebGL leaks (all shaders, programs, VAOs, VBOs released in dispose()).

import {
  KIND_AXIOM,
  KIND_DEF,
  KIND_IMPORT,
  KIND_LEMMA,
  KIND_MAIN_RH,
  KIND_THEOREM,
  type LoadedRiemannGraph,
} from "../data/graphLoader.ts";
import { getSpineCenterY } from "../data/dagLayout.ts";
import { computeYSpread, type CameraState } from "../tour/flyThrough.ts";

export type ThemeMode = "blackboard" | "paper";

const KIND_COLORS_DARK: ReadonlyArray<readonly [number, number, number]> = [
  [0.655, 0.545, 0.980], // 0 Import: luminous lavender-violet #A78BFA
  [0.988, 0.435, 0.396], // 1 Axiom: coral #FC6F65
  [0.345, 0.835, 0.969], // 2 Def/Struct: sapphire-cyan #58D5F7
  [0.973, 0.835, 0.494], // 3 Lemma: Manim warm gold #F8D57E
  [0.365, 0.824, 0.945], // 4 Theorem: luminous cyan #5DD2F1
  [1.0, 0.945, 0.776],   // 5 Main RH: golden-white #FFF1C6
];

const KIND_COLORS_PAPER: ReadonlyArray<readonly [number, number, number]> = [
  [0.44, 0.28, 0.78],
  [0.82, 0.22, 0.18],
  [0.06, 0.50, 0.66],
  [0.74, 0.45, 0.06],
  [0.08, 0.46, 0.62],
  [0.78, 0.34, 0.04],
];

const BG_VERT = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 v_ndc;
void main() {
  vec2 p = POS[gl_VertexID];
  v_ndc = p;
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const BG_FRAG = `#version 300 es
precision highp float;
in vec2 v_ndc;
uniform vec2 u_viewport;
uniform vec2 u_camCenter;
uniform vec2 u_camHalf;
uniform float u_isPaper;
out vec4 outColor;

void main() {
  vec2 world = u_camCenter + vec2(v_ndc.x * u_camHalf.x, -v_ndc.y * u_camHalf.y);
  float pxPerWorld = u_viewport.x / max(1.0, u_camHalf.x * 2.0);

  // Adaptive power-of-2 coordinate grid & micro-dots synced smoothly to camera zoom
  float rawStep = 36.0 / max(1e-5, pxPerWorld);
  float logStep = floor(log2(max(1.0, rawStep)));
  float stepA = pow(2.0, logStep);
  float stepB = stepA * 2.0;
  float blend = clamp(fract(log2(max(1.0, rawStep))), 0.0, 1.0);

  vec2 dA = abs(fract(world / stepA + 0.5) - 0.5) * stepA * pxPerWorld;
  vec2 dB = abs(fract(world / stepB + 0.5) - 0.5) * stepB * pxPerWorld;

  float lineX = 1.0 - smoothstep(0.45, 1.15, dB.x);
  float lineY = 1.0 - smoothstep(0.45, 1.15, dB.y);
  float gridLine = max(lineX, lineY);

  float dotA = (1.0 - smoothstep(0.55, 1.25, length(dA))) * (1.0 - blend);
  float dotB = (1.0 - smoothstep(0.65, 1.45, length(dB))) * (0.48 + 0.52 * blend);
  float dotMask = clamp(dotA * 0.45 + dotB * 0.90, 0.0, 1.0);

  vec3 darkBg = vec3(0.024, 0.038, 0.068);   // #060A11 obsidian blackboard
  vec3 paperBg = vec3(0.980, 0.973, 0.953);  // #FAF8F3 warm paper
  vec3 bg = mix(darkBg, paperBg, u_isPaper);

  // Subtle diagonal cosmic sapphire glow along rising proof corridor + warm upper-right bloom
  float diagDist = abs(v_ndc.y - v_ndc.x * 0.54);
  float corridorGlow = exp(-diagDist * diagDist * 2.6) * (1.0 - u_isPaper);
  float apexGlow = exp(-dot(v_ndc - vec2(0.62, 0.48), v_ndc - vec2(0.62, 0.48)) * 2.2) * (1.0 - u_isPaper);
  bg += vec3(0.014, 0.034, 0.068) * corridorGlow;
  bg += vec3(0.044, 0.034, 0.014) * apexGlow;

  float vig = 1.0 - 0.16 * dot(v_ndc * vec2(0.82, 0.95), v_ndc * vec2(0.82, 0.95));
  bg *= mix(vig, 1.0 - 0.025 * (1.0 - vig), u_isPaper);

  vec3 lineCol = mix(vec3(0.24, 0.36, 0.54), vec3(0.66, 0.64, 0.58), u_isPaper);
  vec3 dotCol = mix(vec3(0.46, 0.60, 0.80), vec3(0.48, 0.46, 0.42), u_isPaper);

  bg = mix(bg, lineCol, gridLine * mix(0.070, 0.12, u_isPaper));
  bg = mix(bg, dotCol, dotMask * mix(0.24, 0.32, u_isPaper));
  outColor = vec4(bg, 1.0);
}`;

// All 909,821 real Lean 4 import edges rendered live on GPU with spine-invariant unfolding & proof waves!
const EDGE_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 a_pos;    // (x, cardY, spineY)
layout(location = 1) in vec2 a_style;  // (depthNorm, styleCode: 0=violet 1=cyan 2=gold 3=spine)

uniform vec2 u_camCenter;
uniform vec2 u_camHalf;
uniform float u_ySpread;
uniform float u_time;
uniform float u_macroAlpha;
uniform float u_isPaper;

out vec4 v_color;

void main() {
  float wy = a_pos.z + (a_pos.y - a_pos.z) * u_ySpread;
  vec2 ndc = vec2(
    (a_pos.x - u_camCenter.x) / max(1.0, u_camHalf.x),
    -(wy - u_camCenter.y) / max(1.0, u_camHalf.y)
  );
  gl_Position = vec4(ndc, 0.0, 1.0);

  float d = a_style.x;
  float st = a_style.y;

  // Dual kinetic proof-flow wave sweeping left-to-right across all 204 topological depth layers
  float w1 = fract(d - u_time * 0.26 - 0.16);
  float pulse1 = exp(-pow(min(w1, 1.0 - w1), 2.0) * 76.0);
  float w2 = fract(d - u_time * 0.26 + 0.34);
  float pulse2 = exp(-pow(min(w2, 1.0 - w2), 2.0) * 105.0) * 0.50;
  float wave = clamp(pulse1 + pulse2, 0.0, 1.0);

  float spreadBoost = smoothstep(0.035, 0.55, u_ySpread);
  float densityAtten = mix(0.060, 1.0, spreadBoost);

  vec3 col;
  float alpha;
  if (st > 2.5) {
    // Primary culminating golden proof spine into Main.riemannHypothesis
    col = mix(vec3(1.00, 0.85, 0.44), vec3(0.80, 0.44, 0.04), u_isPaper);
    alpha = (0.58 + 0.36 * wave) * u_macroAlpha;
  } else if (st > 1.5) {
    // Warm gold lemma wire
    col = mix(vec3(0.95, 0.74, 0.34), vec3(0.72, 0.44, 0.06), u_isPaper);
    alpha = (0.018 + 0.032 * wave) * densityAtten * u_macroAlpha;
  } else if (st > 0.5) {
    // Deep electric sapphire-cyan theorem/def wire
    col = mix(vec3(0.16, 0.62, 0.94), vec3(0.06, 0.44, 0.64), u_isPaper);
    alpha = (0.015 + 0.028 * wave) * densityAtten * u_macroAlpha;
  } else {
    // Rich lavender-violet foundational import wire
    col = mix(vec3(0.54, 0.36, 0.96), vec3(0.42, 0.26, 0.76), u_isPaper);
    alpha = (0.014 + 0.026 * wave) * densityAtten * u_macroAlpha;
  }

  // Luminous golden-cyan crest as kinetic proof wave sweeps left-to-right
  col = mix(col, mix(vec3(0.98, 0.92, 0.72), col, u_isPaper), wave * 0.42);
  v_color = vec4(col, alpha);
}`;

const EDGE_FRAG = `#version 300 es
precision highp float;
in vec4 v_color;
out vec4 outColor;
void main() {
  outColor = v_color;
}`;

// All 175,557 real Lean 4 modules/theorems rendered live as luminous radial-glow GPU nodes!
const NODE_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 a_pos;    // (cx, cardY, spineY)
layout(location = 1) in vec3 a_meta;   // (depthNorm, kind + spine*8, importance 0..1)

uniform vec2 u_camCenter;
uniform vec2 u_camHalf;
uniform float u_ySpread;
uniform float u_dpr;
uniform float u_time;
uniform float u_macroAlpha;
uniform float u_isPaper;

out vec4 v_color;
out float v_isApex;

vec3 kindColor(float k, float isPaper) {
  if (k < 0.5) return mix(vec3(0.655, 0.545, 0.980), vec3(0.44, 0.28, 0.78), isPaper);
  if (k < 1.5) return mix(vec3(0.988, 0.435, 0.396), vec3(0.82, 0.22, 0.18), isPaper);
  if (k < 2.5) return mix(vec3(0.345, 0.835, 0.969), vec3(0.06, 0.50, 0.66), isPaper);
  if (k < 3.5) return mix(vec3(0.973, 0.835, 0.494), vec3(0.74, 0.45, 0.06), isPaper);
  if (k < 4.5) return mix(vec3(0.365, 0.824, 0.945), vec3(0.08, 0.46, 0.62), isPaper);
  return mix(vec3(1.000, 0.945, 0.776), vec3(0.82, 0.36, 0.04), isPaper);
}

void main() {
  float wy = a_pos.z + (a_pos.y - a_pos.z) * u_ySpread;
  vec2 ndc = vec2(
    (a_pos.x - u_camCenter.x) / max(1.0, u_camHalf.x),
    -(wy - u_camCenter.y) / max(1.0, u_camHalf.y)
  );
  gl_Position = vec4(ndc, 0.0, 1.0);

  float d = a_meta.x;
  float kind = mod(a_meta.y, 8.0);
  float spine = floor(a_meta.y / 8.0);
  float imp = a_meta.z;
  float isApex = step(4.5, kind);
  v_isApex = isApex;

  float w1 = fract(d - u_time * 0.26 - 0.16);
  float wave = exp(-pow(min(w1, 1.0 - w1), 2.0) * 72.0);

  vec3 col = kindColor(kind, u_isPaper);
  if (spine > 1.5 && isApex < 0.5) {
    col = mix(col, mix(vec3(1.0, 0.86, 0.48), vec3(0.78, 0.44, 0.04), u_isPaper), 0.72);
  }
  col = mix(col, mix(vec3(1.0, 0.98, 0.90), col, u_isPaper), wave * 0.45);

  // Zoom-adaptive crisp glowing point sizing & non-clipping density attenuation at 175K overview!
  float spreadBoost = smoothstep(0.035, 0.55, u_ySpread);
  float zoomBoost = clamp(log2(max(1.0, 112000.0 / max(1200.0, u_camHalf.x * 2.0))) * 0.75, 0.0, 4.4);
  float hubBoost = smoothstep(0.48, 0.92, imp);
  float basePx = mix(1.35, 2.2, spreadBoost) + hubBoost * 3.6 + (spine > 1.5 ? 3.2 : (spine > 0.5 ? 1.1 : 0.0)) + wave * 1.4 + zoomBoost;
  if (isApex > 0.5) {
    basePx = 26.0 + 3.0 * sin(u_time * 3.0);
  }
  gl_PointSize = clamp(basePx * u_dpr, 1.2, 48.0);

  float baseNodeAlpha = mix(0.020, 0.34, spreadBoost) + hubBoost * mix(0.14, 0.48, spreadBoost) + wave * mix(0.045, 0.28, spreadBoost);
  float alpha = (baseNodeAlpha + (spine > 1.5 ? 0.68 : 0.0)) * u_macroAlpha;
  if (isApex > 0.5) {
    alpha = u_macroAlpha;
  }
  v_color = vec4(col, clamp(alpha, 0.0, 1.0));
}`;

const NODE_FRAG = `#version 300 es
precision highp float;
in vec4 v_color;
in float v_isApex;
out vec4 outColor;

void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;

  if (v_isApex > 0.5) {
    // 4-point diamond flare starburst beacon at Main.riemannHypothesis
    float core = exp(-r2 * 10.0);
    float halo = exp(-r2 * 2.6) * 0.55;
    float spearH = exp(-abs(p.y) * 14.0) * exp(-abs(p.x) * 2.2) * 0.85;
    float spearV = exp(-abs(p.x) * 14.0) * exp(-abs(p.y) * 2.2) * 0.85;
    float intensity = clamp(core + halo + spearH + spearV, 0.0, 1.0);
    vec3 col = mix(v_color.rgb, vec3(1.0, 0.99, 0.94), core);
    outColor = vec4(col, intensity * v_color.a);
    return;
  }

  float core = smoothstep(1.0, 0.12, sqrt(r2));
  float hot = exp(-r2 * 5.2) * 0.55;
  outColor = vec4(mix(v_color.rgb, vec3(1.0), hot * 0.45), core * v_color.a);
}`;

function compileProgram(
  gl: WebGL2RenderingContext,
  vertSrc: string,
  fragSrc: string,
): WebGLProgram {
  const vs = gl.createShader(gl.VERTEX_SHADER);
  const fs = gl.createShader(gl.FRAGMENT_SHADER);
  if (vs === null || fs === null) {
    throw new Error("vein: failed to allocate WebGL2 shaders");
  }
  try {
    gl.shaderSource(vs, vertSrc);
    gl.compileShader(vs);
    if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
      throw new Error(`vein: vertex shader compile failed: ${gl.getShaderInfoLog(vs)}`);
    }
    gl.shaderSource(fs, fragSrc);
    gl.compileShader(fs);
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
      throw new Error(`vein: fragment shader compile failed: ${gl.getShaderInfoLog(fs)}`);
    }
    const prog = gl.createProgram();
    if (prog === null) {
      throw new Error("vein: failed to create WebGL2 program");
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog);
      gl.deleteProgram(prog);
      throw new Error(`vein: program link failed: ${log}`);
    }
    return prog;
  } finally {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
  }
}

export function getKindColorCss(kind: number, theme: ThemeMode): string {
  const palette = theme === "paper" ? KIND_COLORS_PAPER : KIND_COLORS_DARK;
  const rgb = palette[kind] ?? palette[KIND_THEOREM]!;
  return `rgb(${Math.round(rgb[0] * 255)}, ${Math.round(rgb[1] * 255)}, ${Math.round(rgb[2] * 255)})`;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export class BlackboardWebGL2Renderer {
  readonly #gl: WebGL2RenderingContext;
  readonly #bgProg: WebGLProgram;
  readonly #bgVao: WebGLVertexArrayObject;
  readonly #uBgViewport: WebGLUniformLocation | null;
  readonly #uBgCamCenter: WebGLUniformLocation | null;
  readonly #uBgCamHalf: WebGLUniformLocation | null;
  readonly #uBgIsPaper: WebGLUniformLocation | null;

  readonly #edgeProg: WebGLProgram;
  readonly #edgeVao: WebGLVertexArrayObject;
  readonly #edgeVbo: WebGLBuffer;
  readonly #uEdgeCamCenter: WebGLUniformLocation | null;
  readonly #uEdgeCamHalf: WebGLUniformLocation | null;
  readonly #uEdgeYSpread: WebGLUniformLocation | null;
  readonly #uEdgeTime: WebGLUniformLocation | null;
  readonly #uEdgeMacroAlpha: WebGLUniformLocation | null;
  readonly #uEdgeIsPaper: WebGLUniformLocation | null;

  readonly #nodeProg: WebGLProgram;
  readonly #nodeVao: WebGLVertexArrayObject;
  readonly #nodeVbo: WebGLBuffer;
  readonly #uNodeCamCenter: WebGLUniformLocation | null;
  readonly #uNodeCamHalf: WebGLUniformLocation | null;
  readonly #uNodeYSpread: WebGLUniformLocation | null;
  readonly #uNodeDpr: WebGLUniformLocation | null;
  readonly #uNodeTime: WebGLUniformLocation | null;
  readonly #uNodeMacroAlpha: WebGLUniformLocation | null;
  readonly #uNodeIsPaper: WebGLUniformLocation | null;

  #nodeCount = 0;
  #edgeVertexCount = 0;
  #disposed = false;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", {
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: false,
    });
    if (gl === null) {
      throw new Error("vein: WebGL2 context unavailable");
    }
    this.#gl = gl;

    // 1. Background grid program
    this.#bgProg = compileProgram(gl, BG_VERT, BG_FRAG);
    const bgVao = gl.createVertexArray();
    if (bgVao === null) throw new Error("vein: failed to create bg VAO");
    this.#bgVao = bgVao;
    this.#uBgViewport = gl.getUniformLocation(this.#bgProg, "u_viewport");
    this.#uBgCamCenter = gl.getUniformLocation(this.#bgProg, "u_camCenter");
    this.#uBgCamHalf = gl.getUniformLocation(this.#bgProg, "u_camHalf");
    this.#uBgIsPaper = gl.getUniformLocation(this.#bgProg, "u_isPaper");

    // 2. Full 909,821-edge GPU program
    this.#edgeProg = compileProgram(gl, EDGE_VERT, EDGE_FRAG);
    const edgeVao = gl.createVertexArray();
    const edgeVbo = gl.createBuffer();
    if (edgeVao === null || edgeVbo === null) throw new Error("vein: failed to create edge buffers");
    this.#edgeVao = edgeVao;
    this.#edgeVbo = edgeVbo;
    this.#uEdgeCamCenter = gl.getUniformLocation(this.#edgeProg, "u_camCenter");
    this.#uEdgeCamHalf = gl.getUniformLocation(this.#edgeProg, "u_camHalf");
    this.#uEdgeYSpread = gl.getUniformLocation(this.#edgeProg, "u_ySpread");
    this.#uEdgeTime = gl.getUniformLocation(this.#edgeProg, "u_time");
    this.#uEdgeMacroAlpha = gl.getUniformLocation(this.#edgeProg, "u_macroAlpha");
    this.#uEdgeIsPaper = gl.getUniformLocation(this.#edgeProg, "u_isPaper");

    // 3. Full 175,557-node GPU program
    this.#nodeProg = compileProgram(gl, NODE_VERT, NODE_FRAG);
    const nodeVao = gl.createVertexArray();
    const nodeVbo = gl.createBuffer();
    if (nodeVao === null || nodeVbo === null) throw new Error("vein: failed to create node buffers");
    this.#nodeVao = nodeVao;
    this.#nodeVbo = nodeVbo;
    this.#uNodeCamCenter = gl.getUniformLocation(this.#nodeProg, "u_camCenter");
    this.#uNodeCamHalf = gl.getUniformLocation(this.#nodeProg, "u_camHalf");
    this.#uNodeYSpread = gl.getUniformLocation(this.#nodeProg, "u_ySpread");
    this.#uNodeDpr = gl.getUniformLocation(this.#nodeProg, "u_dpr");
    this.#uNodeTime = gl.getUniformLocation(this.#nodeProg, "u_time");
    this.#uNodeMacroAlpha = gl.getUniformLocation(this.#nodeProg, "u_macroAlpha");
    this.#uNodeIsPaper = gl.getUniformLocation(this.#nodeProg, "u_isPaper");
  }

  /** Upload ALL 175,557 real Lean 4 nodes & ALL 909,821 real import edges to GPU once. */
  uploadGraph(graph: LoadedRiemannGraph): void {
    if (this.#disposed) return;
    const gl = this.#gl;
    const layout = graph.layout;
    const N = graph.nodeCount;
    const E = graph.edgeCount;
    const invMaxDepth = 1 / Math.max(1, graph.maxDepth);

    // Precompute node center X/Y and spineY for fast single-pass VBO packing
    const nodeData = new Float32Array(N * 6);
    const cxArr = new Float32Array(N);
    const cyArr = new Float32Array(N);
    const syArr = new Float32Array(N);
    const dNormArr = new Float32Array(N);

    for (let i = 0; i < N; i++) {
      const cx = layout.cardX[i]! + layout.cardW[i]! * 0.5;
      const cy = layout.cardY[i]! + layout.cardH[i]! * 0.5;
      const d = graph.depth[i]!;
      const sy = getSpineCenterY(d);
      const dn = d * invMaxDepth;
      cxArr[i] = cx;
      cyArr[i] = cy;
      syArr[i] = sy;
      dNormArr[i] = dn;

      const isApex = i === graph.mainRhNodeId;
      const kind = isApex ? KIND_MAIN_RH : graph.kind[i]!;
      const spine = layout.spinePriority[i]!;
      const deg = graph.inDeg[i]! + graph.outDeg[i]!;
      const imp = isApex ? 1.0 : Math.min(1.0, Math.log1p(deg) / 6.2);

      const o = i * 6;
      nodeData[o] = cx;
      nodeData[o + 1] = cy;
      nodeData[o + 2] = sy;
      nodeData[o + 3] = dn;
      nodeData[o + 4] = kind + spine * 8.0;
      nodeData[o + 5] = imp;
    }

    gl.bindVertexArray(this.#nodeVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#nodeVbo);
    gl.bufferData(gl.ARRAY_BUFFER, nodeData, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    gl.bindVertexArray(null);
    this.#nodeCount = N;

    // Pack ALL 909,821 real import edges (2 vertices * 5 floats = 10 floats per edge)
    const edgeData = new Float32Array(E * 10);
    let w = 0;
    for (let dst = 0; dst < N; dst++) {
      const inS = graph.inOff[dst]!;
      const inE = graph.inOff[dst + 1]!;
      const dx = cxArr[dst]!;
      const dy = cyArr[dst]!;
      const dsy = syArr[dst]!;
      const ddn = dNormArr[dst]!;
      const dstSpine = layout.spinePriority[dst]!;

      for (let p = inS; p < inE; p++) {
        const src = graph.inAdj[p]!;
        const isSpine =
          (dstSpine === 2 && layout.spinePriority[src] === 2) ||
          dst === graph.mainRhNodeId;
        let style = 1.0; // cyan
        if (isSpine) {
          style = 3.0;
        } else {
          const sk = graph.kind[src]!;
          if (sk === KIND_IMPORT || sk === KIND_AXIOM) style = 0.0;
          else if (sk === KIND_LEMMA) style = 2.0;
        }

        edgeData[w++] = cxArr[src]!;
        edgeData[w++] = cyArr[src]!;
        edgeData[w++] = syArr[src]!;
        edgeData[w++] = dNormArr[src]!;
        edgeData[w++] = style;

        edgeData[w++] = dx;
        edgeData[w++] = dy;
        edgeData[w++] = dsy;
        edgeData[w++] = ddn;
        edgeData[w++] = style;
      }
    }

    gl.bindVertexArray(this.#edgeVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#edgeVbo);
    gl.bufferData(gl.ARRAY_BUFFER, edgeData, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
    gl.bindVertexArray(null);
    this.#edgeVertexCount = w / 5;
  }

  render(
    cam: CameraState,
    cssW: number,
    cssH: number,
    dpr: number,
    theme: ThemeMode,
    timeSec: number,
  ): void {
    if (this.#disposed) return;
    const gl = this.#gl;
    const pxW = Math.max(1, Math.round(cssW * dpr));
    const pxH = Math.max(1, Math.round(cssH * dpr));
    if (gl.canvas.width !== pxW || gl.canvas.height !== pxH) {
      gl.canvas.width = pxW;
      gl.canvas.height = pxH;
    }
    gl.viewport(0, 0, pxW, pxH);

    const aspect = cssH / Math.max(1, cssW);
    const halfW = cam.spanW * 0.5;
    const halfH = halfW * aspect;
    const isPaper = theme === "paper" ? 1.0 : 0.0;

    // 1. Hardware Blackboard / Paper coordinate grid
    gl.disable(gl.BLEND);
    gl.useProgram(this.#bgProg);
    gl.uniform2f(this.#uBgViewport, cssW, cssH);
    gl.uniform2f(this.#uBgCamCenter, cam.cx, cam.cy);
    gl.uniform2f(this.#uBgCamHalf, halfW, halfH);
    gl.uniform1f(this.#uBgIsPaper, isPaper);
    gl.bindVertexArray(this.#bgVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 2. Full 175,557-node & 909,821-edge GPU constellation (cross-fades cleanly into vector cards!)
    const macroAlpha = smoothstep(2600, 6400, cam.spanW);
    if (macroAlpha > 0.004 && this.#nodeCount > 0) {
      const ySpread = computeYSpread(cam.spanW);
      gl.enable(gl.BLEND);
      if (theme === "paper") {
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      } else {
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      }

      if (this.#edgeVertexCount > 0) {
        gl.useProgram(this.#edgeProg);
        gl.uniform2f(this.#uEdgeCamCenter, cam.cx, cam.cy);
        gl.uniform2f(this.#uEdgeCamHalf, halfW, halfH);
        gl.uniform1f(this.#uEdgeYSpread, ySpread);
        gl.uniform1f(this.#uEdgeTime, timeSec);
        gl.uniform1f(this.#uEdgeMacroAlpha, macroAlpha);
        gl.uniform1f(this.#uEdgeIsPaper, isPaper);
        gl.bindVertexArray(this.#edgeVao);
        gl.drawArrays(gl.LINES, 0, this.#edgeVertexCount);
      }

      gl.useProgram(this.#nodeProg);
      gl.uniform2f(this.#uNodeCamCenter, cam.cx, cam.cy);
      gl.uniform2f(this.#uNodeCamHalf, halfW, halfH);
      gl.uniform1f(this.#uNodeYSpread, ySpread);
      gl.uniform1f(this.#uNodeDpr, dpr);
      gl.uniform1f(this.#uNodeTime, timeSec);
      gl.uniform1f(this.#uNodeMacroAlpha, macroAlpha);
      gl.uniform1f(this.#uNodeIsPaper, isPaper);
      gl.bindVertexArray(this.#nodeVao);
      gl.drawArrays(gl.POINTS, 0, this.#nodeCount);
      gl.disable(gl.BLEND);
    }

    gl.bindVertexArray(null);
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    const gl = this.#gl;
    gl.deleteBuffer(this.#edgeVbo);
    gl.deleteVertexArray(this.#edgeVao);
    gl.deleteProgram(this.#edgeProg);
    gl.deleteBuffer(this.#nodeVbo);
    gl.deleteVertexArray(this.#nodeVao);
    gl.deleteProgram(this.#nodeProg);
    gl.deleteVertexArray(this.#bgVao);
    gl.deleteProgram(this.#bgProg);
  }
}

export { KIND_AXIOM, KIND_DEF, KIND_IMPORT, KIND_LEMMA, KIND_MAIN_RH, KIND_THEOREM };
