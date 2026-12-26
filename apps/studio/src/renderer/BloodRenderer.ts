// Self-contained 120 FPS WebGL2 3D Tilted Sloshing-in-Blood Renderer + synchronized 2D label overlay.

import {
  CURSOR_STRIDE,
  DrawListView,
  EDGE_STRIDE,
  FluidImpulse,
  NODE_STRIDE,
  NodeShape,
  unpackShapeFlag,
} from "../engine/bridge";
import { Camera3D } from "../engine/camera3d";
import { BloodShaderParams } from "../engine/worlds";
import {
  BLOOD_SURFACE_FS,
  buildBloodSurfaceFs,
  CURSOR_FS,
  CURSOR_VS,
  DEFAULT_SURFACE_GLSL_SNIPPET,
  FLUID_STEP_FS,
  FULLSCREEN_VS,
  GRAIN_FS,
  GRAIN_VS,
  NODE_FS,
  NODE_VS,
  WIRE_FS,
  WIRE_VS,
} from "./shaders";

const FLUID_RES = 256;
const GRAIN_COUNT = 1024;
const WIRE_SEGMENTS = 24;
const LED_BIT_MASKS: readonly bigint[] = Array.from({ length: 64 }, (_, i) => 1n << BigInt(i));

interface ProgramLocs {
  readonly prog: WebGLProgram;
  readonly u: Record<string, WebGLUniformLocation | null>;
}

export interface SurfaceCompileStatus {
  readonly ok: boolean;
  readonly compileMs: number;
  readonly error: string | null;
  readonly compileCount: number;
  readonly recompiled: boolean;
}

const SURFACE_UNIFORMS = [
  "uFluid", "uInvViewProj", "uEyeLocal", "uGridBounds", "uCamMod", "uGridScale",
  "uTime", "uAbsorption", "uSpecularBone", "uRippleScale", "uBloodBlend",
] as const;

export class BloodRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly labelCtx: CanvasRenderingContext2D;
  private readonly fluidProg: ProgramLocs;
  private surfaceProg: ProgramLocs;
  private lastSurfaceSnippet = DEFAULT_SURFACE_GLSL_SNIPPET;
  private surfaceCompileCount = 1;
  private lastSurfaceCompileMs = 0;
  private readonly nodeProg: ProgramLocs;
  private readonly wireProg: ProgramLocs;
  private readonly grainProg: ProgramLocs;
  private readonly cursorProg: ProgramLocs;

  // Scratch f64->f32 camera-relative rebased upload buffers (eliminates vertex jitter at 10^12x zoom!)
  private nodeUploadBuf = new Float32Array(2048 * NODE_STRIDE);
  private edgeUploadBuf = new Float32Array(4096 * EDGE_STRIDE);

  private readonly emptyVao: WebGLVertexArrayObject;
  private readonly nodeVao: WebGLVertexArrayObject;
  private readonly nodeVb: WebGLBuffer;
  private readonly nodeIb: WebGLBuffer;
  private readonly nodeInstBuf: WebGLBuffer;
  private nodeInstCapBytes = 0;
  private readonly wireVao: WebGLVertexArrayObject;
  private readonly wireVb: WebGLBuffer;
  private readonly wireInstBuf: WebGLBuffer;
  private wireInstCapBytes = 0;
  private readonly grainVao: WebGLVertexArrayObject;
  private readonly grainVb: WebGLBuffer;
  private readonly cursorVao: WebGLVertexArrayObject;
  private readonly cursorInstBuf: WebGLBuffer;
  private cursorInstCapBytes = 0;

  private readonly metaByKey = new Map<number, DrawListView["labels"][number]>();

  private readonly fluidTex: [WebGLTexture, WebGLTexture];
  private readonly fluidFbo: [WebGLFramebuffer, WebGLFramebuffer];
  private ping = 0;

  private readonly impPosRad = new Float32Array(16 * 4);
  private readonly impVel = new Float32Array(16 * 2);
  private readonly obsRects = new Float32Array(24 * 4);
  private readonly boxIndexCount = 36;
  private readonly wireVertCount = (WIRE_SEGMENTS + 1) * 2;

  constructor(glCanvas: HTMLCanvasElement, labelCanvas: HTMLCanvasElement) {
    const gl = glCanvas.getContext("webgl2", {
      antialias: true,
      alpha: false,
      depth: true,
      powerPreference: "high-performance",
    });
    if (!gl) {
      throw new Error("vein: WebGL2 context unavailable on this browser/GPU");
    }
    const ctx2d = labelCanvas.getContext("2d");
    if (!ctx2d) {
      throw new Error("vein: 2D overlay canvas context unavailable");
    }
    this.gl = gl;
    this.labelCtx = ctx2d;

    // Enable float/half-float render targets if available
    const hasFloatFbo = Boolean(gl.getExtension("EXT_color_buffer_float"));
    const hasHalfFbo = Boolean(gl.getExtension("EXT_color_buffer_half_float"));
    gl.getExtension("OES_texture_float_linear");
    gl.getExtension("OES_texture_half_float_linear");

    this.fluidProg = createProgram(gl, FULLSCREEN_VS, FLUID_STEP_FS, [
      "uPrev", "uTexel", "uDt", "uViscosity", "uRippleScale", "uTime",
      "uGridBounds", "uImpulseCount", "uImpPosRad", "uImpVel", "uObsCount", "uObsRects",
    ]);
    this.surfaceProg = createProgram(gl, FULLSCREEN_VS, BLOOD_SURFACE_FS, SURFACE_UNIFORMS);
    this.nodeProg = createProgram(gl, NODE_VS, NODE_FS, [
      "uViewProj", "uCamCenter", "uGridBounds", "uFluid", "uBuoyancyGain",
      "uEyeLocal", "uSpecularBone", "uBloodBlend",
    ]);
    this.wireProg = createProgram(gl, WIRE_VS, WIRE_FS, ["uViewProj", "uCamCenter", "uWorldSpan"]);
    this.grainProg = createProgram(gl, GRAIN_VS, GRAIN_FS, [
      "uViewProj", "uGridBounds", "uFluid", "uTime", "uGrainDensity",
    ]);
    this.cursorProg = createProgram(gl, CURSOR_VS, CURSOR_FS, ["uViewProj", "uCamCenter"]);

    this.emptyVao = must(gl.createVertexArray(), "emptyVao");

    // 1. Ping-pong 256x256 blood heightfield FBOs
    const internalFmt = hasFloatFbo || hasHalfFbo ? gl.RGBA16F : gl.RGBA8;
    const texType = hasFloatFbo || hasHalfFbo ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    const t0 = createFluidTexture(gl, FLUID_RES, internalFmt, texType);
    const t1 = createFluidTexture(gl, FLUID_RES, internalFmt, texType);
    this.fluidTex = [t0, t1];
    this.fluidFbo = [createFbo(gl, t0), createFbo(gl, t1)];

    // 2. Instanced 3D beveled slab VAO
    const { vao: nVao, vb: nVb, ib: nIb, instBuf: nInst } = createNodeVao(gl);
    this.nodeVao = nVao;
    this.nodeVb = nVb;
    this.nodeIb = nIb;
    this.nodeInstBuf = nInst;

    // 3. Instanced cubic Bezier wire strip VAO
    const { vao: wVao, vb: wVb, instBuf: wInst } = createWireVao(gl, WIRE_SEGMENTS);
    this.wireVao = wVao;
    this.wireVb = wVb;
    this.wireInstBuf = wInst;

    // 4. Ink grain stipple VAO
    const { vao: gVao, vb: gVb } = createGrainVao(gl, GRAIN_COUNT);
    this.grainVao = gVao;
    this.grainVb = gVb;

    // 5. 2,000-cursor GPU VAO
    const { vao: cVao, instBuf: cInst } = createCursorVao(gl);
    this.cursorVao = cVao;
    this.cursorInstBuf = cInst;
  }

  /** D3 Real Live GLSL Dispatch: dynamically recompile & swap the live WebGL2 blood surface shader! */
  public recompileSurfaceShader(customSnippet: string): SurfaceCompileStatus {
    if (customSnippet === this.lastSurfaceSnippet) {
      return {
        ok: true,
        compileMs: this.lastSurfaceCompileMs,
        error: null,
        compileCount: this.surfaceCompileCount,
        recompiled: false,
      };
    }
    const t0 = performance.now();
    try {
      const nextFs = buildBloodSurfaceFs(customSnippet);
      const nextProg = createProgram(this.gl, FULLSCREEN_VS, nextFs, SURFACE_UNIFORMS);
      const oldProg = this.surfaceProg.prog;
      this.surfaceProg = nextProg;
      this.gl.deleteProgram(oldProg);
      this.lastSurfaceSnippet = customSnippet;
      this.surfaceCompileCount += 1;
      this.lastSurfaceCompileMs = performance.now() - t0;
      return {
        ok: true,
        compileMs: this.lastSurfaceCompileMs,
        error: null,
        compileCount: this.surfaceCompileCount,
        recompiled: true,
      };
    } catch (err) {
      return {
        ok: false,
        compileMs: performance.now() - t0,
        error: err instanceof Error ? err.message : String(err),
        compileCount: this.surfaceCompileCount,
        recompiled: false,
      };
    }
  }

  public resize(cssW: number, cssH: number, dpr: number): void {
    const pw = Math.max(1, Math.floor(cssW * dpr));
    const ph = Math.max(1, Math.floor(cssH * dpr));
    const glCanvas = this.gl.canvas as HTMLCanvasElement;
    if (glCanvas.width !== pw || glCanvas.height !== ph) {
      glCanvas.width = pw;
      glCanvas.height = ph;
    }
    const lCanvas = this.labelCtx.canvas;
    if (lCanvas.width !== pw || lCanvas.height !== ph) {
      lCanvas.width = pw;
      lCanvas.height = ph;
    }
  }

  public renderFrame(
    dt: number,
    time: number,
    camera: Camera3D,
    drawList: DrawListView,
    impulses: readonly FluidImpulse[],
    params: BloodShaderParams,
    dpr: number,
    bloodBlend = 1.0,
    cinchLasso: { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number } | null = null,
  ): void {
    const gl = this.gl;
    const mats = camera.matrices();
    const span = mats.worldHalfSpan;
    const gridMinX = -span;
    const gridMinY = -span;
    const gridSize = span * 2;

    // --- PASS 1: Step 256x256 Viscous Blood Heightfield (skipped when 2D Normal!) ---
    if (bloodBlend > 0.01) {
      const impCount = Math.min(16, impulses.length);
      for (let i = 0; i < impCount; i += 1) {
        const imp = impulses[i]!;
        this.impPosRad[i * 4 + 0] = imp.x - camera.cx;
        this.impPosRad[i * 4 + 1] = imp.y - camera.cy;
        this.impPosRad[i * 4 + 2] = imp.radius;
        this.impPosRad[i * 4 + 3] = imp.strength;
        this.impVel[i * 2 + 0] = imp.vx;
        this.impVel[i * 2 + 1] = imp.vy;
      }

      const obsCount = Math.min(24, drawList.nodeCount);
      for (let i = 0; i < obsCount; i += 1) {
        const o64 = i * 4;
        const x = drawList.nodeRect64[o64 + 0]! - camera.cx;
        const y = drawList.nodeRect64[o64 + 1]! - camera.cy;
        const w = drawList.nodeRect64[o64 + 2]!;
        const h = drawList.nodeRect64[o64 + 3]!;
        this.obsRects[i * 4 + 0] = x;
        this.obsRects[i * 4 + 1] = y;
        this.obsRects[i * 4 + 2] = x + w;
        this.obsRects[i * 4 + 3] = y + h;
      }

      const srcIdx = this.ping;
      const dstIdx = 1 - this.ping;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fluidFbo[dstIdx]!);
      gl.viewport(0, 0, FLUID_RES, FLUID_RES);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.useProgram(this.fluidProg.prog);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.fluidTex[srcIdx]!);
      gl.uniform1i(this.fluidProg.u["uPrev"]!, 0);
      gl.uniform2f(this.fluidProg.u["uTexel"]!, 1 / FLUID_RES, 1 / FLUID_RES);
      gl.uniform1f(this.fluidProg.u["uDt"]!, Math.min(dt, 0.016));
      gl.uniform1f(this.fluidProg.u["uViscosity"]!, params.viscosity);
      gl.uniform1f(this.fluidProg.u["uRippleScale"]!, params.rippleStrength);
      gl.uniform1f(this.fluidProg.u["uTime"]!, time);
      gl.uniform4f(this.fluidProg.u["uGridBounds"]!, gridMinX, gridMinY, gridSize, gridSize);
      gl.uniform1i(this.fluidProg.u["uImpulseCount"]!, impCount);
      gl.uniform4fv(this.fluidProg.u["uImpPosRad"]!, this.impPosRad);
      gl.uniform2fv(this.fluidProg.u["uImpVel"]!, this.impVel);
      gl.uniform1i(this.fluidProg.u["uObsCount"]!, obsCount);
      gl.uniform4fv(this.fluidProg.u["uObsRects"]!, this.obsRects);
      gl.bindVertexArray(this.emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.ping = dstIdx;
    }

    // --- PASS 2: Fullscreen Surface (2D Normal Clean Grid <-> 3D Blood Surface) ---
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
    gl.clearColor(0.0392, 0.0392, 0.0392, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);

    // Adaptive power-of-two grid scale with exact f64 modulo camera offset (zero wobble at 10^12x!)
    const gridScale = Math.pow(2, Math.floor(Math.log2(Math.max(gridSize * 0.045, 1e-8))));
    const bloodStep = gridScale * 2.0;
    const camModX = ((camera.cx % bloodStep) + bloodStep) % bloodStep;
    const camModY = ((camera.cy % bloodStep) + bloodStep) % bloodStep;

    gl.useProgram(this.surfaceProg.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fluidTex[this.ping]!);
    gl.uniform1i(this.surfaceProg.u["uFluid"]!, 0);
    gl.uniformMatrix4fv(this.surfaceProg.u["uInvViewProj"]!, false, mats.invViewProj);
    gl.uniform3f(this.surfaceProg.u["uEyeLocal"]!, mats.eyeLocalX, mats.eyeLocalY, mats.eyeLocalZ);
    gl.uniform4f(this.surfaceProg.u["uGridBounds"]!, gridMinX, gridMinY, gridSize, gridSize);
    gl.uniform2f(this.surfaceProg.u["uCamMod"]!, camModX, camModY);
    gl.uniform1f(this.surfaceProg.u["uGridScale"]!, gridScale);
    gl.uniform1f(this.surfaceProg.u["uTime"]!, time);
    gl.uniform1f(this.surfaceProg.u["uAbsorption"]!, params.absorption);
    gl.uniform1f(this.surfaceProg.u["uSpecularBone"]!, params.specularBone);
    gl.uniform1f(this.surfaceProg.u["uRippleScale"]!, params.rippleStrength);
    gl.uniform1f(this.surfaceProg.u["uBloodBlend"]!, bloodBlend);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // --- PASS 3: Velocity-Stretched Crimson Ink Grains (3D Blood mode) ---
    if (params.grainDensity > 0.01 && bloodBlend > 0.05) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.useProgram(this.grainProg.prog);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.fluidTex[this.ping]!);
      gl.uniform1i(this.grainProg.u["uFluid"]!, 0);
      gl.uniformMatrix4fv(this.grainProg.u["uViewProj"]!, false, mats.viewProj);
      gl.uniform4f(this.grainProg.u["uGridBounds"]!, gridMinX, gridMinY, gridSize, gridSize);
      gl.uniform1f(this.grainProg.u["uTime"]!, time);
      gl.uniform1f(this.grainProg.u["uGrainDensity"]!, params.grainDensity * bloodBlend);
      gl.bindVertexArray(this.grainVao);
      gl.drawArrays(gl.POINTS, 0, GRAIN_COUNT);
    }

    // --- PASS 4: Instanced Multi-Shape SDF Node Slabs (exact f64 -> f32 camera-local rebasing!) ---
    if (drawList.nodeCount > 0) {
      const neededWords = drawList.nodeCount * NODE_STRIDE;
      if (this.nodeUploadBuf.length < neededWords) {
        this.nodeUploadBuf = new Float32Array(neededWords * 2);
      }
      this.nodeUploadBuf.set(drawList.nodeF32.subarray(0, neededWords));
      for (let i = 0; i < drawList.nodeCount; i += 1) {
        const o = i * NODE_STRIDE;
        const o64 = i * 4;
        this.nodeUploadBuf[o + 0] = drawList.nodeRect64[o64 + 0]! - camera.cx;
        this.nodeUploadBuf[o + 1] = drawList.nodeRect64[o64 + 1]! - camera.cy;
        this.nodeUploadBuf[o + 2] = drawList.nodeRect64[o64 + 2]!;
        this.nodeUploadBuf[o + 3] = drawList.nodeRect64[o64 + 3]!;
      }

      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.nodeProg.prog);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.fluidTex[this.ping]!);
      gl.uniform1i(this.nodeProg.u["uFluid"]!, 0);
      gl.uniformMatrix4fv(this.nodeProg.u["uViewProj"]!, false, mats.viewProj);
      gl.uniform2f(this.nodeProg.u["uCamCenter"]!, 0, 0);
      gl.uniform4f(this.nodeProg.u["uGridBounds"]!, gridMinX, gridMinY, gridSize, gridSize);
      gl.uniform1f(this.nodeProg.u["uBuoyancyGain"]!, params.rippleStrength);
      gl.uniform3f(this.nodeProg.u["uEyeLocal"]!, mats.eyeLocalX, mats.eyeLocalY, mats.eyeLocalZ);
      gl.uniform1f(this.nodeProg.u["uSpecularBone"]!, params.specularBone);
      gl.uniform1f(this.nodeProg.u["uBloodBlend"]!, bloodBlend);

      this.nodeInstCapBytes = uploadStreamBuffer(
        gl,
        this.nodeInstBuf,
        this.nodeUploadBuf.subarray(0, neededWords),
        this.nodeInstCapBytes,
      );
      gl.bindVertexArray(this.nodeVao);
      gl.drawElementsInstanced(gl.TRIANGLES, this.boxIndexCount, gl.UNSIGNED_SHORT, 0, drawList.nodeCount);
    }

    // --- PASS 5: Instanced Cubic Bezier Arterial Signal Wires (exact f64 -> f32 camera-local rebasing!) ---
    if (drawList.edgeCount > 0) {
      const neededWords = drawList.edgeCount * EDGE_STRIDE;
      if (this.edgeUploadBuf.length < neededWords) {
        this.edgeUploadBuf = new Float32Array(neededWords * 2);
      }
      this.edgeUploadBuf.set(drawList.edgeF32.subarray(0, neededWords));
      for (let i = 0; i < drawList.edgeCount; i += 1) {
        const o = i * EDGE_STRIDE;
        const o64 = i * 8;
        this.edgeUploadBuf[o + 0] = drawList.edgePts64[o64 + 0]! - camera.cx;
        this.edgeUploadBuf[o + 1] = drawList.edgePts64[o64 + 1]! - camera.cy;
        this.edgeUploadBuf[o + 2] = drawList.edgePts64[o64 + 2]! - camera.cx;
        this.edgeUploadBuf[o + 3] = drawList.edgePts64[o64 + 3]! - camera.cy;
        this.edgeUploadBuf[o + 4] = drawList.edgePts64[o64 + 4]! - camera.cx;
        this.edgeUploadBuf[o + 5] = drawList.edgePts64[o64 + 5]! - camera.cy;
        this.edgeUploadBuf[o + 6] = drawList.edgePts64[o64 + 6]! - camera.cx;
        this.edgeUploadBuf[o + 7] = drawList.edgePts64[o64 + 7]! - camera.cy;
      }

      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.useProgram(this.wireProg.prog);
      gl.uniformMatrix4fv(this.wireProg.u["uViewProj"]!, false, mats.viewProj);
      gl.uniform2f(this.wireProg.u["uCamCenter"]!, 0, 0);
      gl.uniform1f(this.wireProg.u["uWorldSpan"]!, gridSize);
      this.wireInstCapBytes = uploadStreamBuffer(
        gl,
        this.wireInstBuf,
        this.edgeUploadBuf.subarray(0, neededWords),
        this.wireInstCapBytes,
      );
      gl.bindVertexArray(this.wireVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, this.wireVertCount, drawList.edgeCount);
      gl.depthMask(true);
    }

    // --- PASS 6: 2,000-Editor GPU Cursor Swarm ---
    if (drawList.cursorCount > 0) {
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.cursorProg.prog);
      gl.uniformMatrix4fv(this.cursorProg.u["uViewProj"]!, false, mats.viewProj);
      gl.uniform2f(this.cursorProg.u["uCamCenter"]!, camera.cx, camera.cy);
      this.cursorInstCapBytes = uploadStreamBuffer(
        gl,
        this.cursorInstBuf,
        drawList.cursorF32.subarray(0, drawList.cursorCount * CURSOR_STRIDE),
        this.cursorInstCapBytes,
      );
      gl.bindVertexArray(this.cursorVao);
      gl.drawArrays(gl.POINTS, 0, drawList.cursorCount);
    }

    // --- PASS 7: Synchronized Crisp Typography, Verlet Ropes, Circular Pins & Cinch Lasso ---
    this.drawOverlay2d(camera, drawList, dpr, bloodBlend, cinchLasso);
  }

  private drawOverlay2d(
    camera: Camera3D,
    drawList: DrawListView,
    dpr: number,
    bloodBlend: number,
    cinchLasso: { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number } | null,
  ): void {
    const ctx = this.labelCtx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, camera.viewportW, camera.viewportH);

    // 0. Verlet rope & octilinear polyline wires
    if (drawList.polyWires.length > 0) {
      const zWire = bloodBlend > 0.1 ? 11 * bloodBlend : 1;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (const wire of drawList.polyWires) {
        if (wire.count < 2) continue;
        ctx.beginPath();
        for (let i = 0; i < wire.count; i += 1) {
          const pt = camera.worldToScreen(wire.xs[i]!, wire.ys[i]!, zWire);
          if (i === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        }
        // Subtle glow halo for HIGH signals
        if (wire.high) {
          ctx.strokeStyle = "rgba(247, 9, 29, 0.32)";
          ctx.lineWidth = wire.width * 2.6;
          ctx.stroke();
        }
        ctx.strokeStyle = wire.high ? "#f75c40" : "rgba(110, 120, 140, 0.58)";
        ctx.lineWidth = wire.width;
        ctx.stroke();

        // Draw animated signal pulse bead along HIGH wires
        if (wire.high && wire.count >= 2) {
          const idxF = wire.phase * (wire.count - 1);
          const i0 = Math.min(wire.count - 2, Math.floor(idxF));
          const frac = idxF - i0;
          const px = wire.xs[i0]! + (wire.xs[i0 + 1]! - wire.xs[i0]!) * frac;
          const py = wire.ys[i0]! + (wire.ys[i0 + 1]! - wire.ys[i0]!) * frac;
          const sp = camera.worldToScreen(px, py, zWire + 1);
          if (sp.visible) {
            ctx.beginPath();
            ctx.arc(sp.x, sp.y, 3.6, 0, Math.PI * 2);
            ctx.fillStyle = "#f7f2e8";
            ctx.fill();
          }
        }

        // Draw user-pinned waypoint anchor dots
        for (const pIdx of wire.pinnedIndices) {
          const sp = camera.worldToScreen(wire.xs[pIdx]!, wire.ys[pIdx]!, zWire + 1);
          if (!sp.visible) continue;
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 4.5, 0, Math.PI * 2);
          ctx.fillStyle = "#f7f2e8";
          ctx.fill();
          ctx.strokeStyle = "#dc1f3a";
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
      }
    }

    // 0b. Clickable protruding circular I/O pins
    if (drawList.pins.length > 0) {
      const zPin = bloodBlend > 0.1 ? 12 * bloodBlend : 1;
      for (const pin of drawList.pins) {
        const sp = camera.worldToScreen(pin.x, pin.y, zPin);
        if (!sp.visible) continue;
        const r = Math.max(3.5, Math.min(11, pin.radius * Math.max(0.75, camera.zoom)));
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, r, 0, Math.PI * 2);
        ctx.fillStyle = pin.high ? "#f7091d" : "#1c1f26";
        ctx.fill();
        ctx.strokeStyle = pin.high ? "#f7f2e8" : pin.interactive ? "rgba(247, 242, 232, 0.72)" : "rgba(247, 242, 232, 0.35)";
        ctx.lineWidth = pin.interactive ? 1.8 : 1.2;
        ctx.stroke();
        if (pin.label) {
          ctx.font = '600 9px "IBM Plex Mono", monospace';
          ctx.fillStyle = pin.high ? "#f7f2e8" : "rgba(247, 242, 232, 0.72)";
          const lx = pin.side === "right" ? sp.x - r - 6 - ctx.measureText(pin.label).width : sp.x + r + 6;
          ctx.fillText(pin.label, lx, sp.y + 3);
        }
      }
    }

    // 0d. Custom Heterogeneous Node Widgets (Live Oscilloscope + Interactive 8x8 Hardware LED Matrix Screen)
    for (const w of drawList.widgets) {
      const zW = bloodBlend > 0.1 ? w.z * bloodBlend : 1;
      const p00 = camera.worldToScreen(w.x, w.y, zW);
      const p10 = camera.worldToScreen(w.x + w.w, w.y, zW);
      const p11 = camera.worldToScreen(w.x + w.w, w.y + w.h, zW);
      const p01 = camera.worldToScreen(w.x, w.y + w.h, zW);
      if (!p00.visible && !p11.visible) continue;

      const lerp2 = (u: number, v: number): { x: number; y: number } => {
        const tx = p00.x + (p10.x - p00.x) * u;
        const ty = p00.y + (p10.y - p00.y) * u;
        const bx = p01.x + (p11.x - p01.x) * u;
        const by = p01.y + (p11.y - p01.y) * u;
        return { x: tx + (bx - tx) * v, y: ty + (by - ty) * v };
      };

      if (w.kind === "oscilloscope") {
        // Recessed CRT oscilloscope well inside the Clock Oscillator node
        ctx.beginPath();
        ctx.moveTo(p00.x, p00.y);
        ctx.lineTo(p10.x, p10.y);
        ctx.lineTo(p11.x, p11.y);
        ctx.lineTo(p01.x, p01.y);
        ctx.closePath();
        ctx.fillStyle = "rgba(8, 6, 9, 0.90)";
        ctx.fill();
        ctx.strokeStyle = "rgba(220, 31, 58, 0.45)";
        ctx.lineWidth = 1;
        ctx.stroke();

        // Graticule grid lines
        ctx.strokeStyle = "rgba(220, 31, 58, 0.16)";
        ctx.lineWidth = 0.8;
        for (let g = 1; g < 4; g += 1) {
          const a = lerp2(g / 4, 0);
          const b = lerp2(g / 4, 1);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
        const midA = lerp2(0, 0.5);
        const midB = lerp2(1, 0.5);
        ctx.beginPath();
        ctx.moveTo(midA.x, midA.y);
        ctx.lineTo(midB.x, midB.y);
        ctx.stroke();

        // Live scrolling hardware square-wave clock trace
        const samples = 48;
        ctx.beginPath();
        for (let i = 0; i <= samples; i += 1) {
          const u = i / samples;
          const cyc = (u * 3.0 + w.phase) % 1;
          const v = cyc < 0.5 ? 0.22 : 0.78;
          const pt = lerp2(u, v);
          if (i === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        }
        ctx.strokeStyle = "rgba(247, 9, 29, 0.45)";
        ctx.lineWidth = 4.2;
        ctx.stroke();
        ctx.strokeStyle = "#f7f2e8";
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Live right-edge pulse dot
        const tip = lerp2(0.96, w.high ? 0.22 : 0.78);
        ctx.beginPath();
        ctx.arc(tip.x, tip.y, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = w.high ? "#f75c40" : "#555a66";
        ctx.fill();
      } else {
        // Live 8x8 Hardware Crimson LED Matrix Display Screen inside the Display Node!
        ctx.beginPath();
        ctx.moveTo(p00.x, p00.y);
        ctx.lineTo(p10.x, p10.y);
        ctx.lineTo(p11.x, p11.y);
        ctx.lineTo(p01.x, p01.y);
        ctx.closePath();
        ctx.fillStyle = "rgba(6, 5, 8, 0.94)";
        ctx.fill();
        ctx.strokeStyle = "rgba(220, 31, 58, 0.48)";
        ctx.lineWidth = 1.2;
        ctx.stroke();

        const cellScreenW = Math.hypot(p10.x - p00.x, p10.y - p00.y) / w.cols;
        const ledR = Math.max(2.2, Math.min(15, cellScreenW * 0.34));
        for (let r = 0; r < w.rows; r += 1) {
          for (let c = 0; c < w.cols; c += 1) {
            const idx = r * w.cols + c;
            const on = (w.pixels[idx] ?? 0) !== 0;
            const center = lerp2((c + 0.5) / w.cols, (r + 0.5) / w.rows);
            if (on) {
              ctx.beginPath();
              ctx.arc(center.x, center.y, ledR * 1.65, 0, Math.PI * 2);
              ctx.fillStyle = "rgba(247, 9, 29, 0.28)";
              ctx.fill();
              ctx.beginPath();
              ctx.arc(center.x, center.y, ledR, 0, Math.PI * 2);
              ctx.fillStyle = "#f7091d";
              ctx.fill();
              ctx.beginPath();
              ctx.arc(center.x - ledR * 0.24, center.y - ledR * 0.24, ledR * 0.36, 0, Math.PI * 2);
              ctx.fillStyle = "#f7f2e8";
              ctx.fill();
            } else {
              ctx.beginPath();
              ctx.arc(center.x, center.y, ledR * 0.85, 0, Math.PI * 2);
              ctx.fillStyle = "rgba(34, 24, 30, 0.92)";
              ctx.fill();
              ctx.strokeStyle = "rgba(247, 242, 232, 0.08)";
              ctx.lineWidth = 0.8;
              ctx.stroke();
            }
            const bit = LED_BIT_MASKS[idx] ?? (1n << BigInt(idx));
            const isFlipped = w.flippedMask !== undefined && (w.flippedMask & bit) !== 0n;
            const isDiverged = w.divergedMask !== undefined && (w.divergedMask & bit) !== 0n;
            if (isDiverged) {
              ctx.beginPath();
              ctx.arc(center.x, center.y, ledR * 1.48, 0, Math.PI * 2);
              ctx.strokeStyle = "#f75c40";
              ctx.lineWidth = 1.9;
              ctx.stroke();
            } else if (isFlipped) {
              ctx.beginPath();
              ctx.arc(center.x, center.y, ledR * 1.38, 0, Math.PI * 2);
              ctx.strokeStyle = "rgba(247, 242, 232, 0.55)";
              ctx.lineWidth = 1.1;
              ctx.stroke();
            }
            if (idx === w.selectedCell) {
              ctx.beginPath();
              ctx.arc(center.x, center.y, ledR * 1.35, 0, Math.PI * 2);
              ctx.strokeStyle = "#f7f2e8";
              ctx.lineWidth = 1.4;
              ctx.stroke();
            }
          }
        }
      }
    }

    // 0c. Active Rope-Cinch Lasso line while Shift-dragging or using TIDY ROPE tool
    if (cinchLasso) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cinchLasso.x0, cinchLasso.y0);
      ctx.lineTo(cinchLasso.x1, cinchLasso.y1);
      ctx.strokeStyle = "rgba(247, 92, 64, 0.35)";
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = "#f7f2e8";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    // 1. Spatial viewport cell grid (Crowd mode)
    if (drawList.cells.length > 0) {
      ctx.font = '500 10px "IBM Plex Mono", monospace';
      for (const cell of drawList.cells) {
        const p00 = camera.worldToScreen(cell.x0, cell.y0, 1);
        const p10 = camera.worldToScreen(cell.x1, cell.y0, 1);
        const p11 = camera.worldToScreen(cell.x1, cell.y1, 1);
        const p01 = camera.worldToScreen(cell.x0, cell.y1, 1);
        if (!p00.visible && !p11.visible) continue;
        ctx.beginPath();
        ctx.moveTo(p00.x, p00.y);
        ctx.lineTo(p10.x, p10.y);
        ctx.lineTo(p11.x, p11.y);
        ctx.lineTo(p01.x, p01.y);
        ctx.closePath();
        ctx.strokeStyle = cell.active ? "rgba(247, 92, 64, 0.32)" : "rgba(220, 31, 58, 0.14)";
        ctx.lineWidth = cell.active ? 1.2 : 0.8;
        ctx.stroke();
        ctx.fillStyle = cell.active ? "rgba(247, 242, 232, 0.52)" : "rgba(247, 242, 232, 0.22)";
        ctx.fillText(cell.label, p00.x + 6, p00.y + 13);
      }
    }

    // 2. Crisp node top-cap titles, subtitles, badges, and arterial value bars
    const metaByKey = this.metaByKey;
    metaByKey.clear();
    for (const m of drawList.labels) metaByKey.set(m.key, m);

    for (let i = 0; i < drawList.nodeCount; i += 1) {
      const o = i * NODE_STRIDE;
      const o64 = i * 4;
      const key = drawList.nodeU32[o + 12]!;
      const meta = metaByKey.get(key);
      if (!meta) continue;
      const x = drawList.nodeRect64[o64 + 0]!;
      const y = drawList.nodeRect64[o64 + 1]!;
      const w = drawList.nodeRect64[o64 + 2]!;
      const h = drawList.nodeRect64[o64 + 3]!;
      const maxSafeZ = Math.min(w, h) * 0.22;
      const zTop = Math.min(Math.max(4, drawList.nodeF32[o + 4]!), maxSafeZ) * 0.9;

      const tl = camera.worldToScreen(x, y, zTop);
      const tr = camera.worldToScreen(x + w, y, zTop);
      const bl = camera.worldToScreen(x, y + h, zTop);
      if (!tl.visible && !tr.visible) continue;

      const screenW = Math.hypot(tr.x - tl.x, tr.y - tl.y);
      const screenH = Math.hypot(bl.x - tl.x, bl.y - tl.y);
      if (screenW < 74 || screenH < 24) continue;

      const shape = unpackShapeFlag(drawList.nodeU32[o + 10]!);
      const isCenteredShape =
        shape === NodeShape.Circle ||
        shape === NodeShape.Diamond ||
        shape === NodeShape.Hexagon ||
        shape === NodeShape.GateAnd ||
        shape === NodeShape.GateOr ||
        shape === NodeShape.GateXor ||
        shape === NodeShape.GateNot;

      const padX = Math.max(5, Math.min(12, screenW * 0.06));
      const titlePx = Math.max(8, Math.min(13, screenW * (isCenteredShape ? 0.095 : 0.075)));
      const subPx = Math.max(7, Math.min(10.5, screenW * 0.068));

      ctx.save();
      ctx.beginPath();
      ctx.rect(tl.x, tl.y, Math.max(1, tr.x - tl.x), Math.max(1, bl.y - tl.y));
      ctx.clip();

      if (isCenteredShape) {
        const cx = (tl.x + tr.x) * 0.5 + (shape === NodeShape.GateNot ? -screenW * 0.12 : 0);
        const cy = (tl.y + bl.y) * 0.5;
        ctx.textAlign = "center";
        ctx.font = `600 ${titlePx.toFixed(1)}px "IBM Plex Mono", monospace`;
        ctx.fillStyle = "#f7f2e8";
        ctx.fillText(meta.title, cx, meta.subtitle && screenH > 34 ? cy - 2 : cy + titlePx * 0.35);
        if (meta.subtitle && screenH > 34) {
          ctx.font = `400 ${subPx.toFixed(1)}px "IBM Plex Mono", monospace`;
          ctx.fillStyle = "rgba(247, 242, 232, 0.78)";
          ctx.fillText(meta.subtitle, cx, cy + subPx + 4);
        }
        ctx.textAlign = "left";
      } else {
        // Badge (top right) — drawn only when it will not collide with the title
        ctx.font = `600 ${titlePx.toFixed(1)}px "IBM Plex Mono", monospace`;
        const titleW = ctx.measureText(meta.title).width;
        let badgeReserve = 0;
        if (meta.badge && screenW > 95) {
          ctx.font = `500 ${Math.max(7, subPx - 1).toFixed(1)}px "IBM Plex Mono", monospace`;
          const bw = ctx.measureText(meta.badge).width;
          if (titleW + bw + padX * 2 + 14 <= screenW) {
            badgeReserve = bw + 14;
            ctx.fillStyle = "rgba(220, 31, 58, 0.32)";
            ctx.fillRect(tr.x - padX - bw - 8, tl.y + padX - 1, bw + 8, subPx + 4);
            ctx.fillStyle = "#f75c40";
            ctx.fillText(meta.badge, tr.x - padX - bw - 4, tl.y + padX + subPx);
          }
        }

        // Title (clipped cleanly clear of badge)
        ctx.save();
        ctx.beginPath();
        ctx.rect(tl.x + padX, tl.y, Math.max(1, screenW - padX * 2 - badgeReserve), screenH);
        ctx.clip();
        ctx.font = `600 ${titlePx.toFixed(1)}px "IBM Plex Mono", monospace`;
        ctx.fillStyle = "#f7f2e8";
        ctx.fillText(meta.title, tl.x + padX, tl.y + padX + titlePx);
        ctx.restore();

        // Subtitle
        if (meta.subtitle && screenH > 34) {
          ctx.font = `400 ${subPx.toFixed(1)}px "IBM Plex Mono", monospace`;
          ctx.fillStyle = "rgba(247, 242, 232, 0.72)";
          ctx.fillText(meta.subtitle, tl.x + padX, tl.y + padX + titlePx + subPx + 6);
        }

        // Bottom arterial value bar (omitted on expanded compound glass frames)
        if (!meta.isCompound && screenH > 40) {
          const barY = bl.y - padX - 4;
          const barW = Math.max(8, screenW - padX * 2);
          ctx.fillStyle = "rgba(247, 242, 232, 0.08)";
          ctx.fillRect(tl.x + padX, barY, barW, 3);
          ctx.fillStyle = meta.accentHex;
          ctx.fillRect(tl.x + padX, barY, barW * Math.max(0, Math.min(1, meta.valueNorm)), 3);
        }
      }

      ctx.restore();
    }
  }

  public dispose(): void {
    const gl = this.gl;
    gl.deleteProgram(this.fluidProg.prog);
    gl.deleteProgram(this.surfaceProg.prog);
    gl.deleteProgram(this.nodeProg.prog);
    gl.deleteProgram(this.wireProg.prog);
    gl.deleteProgram(this.grainProg.prog);
    gl.deleteProgram(this.cursorProg.prog);
    gl.deleteFramebuffer(this.fluidFbo[0]);
    gl.deleteFramebuffer(this.fluidFbo[1]);
    gl.deleteTexture(this.fluidTex[0]);
    gl.deleteTexture(this.fluidTex[1]);
    gl.deleteVertexArray(this.emptyVao);
    gl.deleteVertexArray(this.nodeVao);
    gl.deleteVertexArray(this.wireVao);
    gl.deleteVertexArray(this.grainVao);
    gl.deleteVertexArray(this.cursorVao);
    gl.deleteBuffer(this.nodeVb);
    gl.deleteBuffer(this.nodeIb);
    gl.deleteBuffer(this.nodeInstBuf);
    gl.deleteBuffer(this.wireVb);
    gl.deleteBuffer(this.wireInstBuf);
    gl.deleteBuffer(this.grainVb);
    gl.deleteBuffer(this.cursorInstBuf);
  }
}

function uploadStreamBuffer(
  gl: WebGL2RenderingContext,
  buf: WebGLBuffer,
  view: Float32Array,
  currentCapBytes: number,
): number {
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  if (view.byteLength > currentCapBytes) {
    const nextCap = Math.max(view.byteLength, currentCapBytes * 2);
    gl.bufferData(gl.ARRAY_BUFFER, nextCap, gl.STREAM_DRAW);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, view);
    return nextCap;
  }
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, view);
  return currentCapBytes;
}

function must<T>(v: T | null, label: string): T {
  if (v === null) throw new Error(`vein: failed to create WebGL resource (${label})`);
  return v;
}

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const s = must(gl.createShader(type), "shader");
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s) ?? "unknown";
    gl.deleteShader(s);
    throw new Error(`vein: GLSL compile error: ${log}`);
  }
  return s;
}

function createProgram(
  gl: WebGL2RenderingContext,
  vsSrc: string,
  fsSrc: string,
  uniformNames: readonly string[],
): ProgramLocs {
  let vs: WebGLShader | null = null;
  let fs: WebGLShader | null = null;
  try {
    vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
    fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    const prog = must(gl.createProgram(), "program");
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog) ?? "unknown";
      gl.deleteProgram(prog);
      throw new Error(`vein: GLSL link error: ${log}`);
    }
    const u: Record<string, WebGLUniformLocation | null> = {};
    for (const name of uniformNames) {
      u[name] = gl.getUniformLocation(prog, name);
    }
    return { prog, u };
  } finally {
    if (vs !== null) gl.deleteShader(vs);
    if (fs !== null) gl.deleteShader(fs);
  }
}

function createFluidTexture(
  gl: WebGL2RenderingContext,
  res: number,
  internalFmt: number,
  type: number,
): WebGLTexture {
  const tex = must(gl.createTexture(), "fluidTex");
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, internalFmt, res, res, 0, gl.RGBA, type, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

function createFbo(gl: WebGL2RenderingContext, tex: WebGLTexture): WebGLFramebuffer {
  const fbo = must(gl.createFramebuffer(), "fluidFbo");
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return fbo;
}

function createNodeVao(gl: WebGL2RenderingContext): {
  vao: WebGLVertexArrayObject;
  vb: WebGLBuffer;
  ib: WebGLBuffer;
  instBuf: WebGLBuffer;
} {
  const vao = must(gl.createVertexArray(), "nodeVao");
  gl.bindVertexArray(vao);

  // 24 vertices (6 faces x 4 verts with crisp face normals) for beveled 3D slab
  const verts = new Float32Array([
    // Top face (+Z)
    -0.5, -0.5, 1, 0, 0, 1,  0.5, -0.5, 1, 0, 0, 1,  0.5,  0.5, 1, 0, 0, 1, -0.5,  0.5, 1, 0, 0, 1,
    // Bottom face (-Z)
    -0.5,  0.5, 0, 0, 0, -1, 0.5,  0.5, 0, 0, 0, -1, 0.5, -0.5, 0, 0, 0, -1,-0.5, -0.5, 0, 0, 0, -1,
    // Front face (+Y, facing tilted camera)
    -0.5,  0.5, 0, 0, 1, 0,  0.5,  0.5, 0, 0, 1, 0,  0.5,  0.5, 1, 0, 1, 0, -0.5,  0.5, 1, 0, 1, 0,
    // Back face (-Y)
     0.5, -0.5, 0, 0, -1, 0,-0.5, -0.5, 0, 0, -1, 0,-0.5, -0.5, 1, 0, -1, 0, 0.5, -0.5, 1, 0, -1, 0,
    // Right face (+X)
     0.5,  0.5, 0, 1, 0, 0,  0.5, -0.5, 0, 1, 0, 0,  0.5, -0.5, 1, 1, 0, 0,  0.5,  0.5, 1, 1, 0, 0,
    // Left face (-X)
    -0.5, -0.5, 0, -1, 0, 0,-0.5,  0.5, 0, -1, 0, 0,-0.5,  0.5, 1, -1, 0, 0,-0.5, -0.5, 1, -1, 0, 0,
  ]);
  const indices = new Uint16Array([
    0, 1, 2, 0, 2, 3,
    4, 5, 6, 4, 6, 7,
    8, 9, 10, 8, 10, 11,
    12, 13, 14, 12, 14, 15,
    16, 17, 18, 16, 18, 19,
    20, 21, 22, 20, 22, 23,
  ]);

  const vb = must(gl.createBuffer(), "nodeVb");
  gl.bindBuffer(gl.ARRAY_BUFFER, vb);
  gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);

  const ib = must(gl.createBuffer(), "nodeIb");
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

  const instBuf = must(gl.createBuffer(), "nodeInstBuf");
  gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
  const strideBytes = NODE_STRIDE * 4;
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 4, gl.FLOAT, false, strideBytes, 0);
  gl.vertexAttribDivisor(2, 1);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 4, gl.FLOAT, false, strideBytes, 16);
  gl.vertexAttribDivisor(3, 1);
  // Integer attribute for fill_rgba, border_rgba, flags — avoids GPU denormal float FTZ!
  gl.enableVertexAttribArray(4);
  gl.vertexAttribIPointer(4, 3, gl.UNSIGNED_INT, strideBytes, 32);
  gl.vertexAttribDivisor(4, 1);
  gl.enableVertexAttribArray(5);
  gl.vertexAttribPointer(5, 1, gl.FLOAT, false, strideBytes, 44);
  gl.vertexAttribDivisor(5, 1);

  gl.bindVertexArray(null);
  return { vao, vb, ib, instBuf };
}

function createWireVao(gl: WebGL2RenderingContext, segments: number): {
  vao: WebGLVertexArrayObject;
  vb: WebGLBuffer;
  instBuf: WebGLBuffer;
} {
  const vao = must(gl.createVertexArray(), "wireVao");
  gl.bindVertexArray(vao);

  const segs = new Float32Array((segments + 1) * 4);
  for (let i = 0; i <= segments; i += 1) {
    const t = i / segments;
    segs[i * 4 + 0] = t;
    segs[i * 4 + 1] = -1;
    segs[i * 4 + 2] = t;
    segs[i * 4 + 3] = 1;
  }
  const vb = must(gl.createBuffer(), "wireVb");
  gl.bindBuffer(gl.ARRAY_BUFFER, vb);
  gl.bufferData(gl.ARRAY_BUFFER, segs, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);

  const instBuf = must(gl.createBuffer(), "wireInstBuf");
  gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
  const strideBytes = EDGE_STRIDE * 4;
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, strideBytes, 0);
  gl.vertexAttribDivisor(1, 1);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 4, gl.FLOAT, false, strideBytes, 16);
  gl.vertexAttribDivisor(2, 1);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 2, gl.FLOAT, false, strideBytes, 32);
  gl.vertexAttribDivisor(3, 1);
  gl.enableVertexAttribArray(4);
  gl.vertexAttribIPointer(4, 2, gl.UNSIGNED_INT, strideBytes, 40);
  gl.vertexAttribDivisor(4, 1);

  gl.bindVertexArray(null);
  return { vao, vb, instBuf };
}

function createGrainVao(gl: WebGL2RenderingContext, count: number): {
  vao: WebGLVertexArrayObject;
  vb: WebGLBuffer;
} {
  const vao = must(gl.createVertexArray(), "grainVao");
  gl.bindVertexArray(vao);
  const seeds = new Float32Array(count * 2);
  let s = 0x1337_b10d;
  for (let i = 0; i < count * 2; i += 1) {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    seeds[i] = (s >>> 0) / 4294967296;
  }
  const vb = must(gl.createBuffer(), "grainVb");
  gl.bindBuffer(gl.ARRAY_BUFFER, vb);
  gl.bufferData(gl.ARRAY_BUFFER, seeds, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
  gl.bindVertexArray(null);
  return { vao, vb };
}

function createCursorVao(gl: WebGL2RenderingContext): { vao: WebGLVertexArrayObject; instBuf: WebGLBuffer } {
  const vao = must(gl.createVertexArray(), "cursorVao");
  gl.bindVertexArray(vao);
  const instBuf = must(gl.createBuffer(), "cursorInstBuf");
  gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
  const strideBytes = CURSOR_STRIDE * 4;
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, strideBytes, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, strideBytes, 16);
  gl.bindVertexArray(null);
  return { vao, instBuf };
}
