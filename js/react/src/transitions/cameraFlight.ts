// van Wijk & Nuij (2003) "Smooth and Efficient Zooming and Panning" hyperbolic camera flights.

import type { VeinViewport } from "../../../core/dist/index.js";
import { clamp01 } from "./easing.ts";
import type { CameraFlightPlan, CameraView } from "./types.ts";

const MIN_VIEW_WIDTH = 1e-4;
const EPS_PAN = 1e-4;

function sanitizeView(v: CameraView): CameraView {
  return {
    cx: Number.isFinite(v.cx) ? v.cx : 0,
    cy: Number.isFinite(v.cy) ? v.cy : 0,
    width: Math.max(MIN_VIEW_WIDTH, Number.isFinite(v.width) ? v.width : 1),
  };
}

/**
 * Plan an optimal constant-visual-velocity camera flight between `from` and `to`
 * using the exact van Wijk & Nuij (2003) hyperbolic metric (`rho` defaults to `1.42`).
 */
export function planCameraFlight(
  fromRaw: CameraView,
  toRaw: CameraView,
  rhoRaw = 1.42,
): CameraFlightPlan {
  const from = sanitizeView(fromRaw);
  const to = sanitizeView(toRaw);
  const rho = Math.max(1.05, Number.isFinite(rhoRaw) ? rhoRaw : 1.42);
  const w0 = from.width;
  const w1 = to.width;
  const u1 = Math.hypot(to.cx - from.cx, to.cy - from.cy);

  if (u1 < EPS_PAN) {
    const totalS = Math.abs(Math.log(w1 / w0)) / rho;
    return {
      from,
      to,
      rho,
      kind: "pure-zoom",
      totalS,
      u1: 0,
      r0: 0,
      r1: 0,
    };
  }

  const rho2 = rho * rho;
  const rho4 = rho2 * rho2;
  const diffW2 = w1 * w1 - w0 * w0;
  const b0 = (diffW2 + rho4 * u1 * u1) / (2 * w0 * rho2 * u1);
  const b1 = (diffW2 - rho4 * u1 * u1) / (2 * w1 * rho2 * u1);
  const r0 = -Math.asinh(b0);
  const r1 = -Math.asinh(b1);
  const totalS = (r1 - r0) / rho;

  if (!Number.isFinite(totalS) || totalS <= 1e-6) {
    return {
      from,
      to,
      rho,
      kind: "pure-pan",
      totalS: u1 / Math.max(w0, MIN_VIEW_WIDTH),
      u1,
      r0: 0,
      r1: 0,
    };
  }

  return {
    from,
    to,
    rho,
    kind: "hyperbolic",
    totalS,
    u1,
    r0,
    r1,
  };
}

export const createCameraFlight = planCameraFlight;

/** Evaluate a planned van Wijk & Nuij camera flight at normalized progress `t` in `[0, 1]`. */
export function evalCameraFlight(flight: CameraFlightPlan, t: number): CameraView {
  const u = clamp01(t);
  if (u <= 0) return flight.from;
  if (u >= 1) return flight.to;

  const { from, to, rho, kind, totalS, u1, r0 } = flight;

  if (kind === "pure-zoom") {
    const ratio = to.width / from.width;
    return {
      cx: from.cx,
      cy: from.cy,
      width: Math.max(MIN_VIEW_WIDTH, from.width * Math.pow(ratio, u)),
    };
  }

  if (kind === "pure-pan") {
    return {
      cx: from.cx + (to.cx - from.cx) * u,
      cy: from.cy + (to.cy - from.cy) * u,
      width: Math.max(MIN_VIEW_WIDTH, from.width + (to.width - from.width) * u),
    };
  }

  const s = u * totalS;
  const coshR0 = Math.cosh(r0);
  const sinhR0 = Math.sinh(r0);
  const arg = rho * s + r0;
  const width = Math.max(MIN_VIEW_WIDTH, (from.width * coshR0) / Math.cosh(arg));
  const dist = (from.width / (rho * rho)) * (coshR0 * Math.tanh(arg) - sinhR0);
  const frac = u1 > 0 ? Math.max(0, Math.min(1, dist / u1)) : u;

  return {
    cx: from.cx + (to.cx - from.cx) * frac,
    cy: from.cy + (to.cy - from.cy) * frac,
    width,
  };
}

/** Convert a `<VeinFlow />` screen viewport `(x, y, zoom, width, height)` to world `CameraView`. */
export function viewportToCameraView(vp: VeinViewport): CameraView {
  const zoom = Math.max(1e-6, Number.isFinite(vp.zoom) ? vp.zoom : 1);
  const width = Math.max(MIN_VIEW_WIDTH, vp.width / zoom);
  return {
    cx: (vp.width * 0.5 - vp.x) / zoom,
    cy: (vp.height * 0.5 - vp.y) / zoom,
    width,
  };
}

/** Convert a world `CameraView` back into a `<VeinFlow />` screen viewport. */
export function cameraViewToViewport(
  view: CameraView,
  widthPx: number,
  heightPx: number,
  dpr = 1,
): VeinViewport {
  const safeW = Math.max(1, widthPx);
  const safeH = Math.max(1, heightPx);
  const zoom = Math.max(1e-4, Math.min(1e4, safeW / Math.max(MIN_VIEW_WIDTH, view.width)));
  return {
    x: safeW * 0.5 - view.cx * zoom,
    y: safeH * 0.5 - view.cy * zoom,
    zoom,
    width: safeW,
    height: safeH,
    dpr,
  };
}
