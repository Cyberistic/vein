import { useEffect, useRef, type MutableRefObject } from 'react'
import type { SynthTelemetry } from '../synth/types'

interface BloodFluidBackdropProps {
  readonly enabled: boolean
  readonly telemetryRef: MutableRefObject<SynthTelemetry>
  readonly pulseStampRef: MutableRefObject<number>
}

const VS = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID == 1) ? 3.0 : -1.0, (gl_VertexID == 2) ? 3.0 : -1.0);
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`

const FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform float uTime;
uniform float uSubBass;
uniform float uRms;
uniform float uPulseAge;
uniform vec2 uRes;

const vec3 COL_OBS     = vec3(0.028, 0.030, 0.038);
const vec3 COL_WINE    = vec3(0.145, 0.014, 0.036);
const vec3 COL_ARTERIA = vec3(0.760, 0.085, 0.175);
const vec3 COL_AMBER   = vec3(0.941, 0.675, 0.373);
const vec3 COL_SPEC    = vec3(0.985, 0.945, 0.895);

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.53);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = rot * p * 2.04 + vec2(0.13, -0.17);
    a *= 0.48;
  }
  return v;
}

float heightAt(vec2 p) {
  float r = length(p);
  vec2 warp = vec2(
    fbm(p * 1.45 + vec2(uTime * 0.11, -uTime * 0.08)),
    fbm(p * 1.45 + vec2(-uTime * 0.09, uTime * 0.13) + 4.2)
  );
  float viscous = fbm(p * 2.1 + warp * 1.35);
  float veinRidge = 1.0 - abs(viscous * 2.0 - 1.0);
  veinRidge = pow(clamp(veinRidge, 0.0, 1.0), 2.4);

  float subRing = sin(r * 10.5 - uTime * 3.4) * exp(-r * 1.1) * (0.20 + uSubBass * 1.25);
  float kickRing = exp(-pow((r - uPulseAge * 1.35) * 6.8, 2.0)) * exp(-uPulseAge * 2.0) * (0.32 + uRms * 1.05);
  return viscous * 0.55 + veinRidge * 0.42 + subRing * 0.34 + kickRing * 0.62;
}

void main() {
  vec2 aspect = vec2(uRes.x / max(uRes.y, 1.0), 1.0);
  vec2 p = (vUv - 0.5) * 2.0 * aspect;

  float eps = 0.012;
  float hC = heightAt(p);
  float hX = heightAt(p + vec2(eps, 0.0));
  float hY = heightAt(p + vec2(0.0, eps));
  vec3 N = normalize(vec3((hC - hX) * 7.8, (hC - hY) * 7.8, 1.0));
  vec3 V = normalize(vec3(0.0, -0.25, 1.0));

  // Dual studio softboxes (cool top-left key + warm amber rim right)
  vec3 L1 = normalize(vec3(-0.55, 0.68, 0.58));
  vec3 L2 = normalize(vec3(0.62, -0.35, 0.62));
  vec3 H1 = normalize(L1 + V);
  vec3 H2 = normalize(L2 + V);

  float depth = max(0.32, 2.55 - hC * 1.38 - uSubBass * 0.55);
  vec3 beer = exp(-depth * vec3(0.42, 4.15, 5.25));

  vec3 col = mix(COL_OBS, COL_WINE, 0.68);
  col += COL_ARTERIA * beer * (0.36 + uSubBass * 0.46);
  col += COL_AMBER * smoothstep(0.54, 1.05, hC) * (0.09 + uRms * 0.22);

  // Glossy liquid-blood specular & Fresnel rim
  float spec1 = pow(max(dot(N, H1), 0.0), 96.0) * (0.48 + uSubBass * 0.42);
  float spec2 = pow(max(dot(N, H2), 0.0), 54.0) * 0.22;
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.6) * 0.24;
  col += COL_SPEC * spec1 + COL_AMBER * spec2 + COL_ARTERIA * fresnel * 0.4;

  // Delicate satin studio micro-dot matrix on the dark backdrop
  vec2 dotGrid = fract(gl_FragCoord.xy / 22.0) - 0.5;
  float dotMask = smoothstep(0.11, 0.04, length(dotGrid));
  col += vec3(0.35, 0.46, 0.54) * dotMask * 0.085;

  // Studio vignette
  float vig = smoothstep(1.95, 0.22, length(p));
  col = mix(COL_OBS, col, 0.28 + 0.72 * vig);
  fragColor = vec4(col, 1.0);
}
`

export function BloodFluidBackdrop({ enabled, telemetryRef, pulseStampRef }: BloodFluidBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    if (!enabled) return
    const canvas = canvasRef.current
    if (!canvas) return
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false })
    if (!gl) return

    const compile = (type: number, src: string): WebGLShader | null => {
      const s = gl.createShader(type)
      if (!s) return null
      gl.shaderSource(s, src)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        gl.deleteShader(s)
        return null
      }
      return s
    }

    const vs = compile(gl.VERTEX_SHADER, VS)
    const fs = compile(gl.FRAGMENT_SHADER, FS)
    if (!vs || !fs) return
    const prog = gl.createProgram()
    if (!prog) return
    gl.attachShader(prog, vs)
    gl.attachShader(prog, fs)
    gl.linkProgram(prog)
    gl.deleteShader(vs)
    gl.deleteShader(fs)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog)
      return
    }

    const vao = gl.createVertexArray()
    const uTime = gl.getUniformLocation(prog, 'uTime')
    const uSubBass = gl.getUniformLocation(prog, 'uSubBass')
    const uRms = gl.getUniformLocation(prog, 'uRms')
    const uPulseAge = gl.getUniformLocation(prog, 'uPulseAge')
    const uRes = gl.getUniformLocation(prog, 'uRes')

    const resize = (): void => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
      const w = Math.max(1, Math.floor(canvas.clientWidth * dpr * 0.75))
      const h = Math.max(1, Math.floor(canvas.clientHeight * dpr * 0.75))
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(canvas)

    let rafId = 0
    const t0 = performance.now()
    const render = (now: number): void => {
      rafId = requestAnimationFrame(render)
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.useProgram(prog)
      gl.bindVertexArray(vao)
      const tSec = (now - t0) * 0.001
      const rms = telemetryRef.current.rms
      const pulseAge = Math.max(0, (now - pulseStampRef.current) * 0.001)
      gl.uniform1f(uTime, tSec)
      gl.uniform1f(uSubBass, rms.subBass)
      gl.uniform1f(uRms, (rms.masterL + rms.masterR) * 0.5)
      gl.uniform1f(uPulseAge, pulseAge)
      gl.uniform2f(uRes, canvas.width, canvas.height)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    rafId = requestAnimationFrame(render)

    return () => {
      cancelAnimationFrame(rafId)
      ro.disconnect()
      gl.deleteVertexArray(vao)
      gl.deleteProgram(prog)
    }
  }, [enabled, telemetryRef, pulseStampRef])

  if (!enabled) return null
  return <canvas ref={canvasRef} className="blood-backdrop-canvas" aria-hidden="true" />
}
