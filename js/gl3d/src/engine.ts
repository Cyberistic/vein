import type { OrbitCamera } from './camera.ts'
import type { GeometryData } from './geometry.ts'
import { mat4Mul, normalMatrix3, v3Norm, type Mat4, type Vec3 } from './math.ts'

export type BlendMode = 'opaque' | 'alpha' | 'additive'

export interface PbrMaterial {
  readonly color?: Vec3
  readonly colorMap?: TextureHandle | null
  readonly metallic?: number
  readonly roughness?: number
  readonly clearcoat?: number
  readonly clearcoatRoughness?: number
  readonly emissive?: Vec3
  readonly emissiveIntensity?: number
  readonly emissiveMap?: TextureHandle | null
  readonly opacity?: number
  readonly blend?: BlendMode
  readonly fresnelColor?: Vec3
  readonly fresnelPower?: number
  readonly fresnelIntensity?: number
  readonly transmission?: number
  readonly absorption?: Vec3
  readonly doubleSided?: boolean
  readonly depthWrite?: boolean
}

export interface StudioLighting {
  readonly background?: Vec3
  readonly backgroundTop?: Vec3
  readonly exposure?: number
  readonly fogDensity?: number
  readonly fogColor?: Vec3
  readonly keyDir?: Vec3
  readonly keyColor?: Vec3
  readonly keyIntensity?: number
  readonly rimDir?: Vec3
  readonly rimColor?: Vec3
  readonly rimIntensity?: number
  readonly ambientSky?: Vec3
  readonly ambientGround?: Vec3
  readonly ambientIntensity?: number
  readonly softboxIntensity?: number
}

export interface BloomConfig {
  readonly enabled: boolean
  readonly threshold?: number
  readonly strength?: number
  readonly radius?: number
}

export interface Gl3dOptions {
  readonly antialias?: boolean
  readonly maxDpr?: number
  readonly bloom?: BloomConfig
  readonly lighting?: StudioLighting
  readonly onContextLost?: () => void
  readonly onContextRestored?: () => void
}

export interface DrawState {
  readonly blend?: BlendMode
  readonly depthTest?: boolean
  readonly depthWrite?: boolean
  readonly doubleSided?: boolean
}

export interface CameraFrame {
  readonly view: Mat4
  readonly proj: Mat4
  readonly eye: Vec3
}

export interface TextureHandle {
  readonly id: number
  readonly texture: WebGLTexture
  readonly width: number
  readonly height: number
}

export interface MeshHandle {
  readonly id: number
  readonly mode: 'triangles' | 'lines'
  readonly indexCount: number
  instanceCount: number
  setInstances(matrices: Float32Array, colors?: Float32Array, count?: number): void
  dispose(): void
}

export interface CustomProgramHandle {
  readonly program: WebGLProgram
  dispose(): void
}

export type UniformValue = number | readonly number[] | Float32Array | TextureHandle

const PBR_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNorm;
layout(location=2) in vec2 aUv;
layout(location=3) in vec4 aInst0;
layout(location=4) in vec4 aInst1;
layout(location=5) in vec4 aInst2;
layout(location=6) in vec4 aInst3;
layout(location=7) in vec4 aInstColor;

uniform mat4 uViewProj;
uniform mat4 uModel;
uniform mat3 uNormalMat;
uniform int uInstanced;

out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUv;
out vec4 vInstColor;

void main() {
  mat4 M = uInstanced == 1 ? mat4(aInst0, aInst1, aInst2, aInst3) : uModel;
  vec4 wp = M * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  if (uInstanced == 1) {
    mat3 iNormMat = mat3(
      cross(M[1].xyz, M[2].xyz),
      cross(M[2].xyz, M[0].xyz),
      cross(M[0].xyz, M[1].xyz)
    );
    vNormal = normalize(iNormMat * aNorm);
  } else {
    vNormal = normalize(uNormalMat * aNorm);
  }
  vUv = aUv;
  vInstColor = uInstanced == 1 ? aInstColor : vec4(1.0);
  gl_Position = uViewProj * wp;
}
`

const PBR_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vUv;
in vec4 vInstColor;

uniform vec3 uEye;
uniform vec3 uColor;
uniform int uHasColorMap;
uniform sampler2D uColorMap;
uniform float uMetallic;
uniform float uRoughness;
uniform float uClearcoat;
uniform float uClearcoatRough;
uniform vec3 uEmissive;
uniform float uEmissiveInt;
uniform int uHasEmissiveMap;
uniform sampler2D uEmissiveMap;
uniform float uOpacity;
uniform vec3 uFresnelCol;
uniform float uFresnelPow;
uniform float uFresnelInt;
uniform float uTransmission;
uniform vec3 uAbsorption;
uniform vec3 uKeyDir;
uniform vec3 uKeyCol;
uniform float uKeyInt;
uniform vec3 uRimDir;
uniform vec3 uRimCol;
uniform float uRimInt;
uniform vec3 uAmbSky;
uniform vec3 uAmbGround;
uniform float uAmbInt;
uniform float uSoftboxInt;
uniform float uFogDensity;
uniform vec3 uFogCol;
uniform float uExposure;
uniform int uApplyTonemap;

out vec4 fragColor;

const float PI = 3.14159265;
const vec3 COL_BONE = vec3(0.97, 0.951, 0.912);

float D_GGX(float ndh, float a) {
  float a2 = a * a;
  float d = ndh * ndh * (a2 - 1.0) + 1.0;
  return a2 / (PI * d * d + 1e-6);
}
float G_Smith(float ndv, float ndl, float r) {
  float k = (r + 1.0);
  k = (k * k) * 0.125;
  return (ndv / (ndv * (1.0 - k) + k)) * (ndl / (ndl * (1.0 - k) + k));
}
vec3 F_Schlick(float cosT, vec3 F0) {
  return F0 + (1.0 - F0) * pow(clamp(1.0 - cosT, 0.0, 1.0), 5.0);
}
vec3 evalLight(vec3 N, vec3 V, vec3 L, vec3 lCol, vec3 base, float met, float rough, vec3 F0) {
  vec3 H = normalize(V + L);
  float ndl = max(dot(N, L), 0.0);
  float ndv = max(dot(N, V), 0.001);
  float ndh = max(dot(N, H), 0.0);
  float vdh = max(dot(V, H), 0.0);
  float a = max(0.045, rough * rough);
  vec3 F = F_Schlick(vdh, F0);
  vec3 spec = (D_GGX(ndh, a) * G_Smith(ndv, ndl, rough) * F) / (4.0 * ndv * ndl + 1e-4);
  vec3 diff = (1.0 - F) * (1.0 - met) * base / PI;
  return (diff + spec) * lCol * ndl;
}
vec3 studioIBL(vec3 R, float rough) {
  float expPow = mix(96.0, 4.0, rough * rough);
  float sb1 = pow(max(dot(R, normalize(vec3(-0.45, 0.82, 0.36))), 0.0), expPow);
  float sb2 = pow(max(dot(R, normalize(vec3(0.68, 0.56, -0.42))), 0.0), expPow * 0.7);
  float sb3 = pow(max(dot(R, normalize(vec3(0.15, 0.94, -0.30))), 0.0), expPow * 0.45);
  float sb4 = pow(max(dot(R, normalize(vec3(-0.72, 0.28, -0.62))), 0.0), expPow * 0.6);
  vec3 hemi = mix(uAmbGround, uAmbSky, R.y * 0.5 + 0.5);
  return hemi * uAmbInt + (COL_BONE * (sb1 * 1.35 + sb3 * 0.65) + vec3(0.55, 0.78, 0.95) * sb2 * 0.85 + vec3(0.95, 0.62, 0.38) * sb4 * 0.45) * uSoftboxInt;
}
vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

void main() {
  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(uEye - vWorldPos);
  float ndv = max(dot(N, V), 0.001);

  vec4 texCol = uHasColorMap == 1 ? texture(uColorMap, vUv) : vec4(1.0);
  vec3 albedo = uColor * vInstColor.rgb * pow(texCol.rgb, vec3(2.2));
  float alpha = clamp(uOpacity * vInstColor.a * texCol.a, 0.0, 1.0);

  vec3 F0 = mix(vec3(0.04), albedo, uMetallic);
  vec3 col = evalLight(N, V, normalize(uKeyDir), uKeyCol * uKeyInt, albedo, uMetallic, uRoughness, F0);
  col += evalLight(N, V, normalize(uRimDir), uRimCol * uRimInt, albedo, uMetallic, uRoughness, F0);

  // Analytical Studio Softbox IBL
  vec3 R = reflect(-V, N);
  vec3 env = studioIBL(R, uRoughness);
  vec3 Fenv = F_Schlick(ndv, F0);
  vec3 diffEnv = mix(uAmbGround, uAmbSky, N.y * 0.5 + 0.5) * uAmbInt * (1.0 - uMetallic) * albedo;
  col += diffEnv + env * Fenv * mix(1.0, 0.45, uRoughness);

  // Clearcoat GGX studio lobe (lacquer, glass, wet blood sheen)
  if (uClearcoat > 0.001) {
    float ccF = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
    col += studioIBL(R, uClearcoatRough) * ccF * uClearcoat;
    vec3 H = normalize(V + normalize(uKeyDir));
    float ccD = D_GGX(max(dot(N, H), 0.0), max(0.03, uClearcoatRough * uClearcoatRough));
    col += COL_BONE * ccD * 0.18 * uClearcoat * max(dot(N, normalize(uKeyDir)), 0.0);
  }

  // Beer-Lambert transmission & jewel depth tinting
  if (uTransmission > 0.001) {
    float depth = mix(2.2, 0.45, ndv);
    vec3 trans = exp(-depth * uAbsorption);
    vec3 core = trans * albedo * (0.55 + studioIBL(R, 0.14) * 0.42);
    col = mix(col, core + env * Fenv * 0.85, uTransmission);
  }

  // Fresnel edge highlight
  if (uFresnelInt > 0.001) {
    col += uFresnelCol * pow(1.0 - ndv, uFresnelPow) * uFresnelInt;
  }

  // Emissive contribution (respects per-instance color tinting when instanced)
  vec3 emTex = uHasEmissiveMap == 1 ? pow(texture(uEmissiveMap, vUv).rgb, vec3(2.2)) : vec3(1.0);
  col += uEmissive * vInstColor.rgb * emTex * uEmissiveInt;

  // Exponential studio fog
  if (uFogDensity > 0.0) {
    float d = length(uEye - vWorldPos);
    float fog = 1.0 - exp(-d * d * uFogDensity * uFogDensity);
    col = mix(col, uFogCol, clamp(fog, 0.0, 0.92));
  }

  if (uApplyTonemap == 1) {
    col = pow(aces(col * uExposure), vec3(1.0 / 2.2));
  }
  fragColor = vec4(col, alpha);
}
`

const LINE_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
uniform mat4 uViewProj;
uniform mat4 uModel;
void main() { gl_Position = uViewProj * uModel * vec4(aPos, 1.0); }
`

const LINE_FS = `#version 300 es
precision highp float;
uniform vec3 uColor;
uniform float uIntensity;
uniform float uOpacity;
uniform float uExposure;
uniform int uApplyTonemap;
out vec4 fragColor;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main() {
  vec3 c = uColor * uIntensity;
  if (uApplyTonemap == 1) c = pow(aces(c * uExposure), vec3(1.0 / 2.2));
  fragColor = vec4(c, uOpacity);
}
`

const QUAD_VS = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID == 1) ? 3.0 : -1.0, (gl_VertexID == 2) ? 3.0 : -1.0);
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`

const BG_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform vec3 uBgBot;
uniform vec3 uBgTop;
out vec4 fragColor;
void main() {
  float t = smoothstep(0.0, 1.0, vUv.y);
  fragColor = vec4(mix(uBgBot, uBgTop, t), 1.0);
}
`

const BRIGHT_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uScene;
uniform float uThreshold;
out vec4 fragColor;
void main() {
  vec3 c = texture(uScene, vUv).rgb;
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float soft = smoothstep(uThreshold * 0.75, uThreshold * 1.35 + 0.001, lum);
  fragColor = vec4(c * soft, 1.0);
}
`

const BLUR_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uDir;
out vec4 fragColor;
void main() {
  const float w[5] = float[5](0.227027, 0.1945946, 0.1216216, 0.054054, 0.016216);
  vec3 acc = texture(uTex, vUv).rgb * w[0];
  for (int i = 1; i < 5; i++) {
    vec2 off = uDir * float(i);
    acc += (texture(uTex, vUv + off).rgb + texture(uTex, vUv - off).rgb) * w[i];
  }
  fragColor = vec4(acc, 1.0);
}
`

const COMP_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform float uStrength;
uniform float uExposure;
out vec4 fragColor;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main() {
  vec3 hdr = texture(uScene, vUv).rgb + texture(uBloom, vUv).rgb * uStrength;
  vec3 mapped = pow(aces(hdr * uExposure), vec3(1.0 / 2.2));
  fragColor = vec4(mapped, 1.0);
}
`

interface InternalMesh {
  readonly id: number
  readonly vao: WebGLVertexArrayObject
  readonly vbo: WebGLBuffer
  readonly ibo: WebGLBuffer
  instMatBuf: WebGLBuffer | null
  instColBuf: WebGLBuffer | null
  instMatCapBytes: number
  instColCapBytes: number
  readonly mode: 'triangles' | 'lines'
  readonly indexCount: number
  instanceCount: number
}

interface FboTarget {
  readonly fbo: WebGLFramebuffer
  readonly colorTex: WebGLTexture
  readonly depthRb: WebGLRenderbuffer | null
  readonly w: number
  readonly h: number
}

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const s = gl.createShader(type)
  if (!s) throw new Error('vein: failed to allocate WebGL shader')
  gl.shaderSource(s, src)
  gl.compileShader(s)
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s) ?? 'unknown shader error'
    gl.deleteShader(s)
    throw new Error(`vein: GLSL compile error: ${log}`)
  }
  return s
}

function linkProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc)
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc)
  const p = gl.createProgram()
  if (!p) {
    gl.deleteShader(vs); gl.deleteShader(fs)
    throw new Error('vein: failed to allocate WebGL program')
  }
  gl.attachShader(p, vs); gl.attachShader(p, fs)
  gl.linkProgram(p)
  gl.deleteShader(vs); gl.deleteShader(fs)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(p) ?? 'unknown link error'
    gl.deleteProgram(p)
    throw new Error(`vein: GLSL link error: ${log}`)
  }
  return p
}

export class Gl3dEngine {
  readonly canvas: HTMLCanvasElement
  readonly gl: WebGL2RenderingContext
  width = 1
  height = 1
  private readonly maxDpr: number
  private bloom: Required<BloomConfig>
  private lighting: Required<StudioLighting>

  private pbrProg: WebGLProgram
  private lineProg: WebGLProgram
  private bgProg: WebGLProgram
  private brightProg: WebGLProgram
  private blurProg: WebGLProgram
  private compProg: WebGLProgram
  private quadVao: WebGLVertexArrayObject
  private readonly hasFloatFbo: boolean
  private readonly onContextLostCb: (() => void) | undefined
  private readonly onContextRestoredCb: (() => void) | undefined
  private readonly handleContextLost: (e: Event) => void
  private readonly handleContextRestored: () => void
  private contextLost = false

  private sceneFbo: FboTarget | null = null
  private bloomA: FboTarget | null = null
  private bloomB: FboTarget | null = null
  private nextId = 1
  private readonly meshes = new Map<number, InternalMesh>()
  private readonly textures = new Map<number, WebGLTexture>()
  private readonly customPrograms = new Set<WebGLProgram>()
  private readonly uniformCache = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>()

  private readonly _vp: Mat4 = new Float32Array(16)
  private readonly _nMat = new Float32Array(9)
  private _eye: Vec3 = [0, 0, 10]
  private disposed = false

  get isContextLost(): boolean {
    return this.contextLost
  }

  constructor(canvas: HTMLCanvasElement, opts: Gl3dOptions = {}) {
    this.canvas = canvas
    const gl = canvas.getContext('webgl2', {
      antialias: opts.antialias ?? true,
      alpha: false,
      depth: true,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    })
    if (!gl) throw new Error('vein: WebGL2 context unavailable')
    this.gl = gl
    this.maxDpr = opts.maxDpr ?? 2
    this.hasFloatFbo = Boolean(gl.getExtension('EXT_color_buffer_float'))
    this.onContextLostCb = opts.onContextLost
    this.onContextRestoredCb = opts.onContextRestored

    this.bloom = {
      enabled: opts.bloom?.enabled ?? true,
      threshold: opts.bloom?.threshold ?? 0.92,
      strength: opts.bloom?.strength ?? 0.48,
      radius: opts.bloom?.radius ?? 1.25,
    }

    this.lighting = {
      background: opts.lighting?.background ?? [0.0032, 0.0038, 0.0058],
      backgroundTop: opts.lighting?.backgroundTop ?? [0.009, 0.011, 0.018],
      exposure: opts.lighting?.exposure ?? 1.05,
      fogDensity: opts.lighting?.fogDensity ?? 0,
      fogColor: opts.lighting?.fogColor ?? [0.0032, 0.0038, 0.0058],
      keyDir: v3Norm(opts.lighting?.keyDir ?? [-0.45, 0.82, 0.55]),
      keyColor: opts.lighting?.keyColor ?? [0.98, 0.96, 0.92],
      keyIntensity: opts.lighting?.keyIntensity ?? 2.35,
      rimDir: v3Norm(opts.lighting?.rimDir ?? [0.68, 0.42, -0.62]),
      rimColor: opts.lighting?.rimColor ?? [0.58, 0.82, 0.98],
      rimIntensity: opts.lighting?.rimIntensity ?? 1.15,
      ambientSky: opts.lighting?.ambientSky ?? [0.09, 0.12, 0.18],
      ambientGround: opts.lighting?.ambientGround ?? [0.022, 0.018, 0.024],
      ambientIntensity: opts.lighting?.ambientIntensity ?? 0.52,
      softboxIntensity: opts.lighting?.softboxIntensity ?? 1.1,
    }

    this.pbrProg = linkProgram(gl, PBR_VS, PBR_FS)
    this.lineProg = linkProgram(gl, LINE_VS, LINE_FS)
    this.bgProg = linkProgram(gl, QUAD_VS, BG_FS)
    this.brightProg = linkProgram(gl, QUAD_VS, BRIGHT_FS)
    this.blurProg = linkProgram(gl, QUAD_VS, BLUR_FS)
    this.compProg = linkProgram(gl, QUAD_VS, COMP_FS)

    const vao = gl.createVertexArray()
    if (!vao) throw new Error('vein: failed to allocate quad VAO')
    this.quadVao = vao

    this.handleContextLost = (e: Event): void => {
      e.preventDefault()
      this.contextLost = true
      this.onContextLostCb?.()
    }
    this.handleContextRestored = (): void => {
      if (this.disposed) return
      this.contextLost = false
      this.uniformCache.clear()
      this.sceneFbo = this.bloomA = this.bloomB = null
      this.pbrProg = linkProgram(gl, PBR_VS, PBR_FS)
      this.lineProg = linkProgram(gl, LINE_VS, LINE_FS)
      this.bgProg = linkProgram(gl, QUAD_VS, BG_FS)
      this.brightProg = linkProgram(gl, QUAD_VS, BRIGHT_FS)
      this.blurProg = linkProgram(gl, QUAD_VS, BLUR_FS)
      this.compProg = linkProgram(gl, QUAD_VS, COMP_FS)
      const nextVao = gl.createVertexArray()
      if (nextVao) this.quadVao = nextVao
      this.rebuildPostFbos()
      this.onContextRestoredCb?.()
    }
    canvas.addEventListener?.('webglcontextlost', this.handleContextLost)
    canvas.addEventListener?.('webglcontextrestored', this.handleContextRestored)

    this.resize()
  }

  private loc(prog: WebGLProgram, name: string): WebGLUniformLocation | null {
    let map = this.uniformCache.get(prog)
    if (!map) {
      map = new Map()
      this.uniformCache.set(prog, map)
    }
    let u = map.get(name)
    if (u === undefined) {
      u = this.gl.getUniformLocation(prog, name)
      map.set(name, u)
    }
    return u
  }

  private createFbo(w: number, h: number, withDepth: boolean): FboTarget {
    const gl = this.gl
    const fbo = gl.createFramebuffer()!
    const tex = gl.createTexture()!
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
    gl.bindTexture(gl.TEXTURE_2D, tex)
    const internal = this.hasFloatFbo ? gl.RGBA16F : gl.RGBA8
    const type = this.hasFloatFbo ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, gl.RGBA, type, null)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
    let depthRb: WebGLRenderbuffer | null = null
    if (withDepth) {
      depthRb = gl.createRenderbuffer()!
      gl.bindRenderbuffer(gl.RENDERBUFFER, depthRb)
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h)
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthRb)
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    return { fbo, colorTex: tex, depthRb, w, h }
  }

  private destroyFbo(t: FboTarget | null): void {
    if (!t) return
    this.gl.deleteFramebuffer(t.fbo)
    this.gl.deleteTexture(t.colorTex)
    if (t.depthRb) this.gl.deleteRenderbuffer(t.depthRb)
  }

  resize(): boolean {
    if (this.disposed || this.contextLost) return false
    const dpr = Math.min(typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1, this.maxDpr)
    const w = Math.max(1, Math.floor((this.canvas.clientWidth || this.canvas.width || 300) * dpr))
    const h = Math.max(1, Math.floor((this.canvas.clientHeight || this.canvas.height || 150) * dpr))
    const fboMatches = !this.bloom.enabled || (this.sceneFbo !== null && this.sceneFbo.w === w && this.sceneFbo.h === h)
    if (w === this.width && h === this.height && fboMatches) return false
    this.width = w
    this.height = h
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w
      this.canvas.height = h
    }
    this.rebuildPostFbos()
    return true
  }

  private rebuildPostFbos(): void {
    this.destroyFbo(this.sceneFbo)
    this.destroyFbo(this.bloomA)
    this.destroyFbo(this.bloomB)
    this.sceneFbo = this.bloomA = this.bloomB = null
    if (this.bloom.enabled && !this.contextLost && !this.disposed) {
      this.sceneFbo = this.createFbo(this.width, this.height, true)
      const bw = Math.max(2, this.width >> 1)
      const bh = Math.max(2, this.height >> 1)
      this.bloomA = this.createFbo(bw, bh, false)
      this.bloomB = this.createFbo(bw, bh, false)
    }
  }

  setLighting(partial: StudioLighting): void {
    this.lighting = {
      ...this.lighting,
      ...partial,
      keyDir: partial.keyDir ? v3Norm(partial.keyDir) : this.lighting.keyDir,
      rimDir: partial.rimDir ? v3Norm(partial.rimDir) : this.lighting.rimDir,
    }
  }

  setBloom(config: BloomConfig): void {
    const changed = config.enabled !== this.bloom.enabled
    this.bloom = {
      enabled: config.enabled,
      threshold: config.threshold ?? this.bloom.threshold,
      strength: config.strength ?? this.bloom.strength,
      radius: config.radius ?? this.bloom.radius,
    }
    if (changed) this.rebuildPostFbos()
  }

  createMesh(geo: GeometryData): MeshHandle {
    const gl = this.gl
    const vao = gl.createVertexArray()!
    const vbo = gl.createBuffer()!
    const ibo = gl.createBuffer()!
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo)
    gl.bufferData(gl.ARRAY_BUFFER, geo.vertices, gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0)
    gl.enableVertexAttribArray(1)
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 32, 12)
    gl.enableVertexAttribArray(2)
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 32, 24)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geo.indices, gl.STATIC_DRAW)
    gl.bindVertexArray(null)

    const id = this.nextId++
    const rec: InternalMesh = {
      id,
      vao,
      vbo,
      ibo,
      instMatBuf: null,
      instColBuf: null,
      instMatCapBytes: 0,
      instColCapBytes: 0,
      mode: geo.mode ?? 'triangles',
      indexCount: geo.indices.length,
      instanceCount: 0,
    }
    this.meshes.set(id, rec)

    const handle: MeshHandle = {
      id,
      mode: rec.mode,
      indexCount: rec.indexCount,
      get instanceCount() { return rec.instanceCount },
      set instanceCount(v: number) { rec.instanceCount = v },
      setInstances: (matrices: Float32Array, colors?: Float32Array, count?: number) => {
        const n = count ?? Math.floor(matrices.length / 16)
        rec.instanceCount = n
        gl.bindVertexArray(rec.vao)
        const needMatInit = rec.instMatBuf === null
        if (!rec.instMatBuf) rec.instMatBuf = gl.createBuffer()!
        gl.bindBuffer(gl.ARRAY_BUFFER, rec.instMatBuf)
        if (rec.instMatCapBytes > 0 && matrices.byteLength <= rec.instMatCapBytes) {
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, matrices)
        } else {
          gl.bufferData(gl.ARRAY_BUFFER, matrices, gl.DYNAMIC_DRAW)
          rec.instMatCapBytes = matrices.byteLength
        }
        if (needMatInit) {
          for (let col = 0; col < 4; col += 1) {
            const loc = 3 + col
            gl.enableVertexAttribArray(loc)
            gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 64, col * 16)
            gl.vertexAttribDivisor(loc, 1)
          }
        }
        if (colors) {
          const needColInit = rec.instColBuf === null
          if (!rec.instColBuf) rec.instColBuf = gl.createBuffer()!
          gl.bindBuffer(gl.ARRAY_BUFFER, rec.instColBuf)
          if (rec.instColCapBytes > 0 && colors.byteLength <= rec.instColCapBytes) {
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, colors)
          } else {
            gl.bufferData(gl.ARRAY_BUFFER, colors, gl.DYNAMIC_DRAW)
            rec.instColCapBytes = colors.byteLength
          }
          gl.enableVertexAttribArray(7)
          if (needColInit) {
            gl.vertexAttribPointer(7, 4, gl.FLOAT, false, 16, 0)
            gl.vertexAttribDivisor(7, 1)
          }
        } else {
          gl.disableVertexAttribArray(7)
          gl.vertexAttrib4f(7, 1, 1, 1, 1)
        }
        gl.bindVertexArray(null)
      },
      dispose: () => {
        if (!this.meshes.delete(id)) return
        gl.deleteVertexArray(rec.vao)
        gl.deleteBuffer(rec.vbo)
        gl.deleteBuffer(rec.ibo)
        if (rec.instMatBuf) gl.deleteBuffer(rec.instMatBuf)
        if (rec.instColBuf) gl.deleteBuffer(rec.instColBuf)
      },
    }
    return handle
  }

  createTextureFromCanvas(
    source: HTMLCanvasElement | OffscreenCanvas | ImageBitmap,
    opts: { readonly wrap?: 'clamp' | 'repeat'; readonly flipY?: boolean } = {},
  ): TextureHandle {
    const gl = this.gl
    const tex = gl.createTexture()!
    const id = this.nextId++
    this.textures.set(id, tex)
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, opts.flipY ?? true ? 1 : 0)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
    gl.generateMipmap(gl.TEXTURE_2D)
    const wrap = opts.wrap === 'repeat' ? gl.REPEAT : gl.CLAMP_TO_EDGE
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.bindTexture(gl.TEXTURE_2D, null)
    return { id, texture: tex, width: source.width, height: source.height }
  }

  updateTextureFromCanvas(
    handle: TextureHandle,
    source: HTMLCanvasElement | OffscreenCanvas | ImageBitmap,
    flipY = true,
  ): void {
    const gl = this.gl
    gl.bindTexture(gl.TEXTURE_2D, handle.texture)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flipY ? 1 : 0)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.bindTexture(gl.TEXTURE_2D, null)
  }

  disposeTexture(handle: TextureHandle): void {
    if (this.textures.delete(handle.id)) this.gl.deleteTexture(handle.texture)
  }

  createCustomProgram(vertSrc: string, fragSrc: string): CustomProgramHandle {
    const program = linkProgram(this.gl, vertSrc, fragSrc)
    this.customPrograms.add(program)
    return {
      program,
      dispose: () => {
        if (this.customPrograms.delete(program)) {
          this.uniformCache.delete(program)
          this.gl.deleteProgram(program)
        }
      },
    }
  }

  private applyState(st: DrawState): void {
    const gl = this.gl
    if (st.depthTest ?? true) gl.enable(gl.DEPTH_TEST)
    else gl.disable(gl.DEPTH_TEST)
    gl.depthMask(st.depthWrite ?? true)
    if (st.doubleSided) gl.disable(gl.CULL_FACE)
    else { gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK) }

    const blend = st.blend ?? 'opaque'
    if (blend === 'opaque') {
      gl.disable(gl.BLEND)
    } else if (blend === 'additive') {
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE)
    } else {
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
    }
  }

  private u3(prog: WebGLProgram, name: string, v: Vec3): void {
    this.gl.uniform3f(this.loc(prog, name), v[0], v[1], v[2])
  }

  beginFrame(camera: OrbitCamera | CameraFrame): void {
    if (this.disposed || this.contextLost) return
    this.resize()
    const gl = this.gl
    const aspect = this.width / Math.max(1, this.height)
    if ('viewProjMatrix' in camera) {
      this._vp.set(camera.viewProjMatrix(aspect))
      this._eye = camera.eye()
    } else {
      mat4Mul(camera.proj, camera.view, this._vp)
      this._eye = camera.eye
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloom.enabled && this.sceneFbo ? this.sceneFbo.fbo : null)
    gl.viewport(0, 0, this.width, this.height)
    gl.depthMask(true)
    const bg = this.lighting.background
    gl.clearColor(bg[0], bg[1], bg[2], 1)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)

    // Subtle studio gradient backdrop
    gl.disable(gl.DEPTH_TEST)
    gl.depthMask(false)
    gl.disable(gl.BLEND)
    gl.useProgram(this.bgProg)
    this.u3(this.bgProg, 'uBgBot', this.lighting.background)
    this.u3(this.bgProg, 'uBgTop', this.lighting.backgroundTop)
    gl.bindVertexArray(this.quadVao)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.depthMask(true)
    gl.enable(gl.DEPTH_TEST)
  }

  drawMesh(mesh: MeshHandle, modelMatrix: Mat4, mat: PbrMaterial): void {
    if (this.disposed || this.contextLost) return
    const rec = this.meshes.get(mesh.id)
    if (!rec) return
    const gl = this.gl
    const blend = mat.blend ?? ((mat.opacity ?? 1) < 0.999 ? 'alpha' : 'opaque')
    this.applyState({
      blend,
      depthTest: true,
      depthWrite: mat.depthWrite ?? blend === 'opaque',
      doubleSided: mat.doubleSided ?? false,
    })

    if (rec.mode === 'lines') {
      const p = this.lineProg
      gl.useProgram(p)
      gl.uniformMatrix4fv(this.loc(p, 'uViewProj'), false, this._vp)
      gl.uniformMatrix4fv(this.loc(p, 'uModel'), false, modelMatrix)
      this.u3(p, 'uColor', mat.emissive ?? mat.color ?? [1, 1, 1])
      gl.uniform1f(this.loc(p, 'uIntensity'), mat.emissiveIntensity ?? 1.2)
      gl.uniform1f(this.loc(p, 'uOpacity'), mat.opacity ?? 1)
      gl.uniform1f(this.loc(p, 'uExposure'), this.lighting.exposure)
      gl.uniform1i(this.loc(p, 'uApplyTonemap'), this.bloom.enabled ? 0 : 1)
      gl.bindVertexArray(rec.vao)
      gl.drawElements(gl.LINES, rec.indexCount, gl.UNSIGNED_INT, 0)
      return
    }

    const p = this.pbrProg
    const L = this.lighting
    gl.useProgram(p)
    gl.uniformMatrix4fv(this.loc(p, 'uViewProj'), false, this._vp)
    gl.uniformMatrix4fv(this.loc(p, 'uModel'), false, modelMatrix)
    gl.uniformMatrix3fv(this.loc(p, 'uNormalMat'), false, normalMatrix3(modelMatrix, this._nMat))
    gl.uniform1i(this.loc(p, 'uInstanced'), rec.instanceCount > 0 ? 1 : 0)
    this.u3(p, 'uEye', this._eye)
    this.u3(p, 'uColor', mat.color ?? [0.8, 0.8, 0.82])
    gl.uniform1f(this.loc(p, 'uMetallic'), mat.metallic ?? 0.05)
    gl.uniform1f(this.loc(p, 'uRoughness'), Math.max(0.04, mat.roughness ?? 0.45))
    gl.uniform1f(this.loc(p, 'uClearcoat'), mat.clearcoat ?? 0)
    gl.uniform1f(this.loc(p, 'uClearcoatRough'), Math.max(0.03, mat.clearcoatRoughness ?? 0.08))
    this.u3(p, 'uEmissive', mat.emissive ?? [0, 0, 0])
    gl.uniform1f(this.loc(p, 'uEmissiveInt'), mat.emissiveIntensity ?? 0)
    gl.uniform1f(this.loc(p, 'uOpacity'), mat.opacity ?? 1)
    this.u3(p, 'uFresnelCol', mat.fresnelColor ?? [0.85, 0.92, 1])
    gl.uniform1f(this.loc(p, 'uFresnelPow'), mat.fresnelPower ?? 3.5)
    gl.uniform1f(this.loc(p, 'uFresnelInt'), mat.fresnelIntensity ?? 0)
    gl.uniform1f(this.loc(p, 'uTransmission'), mat.transmission ?? 0)
    this.u3(p, 'uAbsorption', mat.absorption ?? [0.5, 1.5, 2.0])

    this.u3(p, 'uKeyDir', L.keyDir)
    this.u3(p, 'uKeyCol', L.keyColor)
    gl.uniform1f(this.loc(p, 'uKeyInt'), L.keyIntensity)
    this.u3(p, 'uRimDir', L.rimDir)
    this.u3(p, 'uRimCol', L.rimColor)
    gl.uniform1f(this.loc(p, 'uRimInt'), L.rimIntensity)
    this.u3(p, 'uAmbSky', L.ambientSky)
    this.u3(p, 'uAmbGround', L.ambientGround)
    gl.uniform1f(this.loc(p, 'uAmbInt'), L.ambientIntensity)
    gl.uniform1f(this.loc(p, 'uSoftboxInt'), L.softboxIntensity)
    gl.uniform1f(this.loc(p, 'uFogDensity'), L.fogDensity)
    this.u3(p, 'uFogCol', L.fogColor)
    gl.uniform1f(this.loc(p, 'uExposure'), L.exposure)
    gl.uniform1i(this.loc(p, 'uApplyTonemap'), this.bloom.enabled ? 0 : 1)

    if (mat.colorMap) {
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, mat.colorMap.texture)
      gl.uniform1i(this.loc(p, 'uColorMap'), 0)
      gl.uniform1i(this.loc(p, 'uHasColorMap'), 1)
    } else {
      gl.uniform1i(this.loc(p, 'uHasColorMap'), 0)
    }
    if (mat.emissiveMap) {
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, mat.emissiveMap.texture)
      gl.uniform1i(this.loc(p, 'uEmissiveMap'), 1)
      gl.uniform1i(this.loc(p, 'uHasEmissiveMap'), 1)
    } else {
      gl.uniform1i(this.loc(p, 'uHasEmissiveMap'), 0)
    }

    gl.bindVertexArray(rec.vao)
    if (rec.instanceCount > 0) {
      gl.drawElementsInstanced(gl.TRIANGLES, rec.indexCount, gl.UNSIGNED_INT, 0, rec.instanceCount)
    } else {
      gl.drawElements(gl.TRIANGLES, rec.indexCount, gl.UNSIGNED_INT, 0)
    }
  }

  private bindUniforms(program: WebGLProgram, uniforms: Record<string, UniformValue>): void {
    const gl = this.gl
    let texUnit = 0
    for (const [name, val] of Object.entries(uniforms)) {
      const u = this.loc(program, name)
      if (!u) continue
      if (typeof val === 'number') {
        gl.uniform1f(u, val)
      } else if ('texture' in val) {
        gl.activeTexture(gl.TEXTURE0 + texUnit)
        gl.bindTexture(gl.TEXTURE_2D, val.texture)
        gl.uniform1i(u, texUnit)
        texUnit += 1
      } else {
        const len = val.length
        if (len === 2) gl.uniform2f(u, val[0]!, val[1]!)
        else if (len === 3) gl.uniform3f(u, val[0]!, val[1]!, val[2]!)
        else if (len === 4) gl.uniform4f(u, val[0]!, val[1]!, val[2]!, val[3]!)
        else if (len === 9) gl.uniformMatrix3fv(u, false, val instanceof Float32Array ? val : new Float32Array(val))
        else if (len === 16) gl.uniformMatrix4fv(u, false, val instanceof Float32Array ? val : new Float32Array(val))
      }
    }
  }

  drawMeshWithProgram(
    mesh: MeshHandle,
    custom: CustomProgramHandle,
    uniforms: Record<string, UniformValue>,
    state: DrawState = {},
  ): void {
    if (this.disposed || this.contextLost) return
    const rec = this.meshes.get(mesh.id)
    if (!rec) return
    const gl = this.gl
    this.applyState(state)
    gl.useProgram(custom.program)
    this.bindUniforms(custom.program, uniforms)
    gl.bindVertexArray(rec.vao)
    const prim = rec.mode === 'lines' ? gl.LINES : gl.TRIANGLES
    if (rec.instanceCount > 0) {
      gl.drawElementsInstanced(prim, rec.indexCount, gl.UNSIGNED_INT, 0, rec.instanceCount)
    } else {
      gl.drawElements(prim, rec.indexCount, gl.UNSIGNED_INT, 0)
    }
  }

  drawFullscreenQuad(
    custom: CustomProgramHandle,
    uniforms: Record<string, UniformValue>,
    state: DrawState = { depthTest: false, depthWrite: false },
  ): void {
    if (this.disposed || this.contextLost) return
    const gl = this.gl
    this.applyState({ depthTest: false, depthWrite: false, doubleSided: true, ...state })
    gl.useProgram(custom.program)
    this.bindUniforms(custom.program, uniforms)
    gl.bindVertexArray(this.quadVao)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  endFrame(): void {
    if (this.disposed || this.contextLost || !this.bloom.enabled || !this.sceneFbo || !this.bloomA || !this.bloomB) return
    const gl = this.gl
    gl.disable(gl.DEPTH_TEST)
    gl.depthMask(false)
    gl.disable(gl.BLEND)
    gl.bindVertexArray(this.quadVao)

    // 1. Bright-pass extraction to half-res bloomA
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomA.fbo)
    gl.viewport(0, 0, this.bloomA.w, this.bloomA.h)
    gl.useProgram(this.brightProg)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.sceneFbo.colorTex)
    gl.uniform1i(this.loc(this.brightProg, 'uScene'), 0)
    gl.uniform1f(this.loc(this.brightProg, 'uThreshold'), this.bloom.threshold)
    gl.drawArrays(gl.TRIANGLES, 0, 3)

    // 2. Separable 9-tap Gaussian blur (H -> bloomB, V -> bloomA)
    const rx = this.bloom.radius / this.bloomA.w
    const ry = this.bloom.radius / this.bloomA.h
    gl.useProgram(this.blurProg)
    gl.uniform1i(this.loc(this.blurProg, 'uTex'), 0)

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomB.fbo)
    gl.bindTexture(gl.TEXTURE_2D, this.bloomA.colorTex)
    gl.uniform2f(this.loc(this.blurProg, 'uDir'), rx, 0)
    gl.drawArrays(gl.TRIANGLES, 0, 3)

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomA.fbo)
    gl.bindTexture(gl.TEXTURE_2D, this.bloomB.colorTex)
    gl.uniform2f(this.loc(this.blurProg, 'uDir'), 0, ry)
    gl.drawArrays(gl.TRIANGLES, 0, 3)

    // 3. ACES filmic tonemap + selective bloom composite to screen
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, this.width, this.height)
    gl.useProgram(this.compProg)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.sceneFbo.colorTex)
    gl.uniform1i(this.loc(this.compProg, 'uScene'), 0)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, this.bloomA.colorTex)
    gl.uniform1i(this.loc(this.compProg, 'uBloom'), 1)
    gl.uniform1f(this.loc(this.compProg, 'uStrength'), this.bloom.strength)
    gl.uniform1f(this.loc(this.compProg, 'uExposure'), this.lighting.exposure)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.canvas.removeEventListener?.('webglcontextlost', this.handleContextLost)
    this.canvas.removeEventListener?.('webglcontextrestored', this.handleContextRestored)
    const gl = this.gl
    for (const rec of this.meshes.values()) {
      gl.deleteVertexArray(rec.vao)
      gl.deleteBuffer(rec.vbo)
      gl.deleteBuffer(rec.ibo)
      if (rec.instMatBuf) gl.deleteBuffer(rec.instMatBuf)
      if (rec.instColBuf) gl.deleteBuffer(rec.instColBuf)
    }
    this.meshes.clear()
    for (const t of this.textures.values()) gl.deleteTexture(t)
    this.textures.clear()
    for (const p of this.customPrograms) gl.deleteProgram(p)
    this.customPrograms.clear()
    this.destroyFbo(this.sceneFbo)
    this.destroyFbo(this.bloomA)
    this.destroyFbo(this.bloomB)
    this.sceneFbo = this.bloomA = this.bloomB = null
    gl.deleteVertexArray(this.quadVao)
    gl.deleteProgram(this.pbrProg)
    gl.deleteProgram(this.lineProg)
    gl.deleteProgram(this.bgProg)
    gl.deleteProgram(this.brightProg)
    gl.deleteProgram(this.blurProg)
    gl.deleteProgram(this.compProg)
    this.uniformCache.clear()
  }
}
