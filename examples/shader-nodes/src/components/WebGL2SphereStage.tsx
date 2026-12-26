import { useEffect, useRef, useState } from 'react'
import type { ShaderParams, ViewportMode } from '../model/shaderGraph.ts'

interface WebGL2SphereStageProps {
  readonly mode: ViewportMode
  readonly params: ShaderParams
  readonly cinematic: boolean
  readonly onCompileMs?: (ms: number) => void
}

const VERT_SRC = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](
  vec2(-1.0, -1.0),
  vec2( 3.0, -1.0),
  vec2(-1.0,  3.0)
);
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`

const FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform float uTime;
uniform int uMode; // 0 = 4x4 Material Spheres, 1 = Hero Checker + Bump Sphere
uniform vec2 uOrbit; // (yaw, pitch)
uniform float uMapScale;
uniform float uMapRotation;
uniform float uStripeWidth;
uniform float uCircleRadius;
uniform float uCheckerScale;
uniform float uNoiseScale;
uniform float uBumpStrength;
uniform float uMixFactor;
uniform float uRoughness;
uniform float uMetallic;
uniform float uClearcoat;
uniform float uIor;

const float PI = 3.14159265359;

float hash21(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  mat2 rot = mat2(1.98, 0.42, -0.42, 1.98);
  for (int i = 0; i < 4; i++) {
    v += a * valueNoise(p);
    p = rot * p;
    a *= 0.5;
  }
  return clamp(v, 0.0, 1.0);
}

vec2 applyMapping(vec2 uv) {
  vec2 c = uv - 0.5;
  float cs = cos(uMapRotation);
  float sn = sin(uMapRotation);
  vec2 r = vec2(c.x * cs - c.y * sn, c.x * sn + c.y * cs);
  return r * uMapScale + 0.5;
}

float evalStripe(float v) {
  float hw = uStripeWidth * 0.5;
  return 1.0 - smoothstep(hw - 0.012, hw + 0.012, abs(v - 0.5));
}

float evalCircle(vec2 uv) {
  float d1 = length(vec2((uv.x - 0.25) * 2.0, uv.y - 0.5));
  float d2 = length(vec2((uv.x - 0.75) * 2.0, uv.y - 0.5));
  float d = min(d1, d2);
  return 1.0 - smoothstep(uCircleRadius - 0.012, uCircleRadius + 0.012, d);
}

float evalChecker(vec2 uv) {
  vec2 g = floor(uv * uCheckerScale);
  return mod(g.x + g.y, 2.0) < 0.5 ? 1.0 : 0.0;
}

vec3 studioEnv(vec3 dir, float rough, float sweep) {
  // Pitch-dark obsidian-oxblood studio cyclorama so wet blood highlights pop like liquid glass
  vec3 base = mix(vec3(0.012, 0.002, 0.003), vec3(0.042, 0.005, 0.008), smoothstep(-0.35, 0.78, dir.y));

  // Overhead razor-sharp surgical-white strip softbox (crisp wet-blood specular reflections)
  vec3 topDir = normalize(vec3(sin(sweep) * 0.42, 0.92, cos(sweep) * 0.35));
  float topBox = pow(max(0.0, dot(dir, topDir)), mix(42.0, 5.0, rough));
  base += vec3(1.15, 1.12, 1.12) * topBox * mix(1.45, 0.42, rough);

  // Left deep-crimson rim strip (pure red channel, zero pink wash)
  vec3 leftDir = normalize(vec3(-0.84, 0.34, 0.42));
  float leftBox = pow(max(0.0, dot(dir, leftDir)), mix(24.0, 4.0, rough));
  base += vec3(0.85, 0.02, 0.04) * leftBox * mix(0.95, 0.32, rough);

  // Right tight cool-silver specular kicker strip
  vec3 rightDir = normalize(vec3(0.78, 0.42, 0.46));
  float rightBox = pow(max(0.0, dot(dir, rightDir)), mix(30.0, 5.0, rough));
  base += vec3(0.72, 0.62, 0.64) * rightBox * mix(0.72, 0.25, rough);

  return base;
}

vec3 spherePalette(int idx) {
  // 16 rich linear-space blood, oxblood, plasma & hematite material swatches
  vec3 c;
  if (idx == 0)       c = vec3(0.88, 0.04, 0.09); // Arterial Ruby
  else if (idx == 1)  c = vec3(0.52, 0.02, 0.06); // Venous Oxblood
  else if (idx == 2)  c = vec3(0.95, 0.12, 0.16); // Fresh Hemoglobin
  else if (idx == 3)  c = vec3(0.28, 0.03, 0.08); // Coagulated Clot
  else if (idx == 4)  c = vec3(0.86, 0.26, 0.12); // Plasma Amber
  else if (idx == 5)  c = vec3(0.14, 0.04, 0.06); // Dark Hematite
  else if (idx == 6)  c = vec3(0.72, 0.05, 0.14); // Capillary Rose
  else if (idx == 7)  c = vec3(0.04, 0.02, 0.03); // Obsidian Glass
  else if (idx == 8)  c = vec3(0.90, 0.06, 0.12); // Striped Arterial
  else if (idx == 9)  c = vec3(0.46, 0.03, 0.09); // Striped Venous
  else if (idx == 10) c = vec3(0.84, 0.16, 0.14); // Striped Scarlet
  else if (idx == 11) c = vec3(0.32, 0.04, 0.12); // Striped Plum
  else if (idx == 12) c = vec3(0.88, 0.34, 0.14); // Striped Serum
  else if (idx == 13) c = vec3(0.62, 0.03, 0.07); // Striped Crimson
  else if (idx == 14) c = vec3(0.22, 0.03, 0.05); // Striped Iron
  else                c = vec3(0.78, 0.08, 0.18); // Striped Ruby
  return pow(c, vec3(2.05));
}

vec2 intersectSphere(vec3 ro, vec3 rd, vec3 center, float radius) {
  vec3 oc = ro - center;
  float b = dot(oc, rd);
  float c = dot(oc, oc) - radius * radius;
  float h = b * b - c;
  if (h < 0.0) return vec2(-1.0);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}

vec3 shadePbr(vec3 N, vec3 V, vec3 albedo, float rough, float metal, float coat, float ior, float sweep, float ao) {
  float f0Dielectric = pow((ior - 1.0) / (ior + 1.0), 2.0);
  vec3 F0 = mix(vec3(f0Dielectric), albedo, metal);
  float ndv = max(0.001, dot(N, V));
  vec3 F = F0 + (1.0 - F0) * pow(1.0 - ndv, 5.0);

  vec3 R = reflect(-V, N);
  vec3 envSpec = studioEnv(R, rough, sweep);
  vec3 envDiff = studioEnv(N, 0.92, sweep) * 0.42;

  // Dual studio area key lights
  vec3 L1 = normalize(vec3(sin(sweep) * 0.55 - 0.45, 0.88, 0.62));
  vec3 L2 = normalize(vec3(0.75, 0.48, 0.52));
  vec3 H1 = normalize(L1 + V);
  vec3 H2 = normalize(L2 + V);

  float alpha = max(0.035, rough * rough);
  float specPow = 2.0 / (alpha * alpha) - 2.0;
  float ndl1 = max(0.0, dot(N, L1));
  float ndl2 = max(0.0, dot(N, L2));

  float s1 = pow(max(0.0, dot(N, H1)), min(260.0, specPow)) * (0.28 + 0.9 * (1.0 - rough));
  float s2 = pow(max(0.0, dot(N, H2)), min(200.0, specPow)) * (0.22 + 0.7 * (1.0 - rough));

  // Crisp clearcoat studio highlight lobe
  float coatF = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
  float coatLobe1 = pow(max(0.0, dot(N, H1)), 240.0) * 1.45;
  float coatLobe2 = pow(max(0.0, dot(N, H2)), 180.0) * 0.85;
  vec3 coatEnv = studioEnv(R, 0.04, sweep) * coatF * coat * 0.72;

  vec3 kD = (1.0 - F) * (1.0 - metal);
  vec3 diffuse = kD * albedo * (envDiff + vec3(1.04, 0.96, 0.95) * ndl1 * 0.88 + vec3(0.98, 0.34, 0.38) * ndl2 * 0.46);
  vec3 spec = F * envSpec * (0.68 + 0.58 * (1.0 - rough)) + mix(vec3(1.0, 0.96, 0.96), albedo, metal) * (s1 * vec3(1.08, 1.0, 0.99) + s2 * vec3(1.05, 0.44, 0.48));
  vec3 clearcoatTerm = coat * (vec3(1.0, 0.97, 0.96) * (coatLobe1 + coatLobe2) + coatEnv);

  return (diffuse + spec) * ao + clearcoatTerm * (0.58 + 0.42 * ao);
}

float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

// 68 BPM cardiac systolic lub-dub pulse
float heartbeat(float t) {
  float p = fract(t * 1.13);
  float lub = exp(-pow((p - 0.14) * 14.0, 2.0));
  float dub = 0.65 * exp(-pow((p - 0.31) * 16.0, 2.0));
  return lub + dub;
}

// Real 3D FBM displacement for the Raymarched Living Blood Shaderball (uMode == 1)
float fbm3(vec3 p) {
  float v = 0.0;
  float a = 0.52;
  for (int i = 0; i < 4; i++) {
    vec3 q = p;
    v += a * (sin(q.x) * cos(q.y) + sin(q.y * 1.13 + q.z) * cos(q.z * 0.87 - q.x)) * 0.25 + a * 0.5;
    p = p * 1.92 + vec3(1.7, -2.3, 1.1);
    a *= 0.5;
  }
  return clamp(v, 0.0, 1.0);
}

// Sculpted Blood Vessel Shaderball SDF:
// Hollow beveled vascular shell + pulsing 3D arterial ridges + viscous smin blood droplets
// + glowing hemoglobin heart core & orbiting liquid blood ring + dark hematite basin collar
vec2 mapHeroArtifact(vec3 p, float spin) {
  float cs = cos(spin);
  float sn = sin(spin);
  vec3 q = vec3(p.x * cs - p.z * sn, p.y, p.x * sn + p.z * cs);
  float hb = heartbeat(uTime);

  // Outer sculpted shell with live 3D arterial vein ridges & slow downward viscous creep
  float dispFreq = max(1.5, uNoiseScale * 0.72);
  vec3 flowQ = q + vec3(0.0, uTime * 0.14, 0.0);
  float dWave = fbm3(flowQ * dispFreq) - 0.5;
  float veinRidge = (1.0 - abs(dWave * 2.0)) - 0.5;
  float dispAmp = uBumpStrength * 0.155;
  float outerSph = length(q) - (1.11 + hb * 0.022) - mix(dWave, veinRidge, 0.45) * dispAmp;
  float innerCav = -(length(q) - 0.83);
  // Sculptural front circular aperture revealing the beating arterial heart core
  float cutCyl = length(q.xy - vec2(0.0, 0.08)) - 0.55;
  float cutFront = max(cutCyl, -q.z + 0.14);
  float shell = max(max(outerSph, innerCav), -cutFront);

  // Machined equatorial vascular groove
  float groove = abs(q.y + 0.19) - 0.032;
  shell = max(shell, -max(groove, -(length(q) - 1.07)));

  // Viscous arterial blood droplets sliding off the lower shell rim via smooth union (smin)
  float dropPhase1 = fract(uTime * 0.22);
  float dropPhase2 = fract(uTime * 0.22 + 0.48);
  vec3 d1Pos = vec3(0.54, -0.58 - dropPhase1 * 0.46, 0.42);
  vec3 d2Pos = vec3(-0.48, -0.62 - dropPhase2 * 0.44, 0.46);
  float drop1 = length((q - d1Pos) * vec3(1.15, 0.72, 1.15)) - (0.095 + 0.04 * uBumpStrength);
  float drop2 = length((q - d2Pos) * vec3(1.15, 0.74, 1.15)) - (0.082 + 0.035 * uBumpStrength);
  shell = smin(shell, min(drop1, drop2), 0.16);

  // Inner beating translucent arterial heart core + sloshing liquid blood ring
  float coreSph = length(q) - (0.49 + hb * 0.038) - dWave * dispAmp * 0.30;
  float ringSlosh = sin(atan(q.z, q.x) * 3.0 + uTime * 2.2) * 0.045;
  vec2 tr = vec2(length(q.xz) - 0.69, q.y + 0.05 + ringSlosh);
  float innerRing = length(tr) - (0.068 + hb * 0.012);
  float core = smin(coreSph, innerRing, 0.09);

  // Dark brushed-hematite pedestal collar resting inside the mirror blood pool
  vec3 bp = p - vec3(0.0, -1.04, 0.0);
  float baseCyl = max(length(bp.xz) - 0.90, abs(bp.y) - 0.105);

  float d = shell;
  float matId = 1.0; // 1 = outer displaced arterial blood shell
  if (core < d) { d = core; matId = 2.0; } // 2 = beating translucent ruby heart core
  if (baseCyl < d) { d = baseCyl; matId = 3.0; } // 3 = obsidian-hematite basin collar
  return vec2(d, matId);
}

vec3 calcHeroNormal(vec3 p, float spin) {
  vec2 e = vec2(0.0025, -0.0025);
  return normalize(
    e.xyy * mapHeroArtifact(p + e.xyy, spin).x +
    e.yyx * mapHeroArtifact(p + e.yyx, spin).x +
    e.yxy * mapHeroArtifact(p + e.yxy, spin).x +
    e.xxx * mapHeroArtifact(p + e.xxx, spin).x
  );
}

float calcHeroAo(vec3 p, vec3 n, float spin) {
  float occ = 0.0;
  float sca = 1.0;
  for (int i = 0; i < 4; i++) {
    float h = 0.04 + 0.11 * float(i);
    float d = mapHeroArtifact(p + n * h, spin).x;
    occ += (h - d) * sca;
    sca *= 0.72;
  }
  return clamp(1.0 - 1.65 * occ, 0.18, 1.0);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution) / min(uResolution.x, uResolution.y);
  float sweep = uTime * 0.42;

  // Camera setup per viewport mode
  float yaw = uOrbit.x + (uMode == 0 ? sin(uTime * 0.22) * 0.12 : sin(uTime * 0.34) * 0.36);
  float pitch = uOrbit.y + (uMode == 0 ? 0.58 : 0.22);
  float dist = uMode == 0 ? 8.35 : 4.05;

  vec3 target = uMode == 0 ? vec3(0.0, -0.04, 0.0) : vec3(0.0, -0.04, 0.0);
  vec3 ro = target + vec3(
    dist * cos(pitch) * sin(yaw),
    dist * sin(pitch),
    dist * cos(pitch) * cos(yaw)
  );

  vec3 fw = normalize(target - ro);
  vec3 ri = normalize(cross(fw, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(ri, fw);
  vec3 rd = normalize(fw * 1.62 + ri * uv.x + up * uv.y);

  vec3 col = studioEnv(rd, 0.60, sweep) * 0.48;
  float floorY = uMode == 0 ? -0.44 : -1.15;
  float bestT = 1e9;
  int hitType = 0; // 0 = sky, 1 = sphere/artifact, 2 = floor
  vec3 hitCenter = vec3(0.0);
  float hitRadius = 1.0;
  int hitIdx = 0;
  float heroMatId = 1.0;
  float heroSpin = uTime * 0.22;

  if (uMode == 0) {
    float spacing = 1.02;
    float r = 0.44;
    for (int gz = 0; gz < 4; gz++) {
      for (int gx = 0; gx < 4; gx++) {
        vec3 c = vec3((float(gx) - 1.5) * spacing, 0.0, (float(gz) - 1.5) * spacing);
        vec2 hit = intersectSphere(ro, rd, c, r);
        if (hit.x > 0.0 && hit.x < bestT) {
          bestT = hit.x;
          hitType = 1;
          hitCenter = c;
          hitRadius = r;
          hitIdx = gz * 4 + gx;
        }
      }
    }
  } else {
    // Raymarch the sculpted 3D Living Blood Shaderball artifact (smooth high-frequency stepping)
    float t = 0.8;
    for (int i = 0; i < 88; i++) {
      vec3 p = ro + rd * t;
      vec2 res = mapHeroArtifact(p, heroSpin);
      if (res.x < 0.0018) {
        bestT = t;
        hitType = 1;
        heroMatId = res.y;
        break;
      }
      t += res.x * 0.52;
      if (t > 9.5) break;
    }
  }

  // Analytical cyclorama floor intersection
  float tFloor = (floorY - ro.y) / rd.y;
  if (rd.y < -0.001 && tFloor > 0.0 && tFloor < bestT) {
    bestT = tFloor;
    hitType = 2;
  }

  if (hitType == 1) {
    vec3 P = ro + rd * bestT;
    if (uMode == 0) {
      vec3 N0 = normalize(P - hitCenter);
      float localSpin = float(hitIdx) * 0.42 + uTime * 0.18;
      float cs = cos(localSpin);
      float sn = sin(localSpin);
      vec3 localN = vec3(N0.x * cs - N0.z * sn, N0.y, N0.x * sn + N0.z * cs);
      vec2 sphUv = vec2(0.5 + atan(localN.x, localN.z) / (2.0 * PI), 0.5 + asin(clamp(localN.y, -1.0, 1.0)) / PI);
      vec2 mUv = applyMapping(sphUv);
      vec3 T = normalize(cross(vec3(0.0, 1.0, 0.001), N0));
      vec3 B = cross(N0, T);
      float eps = 0.012;
      float h0 = fbm(mUv * uNoiseScale);
      float hU = fbm((mUv + vec2(eps, 0.0)) * uNoiseScale);
      float hV = fbm((mUv + vec2(0.0, eps)) * uNoiseScale);
      vec3 baseLacquer = spherePalette(hitIdx);
      vec3 ivory = vec3(0.86, 0.82, 0.72);
      bool isStriped = hitIdx >= 8;
      float stripe = evalStripe(mUv.y);
      float circle = evalCircle(vec2(fract(mUv.x), mUv.y));
      float d1 = length(vec2((fract(mUv.x) - 0.25) * 2.0, mUv.y - 0.5));
      float d2 = length(vec2((fract(mUv.x) - 0.75) * 2.0, mUv.y - 0.5));
      float dMin = min(d1, d2);
      float ring = smoothstep(uCircleRadius * 0.72, uCircleRadius * 0.78, dMin) * (1.0 - smoothstep(uCircleRadius * 0.84, uCircleRadius * 0.90, dMin));
      vec3 bodyCol = isStriped ? mix(ivory, baseLacquer, stripe) : baseLacquer;
      vec3 patchCol = mix(ivory, baseLacquer * 0.45, ring * 0.85);
      vec3 albedo = mix(bodyCol, patchCol, circle * uMixFactor) * (0.96 + 0.06 * h0);
      vec3 N = normalize(N0 + (T * (h0 - hU) + B * (h0 - hV)) * (uBumpStrength * 1.15));
      float ao = smoothstep(-0.98, 0.15, N0.y) * 0.62 + 0.38;
      col = shadePbr(N, -rd, albedo, uRoughness, uMetallic, uClearcoat, uIor, sweep, ao);
    } else {
      vec3 N = calcHeroNormal(P, heroSpin);
      float ao = calcHeroAo(P, N, heroSpin);
      float cs = cos(heroSpin);
      float sn = sin(heroSpin);
      vec3 q = vec3(P.x * cs - P.z * sn, P.y, P.x * sn + P.z * cs);
      vec2 sphUv = vec2(0.5 + atan(q.x, q.z) / (2.0 * PI), 0.5 + asin(clamp(normalize(q).y, -1.0, 1.0)) / PI);
      vec2 mUv = applyMapping(sphUv);
      float h = fbm3((q + vec3(0.0, uTime * 0.14, 0.0)) * max(1.5, uNoiseScale * 0.72));
      float chk = evalChecker(mUv);
      float hb = heartbeat(uTime);
      float ndv = max(0.0, dot(N, -rd));

      if (heroMatId > 2.5) {
        // Dark machined obsidian-hematite pedestal collar with wet oxblood meniscus
        float rimWet = smoothstep(-0.02, 0.08, P.y + 1.04);
        vec3 baseCol = mix(vec3(0.022, 0.005, 0.007), vec3(0.11, 0.004, 0.008), rimWet * 0.75);
        col = shadePbr(N, -rd, baseCol, 0.14, 0.88, 0.90, 1.54, sweep, ao);
      } else if (heroMatId > 1.5) {
        // Deep glossy arterial ruby heart core (rich oxblood-to-crimson, zero pink wash!)
        vec3 coreCol = mix(vec3(0.08, 0.001, 0.003), vec3(0.38, 0.004, 0.008), smoothstep(0.25, 0.75, h));
        col = shadePbr(N, -rd, coreCol, max(0.035, uRoughness * 0.28), max(0.12, uMetallic * 0.55), 1.0, uIor, sweep, ao);
        float sssRim = pow(1.0 - ndv, 2.6);
        col += vec3(0.62, 0.012, 0.022) * (0.18 + 0.55 * sssRim) * (0.68 + 0.52 * hb);
      } else {
        // Outer sculpted shell: dark smoked obsidian tiles -> deep glistening liquid arterial blood!
        vec3 darkTile = vec3(0.018, 0.005, 0.008);
        vec3 slateTile = vec3(0.14, 0.032, 0.042);
        vec3 obsidianGrid = mix(darkTile, slateTile, chk);

        // Authentic deep blood palette: near-black venous oxblood in valleys -> rich liquid crimson on crests
        vec3 venous = vec3(0.035, 0.001, 0.003);
        vec3 arterial = vec3(0.32, 0.003, 0.007);
        vec3 rubyCrest = vec3(0.56, 0.008, 0.014);
        float veinMask = 1.0 - abs(h * 2.0 - 1.0);
        vec3 bloodCol = mix(venous, arterial, smoothstep(0.28, 0.68, h));
        bloodCol = mix(bloodCol, rubyCrest, smoothstep(0.68, 0.94, veinMask) * 0.75);

        vec3 albedo = mix(obsidianGrid, bloodCol, uMixFactor);
        // Forged dark crimson blood-iron chrome when Metallic increases
        vec3 ironSheen = mix(vec3(0.18, 0.005, 0.010), vec3(0.68, 0.025, 0.038), pow(1.0 - ndv, 1.8));
        albedo = mix(albedo, albedo * 0.45 + ironSheen * 0.55, uMetallic * 0.65);

        // Razor-sharp wet plasma clearcoat on blood regions
        float localRough = clamp(uRoughness * mix(1.0, 0.58, uMixFactor) + (1.0 - chk) * (1.0 - uMixFactor) * 0.14, 0.03, 0.88);
        float localCoat = mix(uClearcoat, max(uClearcoat, 0.98), uMixFactor);
        col = shadePbr(N, -rd, albedo, localRough, uMetallic, localCoat, uIor, sweep, ao);

        // Deep ruby Hemoglobin Subsurface Scattering (SSS) glow on silhouette edges (pure crimson, never salmon!)
        float sss = pow(1.0 - ndv, 3.0) * (0.28 + 0.72 * uMixFactor) * (1.0 - uMetallic * 0.50);
        col += vec3(0.58, 0.008, 0.016) * sss * (0.45 + 0.30 * hb);

        // Pulsing oxygenated crimson vein glow inside deep displaced crevices
        float capillary = smoothstep(0.72, 0.96, veinMask) * smoothstep(0.28, 1.15, uBumpStrength) * uMixFactor;
        col += vec3(0.72, 0.012, 0.022) * capillary * (0.45 + 0.35 * hb);
      }
    }
  } else if (hitType == 2) {
    vec3 P = ro + rd * bestT;
    float radial = length(P.xz);
    float fade = exp(-radial * radial * (uMode == 0 ? 0.055 : 0.11));

    // Analytical contact shadow / AO on the blood-mirror studio floor
    float shadow = 1.0;
    if (uMode == 0) {
      float spacing = 1.02;
      for (int gz = 0; gz < 4; gz++) {
        for (int gx = 0; gx < 4; gx++) {
          vec2 sc = vec2((float(gx) - 1.5) * spacing, (float(gz) - 1.5) * spacing);
          float d = length(P.xz - sc);
          shadow *= smoothstep(0.14, 0.62, d) * 0.78 + 0.22;
        }
      }
    } else {
      float d = length(P.xz);
      shadow = smoothstep(0.28, 1.55, d) * 0.70 + 0.30;
    }

    // Concentric cardiac ripples across a shallow glossy crimson blood pool!
    float ripple = sin(radial * 13.0 - uTime * 3.4) * exp(-radial * 0.65) * 0.045;
    vec3 poolN = normalize(vec3(P.x * ripple, 1.0, P.z * ripple));
    vec2 cell = fract(P.xz * 2.0 + 0.5) - 0.5;
    float floorDot = 1.0 - smoothstep(0.025, 0.055, length(cell));
    vec3 poolBase = mix(vec3(0.065, 0.005, 0.010), vec3(0.024, 0.007, 0.010), smoothstep(0.85, 2.4, radial));
    vec3 floorCol = poolBase * shadow + vec3(0.85, 0.12, 0.18) * floorDot * 0.22 * fade;

    // Glossy blood-pool mirror reflection
    vec3 reflRd = reflect(rd, poolN);
    vec3 envRefl = studioEnv(reflRd, 0.14, sweep) * vec3(1.05, 0.42, 0.46) * 0.34 * shadow;
    col = mix(col, floorCol + envRefl, fade);
  }

  // ACES-like filmic tonemapping + gamma
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  col = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));
  fragColor = vec4(col, 1.0);
}
`

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type)
  if (!sh) throw new Error('vein: failed to allocate WebGL2 shader')
  gl.shaderSource(sh, src)
  gl.compileShader(sh)
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh) ?? 'unknown compile error'
    gl.deleteShader(sh)
    throw new Error(`vein: shader compile error: ${log}`)
  }
  return sh
}

export function WebGL2SphereStage({
  mode,
  params,
  cinematic,
  onCompileMs,
}: WebGL2SphereStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const paramsRef = useRef<ShaderParams>(params)
  const modeRef = useRef<ViewportMode>(mode)
  const orbitRef = useRef<{ yaw: number; pitch: number }>({ yaw: 0.36, pitch: 0.06 })
  const dragRef = useRef<{ startX: number; startY: number; origYaw: number; origPitch: number } | null>(null)
  const [glError, setGlError] = useState<string | null>(null)

  paramsRef.current = params
  modeRef.current = mode

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' })
    if (!gl) {
      setGlError('WebGL2 context unavailable')
      return
    }

    const t0 = performance.now()
    let program: WebGLProgram | null = null
    let vao: WebGLVertexArrayObject | null = null
    try {
      const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC)
      const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC)
      program = gl.createProgram()
      if (!program) throw new Error('vein: failed to create WebGL2 program')
      gl.attachShader(program, vs)
      gl.attachShader(program, fs)
      gl.linkProgram(program)
      gl.deleteShader(vs)
      gl.deleteShader(fs)
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        throw new Error(`vein: program link error: ${gl.getProgramInfoLog(program) ?? 'unknown'}`)
      }
      vao = gl.createVertexArray()
      onCompileMs?.(performance.now() - t0)
    } catch (err) {
      setGlError(err instanceof Error ? err.message : String(err))
      return
    }

    const loc = {
      uResolution: gl.getUniformLocation(program, 'uResolution'),
      uTime: gl.getUniformLocation(program, 'uTime'),
      uMode: gl.getUniformLocation(program, 'uMode'),
      uOrbit: gl.getUniformLocation(program, 'uOrbit'),
      uMapScale: gl.getUniformLocation(program, 'uMapScale'),
      uMapRotation: gl.getUniformLocation(program, 'uMapRotation'),
      uStripeWidth: gl.getUniformLocation(program, 'uStripeWidth'),
      uCircleRadius: gl.getUniformLocation(program, 'uCircleRadius'),
      uCheckerScale: gl.getUniformLocation(program, 'uCheckerScale'),
      uNoiseScale: gl.getUniformLocation(program, 'uNoiseScale'),
      uBumpStrength: gl.getUniformLocation(program, 'uBumpStrength'),
      uMixFactor: gl.getUniformLocation(program, 'uMixFactor'),
      uRoughness: gl.getUniformLocation(program, 'uRoughness'),
      uMetallic: gl.getUniformLocation(program, 'uMetallic'),
      uClearcoat: gl.getUniformLocation(program, 'uClearcoat'),
      uIor: gl.getUniformLocation(program, 'uIor'),
    }

    let rafId = 0
    const startTime = performance.now()

    const render = (now: number): void => {
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const rect = canvas.getBoundingClientRect()
      const w = Math.max(1, Math.round(rect.width * dpr))
      const h = Math.max(1, Math.round(rect.height * dpr))
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }

      gl.viewport(0, 0, w, h)
      gl.useProgram(program)
      gl.bindVertexArray(vao)

      const p = paramsRef.current
      const m = modeRef.current
      gl.uniform2f(loc.uResolution, w, h)
      gl.uniform1f(loc.uTime, (now - startTime) * 0.001)
      gl.uniform1i(loc.uMode, m === 'spheres' ? 0 : 1)
      gl.uniform2f(loc.uOrbit, orbitRef.current.yaw, orbitRef.current.pitch)
      gl.uniform1f(loc.uMapScale, p.mapScale)
      gl.uniform1f(loc.uMapRotation, p.mapRotation)
      gl.uniform1f(loc.uStripeWidth, p.stripeWidth)
      gl.uniform1f(loc.uCircleRadius, p.circleRadius)
      gl.uniform1f(loc.uCheckerScale, p.checkerScale)
      gl.uniform1f(loc.uNoiseScale, p.noiseScale)
      gl.uniform1f(loc.uBumpStrength, p.bumpStrength)
      gl.uniform1f(loc.uMixFactor, p.mixFactor)
      gl.uniform1f(loc.uRoughness, p.roughness)
      gl.uniform1f(loc.uMetallic, p.metallic)
      gl.uniform1f(loc.uClearcoat, p.clearcoat)
      gl.uniform1f(loc.uIor, p.ior)

      gl.drawArrays(gl.TRIANGLES, 0, 3)
      rafId = requestAnimationFrame(render)
    }

    rafId = requestAnimationFrame(render)
    return () => {
      cancelAnimationFrame(rafId)
      if (vao) gl.deleteVertexArray(vao)
      if (program) gl.deleteProgram(program)
    }
  }, [onCompileMs])

  return (
    <div className="viewport-pane" data-testid="webgl2-viewport">
      {glError ? (
        <div className="gl-error">{glError}</div>
      ) : (
        <canvas
          ref={canvasRef}
          className="gl-canvas"
          data-testid="gl-canvas"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            dragRef.current = {
              startX: e.clientX,
              startY: e.clientY,
              origYaw: orbitRef.current.yaw,
              origPitch: orbitRef.current.pitch,
            }
          }}
          onPointerMove={(e) => {
            const d = dragRef.current
            if (!d) return
            orbitRef.current.yaw = d.origYaw + (e.clientX - d.startX) * 0.008
            orbitRef.current.pitch = Math.max(-0.45, Math.min(0.62, d.origPitch + (e.clientY - d.startY) * 0.006))
          }}
          onPointerUp={() => { dragRef.current = null }}
          onPointerCancel={() => { dragRef.current = null }}
        />
      )}
      {!cinematic && (
        <div className="viewport-caption">
          <span className="viewport-pill">
            WebGL2 Blood PBR · {mode === 'spheres' ? '16 Blood Swatches' : 'Living Arterial Shaderball'}
          </span>
          <span className="viewport-hint">Drag to orbit studio camera</span>
        </div>
      )}
    </div>
  )
}
