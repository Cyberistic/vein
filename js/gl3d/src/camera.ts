import {
  mat4Invert,
  mat4LookAt,
  mat4Mul,
  mat4Perspective,
  rayFromNdc,
  v3Add,
  v3Cross,
  v3Norm,
  v3Scale,
  type Mat4,
  type Ray,
  type Vec3,
} from './math.ts'

export interface OrbitCameraOptions {
  readonly yaw?: number
  readonly pitch?: number
  readonly dist?: number
  readonly target?: Vec3
  readonly fovDeg?: number
  readonly near?: number
  readonly far?: number
  readonly minDist?: number
  readonly maxDist?: number
  readonly minPitch?: number
  readonly maxPitch?: number
  readonly damping?: number
  readonly enableOrbit?: boolean
  readonly enableZoom?: boolean
  readonly enablePan?: boolean
}

export interface ScreenProjection {
  readonly x: number
  readonly y: number
  readonly visible: boolean
  readonly ndcZ: number
}

export class OrbitCamera {
  yaw: number
  pitch: number
  dist: number
  target: [number, number, number]

  targetYaw: number
  targetPitch: number
  targetDist: number
  targetFocus: [number, number, number]

  fovDeg: number
  near: number
  far: number
  minDist: number
  maxDist: number
  minPitch: number
  maxPitch: number
  damping: number
  enableOrbit: boolean
  enableZoom: boolean
  enablePan: boolean

  private readonly _view: Mat4 = new Float32Array(16)
  private readonly _proj: Mat4 = new Float32Array(16)
  private readonly _vp: Mat4 = new Float32Array(16)
  private readonly _invVp: Mat4 = new Float32Array(16)

  constructor(opts: OrbitCameraOptions = {}) {
    this.yaw = opts.yaw ?? 0.65
    this.pitch = opts.pitch ?? 0.45
    this.dist = opts.dist ?? 10
    const t = opts.target ?? [0, 0, 0]
    this.target = [t[0], t[1], t[2]]

    this.targetYaw = this.yaw
    this.targetPitch = this.pitch
    this.targetDist = this.dist
    this.targetFocus = [t[0], t[1], t[2]]

    this.fovDeg = opts.fovDeg ?? 42
    this.near = opts.near ?? 0.05
    this.far = opts.far ?? 500
    this.minDist = opts.minDist ?? 0.5
    this.maxDist = opts.maxDist ?? 180
    this.minPitch = opts.minPitch ?? -1.48
    this.maxPitch = opts.maxPitch ?? 1.48
    this.damping = opts.damping ?? 10
    this.enableOrbit = opts.enableOrbit ?? true
    this.enableZoom = opts.enableZoom ?? true
    this.enablePan = opts.enablePan ?? true
  }

  setImmediate(yaw: number, pitch: number, dist: number, target?: Vec3): void {
    const p = Math.max(this.minPitch, Math.min(this.maxPitch, pitch))
    const d = Math.max(this.minDist, Math.min(this.maxDist, dist))
    this.yaw = this.targetYaw = yaw
    this.pitch = this.targetPitch = p
    this.dist = this.targetDist = d
    if (target) {
      this.target = [target[0], target[1], target[2]]
      this.targetFocus = [target[0], target[1], target[2]]
    }
  }

  update(dt: number): void {
    const k = 1 - Math.exp(-Math.max(0.001, Math.min(0.1, dt)) * this.damping)
    this.yaw += (this.targetYaw - this.yaw) * k
    this.pitch += (this.targetPitch - this.pitch) * k
    this.dist += (this.targetDist - this.dist) * k
    this.target[0] += (this.targetFocus[0] - this.target[0]) * k
    this.target[1] += (this.targetFocus[1] - this.target[1]) * k
    this.target[2] += (this.targetFocus[2] - this.target[2]) * k
  }

  eye(): Vec3 {
    const cp = Math.cos(this.pitch)
    return [
      this.target[0] + this.dist * cp * Math.sin(this.yaw),
      this.target[1] + this.dist * Math.sin(this.pitch),
      this.target[2] + this.dist * cp * Math.cos(this.yaw),
    ]
  }

  viewMatrix(): Mat4 {
    return mat4LookAt(this.eye(), this.target, [0, 1, 0], this._view)
  }

  projMatrix(aspect: number): Mat4 {
    return mat4Perspective((this.fovDeg * Math.PI) / 180, aspect, this.near, this.far, this._proj)
  }

  viewProjMatrix(aspect: number): Mat4 {
    return mat4Mul(this.projMatrix(aspect), this.viewMatrix(), this._vp)
  }

  projectToScreen(worldPos: Vec3, width: number, height: number): ScreenProjection {
    const vp = this.viewProjMatrix(width / Math.max(1, height))
    const x = worldPos[0], y = worldPos[1], z = worldPos[2]
    const cx = vp[0]! * x + vp[4]! * y + vp[8]! * z + vp[12]!
    const cy = vp[1]! * x + vp[5]! * y + vp[9]! * z + vp[13]!
    const cz = vp[2]! * x + vp[6]! * y + vp[10]! * z + vp[14]!
    const cw = vp[3]! * x + vp[7]! * y + vp[11]! * z + vp[15]!
    if (cw <= 1e-6) return { x: -9999, y: -9999, visible: false, ndcZ: 2 }
    const ndcX = cx / cw
    const ndcY = cy / cw
    const ndcZ = cz / cw
    return {
      x: (ndcX * 0.5 + 0.5) * width,
      y: (0.5 - ndcY * 0.5) * height,
      visible: ndcZ >= -1 && ndcZ <= 1,
      ndcZ,
    }
  }

  screenRay(clientX: number, clientY: number, rect: DOMRect): Ray {
    const ndcX = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1
    const ndcY = 1 - ((clientY - rect.top) / Math.max(1, rect.height)) * 2
    const vp = this.viewProjMatrix(rect.width / Math.max(1, rect.height))
    return rayFromNdc(ndcX, ndcY, mat4Invert(vp, this._invVp))
  }

  attach(canvas: HTMLCanvasElement): () => void {
    let mode: 'none' | 'orbit' | 'pan' = 'none'
    let lastX = 0
    let lastY = 0
    let activePtr = -1

    const onDown = (e: PointerEvent): void => {
      if (activePtr !== -1) return
      const isPan = e.button === 2 || e.button === 1 || (e.button === 0 && e.shiftKey)
      if (isPan && this.enablePan) mode = 'pan'
      else if (e.button === 0 && this.enableOrbit) mode = 'orbit'
      else return
      activePtr = e.pointerId
      lastX = e.clientX
      lastY = e.clientY
      canvas.setPointerCapture(e.pointerId)
    }

    const onMove = (e: PointerEvent): void => {
      if (e.pointerId !== activePtr || mode === 'none') return
      const dx = e.clientX - lastX
      const dy = e.clientY - lastY
      lastX = e.clientX
      lastY = e.clientY

      if (mode === 'orbit') {
        this.targetYaw -= dx * 0.0065
        this.targetPitch = Math.max(this.minPitch, Math.min(this.maxPitch, this.targetPitch + dy * 0.0065))
      } else {
        const scale = this.dist * 0.0016
        const fwd = v3Norm([
          this.target[0] - this.eye()[0],
          this.target[1] - this.eye()[1],
          this.target[2] - this.eye()[2],
        ])
        const right = v3Norm(v3Cross(fwd, [0, 1, 0]))
        const up = v3Cross(right, fwd)
        const delta = v3Add(v3Scale(right, -dx * scale), v3Scale(up, dy * scale))
        this.targetFocus[0] += delta[0]
        this.targetFocus[1] += delta[1]
        this.targetFocus[2] += delta[2]
      }
    }

    const onUp = (e: PointerEvent): void => {
      if (e.pointerId !== activePtr) return
      activePtr = -1
      mode = 'none'
      if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId)
    }

    const onWheel = (e: WheelEvent): void => {
      if (!this.enableZoom) return
      e.preventDefault()
      const factor = Math.exp(e.deltaY * 0.0012)
      this.targetDist = Math.max(this.minDist, Math.min(this.maxDist, this.targetDist * factor))
    }

    const onContext = (e: MouseEvent): void => {
      if (this.enablePan) e.preventDefault()
    }

    canvas.addEventListener('pointerdown', onDown)
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerup', onUp)
    canvas.addEventListener('pointercancel', onUp)
    canvas.addEventListener('wheel', onWheel, { passive: false })
    canvas.addEventListener('contextmenu', onContext)

    return () => {
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerup', onUp)
      canvas.removeEventListener('pointercancel', onUp)
      canvas.removeEventListener('wheel', onWheel)
      canvas.removeEventListener('contextmenu', onContext)
    }
  }
}
