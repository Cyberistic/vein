// Column-major 3D linear algebra & ray intersection primitives (zero dependencies).

export type Vec3 = readonly [number, number, number]
export type Vec4 = readonly [number, number, number, number]
export type Mat4 = Float32Array
export type Mat3 = Float32Array

export interface Ray {
  readonly origin: Vec3
  readonly dir: Vec3
}

export const vec3 = (x: number, y: number, z: number): Vec3 => [x, y, z]
export const v3Add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const v3Sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const v3Scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s]
export const v3Dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const v3Len = (a: Vec3): number => Math.hypot(a[0], a[1], a[2])

export function v3Cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ]
}

export function v3Norm(a: Vec3): Vec3 {
  const len = Math.hypot(a[0], a[1], a[2])
  return len > 1e-8 ? [a[0] / len, a[1] / len, a[2] / len] : [0, 1, 0]
}

export function v3Lerp(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

export function mat4Identity(out: Mat4 = new Float32Array(16)): Mat4 {
  out.fill(0)
  out[0] = 1
  out[5] = 1
  out[10] = 1
  out[15] = 1
  return out
}

export function mat4Mul(a: Mat4, b: Mat4, out: Mat4 = new Float32Array(16)): Mat4 {
  const r = out === a || out === b ? new Float32Array(16) : out
  for (let c = 0; c < 4; c += 1) {
    const b0 = b[c * 4]!
    const b1 = b[c * 4 + 1]!
    const b2 = b[c * 4 + 2]!
    const b3 = b[c * 4 + 3]!
    r[c * 4] = a[0]! * b0 + a[4]! * b1 + a[8]! * b2 + a[12]! * b3
    r[c * 4 + 1] = a[1]! * b0 + a[5]! * b1 + a[9]! * b2 + a[13]! * b3
    r[c * 4 + 2] = a[2]! * b0 + a[6]! * b1 + a[10]! * b2 + a[14]! * b3
    r[c * 4 + 3] = a[3]! * b0 + a[7]! * b1 + a[11]! * b2 + a[15]! * b3
  }
  if (r !== out) out.set(r)
  return out
}

export function mat4Perspective(
  fovRad: number,
  aspect: number,
  near: number,
  far: number,
  out: Mat4 = new Float32Array(16),
): Mat4 {
  const f = 1 / Math.tan(fovRad * 0.5)
  const nf = 1 / (near - far)
  out.fill(0)
  out[0] = f / Math.max(1e-5, aspect)
  out[5] = f
  out[10] = (far + near) * nf
  out[11] = -1
  out[14] = 2 * far * near * nf
  return out
}

export function mat4LookAt(
  eye: Vec3,
  target: Vec3,
  up: Vec3 = [0, 1, 0],
  out: Mat4 = new Float32Array(16),
): Mat4 {
  const z = v3Norm(v3Sub(eye, target))
  const upNorm = v3Norm(up)
  const safeUp: Vec3 = Math.abs(v3Dot(z, upNorm)) > 0.999
    ? (Math.abs(z[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])
    : upNorm
  const x = v3Norm(v3Cross(safeUp, z))
  const y = v3Cross(z, x)
  out[0] = x[0]; out[1] = y[0]; out[2] = z[0]; out[3] = 0
  out[4] = x[1]; out[5] = y[1]; out[6] = z[1]; out[7] = 0
  out[8] = x[2]; out[9] = y[2]; out[10] = z[2]; out[11] = 0
  out[12] = -v3Dot(x, eye)
  out[13] = -v3Dot(y, eye)
  out[14] = -v3Dot(z, eye)
  out[15] = 1
  return out
}

export function mat4ComposeTRS(
  pos: Vec3,
  rotEulerXYZ: Vec3 = [0, 0, 0],
  scale: Vec3 = [1, 1, 1],
  out: Mat4 = new Float32Array(16),
): Mat4 {
  const cx = Math.cos(rotEulerXYZ[0]), sx = Math.sin(rotEulerXYZ[0])
  const cy = Math.cos(rotEulerXYZ[1]), sy = Math.sin(rotEulerXYZ[1])
  const cz = Math.cos(rotEulerXYZ[2]), sz = Math.sin(rotEulerXYZ[2])
  // R = Rz * Ry * Rx
  const r00 = cz * cy
  const r01 = cz * sy * sx - sz * cx
  const r02 = cz * sy * cx + sz * sx
  const r10 = sz * cy
  const r11 = sz * sy * sx + cz * cx
  const r12 = sz * sy * cx - cz * sx
  const r20 = -sy
  const r21 = cy * sx
  const r22 = cy * cx

  out[0] = r00 * scale[0]; out[1] = r10 * scale[0]; out[2] = r20 * scale[0]; out[3] = 0
  out[4] = r01 * scale[1]; out[5] = r11 * scale[1]; out[6] = r21 * scale[1]; out[7] = 0
  out[8] = r02 * scale[2]; out[9] = r12 * scale[2]; out[10] = r22 * scale[2]; out[11] = 0
  out[12] = pos[0]; out[13] = pos[1]; out[14] = pos[2]; out[15] = 1
  return out
}

export function mat4Invert(m: Mat4, out: Mat4 = new Float32Array(16)): Mat4 {
  const a00 = m[0]!, a01 = m[1]!, a02 = m[2]!, a03 = m[3]!
  const a10 = m[4]!, a11 = m[5]!, a12 = m[6]!, a13 = m[7]!
  const a20 = m[8]!, a21 = m[9]!, a22 = m[10]!, a23 = m[11]!
  const a30 = m[12]!, a31 = m[13]!, a32 = m[14]!, a33 = m[15]!

  const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10
  const b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11
  const b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12
  const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30
  const b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31
  const b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32

  const det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06
  if (Math.abs(det) < 1e-12) return mat4Identity(out)
  const inv = 1 / det

  out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * inv
  out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * inv
  out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * inv
  out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * inv
  out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * inv
  out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * inv
  out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * inv
  out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * inv
  out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * inv
  out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * inv
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * inv
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * inv
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * inv
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * inv
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * inv
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * inv
  return out
}

export function normalMatrix3(m: Mat4, out: Mat3 = new Float32Array(9)): Mat3 {
  const a00 = m[0]!, a01 = m[1]!, a02 = m[2]!
  const a10 = m[4]!, a11 = m[5]!, a12 = m[6]!
  const a20 = m[8]!, a21 = m[9]!, a22 = m[10]!
  const b01 = a22 * a11 - a12 * a21
  const b11 = -a22 * a10 + a12 * a20
  const b21 = a21 * a10 - a11 * a20
  const det = a00 * b01 + a01 * b11 + a02 * b21
  if (Math.abs(det) < 1e-12) {
    out.set([1, 0, 0, 0, 1, 0, 0, 0, 1])
    return out
  }
  const inv = 1 / det
  out[0] = b01 * inv
  out[1] = b11 * inv
  out[2] = b21 * inv
  out[3] = (-a22 * a01 + a02 * a21) * inv
  out[4] = (a22 * a00 - a02 * a20) * inv
  out[5] = (-a21 * a00 + a01 * a20) * inv
  out[6] = (a12 * a01 - a02 * a11) * inv
  out[7] = (-a12 * a00 + a02 * a10) * inv
  out[8] = (a11 * a00 - a01 * a10) * inv
  return out
}

export function mat4TransformPoint(m: Mat4, p: Vec3): Vec3 {
  const x = p[0], y = p[1], z = p[2]
  const w = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!
  const invW = Math.abs(w) > 1e-8 ? 1 / w : 1
  return [
    (m[0]! * x + m[4]! * y + m[8]! * z + m[12]!) * invW,
    (m[1]! * x + m[5]! * y + m[9]! * z + m[13]!) * invW,
    (m[2]! * x + m[6]! * y + m[10]! * z + m[14]!) * invW,
  ]
}

export function rayFromNdc(ndcX: number, ndcY: number, invViewProj: Mat4): Ray {
  const nearPt = mat4TransformPoint(invViewProj, [ndcX, ndcY, -1])
  const farPt = mat4TransformPoint(invViewProj, [ndcX, ndcY, 1])
  return { origin: nearPt, dir: v3Norm(v3Sub(farPt, nearPt)) }
}

export function rayPlaneY(ray: Ray, planeY = 0): Vec3 | null {
  if (Math.abs(ray.dir[1]) < 1e-7) return null
  const t = (planeY - ray.origin[1]) / ray.dir[1]
  if (t < 0) return null
  return v3Add(ray.origin, v3Scale(ray.dir, t))
}

export function rayBox(ray: Ray, min: Vec3, max: Vec3): number | null {
  let tMin = -Infinity
  let tMax = Infinity
  for (let i = 0; i < 3; i += 1) {
    const o = ray.origin[i]!
    const d = ray.dir[i]!
    const lo = min[i]!
    const hi = max[i]!
    if (Math.abs(d) < 1e-8) {
      if (o < lo || o > hi) return null
    } else {
      let t1 = (lo - o) / d
      let t2 = (hi - o) / d
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp }
      tMin = Math.max(tMin, t1)
      tMax = Math.min(tMax, t2)
      if (tMin > tMax) return null
    }
  }
  return tMax >= 0 ? (tMin >= 0 ? tMin : tMax) : null
}
