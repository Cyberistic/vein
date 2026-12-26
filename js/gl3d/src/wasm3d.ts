// Zero-copy TypeScript bridge over Blood's freestanding `vein-3d.wasm` (`packages/render3d`).

import type { PbrMaterial } from './engine.ts'
import type { GeometryData } from './geometry.ts'
import { v3Add, v3Norm, v3Scale, type Mat4, type Ray, type Vec3 } from './math.ts'

export const VEIN3D_ABI_VERSION = 0x0001_0000

export const VEIN3D_PRESETS = {
  OBSIDIAN_SLAB: 0,
  SMOKED_GLASS: 1,
  OXBLOOD_ENAMEL: 2,
  ARTERIAL_RUBY: 3,
  BRUSHED_GOLD: 4,
  ANODIZED_ALUMINUM: 5,
  SOLDER_MASK: 6,
  EMERALD_CRYSTAL: 7,
  SAPPHIRE_GLASS: 8,
} as const

export type Vein3dPresetId = (typeof VEIN3D_PRESETS)[keyof typeof VEIN3D_PRESETS]

export interface Vein3dCameraParams {
  readonly target: Vec3
  readonly yaw: number
  readonly pitch: number
  readonly distance: number
  readonly fovYRad: number
  readonly aspect: number
  readonly near: number
  readonly far: number
}

export interface Vein3dCameraResult {
  readonly view: Mat4
  readonly proj: Mat4
  readonly viewProj: Mat4
  readonly eye: Vec3
  readonly projRevZ: Mat4
}

export interface RayHit {
  readonly t: number
  readonly point: Vec3
}

export interface Vein3dMaterialResult {
  readonly material: PbrMaterial
  readonly ior: number
  readonly colBone: Vec3
  readonly raw: Float32Array
}

interface Vein3dWasmExports {
  readonly memory: WebAssembly.Memory
  readonly __wasm_call_ctors?: () => void
  readonly blood_alloc: (len: number, align: number) => number
  readonly blood_free: (ptr: number, len: number) => void
  readonly vein3d_abi_version: () => number
  readonly vein3d_alloc: (byteLen: number) => bigint
  readonly vein3d_free: (handle: bigint) => number
  readonly vein3d_camera_matrices: (
    tx: number, ty: number, tz: number,
    yaw: number, pitch: number, dist: number,
    fovYRad: number, aspect: number, near: number, far: number,
    outPtr: number, outLen: number,
  ) => number
  readonly vein3d_compose_trs: (
    tx: number, ty: number, tz: number,
    rx: number, ry: number, rz: number,
    sx: number, sy: number, sz: number,
    outPtr: number, outLen: number,
  ) => number
  readonly vein3d_ray_plane_y: (
    tx: number, ty: number, tz: number,
    yaw: number, pitch: number, dist: number,
    fovYRad: number, aspect: number, near: number, far: number,
    ndcX: number, ndcY: number, planeY: number,
    outPtr: number, outLen: number,
  ) => number
  readonly vein3d_ray_plane_z: (
    tx: number, ty: number, tz: number,
    yaw: number, pitch: number, dist: number,
    fovYRad: number, aspect: number, near: number, far: number,
    ndcX: number, ndcY: number, planeZ: number,
    outPtr: number, outLen: number,
  ) => number
  readonly vein3d_ray_aabb: (
    ox: number, oy: number, oz: number,
    dx: number, dy: number, dz: number,
    minX: number, minY: number, minZ: number,
    maxX: number, maxY: number, maxZ: number,
    outPtr: number, outLen: number,
  ) => number
  readonly vein3d_mesh_box: (
    w: number, h: number, d: number,
    vPtr: number, vLen: number, iPtr: number, iLen: number, cPtr: number, cLen: number,
  ) => number
  readonly vein3d_mesh_beveled_slab: (
    w: number, h: number, d: number, bevel: number,
    vPtr: number, vLen: number, iPtr: number, iLen: number, cPtr: number, cLen: number,
  ) => number
  readonly vein3d_mesh_sphere: (
    radius: number, rings: number, segs: number,
    vPtr: number, vLen: number, iPtr: number, iLen: number, cPtr: number, cLen: number,
  ) => number
  readonly vein3d_mesh_cylinder: (
    rTop: number, rBot: number, height: number, segs: number, capped: number,
    vPtr: number, vLen: number, iPtr: number, iLen: number, cPtr: number, cLen: number,
  ) => number
  readonly vein3d_mesh_torus: (
    majorR: number, minorR: number, radialSegs: number, tubularSegs: number,
    vPtr: number, vLen: number, iPtr: number, iLen: number, cPtr: number, cLen: number,
  ) => number
  readonly vein3d_mesh_tube: (
    ptsPtr: number, ptsLen: number, radialSegs: number, capped: number,
    vPtr: number, vLen: number, iPtr: number, iLen: number, cPtr: number, cLen: number,
  ) => number
  readonly vein3d_material_preset: (presetId: number, outPtr: number, outLen: number) => number
}

interface Slot {
  ptr: number
  byteLen: number
}

const E_CAPACITY = -3

function validateExports(raw: WebAssembly.Exports): Vein3dWasmExports {
  const required = [
    'memory', 'blood_alloc', 'blood_free', 'vein3d_abi_version', 'vein3d_alloc', 'vein3d_free',
    'vein3d_camera_matrices', 'vein3d_compose_trs', 'vein3d_ray_plane_y', 'vein3d_ray_plane_z',
    'vein3d_ray_aabb', 'vein3d_mesh_box', 'vein3d_mesh_beveled_slab', 'vein3d_mesh_sphere',
    'vein3d_mesh_cylinder', 'vein3d_mesh_torus', 'vein3d_mesh_tube', 'vein3d_material_preset',
  ]
  for (const name of required) {
    if (!(name in raw)) {
      throw new Error(`vein: vein-3d.wasm missing required export '${name}'`)
    }
  }
  return raw as unknown as Vein3dWasmExports
}

export class Vein3dWasm {
  readonly #ex: Vein3dWasmExports
  readonly #smallSlot: Slot
  readonly #countsSlot: Slot
  #vertSlot: Slot
  #idxSlot: Slot
  #ptsSlot: Slot
  #disposed = false

  private constructor(ex: Vein3dWasmExports) {
    this.#ex = ex
    ex.__wasm_call_ctors?.()
    const ver = ex.vein3d_abi_version() >>> 0
    if (ver !== VEIN3D_ABI_VERSION) {
      throw new Error(`vein: unsupported vein-3d.wasm ABI version 0x${ver.toString(16)}`)
    }
    this.#smallSlot = this.#alloc(67 * 4)
    this.#countsSlot = this.#alloc(2 * 4)
    this.#vertSlot = this.#alloc(4096 * 8 * 4)
    this.#idxSlot = this.#alloc(16384 * 4)
    this.#ptsSlot = this.#alloc(512 * 4 * 4)
  }

  static async fromBytes(bytes: ArrayBuffer | Uint8Array): Promise<Vein3dWasm> {
    const buf: ArrayBuffer = bytes instanceof ArrayBuffer
      ? bytes
      : bytes.slice().buffer
    const mod = await WebAssembly.compile(buf)
    const instance = await WebAssembly.instantiate(mod, {})
    return new Vein3dWasm(validateExports(instance.exports))
  }

  static async fromUrl(url: string): Promise<Vein3dWasm> {
    const res = await fetch(url)
    if (!res.ok) {
      throw new Error(`vein: failed to fetch vein-3d.wasm from ${url} (HTTP ${res.status})`)
    }
    return Vein3dWasm.fromBytes(await res.arrayBuffer())
  }

  #checkLive(): void {
    if (this.#disposed) throw new Error('vein: Vein3dWasm instance already disposed')
  }

  #alloc(byteLen: number): Slot {
    const ptr = this.#ex.blood_alloc(byteLen, 16) >>> 0
    if (ptr === 0) throw new Error(`vein: blood_alloc(${byteLen}) failed`)
    return { ptr, byteLen }
  }

  #free(slot: Slot): void {
    if (slot.ptr !== 0 && slot.byteLen > 0) {
      this.#ex.blood_free(slot.ptr, slot.byteLen)
      slot.ptr = 0
      slot.byteLen = 0
    }
  }

  #ensureSlot(slot: Slot, neededBytes: number): Slot {
    if (slot.byteLen >= neededBytes) return slot
    this.#free(slot)
    const nextBytes = Math.max(neededBytes, slot.byteLen * 2, 1024)
    const fresh = this.#alloc(nextBytes)
    slot.ptr = fresh.ptr
    slot.byteLen = fresh.byteLen
    return slot
  }

  abiVersion(): number {
    this.#checkLive()
    return this.#ex.vein3d_abi_version() >>> 0
  }

  allocScratch(byteLen: number): bigint {
    this.#checkLive()
    return BigInt.asUintN(64, this.#ex.vein3d_alloc(byteLen >>> 0))
  }

  freeScratch(handle: bigint): boolean {
    this.#checkLive()
    return this.#ex.vein3d_free(BigInt.asIntN(64, handle)) === 0
  }

  cameraMatrices(cam: Vein3dCameraParams): Vein3dCameraResult {
    this.#checkLive()
    const rc = this.#ex.vein3d_camera_matrices(
      cam.target[0], cam.target[1], cam.target[2],
      cam.yaw, cam.pitch, cam.distance,
      cam.fovYRad, cam.aspect, cam.near, cam.far,
      this.#smallSlot.ptr, 67,
    )
    if (rc !== 0) throw new Error(`vein: vein3d_camera_matrices failed (${rc})`)
    const f = new Float32Array(this.#ex.memory.buffer, this.#smallSlot.ptr, 67)
    return {
      view: f.slice(0, 16),
      proj: f.slice(16, 32),
      viewProj: f.slice(32, 48),
      eye: [f[48]!, f[49]!, f[50]!],
      projRevZ: f.slice(51, 67),
    }
  }

  composeTrs(
    pos: Vec3,
    rotEulerXYZ: Vec3 = [0, 0, 0],
    scale: Vec3 = [1, 1, 1],
  ): Mat4 {
    this.#checkLive()
    const rc = this.#ex.vein3d_compose_trs(
      pos[0], pos[1], pos[2],
      rotEulerXYZ[0], rotEulerXYZ[1], rotEulerXYZ[2],
      scale[0], scale[1], scale[2],
      this.#smallSlot.ptr, 16,
    )
    if (rc !== 0) throw new Error(`vein: vein3d_compose_trs failed (${rc})`)
    return new Float32Array(this.#ex.memory.buffer, this.#smallSlot.ptr, 16).slice()
  }

  rayPlaneY(cam: Vein3dCameraParams, ndcX: number, ndcY: number, planeY = 0): Vec3 | null {
    this.#checkLive()
    const rc = this.#ex.vein3d_ray_plane_y(
      cam.target[0], cam.target[1], cam.target[2],
      cam.yaw, cam.pitch, cam.distance,
      cam.fovYRad, cam.aspect, cam.near, cam.far,
      ndcX, ndcY, planeY,
      this.#smallSlot.ptr, 3,
    )
    if (rc < 0) throw new Error(`vein: vein3d_ray_plane_y failed (${rc})`)
    if (rc === 0) return null
    const f = new Float32Array(this.#ex.memory.buffer, this.#smallSlot.ptr, 3)
    return [f[0]!, f[1]!, f[2]!]
  }

  rayPlaneZ(cam: Vein3dCameraParams, ndcX: number, ndcY: number, planeZ = 0): Vec3 | null {
    this.#checkLive()
    const rc = this.#ex.vein3d_ray_plane_z(
      cam.target[0], cam.target[1], cam.target[2],
      cam.yaw, cam.pitch, cam.distance,
      cam.fovYRad, cam.aspect, cam.near, cam.far,
      ndcX, ndcY, planeZ,
      this.#smallSlot.ptr, 3,
    )
    if (rc < 0) throw new Error(`vein: vein3d_ray_plane_z failed (${rc})`)
    if (rc === 0) return null
    const f = new Float32Array(this.#ex.memory.buffer, this.#smallSlot.ptr, 3)
    return [f[0]!, f[1]!, f[2]!]
  }

  rayAabb(ray: Ray, min: Vec3, max: Vec3): RayHit | null {
    this.#checkLive()
    const dir = v3Norm(ray.dir)
    const rc = this.#ex.vein3d_ray_aabb(
      ray.origin[0], ray.origin[1], ray.origin[2],
      dir[0], dir[1], dir[2],
      min[0], min[1], min[2],
      max[0], max[1], max[2],
      this.#smallSlot.ptr, 1,
    )
    if (rc < 0) throw new Error(`vein: vein3d_ray_aabb failed (${rc})`)
    if (rc === 0) return null
    const t = new Float32Array(this.#ex.memory.buffer, this.#smallSlot.ptr, 1)[0]!
    return { t, point: v3Add(ray.origin, v3Scale(dir, t)) }
  }

  #runMesh(
    invoke: (vPtr: number, vLen: number, iPtr: number, iLen: number, cPtr: number, cLen: number) => number,
    label: string,
  ): GeometryData {
    this.#checkLive()
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const vLen = this.#vertSlot.byteLen >>> 2
      const iLen = this.#idxSlot.byteLen >>> 2
      const rc = invoke(this.#vertSlot.ptr, vLen, this.#idxSlot.ptr, iLen, this.#countsSlot.ptr, 2)
      if (rc === 0) {
        const counts = new Uint32Array(this.#ex.memory.buffer, this.#countsSlot.ptr, 2)
        const vCount = counts[0]!
        const iCount = counts[1]!
        const vertices = new Float32Array(this.#ex.memory.buffer, this.#vertSlot.ptr, vCount * 8).slice()
        const indices = new Uint32Array(this.#ex.memory.buffer, this.#idxSlot.ptr, iCount).slice()
        return { vertices, indices }
      }
      if (rc !== E_CAPACITY) {
        throw new Error(`vein: ${label} failed (${rc})`)
      }
      this.#vertSlot = this.#ensureSlot(this.#vertSlot, this.#vertSlot.byteLen * 2)
      this.#idxSlot = this.#ensureSlot(this.#idxSlot, this.#idxSlot.byteLen * 2)
    }
    throw new Error(`vein: ${label} exceeded scratch capacity`)
  }

  meshBox(w = 1, h = 1, d = 1): GeometryData {
    return this.#runMesh(
      (vp, vl, ip, il, cp, cl) => this.#ex.vein3d_mesh_box(w, h, d, vp, vl, ip, il, cp, cl),
      'vein3d_mesh_box',
    )
  }

  meshBeveledSlab(w = 1, h = 1, d = 1, bevel = 0.08): GeometryData {
    return this.#runMesh(
      (vp, vl, ip, il, cp, cl) => this.#ex.vein3d_mesh_beveled_slab(w, h, d, bevel, vp, vl, ip, il, cp, cl),
      'vein3d_mesh_beveled_slab',
    )
  }

  meshSphere(radius = 0.5, rings = 20, segments = 32): GeometryData {
    return this.#runMesh(
      (vp, vl, ip, il, cp, cl) => this.#ex.vein3d_mesh_sphere(radius, rings >>> 0, segments >>> 0, vp, vl, ip, il, cp, cl),
      'vein3d_mesh_sphere',
    )
  }

  meshCylinder(radiusTop = 0.5, radiusBottom = 0.5, height = 1, segments = 24, capped = true): GeometryData {
    return this.#runMesh(
      (vp, vl, ip, il, cp, cl) =>
        this.#ex.vein3d_mesh_cylinder(radiusTop, radiusBottom, height, segments >>> 0, capped ? 1 : 0, vp, vl, ip, il, cp, cl),
      'vein3d_mesh_cylinder',
    )
  }

  meshTorus(majorRadius = 1, minorRadius = 0.25, radialSegments = 16, tubularSegments = 32): GeometryData {
    return this.#runMesh(
      (vp, vl, ip, il, cp, cl) =>
        this.#ex.vein3d_mesh_torus(
          majorRadius, minorRadius, radialSegments >>> 0, tubularSegments >>> 0, vp, vl, ip, il, cp, cl,
        ),
      'vein3d_mesh_torus',
    )
  }

  meshTube(
    points: readonly Vec3[],
    radii: number | readonly number[] = 0.04,
    radialSegments = 12,
    capped = false,
  ): GeometryData {
    this.#checkLive()
    const floatsNeeded = points.length * 4
    this.#ptsSlot = this.#ensureSlot(this.#ptsSlot, floatsNeeded * 4)
    const dst = new Float32Array(this.#ex.memory.buffer, this.#ptsSlot.ptr, floatsNeeded)
    for (let i = 0; i < points.length; i += 1) {
      const p = points[i]!
      const r = typeof radii === 'number' ? radii : (radii[Math.min(radii.length - 1, i)] ?? 0.04)
      dst[i * 4] = p[0]
      dst[i * 4 + 1] = p[1]
      dst[i * 4 + 2] = p[2]
      dst[i * 4 + 3] = r
    }
    return this.#runMesh(
      (vp, vl, ip, il, cp, cl) =>
        this.#ex.vein3d_mesh_tube(
          this.#ptsSlot.ptr, floatsNeeded, radialSegments >>> 0, capped ? 1 : 0, vp, vl, ip, il, cp, cl,
        ),
      'vein3d_mesh_tube',
    )
  }

  materialPreset(presetId: number): Vein3dMaterialResult {
    this.#checkLive()
    const rc = this.#ex.vein3d_material_preset(presetId >>> 0, this.#smallSlot.ptr, 19)
    if (rc < 16) throw new Error(`vein: vein3d_material_preset(${presetId}) failed (${rc})`)
    const f = new Float32Array(this.#ex.memory.buffer, this.#smallSlot.ptr, 19).slice()
    const absScalar = f[14]!
    const color: Vec3 = [f[0]!, f[1]!, f[2]!]
    const material: PbrMaterial = {
      color,
      opacity: f[3]!,
      metallic: f[4]!,
      roughness: f[5]!,
      clearcoat: f[6]!,
      clearcoatRoughness: f[7]!,
      emissive: [f[8]!, f[9]!, f[10]!],
      emissiveIntensity: f[11]!,
      fresnelPower: f[12]!,
      transmission: f[13]!,
      absorption: [absScalar * (1.1 - color[0]), absScalar * (1.1 - color[1]), absScalar * (1.1 - color[2])],
    }
    return {
      material,
      ior: f[15]!,
      colBone: [f[16]!, f[17]!, f[18]!],
      raw: f,
    }
  }

  dispose(): void {
    if (this.#disposed) return
    this.#disposed = true
    this.#free(this.#smallSlot)
    this.#free(this.#countsSlot)
    this.#free(this.#vertSlot)
    this.#free(this.#idxSlot)
    this.#free(this.#ptsSlot)
  }
}
