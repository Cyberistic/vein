import {
  Gl3dEngine,
  OrbitCamera,
  Vein3dWasm,
  createBeveledBox,
  createCylinder,
  createLines,
  createPlane,
  createSphere,
  createTube,
  mat4ComposeTRS,
  mat4Mul,
  normalMatrix3,
  v3Len,
  v3Sub,
  type CustomProgramHandle,
  type Mat4,
  type MeshHandle,
  type TextureHandle,
  type Vec3,
} from '../../../../js/gl3d/dist/index.js'
import type { ShaderParams } from '../model/shaderGraph.ts'
import {
  createBezelLabelTexture,
  createCausticCrescentTexture,
  createRadialShadowTexture,
  createTileTextureBundle,
} from './tileTextures.ts'

export interface StudioTabletopController {
  updateParams(params: ShaderParams): void
  resetOrbit(): void
  dispose(): void
}

// =========================================================================
// Custom GLSL 300 es Shaders (outputting linear HDR into Gl3dEngine's ACES + Bloom FBO)
// =========================================================================

const FLOOR_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNorm;
layout(location=2) in vec2 aUv;

uniform mat4 uViewProj;
uniform mat4 uModel;

out vec3 vLocalPos;
out vec3 vWorldPos;

void main() {
  vLocalPos = aPos;
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = uViewProj * wp;
}
`

const FLOOR_FS = `#version 300 es
precision highp float;

in vec3 vLocalPos;
in vec3 vWorldPos;
out vec4 fragColor;

uniform vec3 uEye;

void main() {
  // Neutral matte-satin charcoal obsidian tabletop with crisp anti-aliased receding precision micro-dots
  vec2 grid = vLocalPos.xz * 2.45;
  vec2 cell = fract(grid) - 0.5;
  float distDot = length(cell);
  float fw = max(0.008, length(fwidth(grid)));
  float dotMask = 1.0 - smoothstep(0.036 - fw, 0.036 + fw, distDot);

  // Broad diagonal studio key-light satin sheen sweeping across center-right tabletop
  vec3 V = normalize(uEye - vWorldPos);
  vec3 N = vec3(0.0, 1.0, 0.0);
  vec3 L1 = normalize(vec3(0.32, 0.86, 0.40));
  vec3 H1 = normalize(L1 + V);
  float specSheen = pow(max(0.0, dot(N, H1)), 22.0) * 0.085;
  float broadPool = exp(-dot(vWorldPos.xz - vec2(0.85, -0.2), vWorldPos.xz - vec2(0.85, -0.2)) * 0.048);

  vec3 baseCharcoal = vec3(0.011, 0.0115, 0.0128) + vec3(0.022, 0.0225, 0.024) * broadPool + vec3(specSheen);
  vec3 dotCol = vec3(0.14, 0.145, 0.155) * (0.45 + 0.85 * broadPool);
  vec3 col = baseCharcoal + dotCol * dotMask;

  // Smooth studio perimeter horizon vignette into deep obsidian
  float radial = length(vWorldPos.xz);
  float fog = smoothstep(5.5, 16.5, radial);
  col = mix(col, vec3(0.0035, 0.0038, 0.0044), fog);

  fragColor = vec4(col, 1.0);
}
`

const BRAID_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNorm;
layout(location=2) in vec2 aUv;

uniform mat4 uViewProj;
uniform mat4 uModel;
uniform mat3 uNormalMat;

out vec2 vUv;
out vec3 vNormal;
out vec3 vWorldPos;

void main() {
  vUv = aUv;
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(uNormalMat * aNorm);
  gl_Position = uViewProj * wp;
}
`

const BRAID_FS = `#version 300 es
precision highp float;

in vec2 vUv;
in vec3 vNormal;
in vec3 vWorldPos;
out vec4 fragColor;

uniform vec3 uEye;
uniform float uTime;
uniform vec3 uBaseColor;
uniform vec3 uHighlightColor;
uniform float uDashed;
uniform float uLengthScale;
uniform float uSwapUv;

void main() {
  vec2 uv = uSwapUv > 0.5 ? vUv.yx : vUv;
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uEye - vWorldPos);
  vec3 L1 = normalize(vec3(0.32, 0.86, 0.42));
  vec3 L2 = normalize(vec3(-0.62, 0.58, -0.45));
  vec3 H1 = normalize(L1 + V);
  float ndv = max(0.0, dot(N, V));
  float ndl = max(0.0, dot(N, L1)) * 0.82 + max(0.0, dot(N, L2)) * 0.28;
  float fresnel = pow(1.0 - ndv, 2.6);
  float cylShade = 0.24 + 0.76 * ndl;

  // Tactile 3D diamond criss-cross paracord weave with crisp dark interstices & metallic thread glints
  float u = uv.x * uLengthScale * 48.0;
  float v = uv.y * 10.0;
  float s1 = sin((u + v) * 3.14159);
  float s2 = sin((u - v) * 3.14159);
  float thread = max(s1 * s1, s2 * s2);
  float weave = 0.18 + 0.82 * smoothstep(0.08, 0.88, thread);
  float specThread = pow(max(0.0, dot(N, H1)), 38.0) * (0.35 + 0.65 * thread) * 0.36;

  vec3 col;
  if (uDashed > 0.5) {
    // Deep velvet-violet braided sheath (#241142) with smooth feathered electric-violet/white plasma pulses
    float w1 = 0.5 + 0.5 * sin(uv.x * uLengthScale * 5.4 - uTime * 2.4);
    float w2 = 0.5 + 0.5 * sin(uv.x * uLengthScale * 10.8 - uTime * 2.4 + 0.55);
    float plasma = pow(w1, 3.0) * 0.82 + pow(w2, 4.2) * 0.48;
    vec3 darkSheath = uBaseColor * weave * cylShade;
    vec3 pulseCore = mix(vec3(0.28, 0.08, 0.92), uHighlightColor * 1.42, clamp(plasma, 0.0, 1.0));
    col = mix(darkSheath, pulseCore * (0.45 + 0.55 * weave), clamp(plasma * 1.15, 0.0, 1.0))
      + vec3(0.55, 0.32, 1.0) * fresnel * (0.14 + 0.36 * plasma)
      + vec3(0.88, 0.80, 1.0) * specThread * 0.55;
  } else {
    // Rich tactile emerald paracord (#054e2e groove -> #10b981 body -> #34d399 ridge, zero pastel mint washout!)
    float wave = 0.90 + 0.14 * sin(uv.x * uLengthScale * 2.6 - uTime * 2.2);
    vec3 grooveCol = uBaseColor * 0.24;
    vec3 threadCol = mix(uBaseColor, uHighlightColor, smoothstep(0.35, 0.95, thread)) * wave;
    col = mix(grooveCol, threadCol, weave) * cylShade
      + uHighlightColor * (0.12 * weave + 0.28 * fresnel * cylShade)
      + vec3(0.45, 0.98, 0.72) * specThread;
  }

  fragColor = vec4(col, 1.0);
}
`

const JEWEL_GLASS_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNorm;

uniform mat4 uViewProj;
uniform mat4 uModel;
uniform mat3 uNormalMat;

out vec3 vWorldPos;
out vec3 vWorldNormal;

void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(uNormalMat * aNorm);
  gl_Position = uViewProj * wp;
}
`

const JEWEL_GLASS_FS = `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vWorldNormal;
out vec4 fragColor;

uniform vec3 uEye;
uniform vec3 uDeepColor;
uniform vec3 uCausticColor;
uniform vec3 uNeighborTint;
uniform float uRoughness;
uniform float uClearcoat;
uniform float uIor;
uniform float uTime;

vec3 evalStudioReflection(vec3 R, float rough) {
  vec3 env = mix(vec3(0.010, 0.011, 0.014), vec3(0.038, 0.040, 0.046), smoothstep(-0.2, 0.85, R.y));

  // Primary curved rectangular overhead studio softbox window
  vec3 d1 = normalize(vec3(0.16 + sin(uTime * 0.18) * 0.03, 0.85, 0.50));
  vec3 u1 = normalize(cross(d1, vec3(1.0, 0.0, 0.0)));
  vec3 r1 = cross(u1, d1);
  float p1 = dot(R, d1);
  if (p1 > 0.12) {
    vec2 proj = vec2(dot(R, r1), dot(R, u1)) / p1;
    float edge = mix(0.038, 0.20, rough);
    float bx = 1.0 - smoothstep(0.46 - edge, 0.46 + edge, abs(proj.x));
    float by = 1.0 - smoothstep(0.28 - edge, 0.28 + edge, abs(proj.y));
    env += vec3(1.65, 1.66, 1.68) * bx * by;
  }

  // Secondary accent studio softbox panel
  vec3 d2 = normalize(vec3(-0.62, 0.62, 0.48));
  vec3 u2 = normalize(cross(d2, vec3(0.0, 1.0, 0.0)));
  vec3 r2 = cross(u2, d2);
  float p2 = dot(R, d2);
  if (p2 > 0.12) {
    vec2 proj2 = vec2(dot(R, r2), dot(R, u2)) / p2;
    float edge2 = mix(0.04, 0.22, rough);
    float bx2 = 1.0 - smoothstep(0.22 - edge2, 0.22 + edge2, abs(proj2.x));
    float by2 = 1.0 - smoothstep(0.32 - edge2, 0.32 + edge2, abs(proj2.y));
    env += vec3(0.92, 0.93, 0.95) * bx2 * by2 * 0.82;
  }

  vec3 d3 = normalize(vec3(0.84, 0.32, -0.44));
  env += vec3(0.92, 0.90, 0.86) * pow(max(0.0, dot(R, d3)), mix(48.0, 8.0, rough)) * 0.52;
  return env;
}

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(uEye - vWorldPos);
  float ndv = clamp(dot(N, V), 0.001, 1.0);
  float f0 = pow((uIor - 1.0) / (uIor + 1.0), 2.0);
  float fresnel = f0 + (1.0 - f0) * pow(1.0 - ndv, 4.2);

  // Deep Beer-Lambert crystal jewel absorption (rich dark oxblood-ruby, forest-emerald, midnight-sapphire, cognac-amber)
  float pathLen = 0.60 + 1.45 * ndv;
  vec3 absorbed = uDeepColor * exp(-pathLen * 0.42) * (1.85 + 1.15 * (1.0 - ndv));

  // Internal refracted overhead light focusing gently near lower-opposite crystal rim
  vec3 refrDir = refract(-V, N, 1.0 / uIor);
  float internalSpot = pow(max(0.0, dot(refrDir, normalize(vec3(0.18, -0.78, 0.52)))), 4.2);
  float tightBottomCrescent = smoothstep(-0.32, -0.90, N.y) * pow(1.0 - ndv, 1.45);
  vec3 internalRefract = uCausticColor * (internalSpot * 0.56 + tightBottomCrescent * 0.34);

  // Subtle colored specular bounce from neighboring crystal marbles
  vec3 neighborDir = normalize(vec3(-0.72, 0.05, 0.45));
  float neighborGlint = pow(max(0.0, dot(reflect(-V, N), neighborDir)), 12.0) * 0.48;
  vec3 neighborBounce = uNeighborTint * neighborGlint * (0.42 + 0.58 * fresnel);

  // Razor-sharp studio clearcoat + crystal glass Fresnel reflections
  vec3 R = reflect(-V, N);
  vec3 specRefl = evalStudioReflection(R, uRoughness * 0.25) * (fresnel * 1.45 + 0.075);
  vec3 coatRefl = evalStudioReflection(R, 0.025) * uClearcoat * (0.14 + 0.72 * pow(1.0 - ndv, 3.8));

  vec3 col = absorbed + internalRefract + neighborBounce + specRefl + coatRefl;
  fragColor = vec4(col, 1.0);
}
`

const STRIPED_SPHERE_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNorm;

uniform mat4 uViewProj;
uniform mat4 uModel;
uniform mat3 uNormalMat;

out vec3 vLocalPos;
out vec3 vWorldPos;
out vec3 vWorldNormal;

void main() {
  vLocalPos = normalize(aPos);
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(uNormalMat * aNorm);
  gl_Position = uViewProj * wp;
}
`

const STRIPED_SPHERE_FS = `#version 300 es
precision highp float;

in vec3 vLocalPos;
in vec3 vWorldPos;
in vec3 vWorldNormal;
out vec4 fragColor;

uniform vec3 uEye;
uniform float uStripeFreq;
uniform float uStripeDuty;
uniform float uRoughness;
uniform float uClearcoat;

void main() {
  // Zero-pole-pinching fwidth-antialiased glossy black-and-white zebra bands
  vec3 bandAxis = normalize(vec3(0.68, 0.42, 0.60));
  float coord = dot(normalize(vLocalPos), bandAxis) * uStripeFreq;
  float frac = fract(coord);
  float fw = max(0.008, fwidth(coord));
  float band = smoothstep(0.0, fw, frac) * (1.0 - smoothstep(uStripeDuty - fw, uStripeDuty + fw, frac));

  vec3 albedo = mix(vec3(0.018, 0.020, 0.024), vec3(0.84, 0.85, 0.87), band);

  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(uEye - vWorldPos);
  float ndv = clamp(dot(N, V), 0.001, 1.0);
  float fresnel = 0.04 + 0.96 * pow(1.0 - ndv, 4.5);

  vec3 L1 = normalize(vec3(0.22, 0.86, 0.46));
  vec3 L2 = normalize(vec3(-0.65, 0.55, 0.45));
  vec3 H1 = normalize(L1 + V);

  float diff = 0.14 + 0.78 * max(0.0, dot(N, L1)) + 0.22 * max(0.0, dot(N, L2));
  float spec1 = pow(max(0.0, dot(N, H1)), mix(140.0, 22.0, uRoughness)) * 0.78;
  float coat1 = pow(max(0.0, dot(N, H1)), 220.0) * uClearcoat * 1.1;
  float rim = fresnel * 0.38 * smoothstep(-0.2, 0.8, N.y);

  vec3 col = albedo * diff + vec3(1.0) * (spec1 + coat1 + rim);
  fragColor = vec4(col, 1.0);
}
`

const DECAL_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=2) in vec2 aUv;

uniform mat4 uViewProj;
uniform mat4 uModel;
out vec2 vUv;

void main() {
  vUv = aUv;
  gl_Position = uViewProj * uModel * vec4(aPos, 1.0);
}
`

const DECAL_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uMap;
uniform float uGain;
uniform float uLinearize;

void main() {
  vec4 t = texture(uMap, vUv);
  vec3 rgb = uLinearize > 0.5 ? pow(t.rgb, vec3(2.2)) : t.rgb;
  fragColor = vec4(rgb * uGain, t.a);
}
`

const SCREEN_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uMap;
uniform float uGain;

void main() {
  // Smooth rounded-rectangle mask inside screen quad so corners hug the recessed bezel cleanly
  vec2 p = abs(vUv - 0.5) - vec2(0.5 - 0.055);
  float d = length(max(p, 0.0)) + min(max(p.x, p.y), 0.0) - 0.055;
  float alpha = 1.0 - smoothstep(-0.004, 0.004, d);
  if (alpha < 0.01) discard;

  vec3 tex = pow(texture(uMap, vUv).rgb, vec3(2.2));
  // Subtle diagonal optical glass sheen across the recessed procedural screen
  float sheen = smoothstep(0.18, 0.92, vUv.x * 0.55 + vUv.y * 0.65) * 0.055;
  fragColor = vec4(tex * uGain + vec3(sheen), alpha);
}
`

interface TileConfig {
  readonly id: string
  readonly title: string
  readonly x: number
  readonly z: number
  readonly screenTex: TextureHandle
  readonly screenGain: number
  readonly leftPorts: readonly number[]
  readonly rightPorts: readonly number[]
}

interface SphereSpec {
  readonly x: number
  readonly z: number
  readonly r: number
  readonly kind: 'jewel' | 'striped' | 'smoked'
  readonly deepColor: Vec3
  readonly causticColor: Vec3
  readonly neighborTint: Vec3
  readonly causticRgb: readonly [number, number, number]
}

interface CableRecord {
  mesh: MeshHandle
  sheathMesh: MeshHandle
  readonly kind: 'emerald' | 'violet'
  readonly length: number
}

const SPHERE_SPECS: readonly SphereSpec[] = [
  // Deep Forest Emerald upper-center-right
  {
    x: 1.02,
    z: -2.22,
    r: 0.55,
    kind: 'jewel',
    deepColor: [0.003, 0.036, 0.010],
    causticColor: [0.03, 0.68, 0.20],
    neighborTint: [0.68, 0.05, 0.10],
    causticRgb: [22, 224, 108],
  },
  // Deep Oxblood-Ruby upper-right
  {
    x: 2.18,
    z: -2.82,
    r: 0.57,
    kind: 'jewel',
    deepColor: [0.052, 0.002, 0.004],
    causticColor: [0.80, 0.025, 0.06],
    neighborTint: [0.06, 0.24, 0.88],
    causticRgb: [242, 32, 48],
  },
  // Deep Oxblood-Ruby mid-right
  {
    x: 2.24,
    z: -1.36,
    r: 0.58,
    kind: 'jewel',
    deepColor: [0.062, 0.002, 0.005],
    causticColor: [0.86, 0.028, 0.07],
    neighborTint: [0.05, 0.64, 0.22],
    causticRgb: [248, 30, 48],
  },
  // Deep Royal Sapphire upper-far-right
  {
    x: 3.42,
    z: -2.06,
    r: 0.57,
    kind: 'jewel',
    deepColor: [0.004, 0.013, 0.072],
    causticColor: [0.05, 0.26, 0.92],
    neighborTint: [0.88, 0.38, 0.05],
    causticRgb: [38, 118, 255],
  },
  // Deep Royal Sapphire lower-mid-right
  {
    x: 3.16,
    z: -0.46,
    r: 0.58,
    kind: 'jewel',
    deepColor: [0.005, 0.016, 0.088],
    causticColor: [0.07, 0.30, 0.96],
    neighborTint: [0.82, 0.05, 0.12],
    causticRgb: [42, 126, 255],
  },
  // Warm Honey-Amber far upper-right
  {
    x: 4.62,
    z: -2.66,
    r: 0.55,
    kind: 'jewel',
    deepColor: [0.072, 0.018, 0.001],
    causticColor: [0.88, 0.34, 0.02],
    neighborTint: [0.06, 0.28, 0.88],
    causticRgb: [248, 148, 26],
  },
  // Warm Honey-Amber far mid-right
  {
    x: 4.50,
    z: -1.12,
    r: 0.57,
    kind: 'jewel',
    deepColor: [0.084, 0.022, 0.002],
    causticColor: [0.94, 0.38, 0.03],
    neighborTint: [0.06, 0.28, 0.88],
    causticRgb: [255, 160, 34],
  },
  // Bold Glossy B&W Striped Sphere (lower-right foreground)
  {
    x: 4.30,
    z: 0.48,
    r: 0.57,
    kind: 'striped',
    deepColor: [0.04, 0.04, 0.04],
    causticColor: [0.7, 0.7, 0.7],
    neighborTint: [1, 1, 1],
    causticRgb: [190, 195, 200],
  },
  // Soft dark smoked-glass foreground sphere peeking at bottom-center-right
  {
    x: 0.42,
    z: 3.78,
    r: 0.58,
    kind: 'smoked',
    deepColor: [0.03, 0.032, 0.036],
    causticColor: [0.22, 0.24, 0.28],
    neighborTint: [0.3, 0.32, 0.36],
    causticRgb: [100, 106, 116],
  },
]

function buildRoundedRimSegments(w: number, d: number, r: number, y: number): [Vec3, Vec3][] {
  const hw = w * 0.5
  const hd = d * 0.5
  const pts: Vec3[] = []
  const corners: readonly [number, number, number][] = [
    [hw - r, -hd + r, -Math.PI * 0.5],
    [hw - r, hd - r, 0],
    [-hw + r, hd - r, Math.PI * 0.5],
    [-hw + r, -hd + r, Math.PI],
  ]
  const arcSteps = 6
  for (const [cx, cz, startAng] of corners) {
    for (let i = 0; i <= arcSteps; i += 1) {
      const a = startAng + (i / arcSteps) * (Math.PI * 0.5)
      pts.push([cx + Math.cos(a) * r, y, cz + Math.sin(a) * r])
    }
  }
  const segs: [Vec3, Vec3][] = []
  for (let i = 0; i < pts.length; i += 1) {
    segs.push([pts[i]!, pts[(i + 1) % pts.length]!])
  }
  return segs
}

function polylineLength(pts: readonly Vec3[]): number {
  let acc = 0
  for (let i = 1; i < pts.length; i += 1) acc += v3Len(v3Sub(pts[i]!, pts[i - 1]!))
  return acc
}

function sampleCatmullRom(points: readonly Vec3[], tubularSegs: number): Vec3[] {
  const count = points.length
  const out: Vec3[] = []
  const at = (i: number): Vec3 => points[Math.max(0, Math.min(count - 1, i))]!
  const eval1 = (a: number, b: number, c: number, d: number, t: number, t2: number, t3: number): number =>
    0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3)

  for (let s = 0; s <= tubularSegs; s += 1) {
    const u = s / tubularSegs
    const scaled = u * (count - 1)
    const seg = Math.min(count - 2, Math.floor(scaled))
    const t = scaled - seg
    const t2 = t * t
    const t3 = t2 * t
    const p0 = at(seg - 1)
    const p1 = at(seg)
    const p2 = at(seg + 1)
    const p3 = at(seg + 2)
    out.push([
      eval1(p0[0], p1[0], p2[0], p3[0], t, t2, t3),
      eval1(p0[1], p1[1], p2[1], p3[1], t, t2, t3),
      eval1(p0[2], p1[2], p2[2], p3[2], t, t2, t3),
    ])
  }
  return out
}

export function mountStudioTabletop(
  canvas: HTMLCanvasElement,
  initialParams: ShaderParams,
  cinematic: boolean,
  onReady?: (compileMs: number) => void,
  onWasmReady?: (genMs: number) => void,
): StudioTabletopController {
  const t0 = performance.now()

  const engine = new Gl3dEngine(canvas, {
    antialias: true,
    maxDpr: 2,
    bloom: {
      enabled: true,
      threshold: 1.24,
      strength: 0.22,
      radius: 1.35,
    },
    lighting: {
      background: [0.0035, 0.0038, 0.0044],
      backgroundTop: [0.0085, 0.009, 0.0105],
      exposure: 1.08,
      fogDensity: 0,
      keyDir: [0.32, 0.86, 0.42],
      keyColor: [1.0, 0.995, 0.985],
      keyIntensity: 2.35,
      rimDir: [-0.62, 0.58, -0.45],
      rimColor: [0.94, 0.96, 1.0],
      rimIntensity: 1.35,
      ambientSky: [0.11, 0.115, 0.125],
      ambientGround: [0.024, 0.024, 0.028],
      ambientIntensity: 0.55,
      softboxIntensity: 1.25,
    },
  })

  // Match exact Wave 16 Round 2 3/4 diagonal macro tabletop camera framing
  const baseTarget: Vec3 = [-0.02, 0.08, -0.25]
  const baseYaw = -0.01
  const basePitch = 0.618
  const baseDist = 9.54

  const camera = new OrbitCamera({
    yaw: baseYaw,
    pitch: basePitch,
    dist: baseDist,
    target: baseTarget,
    fovDeg: 31.5,
    near: 0.1,
    far: 60,
    minDist: 4.5,
    maxDist: 16,
    minPitch: 0.24,
    maxPitch: 1.28,
    damping: 9,
  })
  const detachCamera = camera.attach(canvas)

  // Custom GLSL 300 es programs
  const floorProg: CustomProgramHandle = engine.createCustomProgram(FLOOR_VS, FLOOR_FS)
  const braidProg: CustomProgramHandle = engine.createCustomProgram(BRAID_VS, BRAID_FS)
  const jewelProg: CustomProgramHandle = engine.createCustomProgram(JEWEL_GLASS_VS, JEWEL_GLASS_FS)
  const stripedProg: CustomProgramHandle = engine.createCustomProgram(STRIPED_SPHERE_VS, STRIPED_SPHERE_FS)
  const decalProg: CustomProgramHandle = engine.createCustomProgram(DECAL_VS, DECAL_FS)
  const screenProg: CustomProgramHandle = engine.createCustomProgram(DECAL_VS, SCREEN_FS)

  // Shared procedural meshes (instant zero-flicker JS fallback, hot-swapped to pure-Blood vein-3d.wasm below)
  const floorMesh = engine.createMesh(createPlane(36, 36, 1, 1, 'xz'))
  let tileBodyMesh = engine.createMesh(createBeveledBox(1.62, 0.252, 1.62, 0.052, 4))
  const tileRimLinesMesh = engine.createMesh(createLines(buildRoundedRimSegments(1.53, 1.53, 0.11, 0.255)))
  const wellPlaneMesh = engine.createMesh(createPlane(1.26, 1.02, 1, 1, 'xz'))
  const screenPlaneMesh = engine.createMesh(createPlane(1.2, 0.96, 1, 1, 'xz'))
  const labelPlaneMesh = engine.createMesh(createPlane(1.18, 0.22, 1, 1, 'xz'))
  const unitDecalMesh = engine.createMesh(createPlane(1, 1, 1, 1, 'xz'))
  let pinMesh = engine.createMesh(createCylinder(0.036, 0.036, 0.02, 16))
  let ferruleMesh = engine.createMesh(createCylinder(0.062, 0.068, 0.17, 18))
  let sphereMesh = engine.createMesh(createSphere(1.0, 64, 48))

  // Live procedural textures + shadows + caustics
  const tileBundle = createTileTextureBundle(engine, initialParams)
  const tileShadowTex = createRadialShadowTexture(engine, 0.84, 0.4)
  const sphereShadowTex = createRadialShadowTexture(engine, 0.9, 0.48)

  const tileConfigs: readonly TileConfig[] = [
    {
      id: 'uv',
      title: 'UV Coord',
      x: -2.85,
      z: -0.18,
      screenTex: tileBundle.uvTex,
      screenGain: 0.72,
      leftPorts: [],
      rightPorts: [-0.24, 0.2],
    },
    {
      id: 'stripe',
      title: 'Stripe Mask',
      x: -1.18,
      z: -1.86,
      screenTex: tileBundle.stripeTex,
      screenGain: 0.82,
      leftPorts: [-0.24, 0.24],
      rightPorts: [0.0],
    },
    {
      id: 'normal',
      title: 'Normal Map',
      x: -1.16,
      z: 1.56,
      screenTex: tileBundle.normalTex,
      screenGain: 0.72,
      leftPorts: [0.16],
      rightPorts: [-0.2],
    },
    {
      id: 'film',
      title: 'Film Grade',
      x: 0.78,
      z: -0.16,
      screenTex: tileBundle.filmTex,
      screenGain: 1.08,
      leftPorts: [-0.36, -0.08, 0.18, 0.46],
      rightPorts: [],
    },
  ]

  const labelTextures = tileConfigs.map((tc) => createBezelLabelTexture(engine, tc.title))
  const sphereCausticTextures: (TextureHandle | null)[] = SPHERE_SPECS.map((sp) =>
    sp.kind === 'jewel'
      ? createCausticCrescentTexture(engine, sp.causticRgb[0], sp.causticRgb[1], sp.causticRgb[2])
      : null,
  )

  // Build 7 twist-free parallel-transport Catmull-Rom 3D braided cables with clean outward port tangent stubs (ZERO pinching!)
  const cableSpecs: readonly { readonly pts: readonly Vec3[]; readonly kind: 'emerald' | 'violet' }[] = [
    {
      kind: 'emerald',
      pts: [
        [-5.6, 0.04, 2.35],
        [-3.5, 0.04, 2.15],
        [-2.38, 0.065, 1.80],
        [-2.16, 0.125, 1.72],
        [-2.02, 0.125, 1.72],
      ],
    },
    {
      kind: 'emerald',
      pts: [
        [-2.0, 0.125, -0.42],
        [-1.80, 0.11, -0.44],
        [-1.68, 0.048, -0.82],
        [-2.28, 0.048, -1.44],
        [-2.20, 0.11, -1.62],
        [-2.04, 0.125, -1.62],
      ],
    },
    {
      kind: 'emerald',
      pts: [
        [-2.0, 0.125, 0.02],
        [-1.82, 0.105, 0.0],
        [-1.22, 0.042, -0.18],
        [-0.52, 0.044, -0.08],
        [-0.24, 0.11, -0.24],
        [-0.08, 0.125, -0.24],
      ],
    },
    {
      kind: 'emerald',
      pts: [
        [-0.32, 0.125, -1.86],
        [-0.12, 0.11, -1.84],
        [0.24, 0.044, -1.48],
        [-0.38, 0.044, -0.78],
        [-0.26, 0.11, -0.52],
        [-0.08, 0.125, -0.52],
      ],
    },
    // Normal Map right port -> clean outward +X stub -> smooth arc -> clean -X stub into Film Grade 3rd port!
    {
      kind: 'emerald',
      pts: [
        [-0.30, 0.125, 1.36],
        [-0.08, 0.105, 1.34],
        [0.08, 0.044, 0.94],
        [-0.36, 0.046, 0.34],
        [-0.28, 0.105, 0.02],
        [-0.08, 0.125, 0.02],
      ],
    },
    // Incoming top-left violet plasma Key cable -> clean -X stub into Stripe Mask
    {
      kind: 'violet',
      pts: [
        [-5.5, 0.04, -1.25],
        [-3.9, 0.04, -1.68],
        [-2.65, 0.048, -1.98],
        [-2.22, 0.115, -2.10],
        [-2.04, 0.125, -2.10],
      ],
    },
    // Film Grade bottom-most 4th port -> clean outward stub -> sweeping smoothly south-right around Normal Map
    {
      kind: 'violet',
      pts: [
        [-0.08, 0.125, 0.30],
        [-0.26, 0.105, 0.36],
        [0.18, 0.048, 0.82],
        [0.48, 0.042, 1.85],
        [0.08, 0.042, 3.05],
        [-1.28, 0.042, 4.45],
      ],
    },
  ]

  const cables: CableRecord[] = cableSpecs.map((spec) => ({
    mesh: engine.createMesh(createTube(spec.pts, 0.038, 16, 128, false)),
    sheathMesh: engine.createMesh(createTube(spec.pts, 0.052, 10, 64, false)),
    kind: spec.kind,
    length: polylineLength(spec.pts),
  }))

  // Shared tabletop root transform (0.43 rad diagonal studio rotation matching concept_03)
  const rootMat: Mat4 = mat4ComposeTRS([0, 0, 0], [0, 0.43, 0], [1, 1, 1])
  const rootNormMat = normalMatrix3(rootMat)
  const tmpLocal: Mat4 = new Float32Array(16)
  const tmpWorld: Mat4 = new Float32Array(16)
  const tmpNorm = new Float32Array(9)

  const worldTRS = (pos: Vec3, rot: Vec3 = [0, 0, 0], scale: Vec3 = [1, 1, 1]): Mat4 => {
    mat4ComposeTRS(pos, rot, scale, tmpLocal)
    return mat4Mul(rootMat, tmpLocal, tmpWorld)
  }

  let currentParams: ShaderParams = initialParams
  let rafId = 0
  let disposed = false
  let wasm3d: Vein3dWasm | null = null
  let wasmActive = false
  let lastNow = performance.now()
  const startTime = lastNow

  // Load pure-Blood `vein-3d.wasm` live & hot-swap beveled tiles, crystal spheres, brass ferrules, pins & braided cables
  void Vein3dWasm.fromUrl('./vein-3d.wasm')
    .then((instance) => {
      if (disposed) {
        instance.dispose()
        return
      }
      wasm3d = instance
      const wt0 = performance.now()

      const nextTileBody = engine.createMesh(instance.meshBeveledSlab(1.62, 0.252, 1.62, 0.052))
      const nextPin = engine.createMesh(instance.meshCylinder(0.036, 0.036, 0.02, 16, true))
      const nextFerrule = engine.createMesh(instance.meshCylinder(0.062, 0.068, 0.17, 18, true))
      const nextSphere = engine.createMesh(instance.meshSphere(1.0, 48, 64))
      const nextCables = cableSpecs.map((spec) => ({
        mesh: engine.createMesh(instance.meshTube(sampleCatmullRom(spec.pts, 128), 0.038, 16, false)),
        sheathMesh: engine.createMesh(instance.meshTube(sampleCatmullRom(spec.pts, 64), 0.052, 10, false)),
      }))

      // Atomically swap GPU mesh handles and release JS fallback buffers cleanly
      tileBodyMesh.dispose()
      tileBodyMesh = nextTileBody
      pinMesh.dispose()
      pinMesh = nextPin
      ferruleMesh.dispose()
      ferruleMesh = nextFerrule
      sphereMesh.dispose()
      sphereMesh = nextSphere
      for (let i = 0; i < cables.length; i += 1) {
        const cb = cables[i]!
        const nextCb = nextCables[i]!
        cb.mesh.dispose()
        cb.sheathMesh.dispose()
        cb.mesh = nextCb.mesh
        cb.sheathMesh = nextCb.sheathMesh
      }

      wasmActive = true
      onWasmReady?.(Math.max(0.01, performance.now() - wt0))
    })
    .catch(() => {
      // Keep seamless instant JS geometry fallback if WASM fetch fails offline
    })

  onReady?.(performance.now() - t0)

  const renderLoop = (now: number): void => {
    if (disposed) return
    const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) * 0.001))
    lastNow = now
    const elapsed = (now - startTime) * 0.001

    if (cinematic) {
      camera.targetYaw = baseYaw + Math.sin(elapsed * 0.18) * 0.035
      camera.targetPitch = basePitch + Math.sin(elapsed * 0.13) * 0.015
    }
    camera.update(dt)

    engine.beginFrame(camera)

    const aspect = engine.width / Math.max(1, engine.height)
    const vp = camera.viewProjMatrix(aspect)
    const eye = camera.eye()

    // 1. Neutral matte-satin charcoal obsidian precision micro-dot tabletop floor
    engine.drawMeshWithProgram(
      floorMesh,
      floorProg,
      { uViewProj: vp, uModel: rootMat, uEye: eye },
      { blend: 'opaque', depthTest: true, depthWrite: true },
    )

    // 2. Grounding contact shadows & colored caustic floor decals (depthWrite: false)
    for (const tc of tileConfigs) {
      const m = worldTRS([tc.x, 0.003, tc.z], [0, 0, 0], [2.35, 1, 2.35])
      engine.drawMeshWithProgram(
        unitDecalMesh,
        decalProg,
        { uViewProj: vp, uModel: m, uMap: tileShadowTex, uGain: 1.0, uLinearize: 0.0 },
        { blend: 'alpha', depthTest: true, depthWrite: false },
      )
    }

    for (let i = 0; i < SPHERE_SPECS.length; i += 1) {
      const sp = SPHERE_SPECS[i]!
      const shMat = worldTRS([sp.x + sp.r * 0.16, 0.004, sp.z + sp.r * 0.14], [0, 0, 0], [sp.r * 2.45, 1, sp.r * 2.45])
      engine.drawMeshWithProgram(
        unitDecalMesh,
        decalProg,
        { uViewProj: vp, uModel: shMat, uMap: sphereShadowTex, uGain: 1.0, uLinearize: 0.0 },
        { blend: 'alpha', depthTest: true, depthWrite: false },
      )
      const cTex = sphereCausticTextures[i]
      if (cTex) {
        const cMat = worldTRS([sp.x - sp.r * 0.06, 0.007, sp.z + sp.r * 0.22], [0, 0, 0], [sp.r * 1.88, 1, sp.r * 1.68])
        engine.drawMeshWithProgram(
          unitDecalMesh,
          decalProg,
          { uViewProj: vp, uModel: cMat, uMap: cTex, uGain: 0.92, uLinearize: 1.0 },
          { blend: 'additive', depthTest: true, depthWrite: false },
        )
      }
    }

    // 3. Subtle low-intensity cable bounce halo beneath/around tubes (never washes out the braided weave!)
    for (const cb of cables) {
      engine.drawMesh(cb.sheathMesh, rootMat, {
        color: [0, 0, 0],
        emissive: cb.kind === 'emerald' ? [0.02, 0.42, 0.18] : [0.28, 0.10, 0.72],
        emissiveIntensity: 0.16,
        opacity: 0.09,
        blend: 'additive',
        depthWrite: false,
      })
    }

    // 4. Opaque tile hardware (recessed screen wells, vivid procedural screens, chrome pins)
    for (let i = 0; i < tileConfigs.length; i += 1) {
      const tc = tileConfigs[i]!
      // Recessed dark bezel well
      engine.drawMesh(wellPlaneMesh, worldTRS([tc.x, 0.2535, tc.z + 0.14]), {
        color: [0.022, 0.024, 0.028],
        roughness: 0.45,
        metallic: 0.12,
      })

      // Live procedural screen with rounded bevel corners + optical glass sheen
      engine.drawMeshWithProgram(
        screenPlaneMesh,
        screenProg,
        {
          uViewProj: vp,
          uModel: worldTRS([tc.x, 0.257, tc.z + 0.14]),
          uMap: tc.screenTex,
          uGain: tc.screenGain,
        },
        { blend: 'alpha', depthTest: true, depthWrite: true },
      )

      // Brushed-chrome top corner socket pins
      engine.drawMesh(pinMesh, worldTRS([tc.x - 0.64, 0.256, tc.z - 0.56]), {
        color: [0.85, 0.87, 0.9],
        metallic: 0.94,
        roughness: 0.16,
      })
      engine.drawMesh(pinMesh, worldTRS([tc.x + 0.64, 0.256, tc.z - 0.56]), {
        color: [0.85, 0.87, 0.9],
        metallic: 0.94,
        roughness: 0.16,
      })
    }

    // 5. Tactile 3D braided emerald paracord & deep velvet plasma-violet cables
    for (const cb of cables) {
      engine.drawMeshWithProgram(
        cb.mesh,
        braidProg,
        {
          uViewProj: vp,
          uModel: rootMat,
          uNormalMat: rootNormMat,
          uEye: eye,
          uTime: elapsed,
          uBaseColor: cb.kind === 'emerald' ? [0.008, 0.28, 0.11] : [0.024, 0.006, 0.085],
          uHighlightColor: cb.kind === 'emerald' ? [0.045, 0.64, 0.28] : [0.92, 0.74, 1.38],
          uDashed: cb.kind === 'violet' ? 1.0 : 0.0,
          uLengthScale: cb.length,
          uSwapUv: wasmActive ? 1.0 : 0.0,
        },
        { blend: 'opaque', depthTest: true, depthWrite: true },
      )
    }

    // 6. Right-side glossy crystal jewel spheres & analytical B&W striped sphere
    for (const sp of SPHERE_SPECS) {
      if (sp.kind === 'smoked') continue
      const m = worldTRS([sp.x, sp.r, sp.z], [0, 0, 0], [sp.r, sp.r, sp.r])
      normalMatrix3(m, tmpNorm)
      if (sp.kind === 'jewel') {
        engine.drawMeshWithProgram(
          sphereMesh,
          jewelProg,
          {
            uViewProj: vp,
            uModel: m,
            uNormalMat: tmpNorm,
            uEye: eye,
            uDeepColor: sp.deepColor,
            uCausticColor: sp.causticColor,
            uNeighborTint: sp.neighborTint,
            uRoughness: currentParams.roughness,
            uClearcoat: currentParams.clearcoat,
            uIor: currentParams.ior,
            uTime: elapsed,
          },
          { blend: 'opaque', depthTest: true, depthWrite: true },
        )
      } else {
        engine.drawMeshWithProgram(
          sphereMesh,
          stripedProg,
          {
            uViewProj: vp,
            uModel: m,
            uNormalMat: tmpNorm,
            uEye: eye,
            uStripeFreq: 3.4 * currentParams.mapScale,
            uStripeDuty: 0.36 + currentParams.stripeWidth * 0.35,
            uRoughness: currentParams.roughness,
            uClearcoat: currentParams.clearcoat,
          },
          { blend: 'opaque', depthTest: true, depthWrite: true },
        )
      }
    }

    // 7. Soft frosted translucent smoked-acrylic beveled tile bodies + protruding machined-brass coaxial ferrules
    for (let i = 0; i < tileConfigs.length; i += 1) {
      const tc = tileConfigs[i]!
      engine.drawMesh(tileBodyMesh, worldTRS([tc.x, 0.126, tc.z]), {
        color: [0.115, 0.12, 0.132],
        roughness: 0.42,
        metallic: 0.02,
        clearcoat: 0.22,
        clearcoatRoughness: 0.28,
        opacity: 0.68,
        blend: 'alpha',
        depthWrite: false,
        fresnelColor: [0.78, 0.80, 0.84],
        fresnelPower: 3.8,
        fresnelIntensity: 0.22,
      })

      // Turned champagne-brass coaxial side ferrules protruding cleanly beyond the smoked-acrylic bevel walls
      for (const pz of tc.leftPorts) {
        engine.drawMesh(ferruleMesh, worldTRS([tc.x - 0.865, 0.125, tc.z + pz], [0, 0, Math.PI * 0.5]), {
          color: [0.86, 0.68, 0.36],
          metallic: 0.72,
          roughness: 0.26,
          clearcoat: 0.35,
          emissive: [0.12, 0.085, 0.032],
          emissiveIntensity: 0.48,
        })
      }
      for (const pz of tc.rightPorts) {
        engine.drawMesh(ferruleMesh, worldTRS([tc.x + 0.865, 0.125, tc.z + pz], [0, 0, Math.PI * 0.5]), {
          color: [0.86, 0.68, 0.36],
          metallic: 0.72,
          roughness: 0.26,
          clearcoat: 0.35,
          emissive: [0.12, 0.085, 0.032],
          emissiveIntensity: 0.48,
        })
      }

      // Soft frosted upper bevel rim catchlight
      engine.drawMesh(tileRimLinesMesh, worldTRS([tc.x, 0, tc.z]), {
        emissive: [0.82, 0.84, 0.88],
        emissiveIntensity: 0.55,
        opacity: 0.34,
        blend: 'alpha',
        depthWrite: false,
      })

      // Etched translucent white serif title on top bezel
      engine.drawMeshWithProgram(
        labelPlaneMesh,
        decalProg,
        {
          uViewProj: vp,
          uModel: worldTRS([tc.x - 0.04, 0.259, tc.z - 0.56]),
          uMap: labelTextures[i]!,
          uGain: 1.0,
          uLinearize: 1.0,
        },
        { blend: 'alpha', depthTest: true, depthWrite: false },
      )
    }

    // 8. Foreground dark smoked-glass sphere peeking subtly at bottom-center-right
    const smokedSpec = SPHERE_SPECS[SPHERE_SPECS.length - 1]!
    engine.drawMesh(
      sphereMesh,
      worldTRS([smokedSpec.x, smokedSpec.r, smokedSpec.z], [0, 0, 0], [smokedSpec.r, smokedSpec.r, smokedSpec.r]),
      {
        color: [0.06, 0.065, 0.075],
        roughness: 0.09,
        metallic: 0.05,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        opacity: 0.74,
        blend: 'alpha',
        depthWrite: false,
        fresnelColor: [0.75, 0.78, 0.82],
        fresnelPower: 3.4,
        fresnelIntensity: 0.35,
      },
    )

    engine.endFrame()
    rafId = requestAnimationFrame(renderLoop)
  }

  rafId = requestAnimationFrame(renderLoop)

  return {
    updateParams(params: ShaderParams) {
      currentParams = params
      tileBundle.update(params)
    },
    resetOrbit() {
      camera.targetYaw = baseYaw
      camera.targetPitch = basePitch
      camera.targetDist = baseDist
      camera.targetFocus = [baseTarget[0], baseTarget[1], baseTarget[2]]
    },
    dispose() {
      disposed = true
      cancelAnimationFrame(rafId)
      detachCamera()
      wasm3d?.dispose()
      wasm3d = null
      tileBundle.dispose()
      engine.disposeTexture(tileShadowTex)
      engine.disposeTexture(sphereShadowTex)
      for (const lt of labelTextures) engine.disposeTexture(lt)
      for (const ct of sphereCausticTextures) {
        if (ct) engine.disposeTexture(ct)
      }
      engine.dispose()
    },
  }
}
