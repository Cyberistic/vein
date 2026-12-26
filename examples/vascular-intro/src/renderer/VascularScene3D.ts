// Pure @vein/gl3d WebGL2 Vascular Origin 3D Scene Orchestrator (zero external 3D libs):
// - Linear-HDR volumetric oxblood darkroom void backdrop
// - Out-of-focus background DOF arterial layer (3 deep somas + sweeping vessels + capillaries)
// - 6 interactive foreground fused somas + 4-level recursive dendritic trees + offscreen root stems
// - Dynamic sweeping S-curve arteries with travelling 72 BPM systolic pressure waves
// - Clear wet-glass Fresnel tension webs & hanging teardrop droplets
// - Built-in selective half-res Gaussian bloom + ACES filmic tonemap + 100% leak-free dispose()

import {
  Gl3dEngine,
  mat4ComposeTRS,
  mat4Identity,
  mat4Invert,
  mat4LookAt,
  mat4Mul,
  mat4Perspective,
  rayFromNdc,
  v3Add,
  v3Lerp,
  vec3,
  type CustomProgramHandle,
  type Mat4,
  type MeshHandle,
  type Vec3,
} from '../../../../js/gl3d/dist/index.js'
import type { VascularSimState } from '../sim/vascularSim.ts'
import {
  appendHangingDroplet,
  appendMucusStrand,
  buildArteryGeometry,
  buildDendriticTreeGeometry,
  buildKnottedHubGeometry,
  createRawGeom,
  createSpline3D,
  finalizeRawGeom,
  type Spline3D,
} from './vascularGeometry.ts'
import {
  BACKDROP_FS,
  BACKDROP_VS,
  MUCUS_FS,
  MUCUS_VS,
  OXBLOOD_FS,
  OXBLOOD_VS,
} from './vascularShaders.ts'

// Radial outward angles for each foreground hub's recursive dendritic capillary fan
const HUB_DENDRITE_ANGLES: readonly (readonly number[])[] = [
  [1.75, 2.22, 2.68, 3.16, 3.55, 1.18],
  [3.48, 3.92, 4.44, 4.98, 5.45],
  [0.68, 1.18, 1.68, 2.24, 0.18],
  [-0.74, -0.34, 0.04, 0.42, 0.84, -1.14],
  [-0.58, -1.12, -1.68, -2.28],
  [0.95, 1.55, 2.25],
]

interface HubMeshBundle {
  readonly isDeep: boolean
  readonly meshes: readonly MeshHandle[]
}

interface BgDrawItem {
  readonly mesh: MeshHandle
  readonly model: Mat4
}

export class VascularScene3D {
  readonly #engine: Gl3dEngine
  readonly #backdropProg: CustomProgramHandle
  readonly #oxbloodProg: CustomProgramHandle
  readonly #mucusProg: CustomProgramHandle

  readonly #bgItems: BgDrawItem[] = []
  readonly #hubBundles: HubMeshBundle[] = []
  readonly #arteryMeshes: (MeshHandle | null)[] = []
  readonly #arteryCurves: Spline3D[] = []
  #mucusMesh: MeshHandle | null = null

  readonly #viewMat: Mat4 = mat4Identity()
  readonly #projMat: Mat4 = mat4Identity()
  readonly #vpMat: Mat4 = mat4Identity()
  readonly #invVpMat: Mat4 = mat4Identity()
  readonly #tmpModel: Mat4 = mat4Identity()
  readonly #idMat: Mat4 = mat4Identity()
  #eye: Vec3 = [0, 0, 6.15]
  #aspect = 16 / 9
  #lastArteryCryst = -1
  #disposed = false

  static tryCreate(canvas: HTMLCanvasElement): VascularScene3D | null {
    try {
      return new VascularScene3D(canvas)
    } catch {
      return null
    }
  }

  constructor(canvas: HTMLCanvasElement) {
    this.#engine = new Gl3dEngine(canvas, {
      antialias: true,
      maxDpr: 2,
      bloom: {
        enabled: true,
        threshold: 1.08,
        strength: 0.30,
        radius: 1.35,
      },
      lighting: {
        background: [0.0005, 0.0004, 0.0008],
        backgroundTop: [0.0005, 0.0004, 0.0008],
        exposure: 1.0,
      },
    })

    this.#backdropProg = this.#engine.createCustomProgram(BACKDROP_VS, BACKDROP_FS)
    this.#oxbloodProg = this.#engine.createCustomProgram(OXBLOOD_VS, OXBLOOD_FS)
    this.#mucusProg = this.#engine.createCustomProgram(MUCUS_VS, MUCUS_FS)

    this.#updateCameraMatrices(
      Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight),
    )

    // 1. Out-of-focus background DOF vascular layer
    this.#buildBackgroundDofLayer()

    // 2. Foreground interactive organically fused somas + 4-level dendritic fans + offscreen anchor stems
    const initialHubSeeds = [101, 207, 313, 419, 523, 631]
    for (let i = 0; i < 6; i++) {
      const isDeep = i === 5
      const rad = i === 3 ? 0.46 : i === 0 ? 0.42 : i === 1 ? 0.40 : i === 2 ? 0.37 : 0.32
      const meshes: MeshHandle[] = []

      meshes.push(this.#engine.createMesh(buildKnottedHubGeometry(rad, initialHubSeeds[i]!)))

      const angles = HUB_DENDRITE_ANGLES[i] ?? [0, 1.5, 3.1, 4.7]
      meshes.push(
        this.#engine.createMesh(
          buildDendriticTreeGeometry(rad, angles, isDeep ? 1.15 : 1.75, initialHubSeeds[i]! + 55),
        ),
      )

      if (i === 0 || i === 1 || i === 3) {
        const rootCurve =
          i === 0
            ? createSpline3D([
                [0, 0, 0],
                [-0.75, 0.35, -0.05],
                [-1.85, 0.85, -0.15],
              ])
            : i === 1
              ? createSpline3D([
                  [0, 0, 0],
                  [-0.92, -0.45, 0.08],
                  [-2.1, -0.82, 0.14],
                ])
              : createSpline3D([
                  [0, 0, 0],
                  [0.85, 0.42, -0.04],
                  [1.85, 0.72, -0.12],
                ])
        meshes.push(this.#engine.createMesh(buildArteryGeometry(rootCurve, 0.088, 1, 0)))
      }

      this.#hubBundles.push({ isDeep, meshes })
    }

    // 3. Slots for 8 dynamic sinuous arteries
    for (let i = 0; i < 8; i++) {
      this.#arteryMeshes.push(null)
      this.#arteryCurves.push(createSpline3D([[0, 0, 0], [1, 0, 0]]))
    }
  }

  #updateCameraMatrices(aspect: number): void {
    this.#aspect = Math.max(0.25, aspect)
    mat4LookAt(this.#eye, [0, 0, 0], [0, 1, 0], this.#viewMat)
    mat4Perspective((38 * Math.PI) / 180, this.#aspect, 0.1, 40, this.#projMat)
    mat4Mul(this.#projMat, this.#viewMat, this.#vpMat)
    mat4Invert(this.#vpMat, this.#invVpMat)
  }

  #buildBackgroundDofLayer(): void {
    const bgHubs: readonly { readonly x: number; readonly y: number; readonly z: number; readonly r: number }[] = [
      { x: -2.48, y: -0.22, z: -1.45, r: 0.34 },
      { x: 0.25, y: -1.32, z: -1.55, r: 0.30 },
      { x: -0.35, y: 0.92, z: -1.65, r: 0.32 },
    ]
    for (let i = 0; i < bgHubs.length; i++) {
      const h = bgHubs[i]!
      const model = mat4ComposeTRS([h.x, h.y, h.z])
      this.#bgItems.push({
        mesh: this.#engine.createMesh(buildKnottedHubGeometry(h.r, 800 + i * 37)),
        model,
      })
      this.#bgItems.push({
        mesh: this.#engine.createMesh(
          buildDendriticTreeGeometry(h.r, [0.3, 1.2, 2.1, 3.0, 4.1, 5.2], 1.45, 900 + i * 41),
        ),
        model,
      })
    }

    const bgLinks: readonly [Vec3, Vec3, Vec3][] = [
      [[-2.48, -0.22, -1.45], [-1.35, 0.42, -1.58], [-0.35, 0.92, -1.65]],
      [[-0.35, 0.92, -1.65], [0.45, -0.15, -1.62], [0.25, -1.32, -1.55]],
      [[-2.48, -0.22, -1.45], [-1.05, -0.95, -1.52], [0.25, -1.32, -1.55]],
    ]
    for (const [p0, pm, p1] of bgLinks) {
      const c = createSpline3D([p0, pm, p1])
      this.#bgItems.push({
        mesh: this.#engine.createMesh(buildArteryGeometry(c, 0.068, 1, 0)),
        model: this.#idMat,
      })
    }
  }

  #rebuildDynamicArteriesAndMucus(sim: VascularSimState, crystallize: number): void {
    const goo = 1 - crystallize

    // 1. Rebuild all 8 dynamic artery tubes along sinuous S-curves
    for (let i = 0; i < sim.tendrils.length; i++) {
      const t = sim.tendrils[i]!
      const a = sim.nodes[t.def.from]!
      const b = sim.nodes[t.def.to]!
      const p0: Vec3 = [a.x, a.y, a.z]
      const p3: Vec3 = [b.x, b.y, b.z]
      const mid = v3Lerp(p0, p3, 0.5)

      let curve: Spline3D
      if (i === 0) {
        const q1 = v3Add(v3Lerp(p0, p3, 0.30), vec3(0, 0.12 * goo, 0.24 * goo))
        const q2 = v3Add(v3Lerp(p0, p3, 0.68), vec3(0, -0.34 * goo, 0.18 * goo))
        curve = createSpline3D([p0, q1, q2, p3])
      } else {
        const ctrl = v3Add(mid, vec3(t.def.bowX * goo, t.def.bowY * goo, t.def.bowZ * goo))
        curve = createSpline3D([p0, ctrl, p3])
      }

      this.#arteryCurves[i] = curve
      this.#arteryMeshes[i]?.dispose()
      this.#arteryMeshes[i] = this.#engine.createMesh(
        buildArteryGeometry(curve, t.def.baseThickness, t.stretchRatio, crystallize),
      )
    }

    // 2. Rebuild clear wet-glass Fresnel tension webs & hanging teardrop droplets
    const mucusRaw = createRawGeom()
    const cMain = this.#arteryCurves[0]!
    const cVert = this.#arteryCurves[1]!
    const cCross = this.#arteryCurves[2]!
    const cUpRight = this.#arteryCurves[3]!
    const cLowRight = this.#arteryCurves[4]!

    if (goo > 0.06) {
      const webBridges: readonly [Spline3D, number, Spline3D, number, number, number, number][] = [
        [cMain, 0.22, cCross, 0.17, 0.10, 0.0112, 0.14],
        [cMain, 0.28, cCross, 0.27, 0.08, 0.0102, -0.12],
        [cMain, 0.35, cCross, 0.40, 0.07, 0.0098, 0.09],
        [cMain, 0.48, cCross, 0.58, 0.09, 0.0106, -0.11],
        [cMain, 0.56, cCross, 0.67, 0.13, 0.0110, 0.12],
        [cMain, 0.64, cCross, 0.74, 0.11, 0.0100, -0.09],
        [cMain, 0.70, cUpRight, 0.68, 0.12, 0.0108, 0.09],
        [cMain, 0.78, cUpRight, 0.80, 0.09, 0.0096, -0.08],
        [cVert, 0.40, cCross, 0.15, 0.10, 0.0102, 0.08],
        [cVert, 0.60, cCross, 0.10, 0.08, 0.0095, -0.07],
        [cMain, 0.16, cVert, 0.32, 0.11, 0.0104, 0.09],
        [cMain, 0.84, cLowRight, 0.35, 0.10, 0.0098, -0.07],
        [cCross, 0.30, cMain, 0.58, 0.25, 0.0108, 0.05],
        [cCross, 0.18, cMain, 0.45, 0.30, 0.0100, -0.04],
      ]

      for (const [ca, ua, cb, ub, sag, rad, bowX] of webBridges) {
        appendMucusStrand(mucusRaw, ca.pointAt(ua), cb.pointAt(ub), sag * goo, rad * goo, bowX * goo)
      }

      const dropletAnchors: readonly [Vec3, number, number][] = [
        [v3Add(cMain.pointAt(0.18), vec3(0, -0.07, 0.05)), 0.15, 0.025],
        [v3Add(cMain.pointAt(0.58), vec3(0, -0.08, 0.06)), 0.22, 0.030],
        [v3Add(cMain.pointAt(0.74), vec3(0, -0.07, 0.05)), 0.17, 0.024],
        [v3Add(cCross.pointAt(0.32), vec3(0, -0.06, 0.03)), 0.20, 0.026],
        [v3Add(cCross.pointAt(0.78), vec3(0, -0.06, 0.02)), 0.17, 0.024],
        [v3Add(cUpRight.pointAt(0.45), vec3(0, -0.06, 0.03)), 0.16, 0.024],
        [vec3(sim.nodes[1]!.x - 0.18, sim.nodes[1]!.y - 0.28, sim.nodes[1]!.z + 0.09), 0.30, 0.030],
        [vec3(sim.nodes[0]!.x - 0.46, sim.nodes[0]!.y - 0.12, sim.nodes[0]!.z + 0.05), 0.19, 0.026],
        [vec3(sim.nodes[3]!.x + 0.30, sim.nodes[3]!.y - 0.28, sim.nodes[3]!.z + 0.09), 0.20, 0.025],
      ]
      for (const [pt, len, r] of dropletAnchors) {
        appendHangingDroplet(mucusRaw, pt, len * goo, r * goo)
      }
    }

    this.#mucusMesh?.dispose()
    this.#mucusMesh = mucusRaw.idx.length > 0 ? this.#engine.createMesh(finalizeRawGeom(mucusRaw)) : null
  }

  resize(width: number, height: number): void {
    if (this.#disposed) return
    this.#engine.resize()
    this.#updateCameraMatrices(Math.max(1, width) / Math.max(1, height))
  }

  /** Project a 3D world point into 2D viewport screen pixels matching WebGL2 camera 1:1. */
  projectToScreen(
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
  ): { readonly x: number; readonly y: number } {
    const m = this.#vpMat
    const cx = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!
    const cy = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!
    const cw = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!
    const invW = Math.abs(cw) > 1e-6 ? 1 / cw : 1
    return {
      x: (cx * invW * 0.5 + 0.5) * width,
      y: (0.5 - cy * invW * 0.5) * height,
    }
  }

  /** Unproject a 2D viewport pointer position onto the z = 0 foreground interaction plane. */
  unprojectToWorld(
    sx: number,
    sy: number,
    width: number,
    height: number,
  ): { readonly x: number; readonly y: number } {
    const ndcX = (sx / Math.max(1, width)) * 2 - 1
    const ndcY = 1 - (sy / Math.max(1, height)) * 2
    const ray = rayFromNdc(ndcX, ndcY, this.#invVpMat)
    if (Math.abs(ray.dir[2]) < 1e-6) return { x: 0, y: 0 }
    const t = -ray.origin[2] / ray.dir[2]
    return {
      x: ray.origin[0] + ray.dir[0] * t,
      y: ray.origin[1] + ray.dir[1] * t,
    }
  }

  render(
    sim: VascularSimState,
    _dtSec: number,
    crystallize: number,
    cinematic: boolean,
    lowCeiling = false,
  ): void {
    if (this.#disposed) return
    const goo = 1 - crystallize
    const lowCeil = lowCeiling ? 1.0 : 0.0

    // Subtle hypnotic macro camera breathing in cinematic mode
    if (cinematic) {
      this.#eye = [
        Math.sin(sim.timeSec * 0.25) * 0.14 * goo,
        Math.cos(sim.timeSec * 0.21) * 0.09 * goo,
        6.15 - Math.sin(sim.timeSec * 0.3) * 0.16 * goo,
      ]
    } else {
      this.#eye = [0, 0, 6.15]
    }
    this.#updateCameraMatrices(this.#aspect)

    const orgOpacity = Math.max(0, Math.min(1, 1 - Math.max(0, (crystallize - 0.18) / 0.72)))
    const mucusOpacity = Math.max(0, Math.min(1, 1 - Math.max(0, (crystallize - 0.08) / 0.42)))

    // Rebuild dynamic arteries & mucus ONLY when morph changes, a hub is dragged, or hubs are in motion
    let needsRebuild =
      this.#lastArteryCryst < 0 ||
      Math.abs(this.#lastArteryCryst - crystallize) > 0.004 ||
      sim.draggedIndex !== null
    if (!needsRebuild) {
      for (const n of sim.nodes) {
        if (Math.abs(n.vx) > 0.002 || Math.abs(n.vy) > 0.002) {
          needsRebuild = true
          break
        }
      }
    }
    if (needsRebuild) {
      this.#rebuildDynamicArteriesAndMucus(sim, crystallize)
      this.#lastArteryCryst = crystallize
    }

    // Begin linear-HDR frame inside @vein/gl3d
    this.#engine.beginFrame({
      view: this.#viewMat,
      proj: this.#projMat,
      eye: this.#eye,
    })

    // 1. Volumetric darkroom oxblood void -> #0A0D12 Manim blackboard backdrop
    this.#engine.drawFullscreenQuad(
      this.#backdropProg,
      {
        uTime: sim.timeSec,
        uCrystallize: crystallize,
        uLowCeiling: lowCeil,
      },
      { depthTest: false, depthWrite: false, doubleSided: true, blend: 'opaque' },
    )

    if (orgOpacity > 0.01) {
      const oxState = {
        blend: 'alpha' as const,
        depthTest: true,
        depthWrite: true,
        doubleSided: false,
      }

      // 2. Out-of-focus background DOF layer
      for (const item of this.#bgItems) {
        this.#engine.drawMeshWithProgram(
          item.mesh,
          this.#oxbloodProg,
          {
            uViewProj: this.#vpMat,
            uModel: item.model,
            uEye: this.#eye,
            uTime: sim.timeSec,
            uBpm: sim.bpm,
            uCrystallize: crystallize,
            uDepthAtten: 0.92,
            uOpacity: orgOpacity,
            uLowCeiling: lowCeil,
          },
          oxState,
        )
      }

      // 3. Foreground organically fused somas + 4-level dendritic trees + root stems
      for (let i = 0; i < this.#hubBundles.length; i++) {
        const bundle = this.#hubBundles[i]!
        const node = sim.nodes[i]!
        const pulseScale = 1 + node.pulse * 0.055 * goo
        const shrink = 1 - crystallize * 0.55
        const sc = pulseScale * shrink
        mat4ComposeTRS([node.x, node.y, node.z], [0, 0, 0], [sc, sc, sc], this.#tmpModel)

        for (const mesh of bundle.meshes) {
          this.#engine.drawMeshWithProgram(
            mesh,
            this.#oxbloodProg,
            {
              uViewProj: this.#vpMat,
              uModel: this.#tmpModel,
              uEye: this.#eye,
              uTime: sim.timeSec,
              uBpm: sim.bpm,
              uCrystallize: crystallize,
              uDepthAtten: bundle.isDeep ? 0.92 : 0.0,
              uOpacity: orgOpacity,
              uLowCeiling: lowCeil,
            },
            oxState,
          )
        }
      }

      // 4. Dynamic S-curve arteries
      for (let i = 0; i < this.#arteryMeshes.length; i++) {
        const mesh = this.#arteryMeshes[i]
        if (!mesh) continue
        this.#engine.drawMeshWithProgram(
          mesh,
          this.#oxbloodProg,
          {
            uViewProj: this.#vpMat,
            uModel: this.#idMat,
            uEye: this.#eye,
            uTime: sim.timeSec,
            uBpm: sim.bpm,
            uCrystallize: crystallize,
            uDepthAtten: i >= 6 ? 0.92 : 0.0,
            uOpacity: orgOpacity,
            uLowCeiling: lowCeil,
          },
          oxState,
        )
      }

      // 5. Clear wet-glass Fresnel tension webs & hanging teardrop droplets
      if (this.#mucusMesh !== null && mucusOpacity > 0.01) {
        this.#engine.drawMeshWithProgram(
          this.#mucusMesh,
          this.#mucusProg,
          {
            uViewProj: this.#vpMat,
            uModel: this.#idMat,
            uEye: this.#eye,
            uOpacity: mucusOpacity,
            uLowCeiling: lowCeil,
          },
          {
            blend: 'alpha',
            depthTest: true,
            depthWrite: false,
            doubleSided: true,
          },
        )
      }
    }

    // 6. Selective half-res Gaussian bloom + ACES filmic tonemap to screen
    this.#engine.endFrame()
  }

  dispose(): void {
    if (this.#disposed) return
    this.#disposed = true
    for (const item of this.#bgItems) item.mesh.dispose()
    for (const b of this.#hubBundles) {
      for (const m of b.meshes) m.dispose()
    }
    for (const m of this.#arteryMeshes) m?.dispose()
    this.#mucusMesh?.dispose()
    this.#backdropProg.dispose()
    this.#oxbloodProg.dispose()
    this.#mucusProg.dispose()
    this.#engine.dispose()
  }
}
