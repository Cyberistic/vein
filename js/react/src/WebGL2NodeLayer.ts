// Hardware-accelerated instanced WebGL2 renderer supporting all 10 universal Vein SDF shapes,
// instanced cubic Bezier edges, grow-only bufferSubData uploads, and leak-free GPU disposal.

import type { VeinEdge, VeinNode, VeinViewport } from "../../core/dist/index.js";
import type { PendingConnectionLine } from "./renderer.ts";
import {
  resolveVeinTheme,
  type VeinBackgroundVariant,
  type VeinThemeTokens,
} from "./theme.ts";

export type VeinFlowRendererMode = "auto" | "webgl2" | "svg";
export type ActiveVeinRenderer = "webgl2" | "svg";

export const WEBGL2_AUTO_THRESHOLD = 250 as const;

export interface VeinFlowRendererStats {
  readonly activeRenderer: ActiveVeinRenderer;
  readonly totalNodes: number;
  readonly visibleNodes: number;
  readonly edgeCount: number;
  readonly leasedDomNodes: number;
  readonly drawMs: number;
  readonly gpuUploadMs: number;
}

/** Resolve active `<VeinFlow />` renderer (`"webgl2"` vs `"svg"`) deterministically. */
export function resolveVeinFlowRenderer(
  requested: VeinFlowRendererMode,
  nodeCount: number,
  webgl2Available: boolean,
): ActiveVeinRenderer {
  if (requested === "svg") {
    return "svg";
  }
  if (requested === "webgl2") {
    return webgl2Available ? "webgl2" : "svg";
  }
  return nodeCount >= WEBGL2_AUTO_THRESHOLD && webgl2Available ? "webgl2" : "svg";
}

export const VEIN_SDF_SHAPES = [
  "rect",
  "rounded",
  "circle",
  "diamond",
  "hexagon",
  "pill",
  "gate",
  "ic",
  "cylinder",
  "subflow",
] as const;

export type VeinSdfShape = (typeof VEIN_SDF_SHAPES)[number];

const SHAPE_TO_ID: Readonly<Record<string, number>> = {
  rect: 0,
  rounded: 1,
  circle: 2,
  diamond: 3,
  hexagon: 4,
  pill: 5,
  gate: 6,
  ic: 7,
  cylinder: 8,
  subflow: 9,
};

export function resolveSdfShapeId(value: unknown, fallback: VeinSdfShape = "rounded"): number {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 9) {
    return value;
  }
  if (typeof value === "string") {
    const id = SHAPE_TO_ID[value.toLowerCase()];
    if (id !== undefined) {
      return id;
    }
  }
  return SHAPE_TO_ID[fallback] ?? 1;
}

const DEFAULT_NODE_W = 180;
const DEFAULT_NODE_H = 68;

// Per-node instance stride: 8 floats (32 bytes) in world space -> zero VBO upload on pan/zoom!
// [0] wx, [1] wy, [2] ww, [3] wh, [4] fillRgba (u32), [5] borderRgba (u32), [6] metaBits (u32), [7] zElev (f32)
const NODE_STRIDE_FLOATS = 8;
const NODE_STRIDE_BYTES = NODE_STRIDE_FLOATS * 4;

// Per-edge instance stride: 6 floats (24 bytes) in world space
// [0] x0, [1] y0, [2] x1, [3] y1, [4] rgba (u32), [5] widthAndFlags (f32: >0 solid, <0 dashed)
const EDGE_STRIDE_FLOATS = 6;
const EDGE_STRIDE_BYTES = EDGE_STRIDE_FLOATS * 4;
const EDGE_SEGMENTS = 12;
const EDGE_VERTS = EDGE_SEGMENTS * 6;

const GRID_VS = `#version 300 es
precision highp float;
out vec2 vScreenPx;
uniform vec2 uResolution;
void main() {
  vec2 pos = vec2((gl_VertexID == 1) ? 3.0 : -1.0, (gl_VertexID == 2) ? 3.0 : -1.0);
  gl_Position = vec4(pos, 0.0, 1.0);
  vec2 uv = pos * 0.5 + 0.5;
  vScreenPx = vec2(uv.x * uResolution.x, (1.0 - uv.y) * uResolution.y);
}
`;

const GRID_FS = `#version 300 es
precision highp float;
in vec2 vScreenPx;
out vec4 fragColor;
uniform vec2 uResolution;
uniform vec2 uPan;
uniform float uZoom;
uniform vec3 uBgColor;
uniform vec3 uBgCenter;
uniform vec4 uDotColor;
uniform vec4 uMajorColor;
uniform vec4 uGridColor;
uniform vec4 uAxisColor;
uniform int uBgVariant; // 0=none, 1=dots, 2=grid, 3=numberplane

void main() {
  vec2 uv = vScreenPx / max(uResolution, vec2(1.0));
  vec2 centered = uv - vec2(0.5, 0.45);
  float vignette = smoothstep(0.95, 0.12, length(centered * vec2(1.15, 0.95)));
  vec3 col = mix(uBgColor, uBgCenter, vignette * 0.72);

  if (uBgVariant == 0) {
    fragColor = vec4(col, 1.0);
    return;
  }

  float baseStep = 28.0;
  float screenStep = baseStep * uZoom;
  float level = floor(log2(max(1.0, 20.0 / max(screenStep, 1e-4))));
  float stepWorld = baseStep * exp2(max(0.0, level));
  float majorStep = stepWorld * 4.0;
  vec2 worldPx = (vScreenPx - uPan) / max(uZoom, 1e-6);

  vec2 minorCell = abs(fract(worldPx / stepWorld + 0.5) - 0.5) * stepWorld * uZoom;
  vec2 majorCell = abs(fract(worldPx / majorStep + 0.5) - 0.5) * majorStep * uZoom;

  if (uBgVariant == 1) {
    // Crisp precision dotted grid with 4x4 major dot cadence
    float minorDot = 1.0 - smoothstep(0.75, 1.45, length(minorCell));
    float majorDot = 1.0 - smoothstep(1.25, 1.95, length(majorCell));
    col = mix(col, uDotColor.rgb, minorDot * uDotColor.a);
    col = mix(col, uMajorColor.rgb, majorDot * uMajorColor.a);
  } else {
    // Crisp architectural grid / Manim numberplane
    float minorLine = max(1.0 - smoothstep(0.35, 0.95, minorCell.x), 1.0 - smoothstep(0.35, 0.95, minorCell.y));
    float majorLine = max(1.0 - smoothstep(0.40, 1.05, majorCell.x), 1.0 - smoothstep(0.40, 1.05, majorCell.y));
    col = mix(col, uGridColor.rgb, minorLine * uGridColor.a);
    col = mix(col, uMajorColor.rgb, majorLine * uMajorColor.a * 0.38);

    if (uBgVariant == 3) {
      vec2 axisDist = abs(vScreenPx - uPan);
      float axisLine = max(1.0 - smoothstep(0.55, 1.35, axisDist.x), 1.0 - smoothstep(0.55, 1.35, axisDist.y));
      col = mix(col, uAxisColor.rgb, axisLine * uAxisColor.a);
    }
  }

  fragColor = vec4(col, 1.0);
}
`;

const EDGE_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec4 aEndpoints; // x0, y0, x1, y1
layout(location = 1) in uint aRgba;
layout(location = 2) in float aWidthFlags;

uniform vec2 uResolution;
uniform vec2 uPan;
uniform float uZoom;
uniform float uIsScreenSpace;

out vec4 vColor;
out float vEdgeV;
out float vArcT;
out float vDashed;

vec2 evalCubic(vec2 p0, vec2 p1, vec2 p2, vec2 p3, float t) {
  float u = 1.0 - t;
  return u * u * u * p0 + 3.0 * u * u * t * p1 + 3.0 * u * t * t * p2 + t * t * t * p3;
}

vec2 evalCubicDeriv(vec2 p0, vec2 p1, vec2 p2, vec2 p3, float t) {
  float u = 1.0 - t;
  return 3.0 * u * u * (p1 - p0) + 6.0 * u * t * (p2 - p1) + 3.0 * t * t * (p3 - p2);
}

vec4 unpackRgba(uint c) {
  return vec4(
    float((c >> 24u) & 255u),
    float((c >> 16u) & 255u),
    float((c >> 8u) & 255u),
    float(c & 255u)
  ) / 255.0;
}

void main() {
  int seg = gl_VertexID / 6;
  int corner = gl_VertexID % 6;
  float segF = float(seg);
  float t0 = segF / float(${EDGE_SEGMENTS});
  float t1 = (segF + 1.0) / float(${EDGE_SEGMENTS});

  float t = (corner == 0 || corner == 1 || corner == 3) ? t0 : t1;
  float side = (corner == 0 || corner == 2 || corner == 3) ? -1.0 : 1.0;

  vec2 s0 = mix(aEndpoints.xy * uZoom + uPan, aEndpoints.xy, uIsScreenSpace);
  vec2 s1 = mix(aEndpoints.zw * uZoom + uPan, aEndpoints.zw, uIsScreenSpace);

  // Frustum cull offscreen edges cleanly
  vec2 bMin = min(s0, s1) - vec2(120.0);
  vec2 bMax = max(s0, s1) + vec2(120.0);
  if (bMax.x < 0.0 || bMax.y < 0.0 || bMin.x > uResolution.x || bMin.y > uResolution.y) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vColor = vec4(0.0);
    vEdgeV = 0.0;
    vArcT = 0.0;
    vDashed = 0.0;
    return;
  }

  float spanX = s1.x - s0.x;
  float zoomScale = mix(uZoom, 1.0, uIsScreenSpace);
  float dx = spanX > 0.0
    ? min(spanX * 0.48, max(16.0 * zoomScale, spanX * 0.42))
    : max(36.0 * zoomScale, abs(spanX) * 0.45);
  vec2 p1 = vec2(s0.x + dx, s0.y);
  vec2 p2 = vec2(s1.x - dx, s1.y);

  vec2 pt = evalCubic(s0, p1, p2, s1, t);
  vec2 tanV = evalCubicDeriv(s0, p1, p2, s1, t);
  float len = max(length(tanV), 1e-4);
  vec2 nrm = vec2(-tanV.y, tanV.x) / len;

  float halfW = max(1.0, abs(aWidthFlags) * 0.5) + 1.1;
  vec2 px = pt + nrm * side * halfW;
  vec2 ndc = vec2((px.x / uResolution.x) * 2.0 - 1.0, 1.0 - (px.y / uResolution.y) * 2.0);
  gl_Position = vec4(ndc, 0.0, 1.0);

  vColor = unpackRgba(aRgba);
  vEdgeV = side * halfW;
  vArcT = t * max(length(s1 - s0), 1.0);
  vDashed = aWidthFlags < 0.0 ? 1.0 : 0.0;
}
`;

const EDGE_FS = `#version 300 es
precision highp float;
in vec4 vColor;
in float vEdgeV;
in float vArcT;
in float vDashed;
out vec4 fragColor;
void main() {
  float halfCore = 0.85;
  float alpha = 1.0 - smoothstep(halfCore, halfCore + 1.15, abs(vEdgeV));
  if (vDashed > 0.5) {
    float dash = step(0.42, fract(vArcT * 0.08));
    alpha *= dash;
  }
  if (alpha * vColor.a < 0.01) discard;
  fragColor = vec4(vColor.rgb, vColor.a * alpha);
}
`;

const NODE_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec4 aRect;    // wx, wy, ww, wh
layout(location = 1) in uint aFill;
layout(location = 2) in uint aBorder;
layout(location = 3) in uint aMeta;    // bits 0..3: shapeId, bit 4: selected, bit 5: hovered
layout(location = 4) in float aZElev;

uniform vec2 uResolution;
uniform vec2 uPan;
uniform float uZoom;
uniform float uMode3D;

out vec2 vLocalPx;
out vec2 vSizePx;
out vec4 vFill;
out vec4 vBorder;
flat out uint vShape;
flat out uint vFlags;
out float vZElev;

vec4 unpackRgba(uint c) {
  return vec4(
    float((c >> 24u) & 255u),
    float((c >> 16u) & 255u),
    float((c >> 8u) & 255u),
    float(c & 255u)
  ) / 255.0;
}

void main() {
  vec2 sw = aRect.zw * uZoom;
  vec2 sp = aRect.xy * uZoom + uPan;

  // Compute AA/glow/3D-shadow padding in screen pixels
  uint flags = aMeta >> 4u;
  float pad = ((flags & 3u) != 0u ? 10.0 : 4.0) + (uMode3D > 0.5 ? aZElev * 1.4 : 0.0);

  // Frustum cull completely offscreen instances in the vertex shader
  if (sp.x + sw.x + pad < 0.0 || sp.y + sw.y + pad < 0.0 ||
      sp.x - pad > uResolution.x || sp.y - pad > uResolution.y) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vLocalPx = vec2(0.0);
    vSizePx = vec2(1.0);
    vFill = vec4(0.0);
    vBorder = vec4(0.0);
    vShape = 0u;
    vFlags = 0u;
    vZElev = 0.0;
    return;
  }

  // Clamp tiny zoomed-out nodes to >= 2.2px so 100,000 nodes stay crisp without disappearing
  vec2 effSize = max(sw, vec2(2.2));
  vec2 center = sp + sw * 0.5;
  vec2 halfExt = effSize * 0.5 + vec2(pad);

  vec2 corner = vec2(
    (gl_VertexID == 1 || gl_VertexID == 2 || gl_VertexID == 4) ? 1.0 : -1.0,
    (gl_VertexID == 2 || gl_VertexID == 4 || gl_VertexID == 5) ? 1.0 : -1.0
  );

  vec2 px = center + corner * halfExt;
  vec2 ndc = vec2((px.x / uResolution.x) * 2.0 - 1.0, 1.0 - (px.y / uResolution.y) * 2.0);
  gl_Position = vec4(ndc, 0.0, 1.0);

  vLocalPx = corner * halfExt;
  vSizePx = effSize;
  vFill = unpackRgba(aFill);
  vBorder = unpackRgba(aBorder);
  vShape = aMeta & 15u;
  vFlags = flags;
  vZElev = uMode3D > 0.5 ? aZElev : 0.0;
}
`;

// All 10 Universal Vein SDF shapes evaluated in exact screen pixels for crisp AA borders at any zoom.
const NODE_FS = `#version 300 es
precision highp float;

in vec2 vLocalPx;
in vec2 vSizePx;
in vec4 vFill;
in vec4 vBorder;
flat in uint vShape;
flat in uint vFlags;
in float vZElev;

out vec4 fragColor;

float sdBox(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

float sdRoundedBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + vec2(r);
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

float sdEllipseApprox(vec2 p, vec2 ab) {
  vec2 q = p / max(ab, vec2(1.0));
  float k0 = length(q);
  float k1 = length(q / max(ab, vec2(1.0)));
  return k0 * (k0 - 1.0) / max(k1, 1e-5);
}

float sdDiamond(vec2 p, vec2 b) {
  vec2 ap = abs(p);
  vec2 n = normalize(vec2(b.y, b.x));
  float d = dot(ap, n) - (b.x * b.y) / max(length(b), 1e-4);
  return max(d, max(ap.x - b.x, ap.y - b.y));
}

float sdHexagonRect(vec2 p, vec2 b) {
  vec2 ap = abs(p);
  float bevel = min(b.x * 0.34, b.y * 0.85);
  float dVert = ap.y - b.y;
  float dHorz = ap.x - b.x;
  vec2 n = normalize(vec2(b.y, max(bevel, 1.0)));
  float dSlant = dot(ap - vec2(b.x - bevel, 0.0), n) - (bevel * b.y) / max(length(vec2(bevel, b.y)), 1e-4);
  return max(max(dVert, dHorz), dSlant);
}

float sdLogicGate(vec2 p, vec2 b) {
  // Classic D-shaped logic gate: flat left side, rounded semicircular nose on +X
  float r = min(b.y, b.x * 0.92);
  if (p.x > b.x - r) {
    return length(p - vec2(b.x - r, 0.0)) - r;
  }
  return sdBox(p, b);
}

float sdIcChip(vec2 p, vec2 b) {
  // Chamfered IC package with pin-1 semicircle notch on left edge
  float d = sdRoundedBox(p, b, min(3.5, min(b.x, b.y) * 0.18));
  float notchR = min(b.y * 0.28, 8.0);
  float notch = length(p - vec2(-b.x, 0.0)) - notchR;
  return max(d, -notch);
}

float sdCylinder(vec2 p, vec2 b) {
  // Storage cylinder: horizontal capsule/rounded top & bottom caps
  float capR = min(b.y * 0.36, b.x * 0.35);
  return sdRoundedBox(p, b, capR);
}

float evalShapeSdf(uint shapeId, vec2 p, vec2 b) {
  if (shapeId == 0u) {
    // 0: rect
    return sdRoundedBox(p, b, min(1.5, min(b.x, b.y) * 0.12));
  } else if (shapeId == 1u) {
    // 1: rounded
    return sdRoundedBox(p, b, min(10.0, min(b.x, b.y) * 0.32));
  } else if (shapeId == 2u) {
    // 2: circle
    return sdEllipseApprox(p, b);
  } else if (shapeId == 3u) {
    // 3: diamond
    return sdDiamond(p, b);
  } else if (shapeId == 4u) {
    // 4: hexagon
    return sdHexagonRect(p, b);
  } else if (shapeId == 5u) {
    // 5: pill
    return sdRoundedBox(p, b, min(b.x, b.y));
  } else if (shapeId == 6u) {
    // 6: gate
    return sdLogicGate(p, b);
  } else if (shapeId == 7u) {
    // 7: ic
    return sdIcChip(p, b);
  } else if (shapeId == 8u) {
    // 8: cylinder
    return sdCylinder(p, b);
  } else {
    // 9: subflow
    return sdRoundedBox(p, b, min(12.0, min(b.x, b.y) * 0.24));
  }
}

void main() {
  vec2 b = vSizePx * 0.5;
  bool selected = (vFlags & 1u) != 0u;
  bool hovered = (vFlags & 2u) != 0u;

  float d = evalShapeSdf(vShape, vLocalPx, b);
  float aa = max(0.75, fwidth(d));

  // Optional 3D drop slab shadow
  vec4 outCol = vec4(0.0);
  if (vZElev > 0.5) {
    float dShadow = evalShapeSdf(vShape, vLocalPx - vec2(vZElev * 0.55, vZElev * 0.85), b);
    float shadowA = (1.0 - smoothstep(-aa, aa * 2.5, dShadow)) * 0.55;
    outCol = vec4(0.05, 0.008, 0.016, shadowA);
  }

  // Selection / hover outer halo
  if (selected || hovered) {
    float haloR = selected ? 7.5 : 4.5;
    float halo = exp(-max(0.0, d) * (2.6 / haloR)) * (selected ? 0.55 : 0.32);
    vec3 haloRgb = selected ? vec3(0.97, 0.72, 0.33) : vec3(0.97, 0.36, 0.25);
    outCol = mix(outCol, vec4(haloRgb, max(outCol.a, halo)), halo);
  }

  // Interior fill with subtle top-lit sheen & shape-specific architectural details
  float fillMask = 1.0 - smoothstep(-aa, aa, d);
  if (fillMask > 0.002) {
    float topGrad = clamp(0.5 - vLocalPx.y / max(vSizePx.y, 1.0), 0.0, 1.0);
    vec3 fillRgb = vFill.rgb * (0.86 + 0.26 * topGrad);

    // Cylinder top cap elliptical seam
    if (vShape == 8u && vSizePx.y > 16.0) {
      float capY = -b.y + min(b.y * 0.36, b.x * 0.35);
      float capSeam = 1.0 - smoothstep(0.0, 1.4, abs(vLocalPx.y - capY));
      fillRgb = mix(fillRgb, vBorder.rgb, capSeam * 0.55);
    }
    // Subflow nested frame & header divider
    if (vShape == 9u && vSizePx.y > 18.0) {
      float innerD = abs(d + min(5.0, min(b.x, b.y) * 0.18));
      float innerLine = 1.0 - smoothstep(0.0, 1.1, innerD);
      float headerLine = 1.0 - smoothstep(0.0, 1.1, abs(vLocalPx.y + b.y * 0.45));
      fillRgb = mix(fillRgb, vBorder.rgb, max(innerLine * 0.38, headerLine * 0.45));
    }
    // IC pin ticks along top & bottom edges
    if (vShape == 7u && vSizePx.x > 22.0 && vSizePx.y > 14.0) {
      float nearEdge = smoothstep(b.y - 4.5, b.y - 1.5, abs(vLocalPx.y));
      float pinStripe = step(0.55, fract((vLocalPx.x + b.x) * 0.16));
      fillRgb = mix(fillRgb, vec3(0.86, 0.78, 0.62), nearEdge * pinStripe * 0.45);
    }

    float borderW = selected ? 2.1 : (hovered ? 1.7 : (min(vSizePx.x, vSizePx.y) < 8.0 ? 0.85 : 1.3));
    float borderMask = smoothstep(-borderW - aa, -borderW + aa * 0.5, d) * fillMask;
    vec3 surfRgb = mix(fillRgb, vBorder.rgb, borderMask);
    float surfA = vFill.a * fillMask;
    outCol = vec4(mix(outCol.rgb, surfRgb, fillMask), max(outCol.a, surfA));
  }

  if (outCol.a < 0.008) discard;
  fragColor = outCol;
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const shader = gl.createShader(type);
  if (shader === null) {
    throw new Error("vein: WebGL2 createShader returned null");
  }
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? "unknown shader error";
    gl.deleteShader(shader);
    throw new Error(`vein: WebGL2 shader compile failed: ${log}`);
  }
  return shader;
}

function createProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  try {
    const prog = gl.createProgram();
    if (prog === null) {
      throw new Error("vein: WebGL2 createProgram returned null");
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog) ?? "unknown link error";
      gl.deleteProgram(prog);
      throw new Error(`vein: WebGL2 program link failed: ${log}`);
    }
    return prog;
  } finally {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
  }
}

function extractNodeShape<TData>(node: VeinNode<TData>, defaultShape: VeinSdfShape): number {
  if (typeof node.data === "object" && node.data !== null && "shape" in node.data) {
    const raw = (node.data as { readonly shape?: unknown }).shape;
    if (raw !== undefined) {
      return resolveSdfShapeId(raw, defaultShape);
    }
  }
  if (node.type !== undefined && node.type in SHAPE_TO_ID) {
    return resolveSdfShapeId(node.type, defaultShape);
  }
  return resolveSdfShapeId(defaultShape, defaultShape);
}

export interface WebGL2FrameMetrics {
  readonly nodeCount: number;
  readonly edgeCount: number;
  readonly gpuUploadMs: number;
  readonly drawMs: number;
}

/**
 * Instanced WebGL2 10-SDF node & Bezier edge renderer.
 * Uses grow-only VBOs (`bufferSubData`) and GPU world-to-screen projection so panning/zooming
 * 100,000+ nodes requires zero per-frame vertex buffer uploads.
 */
export class WebGL2NodeLayer {
  readonly #gl: WebGL2RenderingContext;
  readonly #gridProg: WebGLProgram;
  readonly #edgeProg: WebGLProgram;
  readonly #nodeProg: WebGLProgram;
  readonly #gridVao: WebGLVertexArrayObject;
  readonly #edgeVao: WebGLVertexArrayObject;
  readonly #nodeVao: WebGLVertexArrayObject;
  readonly #pendingVao: WebGLVertexArrayObject;
  readonly #nodeVbo: WebGLBuffer;
  readonly #edgeVbo: WebGLBuffer;
  readonly #pendingVbo: WebGLBuffer;

  readonly #uGridRes: WebGLUniformLocation | null;
  readonly #uGridPan: WebGLUniformLocation | null;
  readonly #uGridZoom: WebGLUniformLocation | null;
  readonly #uGridBg: WebGLUniformLocation | null;
  readonly #uGridBgCenter: WebGLUniformLocation | null;
  readonly #uGridDot: WebGLUniformLocation | null;
  readonly #uGridMajor: WebGLUniformLocation | null;
  readonly #uGridLine: WebGLUniformLocation | null;
  readonly #uGridAxis: WebGLUniformLocation | null;
  readonly #uGridVariant: WebGLUniformLocation | null;

  readonly #uEdgeRes: WebGLUniformLocation | null;
  readonly #uEdgePan: WebGLUniformLocation | null;
  readonly #uEdgeZoom: WebGLUniformLocation | null;
  readonly #uEdgeScreen: WebGLUniformLocation | null;

  readonly #uNodeRes: WebGLUniformLocation | null;
  readonly #uNodePan: WebGLUniformLocation | null;
  readonly #uNodeZoom: WebGLUniformLocation | null;
  readonly #uNodeMode3D: WebGLUniformLocation | null;

  #nodeCpuBuf = new ArrayBuffer(0);
  #nodeCpuF32 = new Float32Array(0);
  #nodeCpuU32 = new Uint32Array(0);
  #nodeGpuCapBytes = 0;
  #nodeCount = 0;

  #edgeCpuBuf = new ArrayBuffer(0);
  #edgeCpuF32 = new Float32Array(0);
  #edgeCpuU32 = new Uint32Array(0);
  #edgeGpuCapBytes = 0;
  #edgeCount = 0;

  readonly #pendingBuf = new ArrayBuffer(EDGE_STRIDE_BYTES);
  readonly #pendingF32 = new Float32Array(this.#pendingBuf);
  readonly #pendingU32 = new Uint32Array(this.#pendingBuf);

  #lastUploadMs = 0;
  #disposed = false;

  static tryCreate(canvas: HTMLCanvasElement): WebGL2NodeLayer | null {
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: true,
      depth: false,
      stencil: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: false,
    });
    if (gl === null) {
      return null;
    }
    try {
      return new WebGL2NodeLayer(gl);
    } catch {
      return null;
    }
  }

  constructor(gl: WebGL2RenderingContext) {
    this.#gl = gl;
    this.#gridProg = createProgram(gl, GRID_VS, GRID_FS);
    this.#edgeProg = createProgram(gl, EDGE_VS, EDGE_FS);
    this.#nodeProg = createProgram(gl, NODE_VS, NODE_FS);

    const gridVao = gl.createVertexArray();
    const edgeVao = gl.createVertexArray();
    const nodeVao = gl.createVertexArray();
    const pendingVao = gl.createVertexArray();
    const nodeVbo = gl.createBuffer();
    const edgeVbo = gl.createBuffer();
    const pendingVbo = gl.createBuffer();
    if (!gridVao || !edgeVao || !nodeVao || !pendingVao || !nodeVbo || !edgeVbo || !pendingVbo) {
      if (gridVao) gl.deleteVertexArray(gridVao);
      if (edgeVao) gl.deleteVertexArray(edgeVao);
      if (nodeVao) gl.deleteVertexArray(nodeVao);
      if (pendingVao) gl.deleteVertexArray(pendingVao);
      if (nodeVbo) gl.deleteBuffer(nodeVbo);
      if (edgeVbo) gl.deleteBuffer(edgeVbo);
      if (pendingVbo) gl.deleteBuffer(pendingVbo);
      gl.deleteProgram(this.#gridProg);
      gl.deleteProgram(this.#edgeProg);
      gl.deleteProgram(this.#nodeProg);
      throw new Error("vein: WebGL2 failed to allocate VAO/VBO resources");
    }

    this.#gridVao = gridVao;
    this.#edgeVao = edgeVao;
    this.#nodeVao = nodeVao;
    this.#pendingVao = pendingVao;
    this.#nodeVbo = nodeVbo;
    this.#edgeVbo = edgeVbo;
    this.#pendingVbo = pendingVbo;

    this.#uGridRes = gl.getUniformLocation(this.#gridProg, "uResolution");
    this.#uGridPan = gl.getUniformLocation(this.#gridProg, "uPan");
    this.#uGridZoom = gl.getUniformLocation(this.#gridProg, "uZoom");
    this.#uGridBg = gl.getUniformLocation(this.#gridProg, "uBgColor");
    this.#uGridBgCenter = gl.getUniformLocation(this.#gridProg, "uBgCenter");
    this.#uGridDot = gl.getUniformLocation(this.#gridProg, "uDotColor");
    this.#uGridMajor = gl.getUniformLocation(this.#gridProg, "uMajorColor");
    this.#uGridLine = gl.getUniformLocation(this.#gridProg, "uGridColor");
    this.#uGridAxis = gl.getUniformLocation(this.#gridProg, "uAxisColor");
    this.#uGridVariant = gl.getUniformLocation(this.#gridProg, "uBgVariant");

    this.#uEdgeRes = gl.getUniformLocation(this.#edgeProg, "uResolution");
    this.#uEdgePan = gl.getUniformLocation(this.#edgeProg, "uPan");
    this.#uEdgeZoom = gl.getUniformLocation(this.#edgeProg, "uZoom");
    this.#uEdgeScreen = gl.getUniformLocation(this.#edgeProg, "uIsScreenSpace");

    this.#uNodeRes = gl.getUniformLocation(this.#nodeProg, "uResolution");
    this.#uNodePan = gl.getUniformLocation(this.#nodeProg, "uPan");
    this.#uNodeZoom = gl.getUniformLocation(this.#nodeProg, "uZoom");
    this.#uNodeMode3D = gl.getUniformLocation(this.#nodeProg, "uMode3D");

    // Configure instanced Node VAO
    gl.bindVertexArray(this.#nodeVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#nodeVbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, NODE_STRIDE_BYTES, 0);
    gl.vertexAttribDivisor(0, 1);

    gl.enableVertexAttribArray(1);
    gl.vertexAttribIPointer(1, 1, gl.UNSIGNED_INT, NODE_STRIDE_BYTES, 16);
    gl.vertexAttribDivisor(1, 1);

    gl.enableVertexAttribArray(2);
    gl.vertexAttribIPointer(2, 1, gl.UNSIGNED_INT, NODE_STRIDE_BYTES, 20);
    gl.vertexAttribDivisor(2, 1);

    gl.enableVertexAttribArray(3);
    gl.vertexAttribIPointer(3, 1, gl.UNSIGNED_INT, NODE_STRIDE_BYTES, 24);
    gl.vertexAttribDivisor(3, 1);

    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 1, gl.FLOAT, false, NODE_STRIDE_BYTES, 28);
    gl.vertexAttribDivisor(4, 1);

    // Configure instanced Edge VAO & Pending Wire VAO
    const bindEdgeAttribs = (vao: WebGLVertexArrayObject, vbo: WebGLBuffer): void => {
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, EDGE_STRIDE_BYTES, 0);
      gl.vertexAttribDivisor(0, 1);

      gl.enableVertexAttribArray(1);
      gl.vertexAttribIPointer(1, 1, gl.UNSIGNED_INT, EDGE_STRIDE_BYTES, 16);
      gl.vertexAttribDivisor(1, 1);

      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 1, gl.FLOAT, false, EDGE_STRIDE_BYTES, 20);
      gl.vertexAttribDivisor(2, 1);
    };

    bindEdgeAttribs(this.#edgeVao, this.#edgeVbo);
    bindEdgeAttribs(this.#pendingVao, this.#pendingVbo);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.#pendingVbo);
    gl.bufferData(gl.ARRAY_BUFFER, EDGE_STRIDE_BYTES, gl.DYNAMIC_DRAW);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  get disposed(): boolean {
    return this.#disposed;
  }

  get nodeCount(): number {
    return this.#nodeCount;
  }

  get edgeCount(): number {
    return this.#edgeCount;
  }

  /** Upload node and edge instance data into grow-only GPU buffers via `bufferSubData`. */
  uploadGraph<TData>(
    nodes: readonly VeinNode<TData>[],
    edges: readonly VeinEdge[],
    selectedIds: ReadonlySet<string>,
    hoveredId: string | null,
    mode: "2d" | "3d",
    defaultShape: VeinSdfShape = "rounded",
    theme?: VeinThemeTokens,
  ): number {
    if (this.#disposed) {
      return 0;
    }
    const t0 = typeof performance !== "undefined" ? performance.now() : 0;
    const gl = this.#gl;
    const palette = theme ?? resolveVeinTheme("studio");

    // 1. Pack nodes into reusable CPU scratch buffer
    const nCount = nodes.length;
    const neededNodeBytes = nCount * NODE_STRIDE_BYTES;
    if (this.#nodeCpuBuf.byteLength < neededNodeBytes) {
      const cap = Math.max(neededNodeBytes, Math.max(4096, this.#nodeCpuBuf.byteLength * 2));
      this.#nodeCpuBuf = new ArrayBuffer(cap);
      this.#nodeCpuF32 = new Float32Array(this.#nodeCpuBuf);
      this.#nodeCpuU32 = new Uint32Array(this.#nodeCpuBuf);
    }

    const f32 = this.#nodeCpuF32;
    const u32 = this.#nodeCpuU32;
    const is3d = mode === "3d";
    const needEdgeMap = edges.length > 0;
    const nodePosMap = needEdgeMap ? new Map<string, VeinNode<TData>>() : null;

    for (let i = 0; i < nCount; i++) {
      const node = nodes[i];
      if (node === undefined) continue;
      if (nodePosMap !== null) {
        nodePosMap.set(node.id, node);
      }
      const base = i * NODE_STRIDE_FLOATS;
      const w = node.width ?? DEFAULT_NODE_W;
      const h = node.height ?? DEFAULT_NODE_H;
      const isSelected = Boolean(node.selected || selectedIds.has(node.id));
      const isHovered = hoveredId === node.id;
      const shapeId = extractNodeShape(node, defaultShape) & 15;
      const flags = (isSelected ? 1 : 0) | (isHovered ? 2 : 0);

      f32[base] = node.position.x;
      f32[base + 1] = node.position.y;
      f32[base + 2] = w;
      f32[base + 3] = h;
      u32[base + 4] = (node.fillRgba ?? palette.defaultFillRgba) >>> 0;
      u32[base + 5] =
        (node.borderRgba ??
          (isSelected
            ? palette.selectedBorderRgba
            : isHovered
              ? palette.hoveredBorderRgba
              : palette.defaultBorderRgba)) >>> 0;
      u32[base + 6] = (shapeId | (flags << 4)) >>> 0;
      f32[base + 7] = is3d ? (node.zIndex ?? 0) * 4 + (isSelected ? 12 : isHovered ? 8 : 5) : 0;
    }

    this.#nodeCount = nCount;
    if (nCount > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.#nodeVbo);
      if (this.#nodeGpuCapBytes < neededNodeBytes) {
        const allocBytes = Math.max(neededNodeBytes, Math.max(4096, this.#nodeGpuCapBytes * 2));
        gl.bufferData(gl.ARRAY_BUFFER, allocBytes, gl.DYNAMIC_DRAW);
        this.#nodeGpuCapBytes = allocBytes;
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Uint8Array(this.#nodeCpuBuf, 0, neededNodeBytes));
    }

    // 2. Pack edges into reusable CPU scratch buffer
    let eWritten = 0;
    if (nodePosMap !== null) {
      const maxEdgeBytes = edges.length * EDGE_STRIDE_BYTES;
      if (this.#edgeCpuBuf.byteLength < maxEdgeBytes) {
        const cap = Math.max(maxEdgeBytes, Math.max(2048, this.#edgeCpuBuf.byteLength * 2));
        this.#edgeCpuBuf = new ArrayBuffer(cap);
        this.#edgeCpuF32 = new Float32Array(this.#edgeCpuBuf);
        this.#edgeCpuU32 = new Uint32Array(this.#edgeCpuBuf);
      }
      const ef = this.#edgeCpuF32;
      const eu = this.#edgeCpuU32;
      for (let i = 0; i < edges.length; i++) {
        const edge = edges[i];
        if (edge === undefined) continue;
        const src = nodePosMap.get(edge.source);
        const dst = nodePosMap.get(edge.target);
        if (src === undefined || dst === undefined) continue;

        const sw = src.width ?? DEFAULT_NODE_W;
        const sh = src.height ?? DEFAULT_NODE_H;
        const dh = dst.height ?? DEFAULT_NODE_H;
        const base = eWritten * EDGE_STRIDE_FLOATS;
        ef[base] = src.position.x + sw;
        ef[base + 1] = src.position.y + sh * 0.5;
        ef[base + 2] = dst.position.x;
        ef[base + 3] = dst.position.y + dh * 0.5;
        eu[base + 4] = (edge.selected ? palette.selectedEdgeRgba : palette.defaultEdgeRgba) >>> 0;
        const w = edge.selected ? 2.6 : 1.7;
        ef[base + 5] = edge.animated ? -w : w;
        eWritten += 1;
      }
    }

    this.#edgeCount = eWritten;
    if (eWritten > 0) {
      const neededEdgeBytes = eWritten * EDGE_STRIDE_BYTES;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.#edgeVbo);
      if (this.#edgeGpuCapBytes < neededEdgeBytes) {
        const allocBytes = Math.max(neededEdgeBytes, Math.max(2048, this.#edgeGpuCapBytes * 2));
        gl.bufferData(gl.ARRAY_BUFFER, allocBytes, gl.DYNAMIC_DRAW);
        this.#edgeGpuCapBytes = allocBytes;
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Uint8Array(this.#edgeCpuBuf, 0, neededEdgeBytes));
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    this.#lastUploadMs = typeof performance !== "undefined" ? performance.now() - t0 : 0;
    return this.#lastUploadMs;
  }

  /** Render grid + instanced edges + instanced 10-SDF nodes + optional pending wire. */
  render(
    viewport: VeinViewport,
    mode: "2d" | "3d",
    pendingWire: PendingConnectionLine | null,
    theme?: VeinThemeTokens,
    background: VeinBackgroundVariant = "dots",
  ): WebGL2FrameMetrics {
    if (this.#disposed) {
      return { nodeCount: 0, edgeCount: 0, gpuUploadMs: 0, drawMs: 0 };
    }
    const t0 = typeof performance !== "undefined" ? performance.now() : 0;
    const gl = this.#gl;
    const palette = theme ?? resolveVeinTheme("studio");
    const dpr = viewport.dpr ?? 1;
    const pixelW = Math.max(1, Math.round(viewport.width * dpr));
    const pixelH = Math.max(1, Math.round(viewport.height * dpr));

    gl.viewport(0, 0, pixelW, pixelH);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    // 1. Procedural backdrop + theme-aware zoom-synced background (none / dots / grid / numberplane)
    const bgCode =
      background === "none" ? 0 : background === "dots" ? 1 : background === "grid" ? 2 : 3;
    gl.useProgram(this.#gridProg);
    gl.uniform2f(this.#uGridRes, viewport.width, viewport.height);
    gl.uniform2f(this.#uGridPan, viewport.x, viewport.y);
    gl.uniform1f(this.#uGridZoom, viewport.zoom);
    gl.uniform3f(this.#uGridBg, palette.bgRgb[0], palette.bgRgb[1], palette.bgRgb[2]);
    gl.uniform3f(
      this.#uGridBgCenter,
      palette.bgCenterRgb[0],
      palette.bgCenterRgb[1],
      palette.bgCenterRgb[2],
    );
    gl.uniform4f(
      this.#uGridDot,
      palette.dotRgba[0],
      palette.dotRgba[1],
      palette.dotRgba[2],
      palette.dotRgba[3],
    );
    gl.uniform4f(
      this.#uGridMajor,
      palette.majorDotRgba[0],
      palette.majorDotRgba[1],
      palette.majorDotRgba[2],
      palette.majorDotRgba[3],
    );
    gl.uniform4f(
      this.#uGridLine,
      palette.gridRgba[0],
      palette.gridRgba[1],
      palette.gridRgba[2],
      palette.gridRgba[3],
    );
    gl.uniform4f(
      this.#uGridAxis,
      palette.axisRgba[0],
      palette.axisRgba[1],
      palette.axisRgba[2],
      palette.axisRgba[3],
    );
    gl.uniform1i(this.#uGridVariant, bgCode);
    gl.bindVertexArray(this.#gridVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 2. Instanced cubic Bezier edges
    if (this.#edgeCount > 0) {
      gl.useProgram(this.#edgeProg);
      gl.uniform2f(this.#uEdgeRes, viewport.width, viewport.height);
      gl.uniform2f(this.#uEdgePan, viewport.x, viewport.y);
      gl.uniform1f(this.#uEdgeZoom, viewport.zoom);
      gl.uniform1f(this.#uEdgeScreen, 0.0);
      gl.bindVertexArray(this.#edgeVao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, EDGE_VERTS, this.#edgeCount);
    }

    // 3. Instanced 10-SDF nodes
    if (this.#nodeCount > 0) {
      gl.useProgram(this.#nodeProg);
      gl.uniform2f(this.#uNodeRes, viewport.width, viewport.height);
      gl.uniform2f(this.#uNodePan, viewport.x, viewport.y);
      gl.uniform1f(this.#uNodeZoom, viewport.zoom);
      gl.uniform1f(this.#uNodeMode3D, mode === "3d" ? 1.0 : 0.0);
      gl.bindVertexArray(this.#nodeVao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.#nodeCount);
    }

    // 4. Optional active connection drag wire (screen-space)
    if (pendingWire !== null) {
      this.#pendingF32[0] = pendingWire.fromX;
      this.#pendingF32[1] = pendingWire.fromY;
      this.#pendingF32[2] = pendingWire.toX;
      this.#pendingF32[3] = pendingWire.toY;
      this.#pendingU32[4] = palette.selectedBorderRgba >>> 0;
      this.#pendingF32[5] = -2.4;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.#pendingVbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Uint8Array(this.#pendingBuf));
      gl.useProgram(this.#edgeProg);
      gl.uniform2f(this.#uEdgeRes, viewport.width, viewport.height);
      gl.uniform2f(this.#uEdgePan, 0, 0);
      gl.uniform1f(this.#uEdgeZoom, 1);
      gl.uniform1f(this.#uEdgeScreen, 1.0);
      gl.bindVertexArray(this.#pendingVao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, EDGE_VERTS, 1);
    }

    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);

    const drawMs = typeof performance !== "undefined" ? performance.now() - t0 : 0;
    return {
      nodeCount: this.#nodeCount,
      edgeCount: this.#edgeCount,
      gpuUploadMs: this.#lastUploadMs,
      drawMs,
    };
  }

  /** Release every WebGLProgram, VAO, and VBO cleanly (zero GPU leaks). */
  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    const gl = this.#gl;
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.deleteVertexArray(this.#gridVao);
    gl.deleteVertexArray(this.#edgeVao);
    gl.deleteVertexArray(this.#nodeVao);
    gl.deleteVertexArray(this.#pendingVao);
    gl.deleteBuffer(this.#nodeVbo);
    gl.deleteBuffer(this.#edgeVbo);
    gl.deleteBuffer(this.#pendingVbo);
    gl.deleteProgram(this.#gridProg);
    gl.deleteProgram(this.#edgeProg);
    gl.deleteProgram(this.#nodeProg);
    this.#nodeCount = 0;
    this.#edgeCount = 0;
    this.#nodeGpuCapBytes = 0;
    this.#edgeGpuCapBytes = 0;
  }
}
