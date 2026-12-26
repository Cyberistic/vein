// Pure GLSL ES 3.00 custom shaders for @vein/gl3d linear-HDR + selective-bloom pipeline:
// - Volumetric oxblood darkroom void -> #0A0D12 Manim blackboard backdrop
// - Extreme Beer-Lambert oxblood-obsidian arteries with overhead wet strip-light Fresnel ribbons,
//   COL_BONE clearcoat speculars, and 3-layer parallax-refracted internal ruby-gold corpuscles
// - Crystal-clear wet-glass Fresnel tension webs & hanging liquid teardrop droplets

export const BACKDROP_VS = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID == 1) ? 3.0 : -1.0, (gl_VertexID == 2) ? 3.0 : -1.0);
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.9999, 1.0);
}
`

export const BACKDROP_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform float uTime;
uniform float uCrystallize;
uniform float uLowCeiling;
out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

void main() {
  vec2 c = vUv - vec2(0.48, 0.49);
  float dist = length(c * vec2(1.18, 0.96));

  // Linear-HDR pitch-black #040406 outer void + deep crimson-oxblood central studio mist
  float mist = exp(-dist * dist * mix(3.1, 5.2, uLowCeiling));
  float cloud = 0.72 + 0.28 * noise2(vUv * 4.5 + vec2(uTime * 0.03, -uTime * 0.02));
  vec3 outerVoid = mix(vec3(0.0005, 0.0004, 0.0008), vec3(0.00018, 0.00024, 0.00038), uLowCeiling);
  vec3 innerOxblood = mix(vec3(0.016, 0.0008, 0.0016), vec3(0.0095, 0.00045, 0.00095), uLowCeiling) * cloud;
  // Stark cold overhead fluorescent ceiling haze along top corridor edge in Low Ceiling mode
  float ceilHaze = exp(-pow((vUv.y - 1.04) * 3.8, 2.0)) * exp(-pow((vUv.x - 0.5) * 1.45, 2.0));
  vec3 corridorFluoro = vec3(0.0042, 0.0068, 0.0092) * ceilHaze * uLowCeiling;
  vec3 organicBg = outerVoid + innerOxblood * mist + corridorFluoro;

  float breath = 0.92 + 0.08 * sin(uTime * 2.4);
  organicBg *= breath;

  // Linear-HDR equivalent of exact Manim #0A0D12 blackboard (after ACES + 1/2.2 gamma)
  vec3 manimBg = vec3(0.0022, 0.0034, 0.0056);
  vec3 col = mix(organicBg, manimBg, smoothstep(0.32, 0.92, uCrystallize));
  fragColor = vec4(col, 1.0);
}
`

export const OXBLOOD_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aMeta; // x = thickness, y = ao

uniform mat4 uViewProj;
uniform mat4 uModel;
uniform float uTime;
uniform float uBpm;
uniform float uCrystallize;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out float vPulse;
out float vThick;
out float vAo;

float cardiacPulse(float t, float bpm, float phaseOff) {
  float period = 60.0 / max(bpm, 30.0);
  float raw = (t - phaseOff) / period;
  float ph = raw - floor(raw);
  float d1 = (ph - 0.14) / 0.075;
  float d2 = (ph - 0.34) / 0.060;
  return min(1.0, exp(-d1 * d1) + 0.48 * exp(-d2 * d2));
}

void main() {
  vThick = aMeta.x;
  vAo = aMeta.y;

  vec3 baseWp = (uModel * vec4(aPos, 1.0)).xyz;
  float phase = clamp((baseWp.x + 2.3) * 0.12, 0.0, 0.6);
  float p = cardiacPulse(uTime, uBpm, phase);
  vPulse = p;

  // Subtle living peristalsis radial expansion along the artery wall
  float goo = 1.0 - uCrystallize;
  float swell = (0.055 * p + 0.015 * sin(baseWp.x * 6.5 - uTime * 2.5)) * min(aMeta.x, 0.14) * goo;
  vec3 displaced = aPos + aNormal * swell;

  vec4 wp = uModel * vec4(displaced, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(uModel) * aNormal);
  gl_Position = uViewProj * wp;
}
`

export const OXBLOOD_FS = `#version 300 es
precision highp float;

uniform vec3 uEye;
uniform float uTime;
uniform float uCrystallize;
uniform float uDepthAtten; // 0.0 = crisp foreground hero, 0.92 = out-of-focus background DOF plane
uniform float uOpacity;
uniform float uLowCeiling; // 0.0 = Studio Rim, 1.0 = stark cold overhead fluorescent Low Ceiling mode

in vec3 vWorldPos;
in vec3 vWorldNormal;
in float vPulse;
in float vThick;
in float vAo;

out vec4 fragColor;

const vec3 COL_BONE = vec3(0.97, 0.951, 0.912);

float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float noise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash31(i + vec3(1.0, 1.0, 1.0));
  return mix(
    mix(mix(n000, n100, u.x), mix(n010, n110, u.x), u.y),
    mix(mix(n001, n101, u.x), mix(n011, n111, u.x), u.y),
    u.z
  );
}

// Dense sparkling suspended ruby-scarlet & warm ruby-gold corpuscles refracted INSIDE the vessel lumen!
float evalCorpuscles(vec3 p, float scale, float densityThresh, float t) {
  vec3 q = p * scale + vec3(-t * 1.15, sin(p.x * 2.8 + t * 0.55) * 0.55, 0.0);
  vec3 cell = floor(q);
  vec3 f = fract(q) - 0.5;
  float h = hash31(cell);
  if (h < densityThresh) return 0.0;
  vec3 jitter = vec3(hash31(cell + 13.1), hash31(cell + 27.4), hash31(cell + 41.7)) - 0.5;
  float d = length(f - jitter * 0.54);
  float twinkle = 0.72 + 0.28 * sin(t * 4.5 + h * 40.0);
  return smoothstep(0.24, 0.025, d) * smoothstep(densityThresh, 0.99, h) * twinkle;
}

float ggxD(float ndh, float rough) {
  float a = rough * rough;
  float a2 = a * a;
  float d = (ndh * ndh) * (a2 - 1.0) + 1.0;
  return a2 / max(3.14159265 * d * d, 1e-4);
}

// Overhead low-ceiling wet studio strip-light reflections along slick animated arterial ridges!
float evalStripReflection(vec3 R, float targetY, float widthY, float dirBiasX) {
  float dy = (R.y - targetY) / widthY;
  float dx = (R.x - dirBiasX) * 0.85;
  float band = exp(-dy * dy - dx * dx * 0.35);
  return band * smoothstep(-0.15, 0.45, R.z + 0.25);
}

void main() {
  vec3 V = normalize(uEye - vWorldPos);
  vec3 N0 = normalize(vWorldNormal) * (gl_FrontFacing ? 1.0 : -1.0);

  // Smooth glossy biological membrane ripples (liquid film undulations, never sandpaper)
  float bumpField =
    noise3(vWorldPos * 4.8 + vec3(0.0, 0.0, uTime * 0.07)) * 0.74 +
    noise3(vWorldPos * 12.5 + vec3(uTime * 0.04, -uTime * 0.03, 0.0)) * 0.26;
  vec3 dpdx = dFdx(vWorldPos);
  vec3 dpdy = dFdy(vWorldPos);
  float dbdx = dFdx(bumpField);
  float dbdy = dFdy(bumpField);
  vec3 surfGrad = normalize(cross(dpdy, N0) * dbdx + cross(N0, dpdx) * dbdy + vec3(1e-5));
  float bumpStrength = mix(0.14, 0.03, uDepthAtten) * (1.0 - uCrystallize * 0.75);
  vec3 N = normalize(N0 - surfGrad * bumpStrength);

  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = pow(1.0 - ndv, 3.2);
  vec3 R = reflect(-V, N);

  // Extreme Beer-Lambert thickness contrast:
  // Outer thick vessel walls & dark hub somas absorb to pitch-glossy oxblood-obsidian (#100103 -> #2B0306),
  // while backlit inner arterial lumen & translucent blood ridges transmit deep liquid ruby!
  float thickFactor = smoothstep(0.038, 0.095, vThick);
  float collarMask = smoothstep(0.32, 0.82, vAo);
  float optDepth = mix(3.4, 0.62, pow(ndv, 2.25) * thickFactor * (0.28 + 0.72 * collarMask));
  vec3 beerLambert = exp(-optDepth * vec3(0.52, 5.4, 5.0));

  vec3 oxbloodBlack = mix(vec3(0.0020, 0.00016, 0.00032), vec3(0.0008, 0.00006, 0.00014), uLowCeiling);
  vec3 oxbloodWall = mix(vec3(0.013, 0.00055, 0.0010), vec3(0.0075, 0.00028, 0.00055), uLowCeiling);
  vec3 rubyCore = vec3(0.24, 0.0042, 0.0058) * beerLambert;

  float backGlow = pow(ndv, 2.30) * thickFactor * (0.28 + 0.72 * collarMask) * (0.58 + 0.42 * vPulse);
  vec3 bodyCol = mix(oxbloodBlack, oxbloodWall, pow(ndv, 1.15) * (0.40 + 0.60 * vAo));
  bodyCol = mix(bodyCol, rubyCore, backGlow * mix(0.94, 0.78, uLowCeiling) * (1.0 - uDepthAtten * 0.85));

  // Low Ceiling backlit translucent ruby-crimson glow specifically on thin tendrils & vessel edges!
  float thinMask = 1.0 - smoothstep(0.016, 0.072, vThick);
  float thinRubyEdge =
    (thinMask * (0.35 + 0.65 * pow(1.0 - ndv, 1.65)) + pow(1.0 - ndv, 2.4) * thickFactor * 0.55)
    * uLowCeiling * (1.0 - uDepthAtten * 0.78) * (0.65 + 0.35 * vPulse);
  vec3 thinRubyGlow = vec3(0.46, 0.012, 0.018) * thinRubyEdge;

  // 3-layer parallax-refracted dense shimmering ruby-scarlet & warm ruby-gold internal corpuscles
  // Strictly inside the translucent vessel core (NdotV > 0.45)!
  vec3 pIn1 = vWorldPos - V * 0.032;
  vec3 pIn2 = vWorldPos - V * 0.068 + vec3(1.9, -2.1, 0.7);
  vec3 pIn3 = vWorldPos - V * 0.105 + vec3(-2.7, 1.4, -1.2);
  float cRuby = evalCorpuscles(pIn1, 44.0, 0.48, uTime);
  float cAmber = evalCorpuscles(pIn2, 54.0, 0.62, uTime * 0.82);
  float cGold = evalCorpuscles(pIn3, 66.0, 0.78, uTime * 0.65);

  float corpMask =
    smoothstep(0.45, 0.86, ndv) * thickFactor * collarMask * (1.0 - uDepthAtten * 0.95) * (1.0 - uCrystallize * 0.85);
  vec3 corpCol =
    vec3(1.15, 0.06, 0.04) * cRuby * 1.95 +
    vec3(1.25, 0.34, 0.075) * cAmber * 1.75 +
    vec3(1.45, 0.76, 0.42) * cGold * 1.65;

  // High-contrast macro darkroom studio lighting: elongated overhead low-ceiling softbox + crisp rim strip
  vec3 Lkey = normalize(vec3(-0.22, 0.86, 0.46));
  vec3 Lsoft = normalize(vec3(0.38, 0.72, 0.58));
  vec3 Lrim = normalize(vec3(-0.78, 0.22, 0.58));
  vec3 Lbot = normalize(vec3(0.08, -0.82, 0.44));

  vec3 Hkey = normalize(Lkey + V);
  vec3 Hsoft = normalize(Lsoft + V);
  vec3 Hrim = normalize(Lrim + V);

  float ndlKey = max(dot(N, Lkey), 0.0);
  float ndlSoft = max(dot(N, Lsoft), 0.0);
  float ndlBot = max(dot(N, Lbot), 0.0);
  float ndhKey = max(dot(N, Hkey), 0.0);
  float ndhSoft = max(dot(N, Hsoft), 0.0);
  float ndhRim = max(dot(N, Hrim), 0.0);

  // Razor-sharp wet clearcoat + overhead low-ceiling strip-light specular ribbons (triggers selective HDR bloom!)
  float roughSharp = mix(mix(0.026, 0.019, uLowCeiling), 0.24, uDepthAtten);
  float roughWet = mix(0.092, 0.34, uDepthAtten);
  float specSharp =
    ggxD(ndhKey, roughSharp) * mix(0.23, 0.29, uLowCeiling) +
    ggxD(ndhSoft, roughSharp * 1.15) * 0.16 +
    ggxD(ndhRim, roughSharp * 1.35) * 0.065;
  float specWet =
    ggxD(ndhKey, roughWet) * 0.055 +
    ggxD(ndhSoft, roughWet) * 0.042;

  float stripMain = evalStripReflection(R, mix(0.74, 0.79, uLowCeiling), mix(mix(0.09, 0.048, uLowCeiling), 0.35, uDepthAtten), mix(-0.15, 0.0, uLowCeiling));
  float stripBack = evalStripReflection(R, mix(0.48, 0.56, uLowCeiling), mix(mix(0.07, 0.038, uLowCeiling), 0.30, uDepthAtten), mix(0.45, 0.02, uLowCeiling));
  float stripRibbon = (stripMain * mix(0.92, 2.35, uLowCeiling) + stripBack * mix(0.48, 1.18, uLowCeiling)) * (0.28 + 0.72 * fresnel);

  // Crisp grazing wet Fresnel rim sheen outlining dark obsidian-oxblood silhouettes
  float topBias = smoothstep(-0.45, 0.65, N.y + 0.35);
  vec3 fluoroCool = vec3(0.84, 0.94, 1.0);
  vec3 specTint = mix(mix(vec3(1.0, 0.96, 0.97), COL_BONE, 0.55), fluoroCool, uLowCeiling * 0.85);
  vec3 rimSheen = mix(vec3(0.28, 0.045, 0.065), mix(COL_BONE, fluoroCool, uLowCeiling * 0.8), fresnel * 0.84)
    * fresnel * (0.38 + 0.62 * topBias) * mix(mix(0.95, 1.25, uLowCeiling), 0.12, uDepthAtten);

  vec3 lit =
    bodyCol * (0.22 + 0.78 * ndlKey + 0.36 * ndlSoft + 0.18 * ndlBot) * (0.35 + 0.65 * vAo)
    + thinRubyGlow
    + corpCol * corpMask
    + specTint * (specSharp + specWet + stripRibbon) * mix(1.0, 0.08, uDepthAtten) * (0.45 + 0.55 * vAo)
    + rimSheen;

  // Warm dark-crimson atmospheric DOF depth attenuation for distant background vascular planes
  vec3 fogCol = mix(vec3(0.014, 0.0018, 0.0030), vec3(0.006, 0.0010, 0.0020), uLowCeiling);
  lit = mix(lit, fogCol, uDepthAtten * 0.84);

  // Silky darkroom vignette (deepens into stark corridor falloff in Low Ceiling mode!)
  float vigOuter = mix(3.55, 3.05, uLowCeiling);
  float vigInner = mix(1.75, 1.25, uLowCeiling);
  float edgeFade = smoothstep(vigOuter, vigInner, length(vWorldPos.xy * vec2(0.84, 1.06)));
  float tipSilk = smoothstep(0.0050, 0.014, vThick);
  lit *= (mix(0.10, 0.035, uLowCeiling) + mix(0.90, 0.965, uLowCeiling) * edgeFade) * (0.35 + 0.65 * tipSilk);

  // Output linear HDR directly into Gl3dEngine's selective half-res bloom + ACES filmic tonemap!
  float outAlpha = uOpacity * (0.28 + 0.72 * tipSilk) * (1.0 - uDepthAtten * 0.24);
  fragColor = vec4(lit, outAlpha);
}
`

export const MUCUS_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aMeta;

uniform mat4 uViewProj;
uniform mat4 uModel;

out vec3 vWorldPos;
out vec3 vWorldNormal;

void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(uModel) * aNormal);
  gl_Position = uViewProj * wp;
}
`

export const MUCUS_FS = `#version 300 es
precision highp float;

uniform vec3 uEye;
uniform float uOpacity;
uniform float uLowCeiling;

in vec3 vWorldPos;
in vec3 vWorldNormal;

out vec4 fragColor;

const vec3 COL_BONE = vec3(0.97, 0.951, 0.912);

void main() {
  vec3 V = normalize(uEye - vWorldPos);
  vec3 N = normalize(vWorldNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
  float fresnel = pow(1.0 - ndv, 1.9);
  float rimSharp = pow(1.0 - ndv, 3.4);

  vec3 L1 = normalize(vec3(-0.24, 0.86, 0.48));
  vec3 L2 = normalize(vec3(0.62, 0.52, 0.58));
  vec3 L3 = normalize(vec3(0.0, 0.25, 0.96));
  vec3 H1 = normalize(L1 + V);
  vec3 H2 = normalize(L2 + V);
  vec3 H3 = normalize(L3 + V);

  // Razor-sharp wet-glass pinpoint specular catchlights on clear liquid filaments & droplets (linear HDR)
  float spec =
    pow(max(dot(N, H1), 0.0), 96.0) * mix(3.8, 4.8, uLowCeiling) +
    pow(max(dot(N, H2), 0.0), 54.0) * 2.2 +
    pow(max(dot(N, H3), 0.0), 140.0) * 1.5;

  // Clear liquid-glass Fresnel: nearly transparent dark-ruby interior + cool-bone / fluorescent rim catchlights!
  vec3 innerTint = vec3(0.035, 0.004, 0.006);
  vec3 rimGlass = mix(vec3(0.86, 0.84, 0.90), vec3(0.82, 0.94, 1.0), uLowCeiling);
  vec3 specCol = mix(COL_BONE, vec3(0.88, 0.96, 1.0), uLowCeiling);
  vec3 col = mix(innerTint, rimGlass, fresnel * 0.92) + specCol * (spec + rimSharp * 0.55);
  float alpha = clamp((0.05 + 0.82 * fresnel + spec * 0.65) * uOpacity, 0.0, 0.96);
  fragColor = vec4(col, alpha);
}
`
