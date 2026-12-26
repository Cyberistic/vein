// Floating-origin f64 3D tilted camera with unclamped 10^12x continuous zoom (1e-4 -> 1e8),
// dolly-zoom 2D<->3D morph, and exact analytical ray-plane picking.

const DEG_TO_RAD = Math.PI / 180;
const FOV_Y_RAD = 35 * DEG_TO_RAD;
const TAN_HALF_FOV = Math.tan(FOV_Y_RAD * 0.5);

export const MIN_ZOOM = 1e-4;
export const MAX_ZOOM = 1e8;

const SUPERSCRIPTS: Readonly<Record<string, string>> = {
  "-": "⁻",
  "0": "⁰",
  "1": "¹",
  "2": "²",
  "3": "³",
  "4": "⁴",
  "5": "⁵",
  "6": "⁶",
  "7": "⁷",
  "8": "⁸",
  "9": "⁹",
};

function toSuperscript(n: number): string {
  return String(n)
    .split("")
    .map((ch) => SUPERSCRIPTS[ch] ?? ch)
    .join("");
}

/** Format raw zoom factor cleanly across 12 orders of magnitude (e.g. 1.00×, 10⁴×, 10⁸×). */
export function formatZoomMagnitude(zoom: number): string {
  const z = Math.max(MIN_ZOOM, zoom);
  if (z >= 1000) {
    const exp = Math.floor(Math.log10(z));
    const mant = z / Math.pow(10, exp);
    if (Math.abs(mant - 1) < 0.04) {
      return `10${toSuperscript(exp)}×`;
    }
    return `${mant.toFixed(1)}×10${toSuperscript(exp)}×`;
  }
  if (z >= 10) return `${z.toFixed(1)}×`;
  if (z >= 0.01) return `${z.toFixed(2)}×`;
  const exp = Math.floor(Math.log10(z));
  const mant = z / Math.pow(10, exp);
  if (Math.abs(mant - 1) < 0.05) return `10${toSuperscript(exp)}×`;
  return `${mant.toFixed(1)}×10${toSuperscript(exp)}×`;
}

/** Format cumulative zoom span relative to MIN_ZOOM (1e-4 -> 1e8 = 10¹²×). */
export function formatDynamicZoomSpan(zoom: number): string {
  const span = Math.max(1, zoom / MIN_ZOOM);
  const exp = Math.floor(Math.log10(span));
  if (exp >= 3) {
    const mant = span / Math.pow(10, exp);
    return Math.abs(mant - 1) < 0.08 ? `10${toSuperscript(exp)}×` : `${mant.toFixed(1)}×10${toSuperscript(exp)}×`;
  }
  return `${span.toFixed(0)}×`;
}

export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

export interface WorldRect {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export interface CameraMatrices {
  readonly viewProj: Float32Array;
  readonly invViewProj: Float32Array;
  readonly eyeLocalX: number;
  readonly eyeLocalY: number;
  readonly eyeLocalZ: number;
  readonly distance: number;
  readonly worldHalfSpan: number;
}

export class Camera3D {
  public cx = 0;
  public cy = 0;
  public zoom = 1.0; // px per world unit at z=0 focus point
  public pitchDeg = 38;
  public targetPitchDeg = 38;
  public targetCx = 0;
  public targetCy = 0;
  public targetZoom = 1.0;
  public viewportW = 1280;
  public viewportH = 720;

  private readonly vp64 = new Float64Array(16);
  private readonly inv64 = new Float64Array(16);
  private readonly vp32 = new Float32Array(16);
  private readonly inv32 = new Float32Array(16);
  private eyeX = 0;
  private eyeY = 0;
  private eyeZ = 800;
  private dist = 800;
  private dirty = true;

  public setViewport(w: number, h: number): void {
    const nw = Math.max(1, w);
    const nh = Math.max(1, h);
    if (nw !== this.viewportW || nh !== this.viewportH) {
      this.viewportW = nw;
      this.viewportH = nh;
      this.dirty = true;
    }
  }

  public setPitchTarget(deg: number): void {
    this.targetPitchDeg = Math.max(0, Math.min(62, deg));
  }

  public snapToTargets(): void {
    this.cx = this.targetCx;
    this.cy = this.targetCy;
    this.zoom = this.targetZoom;
    this.pitchDeg = this.targetPitchDeg;
    this.dirty = true;
  }

  public fitBounds(minX: number, minY: number, maxX: number, maxY: number, padding = 1.25): void {
    const bw = Math.max(1e-8, maxX - minX);
    const bh = Math.max(1e-8, maxY - minY);
    this.targetCx = (minX + maxX) * 0.5;
    this.targetCy = (minY + maxY) * 0.5;
    const zx = this.viewportW / (bw * padding);
    const zy = this.viewportH / (bh * padding);
    this.targetZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.min(zx, zy)));
  }

  public step(dt: number): void {
    const clampedDt = Math.min(dt, 0.05);
    const k = 1 - Math.exp(-clampedDt * 14);
    const kZoom = 1 - Math.exp(-clampedDt * 8.5);
    const prevCx = this.cx;
    const prevCy = this.cy;
    const prevZ = this.zoom;
    const prevP = this.pitchDeg;

    this.cx += (this.targetCx - this.cx) * k;
    this.cy += (this.targetCy - this.cy) * k;
    // Logarithmic zoom interpolation guarantees smooth constant-rate deep dives across 10^12x!
    const logCur = Math.log(Math.max(MIN_ZOOM, this.zoom));
    const logTgt = Math.log(Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.targetZoom)));
    const nextLog = Math.abs(logTgt - logCur) < 1e-4 ? logTgt : logCur + (logTgt - logCur) * kZoom;
    this.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.exp(nextLog)));
    this.pitchDeg += (this.targetPitchDeg - this.pitchDeg) * k;

    if (
      Math.abs(this.cx - prevCx) > 1e-12 ||
      Math.abs(this.cy - prevCy) > 1e-12 ||
      Math.abs(this.zoom - prevZ) > prevZ * 1e-6 ||
      Math.abs(this.pitchDeg - prevP) > 1e-5
    ) {
      this.dirty = true;
    }
  }

  public panByScreen(dxPx: number, dyPx: number): void {
    const p0 = this.screenToWorld(this.viewportW * 0.5, this.viewportH * 0.5, 0);
    const p1 = this.screenToWorld(this.viewportW * 0.5 - dxPx, this.viewportH * 0.5 - dyPx, 0);
    const ddx = p1.x - p0.x;
    const ddy = p1.y - p0.y;
    this.cx += ddx;
    this.cy += ddy;
    this.targetCx = this.cx;
    this.targetCy = this.cy;
    this.dirty = true;
  }

  public zoomToCursor(sx: number, sy: number, factor: number): void {
    const before = this.screenToWorld(sx, sy, 0);
    const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.zoom * factor));
    this.zoom = nextZoom;
    this.targetZoom = nextZoom;
    this.dirty = true;
    const after = this.screenToWorld(sx, sy, 0);
    const dx = before.x - after.x;
    const dy = before.y - after.y;
    this.cx += dx;
    this.cy += dy;
    this.targetCx = this.cx;
    this.targetCy = this.cy;
    this.dirty = true;
  }

  public matrices(): CameraMatrices {
    if (this.dirty) {
      this.recompute();
    }
    const worldH = this.viewportH / Math.max(this.zoom, MIN_ZOOM);
    const worldW = this.viewportW / Math.max(this.zoom, MIN_ZOOM);
    return {
      viewProj: this.vp32,
      invViewProj: this.inv32,
      eyeLocalX: this.eyeX,
      eyeLocalY: this.eyeY,
      eyeLocalZ: this.eyeZ,
      distance: this.dist,
      worldHalfSpan: Math.max(worldW, worldH) * 0.95,
    };
  }

  /** Approximate world-space AABB visible inside the current screen viewport (for culling & minimap). */
  public visibleWorldRect(): WorldRect {
    const tl = this.screenToWorld(0, 0, 0);
    const tr = this.screenToWorld(this.viewportW, 0, 0);
    const bl = this.screenToWorld(0, this.viewportH, 0);
    const br = this.screenToWorld(this.viewportW, this.viewportH, 0);
    return {
      minX: Math.min(tl.x, tr.x, bl.x, br.x),
      minY: Math.min(tl.y, tr.y, bl.y, br.y),
      maxX: Math.max(tl.x, tr.x, bl.x, br.x),
      maxY: Math.max(tl.y, tr.y, bl.y, br.y),
    };
  }

  /** Exact analytical ray-plane unprojection from CSS screen px -> world (x, y) on z = zPlane. */
  public screenToWorld(sx: number, sy: number, zPlane = 0): Vec2 {
    if (this.dirty) this.recompute();
    const u = (2 * sx) / this.viewportW - 1;
    const v = 1 - (2 * sy) / this.viewportH;
    const near = unprojectNdc(this.inv64, u, v, -1);
    const far = unprojectNdc(this.inv64, u, v, 1);
    const dz = far.z - near.z;
    if (Math.abs(dz) < 1e-9) {
      return { x: this.cx, y: this.cy };
    }
    const t = (zPlane - near.z) / dz;
    return {
      x: this.cx + near.x + t * (far.x - near.x),
      y: this.cy + near.y + t * (far.y - near.y),
    };
  }

  /** Project a world point (wx, wy, wz) into CSS screen pixel coordinates + perspective scale. */
  public worldToScreen(wx: number, wy: number, wz = 0): { x: number; y: number; w: number; visible: boolean } {
    if (this.dirty) this.recompute();
    const lx = wx - this.cx;
    const ly = wy - this.cy;
    const m = this.vp64;
    const cx = m[0]! * lx + m[4]! * ly + m[8]! * wz + m[12]!;
    const cy = m[1]! * lx + m[5]! * ly + m[9]! * wz + m[13]!;
    const cw = m[3]! * lx + m[7]! * ly + m[11]! * wz + m[15]!;
    if (cw <= 1e-12) {
      return { x: -9999, y: -9999, w: 0, visible: false };
    }
    const ndcX = cx / cw;
    const ndcY = cy / cw;
    return {
      x: (ndcX * 0.5 + 0.5) * this.viewportW,
      y: (0.5 - ndcY * 0.5) * this.viewportH,
      w: cw,
      visible: ndcX >= -1.35 && ndcX <= 1.35 && ndcY >= -1.35 && ndcY <= 1.35,
    };
  }

  private recompute(): void {
    const pitch = this.pitchDeg * DEG_TO_RAD;
    const worldH = this.viewportH / Math.max(this.zoom, MIN_ZOOM);
    const aspect = this.viewportW / Math.max(this.viewportH, 1);

    // Dolly-zoom smooth transition: near pitch=0 use telephoto near-ortho perspective
    const tanHalf = Math.max(0.02, TAN_HALF_FOV);
    const dist = worldH / (2 * tanHalf);
    this.dist = dist;

    // Camera-local space: target is always (0, 0, 0); +X right, +Y down on plane, +Z up out of blood
    // Eye sits toward +Y (bottom of screen) and +Z (above plane) looking toward origin
    const sinP = Math.sin(pitch);
    const cosP = Math.cos(pitch);
    this.eyeX = 0;
    this.eyeY = dist * sinP;
    this.eyeZ = dist * cosP;

    // Forward vector f = normalize(target - eye) = (0, -sinP, -cosP)
    // Right vector r = (1, 0, 0)
    // Screen Up vector u = (0, -cosP, sinP) -> maps -Y world to +Y screen (top of canvas)
    const V = new Float64Array(16);
    // Column-major view matrix: rows are r, u, -f
    V[0] = 1;
    V[1] = 0;
    V[2] = 0;
    V[3] = 0;

    V[4] = 0;
    V[5] = -cosP;
    V[6] = sinP;
    V[7] = 0;

    V[8] = 0;
    V[9] = sinP;
    V[10] = cosP;
    V[11] = 0;

    // Translation: -dot(axis, eye)
    V[12] = 0;
    V[13] = 0; // -(-cosP * dist*sinP + sinP * dist*cosP) = 0
    V[14] = -dist; // -(sinP * dist*sinP + cosP * dist*cosP) = -dist
    V[15] = 1;

    // Scale-invariant perspective frustum (never near-clips even at zoom = 1e8!)
    const zNear = Math.max(1e-9, dist * 0.02);
    const zFar = Math.max(zNear * 1000, dist * 16.0);
    const f = 1 / tanHalf;
    const P = new Float64Array(16);
    P[0] = f / aspect;
    P[5] = f;
    P[10] = (zFar + zNear) / (zNear - zFar);
    P[11] = -1;
    P[14] = (2 * zFar * zNear) / (zNear - zFar);

    mulMat4(P, V, this.vp64);
    invertMat4(this.vp64, this.inv64);
    for (let i = 0; i < 16; i += 1) {
      this.vp32[i] = this.vp64[i]!;
      this.inv32[i] = this.inv64[i]!;
    }
    this.dirty = false;
  }
}

function unprojectNdc(inv: Float64Array, x: number, y: number, z: number): { x: number; y: number; z: number } {
  const rx = inv[0]! * x + inv[4]! * y + inv[8]! * z + inv[12]!;
  const ry = inv[1]! * x + inv[5]! * y + inv[9]! * z + inv[13]!;
  const rz = inv[2]! * x + inv[6]! * y + inv[10]! * z + inv[14]!;
  const rw = inv[3]! * x + inv[7]! * y + inv[11]! * z + inv[15]!;
  const iw = Math.abs(rw) > 1e-12 ? 1 / rw : 1;
  return { x: rx * iw, y: ry * iw, z: rz * iw };
}

function mulMat4(a: Float64Array, b: Float64Array, out: Float64Array): void {
  for (let col = 0; col < 4; col += 1) {
    for (let row = 0; row < 4; row += 1) {
      out[col * 4 + row] =
        a[0 * 4 + row]! * b[col * 4 + 0]! +
        a[1 * 4 + row]! * b[col * 4 + 1]! +
        a[2 * 4 + row]! * b[col * 4 + 2]! +
        a[3 * 4 + row]! * b[col * 4 + 3]!;
    }
  }
}

function invertMat4(m: Float64Array, out: Float64Array): void {
  const m00 = m[0]!, m01 = m[1]!, m02 = m[2]!, m03 = m[3]!;
  const m10 = m[4]!, m11 = m[5]!, m12 = m[6]!, m13 = m[7]!;
  const m20 = m[8]!, m21 = m[9]!, m22 = m[10]!, m23 = m[11]!;
  const m30 = m[12]!, m31 = m[13]!, m32 = m[14]!, m33 = m[15]!;

  const b00 = m00 * m11 - m01 * m10;
  const b01 = m00 * m12 - m02 * m10;
  const b02 = m00 * m13 - m03 * m10;
  const b03 = m01 * m12 - m02 * m11;
  const b04 = m01 * m13 - m03 * m11;
  const b05 = m02 * m13 - m03 * m12;
  const b06 = m20 * m31 - m21 * m30;
  const b07 = m20 * m32 - m22 * m30;
  const b08 = m20 * m33 - m23 * m30;
  const b09 = m21 * m32 - m22 * m31;
  const b10 = m21 * m33 - m23 * m31;
  const b11 = m22 * m33 - m23 * m32;

  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (Math.abs(det) < 1e-18) det = 1;
  det = 1 / det;

  out[0] = (m11 * b11 - m12 * b10 + m13 * b09) * det;
  out[1] = (m02 * b10 - m01 * b11 - m03 * b09) * det;
  out[2] = (m31 * b05 - m32 * b04 + m33 * b03) * det;
  out[3] = (m22 * b04 - m21 * b05 - m23 * b03) * det;
  out[4] = (m12 * b08 - m10 * b11 - m13 * b07) * det;
  out[5] = (m00 * b11 - m02 * b08 + m03 * b07) * det;
  out[6] = (m32 * b02 - m30 * b05 - m33 * b01) * det;
  out[7] = (m20 * b05 - m22 * b02 + m23 * b01) * det;
  out[8] = (m10 * b10 - m11 * b08 + m13 * b06) * det;
  out[9] = (m01 * b08 - m00 * b10 - m03 * b06) * det;
  out[10] = (m30 * b04 - m31 * b02 + m33 * b00) * det;
  out[11] = (m21 * b02 - m20 * b04 - m23 * b00) * det;
  out[12] = (m11 * b07 - m10 * b09 - m12 * b06) * det;
  out[13] = (m00 * b09 - m01 * b07 + m02 * b06) * det;
  out[14] = (m31 * b01 - m30 * b03 - m32 * b00) * det;
  out[15] = (m20 * b03 - m21 * b01 + m22 * b00) * det;
}
