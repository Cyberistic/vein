// GLSL ES 3.00 shaders for Vein Blood 3D Studio:
// 1. Ping-pong 256x256 Viscous Shallow-Water Blood Heightfield (9-point Mehrstellen + dipole wakes)
// 2. Fullscreen Beer-Lambert Blood Surface (4-lobe warm-bone specular, Fresnel, meniscus, SSS)
// 3. Instanced 3D Beveled Node Slabs with GPU 4-corner vertex buoyancy heave/pitch/roll
// 4. Instanced Cubic Bezier Arterial Signal Wires with traveling ember/bone pulses
// 5. Velocity-stretched crimson ink grains & 2,000-cursor GPU instanced pass

export const FULLSCREEN_VS = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 pos = vec2((gl_VertexID == 1) ? 3.0 : -1.0, (gl_VertexID == 2) ? 3.0 : -1.0);
  vUv = pos * 0.5 + 0.5;
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

export const FLUID_STEP_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outState;

uniform sampler2D uPrev;
uniform vec2 uTexel;
uniform float uDt;
uniform float uViscosity;
uniform float uRippleScale;
uniform float uTime;
uniform vec4 uGridBounds; // xy = min world (camera-local), zw = size
uniform int uImpulseCount;
uniform vec4 uImpPosRad[16]; // xy = local world pos, z = radius, w = strength
uniform vec2 uImpVel[16];    // xy = velocity for bow/stern dipole wake
uniform int uObsCount;
uniform vec4 uObsRects[24];  // xy = min local, zw = max local

void main() {
  vec4 c = texture(uPrev, vUv);
  float h = c.r;
  float v = c.g;
  float ag = c.a;

  // 9-point isotropic Mehrstellen Laplacian
  float hL = texture(uPrev, vUv + vec2(-uTexel.x, 0.0)).r;
  float hR = texture(uPrev, vUv + vec2( uTexel.x, 0.0)).r;
  float hD = texture(uPrev, vUv + vec2(0.0, -uTexel.y)).r;
  float hU = texture(uPrev, vUv + vec2(0.0,  uTexel.y)).r;
  float hDL = texture(uPrev, vUv + vec2(-uTexel.x, -uTexel.y)).r;
  float hDR = texture(uPrev, vUv + vec2( uTexel.x, -uTexel.y)).r;
  float hUL = texture(uPrev, vUv + vec2(-uTexel.x,  uTexel.y)).r;
  float hUR = texture(uPrev, vUv + vec2( uTexel.x,  uTexel.y)).r;

  float lap = (4.0 * (hL + hR + hD + hU) + (hDL + hDR + hUL + hUR) - 20.0 * h) / 6.0;

  float vAvg = 0.25 * (
    texture(uPrev, vUv + vec2(-uTexel.x, 0.0)).g +
    texture(uPrev, vUv + vec2( uTexel.x, 0.0)).g +
    texture(uPrev, vUv + vec2(0.0, -uTexel.y)).g +
    texture(uPrev, vUv + vec2(0.0,  uTexel.y)).g
  );

  // Non-Newtonian shear-thinning blood viscosity
  float shear = abs(v - vAvg);
  float visc = mix(11.0 * uViscosity, 2.8 * uViscosity, smoothstep(0.02, 0.55, shear));

  float dt = min(uDt, 0.016);
  float accel = 42.0 * lap - 0.35 * h;
  float vNext = v + accel * dt;
  vNext = mix(vNext, vAvg, clamp(visc * dt, 0.0, 0.42));

  // Absorbing sponge near grid perimeter
  vec2 edgeDist = min(vUv, 1.0 - vUv);
  float edge = min(edgeDist.x, edgeDist.y);
  float sponge = (1.0 - smoothstep(0.0, 0.08, edge)) * 10.0;
  float damp = exp(-(0.85 * uViscosity + sponge) * dt);
  vNext *= damp;
  float hNext = clamp((h + vNext * dt) * exp(-sponge * 0.5 * dt), -5.0, 5.0);

  // World position of this fluid texel (camera-local)
  vec2 worldPos = uGridBounds.xy + vUv * uGridBounds.zw;

  // Inject interactive click splashes, wire pulses, and bow/stern drag wakes
  for (int i = 0; i < 16; i++) {
    if (i >= uImpulseCount) break;
    vec4 imp = uImpPosRad[i];
    vec2 diff = worldPos - imp.xy;
    float r = max(imp.z, 6.0);
    float d2 = dot(diff, diff) / (r * r);
    if (d2 < 6.0) {
      float env = exp(-d2 * 1.45);
      float str = imp.w * uRippleScale;
      vec2 vel = uImpVel[i];
      float speed = length(vel);
      if (speed > 4.0) {
        vec2 dir = vel / speed;
        float dipole = dot(diff / r, dir);
        vNext += dipole * env * str * 18.0;
      } else {
        // Radial splash crown
        vNext += (1.0 - d2 * 0.75) * env * str * 14.0;
      }
      ag = min(1.0, ag + env * abs(str) * 0.45);
    }
  }

  // Compute node obstacle proximity (b channel) for wet capillary meniscus
  float minD = 999.0;
  for (int i = 0; i < 24; i++) {
    if (i >= uObsCount) break;
    vec4 rect = uObsRects[i];
    vec2 center = 0.5 * (rect.xy + rect.zw);
    vec2 halfExt = 0.5 * (rect.zw - rect.xy);
    vec2 q = abs(worldPos - center) - halfExt;
    float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
    minD = min(minD, sd);
  }
  float meniscus = exp(-max(minD, 0.0) / 14.0) * smoothstep(-8.0, 1.0, minD);
  float obsMask = 1.0 - smoothstep(-2.0, 2.0, minD);
  hNext *= (1.0 - obsMask * 0.45);

  float agNext = clamp(ag * exp(-1.3 * dt) + abs(vNext) * 0.06 + max(0.0, -lap) * 0.08, 0.0, 1.0);
  outState = vec4(hNext, vNext, meniscus, agNext);
}
`;

export const DEFAULT_SURFACE_GLSL_SNIPPET = `vec3 veinCustomSurface(
  vec3 body, vec3 envRefl, vec2 wp, vec3 N, vec3 V,
  float h, float meniscus, float ag, float fresnel, float uTime
) {
  return mix(body, envRefl, clamp(fresnel * 1.15, 0.0, 0.86));
}`;

export function buildBloodSurfaceFs(customSnippet: string = DEFAULT_SURFACE_GLSL_SNIPPET): string {
  return `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uFluid;
uniform mat4 uInvViewProj;
uniform vec3 uEyeLocal;
uniform vec4 uGridBounds; // xy = min local, zw = size
uniform vec2 uCamMod;     // exact f64 (camCenter mod gridScale) for zero-wobble 10^12x grid
uniform float uGridScale;
uniform float uTime;
uniform float uAbsorption;
uniform float uSpecularBone;
uniform float uRippleScale;
uniform float uBloodBlend;

const vec3 COL_OBS    = vec3(0.0392, 0.0392, 0.0392); // #0a0a0a
const vec3 COL_WINE_D = vec3(0.1176, 0.0118, 0.0314); // #1e0308
const vec3 COL_WINE   = vec3(0.2392, 0.0235, 0.0627); // #3d0610
const vec3 COL_ART    = vec3(0.8627, 0.1216, 0.2275); // #dc1f3a
const vec3 COL_RUBY   = vec3(0.9700, 0.0370, 0.1140); // #f7091d
const vec3 COL_EMBER  = vec3(0.9700, 0.3600, 0.2500); // #f75c40
const vec3 COL_BONE   = vec3(0.9700, 0.9510, 0.9120); // #f7f2e8

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm2(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * vnoise(p);
    p = p * 2.04 + vec2(7.3, 11.7);
    a *= 0.5;
  }
  return s;
}

float envLobe(vec3 r, vec3 center, vec3 spread) {
  vec3 d = (r - center) / spread;
  return exp(-dot(d, d));
}

// --- Live Compiled Vein Shader Node Expression ---
${customSnippet}

void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  vec4 pNear = uInvViewProj * vec4(ndc, -1.0, 1.0);
  vec4 pFar  = uInvViewProj * vec4(ndc,  1.0, 1.0);
  vec3 ro = pNear.xyz / pNear.w;
  vec3 rd = normalize(pFar.xyz / pFar.w - ro);

  if (rd.z >= -0.002) {
    fragColor = vec4(COL_OBS, 1.0);
    return;
  }

  float t = -ro.z / rd.z;
  vec3 hit = ro + rd * t;
  float gs = max(uGridScale, 1e-9);
  vec2 wpMod = hit.xy + uCamMod;

  // Clean 2D Normal engineering canvas: crisp matte obsidian + scale-invariant dot/hairline grid
  vec3 cleanBg = vec3(0.051, 0.055, 0.067);
  vec2 gCoord = wpMod / gs;
  vec2 gDeriv = max(fwidth(gCoord), vec2(0.002));
  vec2 gLine = abs(fract(gCoord - 0.5) - 0.5) / gDeriv;
  float minorGrid = 1.0 - min(min(gLine.x, gLine.y), 1.0);
  vec2 dCoord = fract(gCoord + 0.5) - 0.5;
  float dotDist = length(dCoord) / max(length(gDeriv), 0.004);
  float dotMask = 1.0 - smoothstep(1.2, 2.4, dotDist);
  vec3 cleanCol = cleanBg + vec3(0.032, 0.036, 0.046) * minorGrid + vec3(0.11, 0.12, 0.145) * dotMask;

  if (uBloodBlend < 0.01) {
    fragColor = vec4(cleanCol, 1.0);
    return;
  }

  vec2 fUv = (hit.xy - uGridBounds.xy) / uGridBounds.zw;
  vec2 clampedUv = clamp(fUv, 0.005, 0.995);
  float inGrid = step(0.0, fUv.x) * step(fUv.x, 1.0) * step(0.0, fUv.y) * step(fUv.y, 1.0);

  vec4 fl = texture(uFluid, clampedUv) * inGrid;
  float h = fl.r;
  float meniscus = fl.b;
  float ag = fl.a;

  // Scale-safe parallax height refinement (never exceeds camera distance at 10^12x!)
  float hWorldScale = min(2.4, uGridBounds.z * 0.0025);
  hit = ro + rd * ((h * hWorldScale - ro.z) / rd.z);
  fUv = (hit.xy - uGridBounds.xy) / uGridBounds.zw;
  clampedUv = clamp(fUv, 0.005, 0.995);

  vec2 eps = vec2(1.0 / 256.0, 0.0);
  float hL = texture(uFluid, clamp(clampedUv - eps.xy, 0.005, 0.995)).r;
  float hR = texture(uFluid, clamp(clampedUv + eps.xy, 0.005, 0.995)).r;
  float hD = texture(uFluid, clamp(clampedUv - eps.yx, 0.005, 0.995)).r;
  float hU = texture(uFluid, clamp(clampedUv + eps.yx, 0.005, 0.995)).r;
  float mL = texture(uFluid, clamp(clampedUv - eps.xy, 0.005, 0.995)).b;
  float mR = texture(uFluid, clamp(clampedUv + eps.xy, 0.005, 0.995)).b;
  float mD = texture(uFluid, clamp(clampedUv - eps.yx, 0.005, 0.995)).b;
  float mU = texture(uFluid, clamp(clampedUv + eps.yx, 0.005, 0.995)).b;

  // Scale-normalized organic swell (silky at both 1M overview and 10^12x atomic deep dive!)
  vec2 normXY = hit.xy / max(uGridBounds.z * 0.08, 1e-9);
  float swell1 = vnoise(normXY * 0.65 + vec2(uTime * 0.12, -uTime * 0.09));
  float swell2 = vnoise(normXY * 1.45 - vec2(uTime * 0.08, uTime * 0.14));
  float nX = (vnoise(normXY * 1.5 + vec2(0.08, 0.0) + uTime * 0.11) - swell2) * 0.35;
  float nY = (vnoise(normXY * 1.5 + vec2(0.0, 0.08) + uTime * 0.11) - swell2) * 0.35;

  vec2 gradSwe = vec2(hR - hL, hU - hD) * (1.85 * uRippleScale * inGrid);
  vec2 gradMen = vec2(mR - mL, mU - mD) * (2.6 * inGrid);
  vec3 N = normalize(vec3(-(gradSwe.x + gradMen.x + nX), -(gradSwe.y + gradMen.y + nY), 1.0));
  vec3 V = normalize(uEyeLocal - hit);
  float ndv = max(dot(N, V), 0.02);

  // Subtle submerged dark architectural grid (scale-invariant across 10^12x!)
  float bloodGridStep = gs * 2.0;
  vec2 refrWp = (hit.xy + uCamMod) + N.xy * (bloodGridStep * 0.15);
  vec2 gCell = abs(fract(refrWp / bloodGridStep - 0.5) - 0.5) / max(fwidth(refrWp / bloodGridStep), vec2(0.002));
  float gridLine = 1.0 - min(min(gCell.x, gCell.y), 1.0);
  vec3 floorCol = mix(COL_OBS, vec3(0.28, 0.03, 0.07), gridLine * 0.28);

  float colDepth = max(0.18, 3.6 - h * 0.9 - meniscus * 2.7 - swell1 * 0.7);
  float optDepth = colDepth / max(ndv, 0.28);

  vec3 sigmaA = vec3(0.38, 4.80, 5.90) * uAbsorption;
  vec3 T = exp(-optDepth * sigmaA);
  vec3 deepScatter = mix(COL_RUBY * 0.42, COL_WINE_D, smoothstep(0.3, 5.2, optDepth));
  vec3 body = floorCol * T + deepScatter * (1.0 - T.r);

  vec3 L = normalize(vec3(-0.48, -0.68, 0.55));
  float sssWrap = pow(clamp(dot(N, -L) * 0.5 + 0.5, 0.0, 1.0), 2.2);
  float crest = (ag * 0.75 + meniscus * 0.85 + max(0.0, h) * 0.28) * (0.35 + 0.65 * sssWrap);
  body += mix(COL_ART, COL_EMBER, meniscus * 0.5) * crest * 0.55;

  float F0 = 0.0266;
  float fresnel = F0 + (1.0 - F0) * pow(1.0 - ndv, 5.0);
  vec3 R = reflect(-V, N);
  float specLobe =
      1.15 * envLobe(R, vec3(-0.42, -0.78, 0.48), vec3(0.22, 0.075, 0.36)) +
      0.34 * envLobe(R, vec3(-0.46, -0.76, 0.54), vec3(0.36, 0.16, 0.46)) +
      0.78 * envLobe(R, vec3(-0.84, -0.22, 0.28), vec3(0.075, 0.20, 0.42)) +
      0.48 * envLobe(R, vec3( 0.62,  0.63, 0.34), vec3(0.20, 0.085, 0.40));
  float menGlint = meniscus * smoothstep(0.20, 0.85, specLobe + 0.38) * 0.78;
  vec3 envRefl = mix(COL_WINE_D, COL_BONE, smoothstep(0.38, 1.18, (specLobe + menGlint) * uSpecularBone));

  vec3 color = veinCustomSurface(body, envRefl, normXY, N, V, h, meniscus, ag, fresnel + specLobe * 0.16 * uSpecularBone, uTime);

  float distFade = smoothstep(uGridBounds.z * 0.45, uGridBounds.z * 1.25, length(hit.xy));
  color = mix(color, COL_OBS, distFade * 0.82);

  fragColor = vec4(mix(cleanCol, color, uBloodBlend), 1.0);
}
`;
}

export const BLOOD_SURFACE_FS = buildBloodSurfaceFs(DEFAULT_SURFACE_GLSL_SNIPPET);

export const NODE_VS = `#version 300 es
precision highp float;

// Unit 3D slab mesh attributes: pos in [-0.5..0.5, -0.5..0.5, 0..1], analytic normal
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNorm;

// Per-instance attributes from zero-copy DrawList NodeInstance (lossless uvec3 prevents denormal FTZ!)
layout(location = 2) in vec4 iRect;    // x, y, w, h (world)
layout(location = 3) in vec4 iPose;    // z_elev, tilt_x, tilt_y, corner_radius
layout(location = 4) in uvec3 iStyleU; // fill_rgba, border_rgba, flags (integer attribute!)
layout(location = 5) in float iAlpha;  // lod_alpha

uniform mat4 uViewProj;
uniform vec2 uCamCenter;
uniform vec4 uGridBounds;
uniform sampler2D uFluid;
uniform float uBuoyancyGain;
uniform float uBloodBlend;

out vec3 vNormal;
out vec3 vLocalPos;
out vec2 vTopUv;
out vec2 vSize;
out vec4 vFill;
out vec4 vBorder;
flat out uint vFlags;
out float vAlpha;
out float vWetness;

vec4 unpackRgbaU(uint u) {
  return vec4(
    float((u >> 24u) & 255u),
    float((u >> 16u) & 255u),
    float((u >>  8u) & 255u),
    float( u         & 255u)
  ) / 255.0;
}

float sampleH(vec2 localXY) {
  vec2 uv = (localXY - uGridBounds.xy) / uGridBounds.zw;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
  return texture(uFluid, uv).r;
}

void main() {
  // iRect.xy is already camera-local rebased in exact IEEE-754 f64 on CPU (zero wobble at 10^12x!)
  vec2 centerLocal = (iRect.xy + iRect.zw * 0.5) - uCamCenter;
  vec2 halfExt = iRect.zw * 0.5;
  float minDim = max(1e-9, min(iRect.z, iRect.w));
  float maxSafeZ = minDim * 0.22;
  float rawH = mix(1.5, max(4.0, iPose.x), uBloodBlend);
  float hSlab = min(rawH, maxSafeZ);
  float zSink = min(2.5, maxSafeZ * 0.14) * uBloodBlend;
  uint flags = iStyleU.z;
  bool isFocusedOrHovered = (flags & 14u) != 0u;
  bool isGlass = (flags & 16u) != 0u;

  // 4-corner GPU vertex buoyancy sampling (scale-safe across 10^12x!)
  vec2 ox = vec2(halfExt.x * 0.65, 0.0);
  vec2 oy = vec2(0.0, halfExt.y * 0.65);
  float hTL = sampleH(centerLocal - ox - oy);
  float hTR = sampleH(centerLocal + ox - oy);
  float hBL = sampleH(centerLocal - ox + oy);
  float hBR = sampleH(centerLocal + ox + oy);

  float hAvg = 0.25 * (hTL + hTR + hBL + hBR);
  float slopeX = ((hTR + hBR) - (hTL + hBL)) / max(4.0 * ox.x, 20.0);
  float slopeY = ((hBL + hBR) - (hTL + hTR)) / max(4.0 * oy.y, 20.0);
  float areaInertia = 1.0 / (1.0 + 0.00008 * (iRect.z * iRect.w));
  float damp = isFocusedOrHovered ? 0.12 : (isGlass ? 0.25 : 1.0);
  float gain = uBuoyancyGain * areaInertia * damp * uBloodBlend;

  float heave = hAvg * min(2.2, maxSafeZ * 0.16) * gain;
  float roll  = clamp(-atan(slopeX) * 2.8 * gain, -0.16, 0.16);
  float pitch = clamp( atan(slopeY) * 2.8 * gain, -0.16, 0.16);

  // Subtle top bevel inset on upper vertices (scale-proportional for 10^12x!)
  float bevel = (aPos.z > 0.5 && uBloodBlend > 0.05) ? min(3.5, minDim * 0.05) * uBloodBlend : 0.0;
  vec3 p = vec3(
    aPos.x * max(minDim * 0.1, iRect.z - bevel * 2.0),
    aPos.y * max(minDim * 0.1, iRect.w - bevel * 2.0),
    aPos.z * hSlab - zSink
  );

  // Apply buoyancy pitch/roll rotation around slab center
  float cp = cos(pitch), sp = sin(pitch);
  float cr = cos(roll),  sr = sin(roll);
  vec3 p1 = vec3(p.x, p.y * cp - p.z * sp, p.y * sp + p.z * cp);
  vec3 p2 = vec3(p1.x * cr + p1.z * sr, p1.y, -p1.x * sr + p1.z * cr);

  vec3 n1 = vec3(aNorm.x, aNorm.y * cp - aNorm.z * sp, aNorm.y * sp + aNorm.z * cp);
  vec3 n2 = normalize(vec3(n1.x * cr + n1.z * sr, n1.y, -n1.x * sr + n1.z * cr));

  vec3 worldLocal = vec3(centerLocal.x, centerLocal.y, heave) + p2;
  gl_Position = uViewProj * vec4(worldLocal, 1.0);

  vNormal = n2;
  vLocalPos = worldLocal;
  vTopUv = aPos.xy + 0.5;
  vSize = iRect.zw;
  vFill = unpackRgbaU(iStyleU.x);
  vBorder = unpackRgbaU(iStyleU.y);
  vFlags = flags;
  vAlpha = iAlpha;
  vWetness = clamp(1.0 - aPos.z * 1.4 + abs(hAvg) * 0.35, 0.0, 1.0) * uBloodBlend;
}
`;

export const NODE_FS = `#version 300 es
precision highp float;

in vec3 vNormal;
in vec3 vLocalPos;
in vec2 vTopUv;
in vec2 vSize;
in vec4 vFill;
in vec4 vBorder;
flat in uint vFlags;
in float vAlpha;
in float vWetness;

out vec4 fragColor;

uniform vec3 uEyeLocal;
uniform float uSpecularBone;
uniform float uBloodBlend;

const vec3 COL_BONE = vec3(0.9700, 0.9510, 0.9120);
const vec3 COL_RUBY = vec3(0.9700, 0.0370, 0.1140);

// Exact 2D Signed Distance Functions in normalized [-1, 1]^2 node box coordinates
float sdBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + vec2(r);
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

float sdHex(vec2 p, float r) {
  const vec3 k = vec3(-0.866025404, 0.5, 0.577350269);
  p = abs(p);
  p -= 2.0 * min(dot(k.xy, p), 0.0) * k.xy;
  p -= vec2(clamp(p.x, -k.z * r, k.z * r), r);
  return length(p) * sign(p.y);
}

float sdTriangleNot(vec2 p) {
  // Right-pointing triangle from x=-0.88 to x=0.58 plus inversion bubble at x=0.76
  vec2 q = p;
  float leftWall = -0.88 - q.x;
  float topEdge = dot(q - vec2(-0.88, -0.78), normalize(vec2(0.78, -1.46)));
  float botEdge = dot(q - vec2(-0.88,  0.78), normalize(vec2(0.78,  1.46)));
  float tri = max(leftWall, max(topEdge, botEdge));
  float bubble = length(q - vec2(0.76, 0.0)) - 0.19;
  return min(tri, bubble);
}

float sdNodeShape(uint shape, vec2 uv) {
  vec2 p = uv * 2.0 - 1.0; // [-1, 1]^2
  if (shape == 1u) {
    // Circle / ellipse
    return length(p) - 0.96;
  } else if (shape == 2u) {
    // Diamond
    return (abs(p.x) + abs(p.y) - 0.96) * 0.7071;
  } else if (shape == 3u) {
    // Hexagon
    return sdHex(p, 0.86);
  } else if (shape == 4u) {
    // Pill / capsule
    return sdBox(p, vec2(0.96, 0.88), 0.72);
  } else if (shape == 5u) {
    // Gate AND: flat left, semicircular right
    float leftRect = sdBox(p - vec2(-0.26, 0.0), vec2(0.68, 0.86), 0.08);
    float rightArc = length(vec2((p.x - 0.14) / 0.82, p.y / 0.86)) - 1.0;
    return min(leftRect, rightArc * 0.82);
  } else if (shape == 6u) {
    // Gate OR: concave left cutout + pointed right shield
    float body = sdBox(p, vec2(0.92, 0.86), 0.42);
    float tip = (abs(p.y) * 1.15 + max(0.0, p.x - 0.05) * 0.75) - 0.98;
    float backCut = 0.78 - length(vec2((p.x + 1.48), p.y * 0.92));
    return max(max(body, tip), backCut);
  } else if (shape == 7u) {
    // Gate XOR: OR body + detached left crescent arc
    vec2 s = p - vec2(0.10, 0.0);
    float body = sdBox(s, vec2(0.84, 0.84), 0.40);
    float backCut = 0.76 - length(vec2((s.x + 1.42), s.y * 0.92));
    float mainOr = max(body, backCut);
    float arcRing = abs(length(vec2(p.x + 1.56, p.y * 0.92)) - 0.78) - 0.055;
    float arcClip = max(arcRing, abs(p.y) - 0.80);
    return min(mainOr, arcClip);
  } else if (shape == 8u) {
    // Gate NOT: triangle + bubble
    return sdTriangleNot(p);
  } else if (shape == 9u) {
    // IC Chip: crisp package with corner notch
    float box = sdBox(p, vec2(0.95, 0.92), 0.14);
    float notch = 0.16 - length(p - vec2(-0.95, 0.0));
    return max(box, notch);
  }
  // Default 0: Rounded Rect
  return sdBox(p, vec2(0.97, 0.96), 0.12);
}

void main() {
  uint flags = vFlags;
  uint shape = (flags >> 8u) & 15u;
  bool isGlass = (flags & 16u) != 0u;
  bool isHovered = (flags & 8u) != 0u;
  bool isSelected = (flags & 2u) != 0u;

  vec3 N = normalize(vNormal);
  float topMask = smoothstep(0.5, 0.9, N.z);

  // Apply exact GPU SDF silhouette on top cap (and drop box sidewalls for non-rect shapes so shapes stay crisp!)
  float sd = sdNodeShape(shape, vTopUv);
  if (shape != 0u && shape != 9u) {
    if (topMask < 0.5 || sd > 0.01) discard;
  } else if (topMask > 0.5 && sd > 0.01) {
    discard;
  }

  vec3 V = normalize(uEyeLocal - vLocalPos);
  vec3 L = normalize(vec3(-0.42, -0.55, 0.72));
  vec3 H = normalize(L + V);
  float ndl = max(dot(N, L), 0.0);
  float ndh = max(dot(N, H), 0.0);
  float ndv = max(dot(N, V), 0.05);

  // Crisp anti-aliased SDF border width
  float aa = max(fwidth(sd), 0.012);
  float shapeAlpha = 1.0 - smoothstep(-aa, aa, sd);
  float borderMask = topMask * smoothstep(-0.085 - aa, -0.055, sd);

  vec3 base = vFill.rgb;
  // Clean 2D shading vs 3D clearcoat + wet meniscus shading
  vec3 flatCol = mix(base * 1.15, vBorder.rgb * (isSelected ? 1.35 : isHovered ? 1.2 : 0.95), borderMask * 0.92);
  if (isHovered || isSelected) flatCol += COL_RUBY * 0.10;

  vec3 sideCol = mix(base * 0.55, COL_RUBY * 0.65, vWetness * 0.72);
  float diff = 0.34 + 0.48 * ndl;
  float coatSpec = pow(ndh, 110.0) * (0.28 * uSpecularBone);
  float rim = pow(1.0 - ndv, 3.2) * 0.32;
  vec3 bloodCol = mix(sideCol, base * diff, topMask);
  bloodCol = mix(bloodCol, vBorder.rgb * (isSelected ? 1.35 : isHovered ? 1.25 : 0.95), borderMask * 0.90);
  bloodCol += COL_BONE * coatSpec + vBorder.rgb * rim * 0.4;
  if (isHovered || isSelected) bloodCol += COL_RUBY * 0.14;

  vec3 col = mix(flatCol, bloodCol, uBloodBlend);
  float alpha = (isGlass ? 0.54 * vAlpha : vAlpha * vFill.a) * (topMask > 0.5 ? shapeAlpha : 1.0);
  if (alpha < 0.01) discard;
  fragColor = vec4(col, alpha);
}
`;

export const WIRE_VS = `#version 300 es
precision highp float;

// Ribbon strip: aT in [0..1], aSide in {-1, +1}
layout(location = 0) in vec2 aSeg;

layout(location = 1) in vec4 iP01;  // p0x, p0y, p1x, p1y
layout(location = 2) in vec4 iP23;  // p2x, p2y, p3x, p3y
layout(location = 3) in vec2 iMetaF; // width, dash_phase
layout(location = 4) in uvec2 iMetaU; // color_rgba, signal_state (integer attribute!)

uniform mat4 uViewProj;
uniform vec2 uCamCenter;
uniform float uWorldSpan;

out float vT;
out float vSide;
out float vPhase;
out float vActive;
out vec4 vColor;

vec4 unpackRgbaU(uint u) {
  return vec4(
    float((u >> 24u) & 255u),
    float((u >> 16u) & 255u),
    float((u >>  8u) & 255u),
    float( u         & 255u)
  ) / 255.0;
}

void main() {
  float t = aSeg.x;
  float u = 1.0 - t;
  vec2 p0 = iP01.xy - uCamCenter;
  vec2 p1 = iP01.zw - uCamCenter;
  vec2 p2 = iP23.xy - uCamCenter;
  vec2 p3 = iP23.zw - uCamCenter;

  vec2 pos = u*u*u*p0 + 3.0*u*u*t*p1 + 3.0*u*t*t*p2 + t*t*t*p3;
  vec2 tang = 3.0*u*u*(p1 - p0) + 6.0*u*t*(p2 - p1) + 3.0*t*t*(p3 - p2);
  float lenT = max(length(tang), 1e-9);
  vec2 norm = vec2(-tang.y, tang.x) / lenT;

  float minW = max(1e-9, uWorldSpan * 0.0012);
  float maxW = max(minW, uWorldSpan * 0.014);
  float halfW = clamp(iMetaF.x * 0.55, minW, maxW);
  vec2 xy = pos + norm * (aSeg.y * halfW);
  // Scale-safe wire arch (never clips near-plane at 10^12x deep zoom!)
  float zScale = min(1.0, uWorldSpan / 900.0);
  float z = (8.5 + sin(t * 3.14159265) * 6.5) * zScale;

  gl_Position = uViewProj * vec4(xy, z, 1.0);
  vT = t;
  vSide = aSeg.y;
  vPhase = iMetaF.y;
  vColor = unpackRgbaU(iMetaU.x);
  vActive = float(iMetaU.y > 0u);
}
`;

export const WIRE_FS = `#version 300 es
precision highp float;

in float vT;
in float vSide;
in float vPhase;
in float vActive;
in vec4 vColor;
out vec4 fragColor;

const vec3 COL_BONE = vec3(0.9700, 0.9510, 0.9120);
const vec3 COL_EMBER = vec3(0.9700, 0.3600, 0.2500);

void main() {
  float edge = 1.0 - smoothstep(0.45, 1.0, abs(vSide));
  float pulseDist = abs(fract(vT - vPhase) - 0.5);
  float pulse = vActive * exp(-pulseDist * pulseDist * 85.0);
  vec3 col = mix(vColor.rgb, mix(COL_EMBER, COL_BONE, pulse), pulse * 0.85);
  float alpha = edge * (0.45 + 0.55 * vActive + pulse * 0.45) * vColor.a;
  fragColor = vec4(col, clamp(alpha, 0.0, 1.0));
}
`;

export const GRAIN_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aSeed; // [0..1]^2

uniform mat4 uViewProj;
uniform vec4 uGridBounds;
uniform sampler2D uFluid;
uniform float uTime;
uniform float uGrainDensity;

out float vEnergy;
out vec2 vDir;

void main() {
  vec2 uv = fract(aSeed + vec2(uTime * 0.004, -uTime * 0.003));
  vec4 fl = texture(uFluid, uv);
  vec2 worldLocal = uGridBounds.xy + uv * uGridBounds.zw;
  gl_Position = uViewProj * vec4(worldLocal, fl.r * 2.0 + 1.5, 1.0);
  float ag = fl.a + abs(fl.r) * 0.25 + fl.b * 0.5;
  gl_PointSize = mix(1.5, 4.2, clamp(ag, 0.0, 1.0)) * step(0.01, uGrainDensity);
  vEnergy = clamp(ag * uGrainDensity, 0.0, 1.0);
  vDir = normalize(vec2(fl.g + 0.1, fl.r + 0.05));
}
`;

export const GRAIN_FS = `#version 300 es
precision highp float;
in float vEnergy;
in vec2 vDir;
out vec4 fragColor;

const vec3 COL_RUBY = vec3(0.9700, 0.0370, 0.1140);
const vec3 COL_BONE = vec3(0.9700, 0.9510, 0.9120);

void main() {
  vec2 p = gl_PointCoord - 0.5;
  float r = length(p);
  if (r > 0.5 || vEnergy < 0.02) discard;
  vec3 col = mix(COL_RUBY, COL_BONE, smoothstep(0.35, 0.95, vEnergy));
  fragColor = vec4(col, (1.0 - r * 2.0) * (0.18 + 0.55 * vEnergy));
}
`;

export const CURSOR_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aPosVel; // x, y, vx, vy
layout(location = 1) in vec4 aMeta;   // color_rgba, editor_id, target, activity

uniform mat4 uViewProj;
uniform vec2 uCamCenter;

out vec4 vColor;

vec4 unpackRgba(float fBits) {
  uint u = floatBitsToUint(fBits);
  return vec4(
    float((u >> 24u) & 255u),
    float((u >> 16u) & 255u),
    float((u >>  8u) & 255u),
    float( u         & 255u)
  ) / 255.0;
}

void main() {
  vec2 local = aPosVel.xy - uCamCenter;
  gl_Position = uViewProj * vec4(local, 22.0, 1.0);
  gl_PointSize = 5.5;
  vColor = unpackRgba(aMeta.x);
}
`;

export const CURSOR_FS = `#version 300 es
precision highp float;
in vec4 vColor;
out vec4 fragColor;

void main() {
  vec2 p = gl_PointCoord;
  // Crisp directional pointer chevron inside point quad
  float tri = step(p.x + p.y, 0.95) * step(p.x * 0.45, p.y) * step(p.y * 0.45, p.x);
  if (tri < 0.5) discard;
  fragColor = vec4(vColor.rgb, 0.92);
}
`;
