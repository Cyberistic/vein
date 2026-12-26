import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  MAX_DOM_LEASES_HARD_CAP,
  computeDomLeases,
  renderSvgShapePath,
} from "./src/renderer.ts";
import {
  VEIN_BACKGROUND_VARIANTS,
  VEIN_FLOW_THEMES,
  computeAdaptiveGridStep,
  defaultBackgroundForTheme,
  resolveVeinTheme,
} from "./src/theme.ts";
import {
  DEFAULT_CONNECTION_DRIVERS,
  artDrawDriver,
  bezierDriver,
  createConnectionRegistry,
  createPhysicsRopeDriver,
  createVerletRope,
  encodeArtStroke,
  evalArtStroke,
  evalOrganicVine,
  organicVineDriver,
  resolveConnectionDriver,
  roundTaxiDriver,
  stepVerletRope,
} from "./src/connections/index.ts";
import {
  VEIN_SDF_SHAPES,
  WEBGL2_AUTO_THRESHOLD,
  WebGL2NodeLayer,
  resolveSdfShapeId,
  resolveVeinFlowRenderer,
} from "./src/WebGL2NodeLayer.ts";
import {
  VEIN_RATE_FUNCS,
  evalRateFunc,
  manimSmooth,
  staggeredProgress,
  stepSpring1D,
} from "./src/transitions/easing.ts";
import {
  cameraViewToViewport,
  evalCameraFlight,
  planCameraFlight,
  viewportToCameraView,
} from "./src/transitions/cameraFlight.ts";
import {
  interpolateNodes,
  morphPolylines,
  polylinesToSvgPath,
  resamplePolyline,
} from "./src/transitions/morph.ts";
import {
  DEFAULT_PORTAL_ZOOM_THRESHOLD,
  computePortalOpacity,
  computeSubgraphBounds,
  computeSubgraphFitViewport,
  extractNodeSubgraph,
  isEditableEventTarget,
  resolvePortalKeyAction,
  resolvePortalPath,
} from "./src/portal.ts";

// 1. Bounded DOM lease scheduler (hard cap <= 32, priority order, offscreen culling)
{
  const nodes = [];
  for (let i = 0; i < 500; i++) {
    nodes.push({
      id: `n-${i}`,
      position: { x: (i % 25) * 40, y: Math.floor(i / 25) * 30 },
      width: 120,
      height: 48,
      data: { label: `Node ${i}` },
    });
  }

  const viewport = { x: 0, y: 0, zoom: 1, width: 1280, height: 720, dpr: 1 };
  const leases = computeDomLeases(nodes, viewport, new Set(["n-499"]), "n-498", 999);
  assert.equal(MAX_DOM_LEASES_HARD_CAP, 32);
  assert.equal(leases.length, 32);
  assert.equal(leases[0]?.node.id, "n-498", "hovered node must take slot 0");
  assert.equal(leases[1]?.node.id, "n-499", "selected node must take slot 1");

  const offscreen = computeDomLeases(
    [{ id: "far", position: { x: 50_000, y: 50_000 }, data: {} }],
    viewport,
    new Set(),
    null,
    32,
  );
  assert.equal(offscreen.length, 0);
}

// 2. First-class Manim / Paper / Studio / Light / Dark Theme Tokens & Zoom-Synced Background Math
{
  assert.deepEqual([...VEIN_FLOW_THEMES], ["manim", "manim-paper", "studio", "light", "dark"]);
  assert.deepEqual([...VEIN_BACKGROUND_VARIANTS], ["dots", "grid", "numberplane", "none"]);

  const manim = resolveVeinTheme("manim");
  assert.equal(manim.bg, "#0A0D12");
  assert.equal(manim.accentBlue, "#58C4DD");
  assert.equal(manim.accentGold, "#F0AC5F");
  assert.equal(manim.accentGreen, "#83C167");
  assert.equal(manim.accentCoral, "#FC6255");
  assert.equal(manim.accentPurple, "#9A72AC");
  assert.ok(manim.fontMath.includes("STIX Two Text"));
  assert.ok(manim.fontMono.includes("IBM Plex Mono"));

  const paper = resolveVeinTheme("manim-paper");
  assert.equal(paper.bg, "#FAF8F3");
  assert.equal(paper.isLight, true);
  assert.equal(defaultBackgroundForTheme("manim"), "dots");
  assert.equal(defaultBackgroundForTheme("manim-paper"), "dots");

  // Zoom-synchronized grid stays bounded in crisp screen pixel band [12, 96] across 6 orders of magnitude
  for (const zoom of [0.005, 0.05, 0.25, 1.0, 2.5, 10.0]) {
    const g = computeAdaptiveGridStep(zoom, 28);
    assert.ok(g.screenStep >= 12 && g.screenStep <= 96, `shimmer risk at zoom=${zoom}: ${g.screenStep}`);
    assert.equal(g.majorScreenStep, g.screenStep * 4);
  }
}

// 3. Renderer selection contract ("auto" | "webgl2" | "svg" + SSR/Node graceful fallback)
{
  assert.equal(WEBGL2_AUTO_THRESHOLD, 250);
  assert.equal(resolveVeinFlowRenderer("auto", 25, true), "svg");
  assert.equal(resolveVeinFlowRenderer("auto", 249, true), "svg");
  assert.equal(resolveVeinFlowRenderer("auto", 250, true), "webgl2");
  assert.equal(resolveVeinFlowRenderer("auto", 100_000, true), "webgl2");
  assert.equal(resolveVeinFlowRenderer("auto", 100_000, false), "svg", "Node/SSR must fall back to svg");
  assert.equal(resolveVeinFlowRenderer("webgl2", 10, true), "webgl2");
  assert.equal(resolveVeinFlowRenderer("webgl2", 10, false), "svg");
  assert.equal(resolveVeinFlowRenderer("svg", 100_000, true), "svg");
}

// 4. All 10 Universal Vein SDF shapes map cleanly to 0..9 and emit valid SVG fallback paths
{
  assert.equal(VEIN_SDF_SHAPES.length, 10);
  for (let i = 0; i < VEIN_SDF_SHAPES.length; i++) {
    const name = VEIN_SDF_SHAPES[i];
    const id = resolveSdfShapeId(name);
    assert.equal(id, i);
    const path = renderSvgShapePath(id, 10, 20, 160, 64);
    assert.ok(path.startsWith("M ") && path.endsWith(" Z"));
  }
  assert.equal(resolveSdfShapeId("unknown-shape", "hexagon"), 4);
}

// 5. Decoupled ConnectionDriver Registry, Verlet Physics Rope + Tie/Snip, Organic Grow & Art-Draw
{
  const expectedDrivers = ["bezier", "round-taxi", "physics-rope", "organic-vine", "art-draw"];
  for (const id of expectedDrivers) {
    assert.ok(id in DEFAULT_CONNECTION_DRIVERS, `missing built-in driver ${id}`);
  }

  // Custom user driver registration does NOT mutate DEFAULT_CONNECTION_DRIVERS
  const customDriver = {
    id: "custom-step",
    buildPath: (_e, src, dst) => ({
      d: `M ${src.x} ${src.y} L ${dst.x} ${dst.y}`,
      labelPos: { x: (src.x + dst.x) * 0.5, y: (src.y + dst.y) * 0.5 },
    }),
  };
  const reg = createConnectionRegistry({ "custom-step": customDriver });
  assert.equal("custom-step" in DEFAULT_CONNECTION_DRIVERS, false);
  assert.equal(
    resolveConnectionDriver({ id: "e1", source: "a", target: "b", data: { driver: "custom-step" } }, reg).id,
    "custom-step",
  );

  const vp = { x: 0, y: 0, zoom: 1, width: 1280, height: 720, dpr: 1 };
  const baseCtx = { viewport: vp, timeMs: 0, dtMs: 16.67, ties: [] };
  const edge = { id: "e-wire", source: "a", target: "b" };
  const src = { x: 100, y: 200 };
  const dst = { x: 500, y: 260 };

  const bz = bezierDriver.buildPath(edge, src, dst, baseCtx);
  assert.ok(bz.d.startsWith("M ") && bz.d.includes(" C "));

  const rt = roundTaxiDriver.buildPath(edge, src, dst, baseCtx);
  assert.ok(rt.d.includes(" Q "), "round-taxi must emit rounded quadratic bends");

  // Physics Rope: sagging under gravity -> cinched up to tie collar -> drops back down when snipped!
  const rope = createVerletRope("e-rope", { x: 0, y: 100 }, { x: 400, y: 100 }, 12, 1.15);
  for (let i = 0; i < 40; i++) {
    stepVerletRope(rope, { x: 0, y: 100 }, { x: 400, y: 100 }, [], 16.67);
  }
  const midIdx = Math.floor(rope.points.length / 2);
  const freeSagY = rope.points[midIdx].y;
  assert.ok(freeSagY > 115, `free gravity rope must sag below y=100, got ${freeSagY}`);

  // Tie collar pulls midpoint UP to y=40
  const tie = { id: "tie-1", x: 200, y: 40, radius: 12, edgeIds: ["e-rope"] };
  for (let i = 0; i < 12; i++) {
    stepVerletRope(rope, { x: 0, y: 100 }, { x: 400, y: 100 }, [tie], 16.67);
  }
  assert.ok(Math.abs(rope.points[midIdx].y - 40) < 1e-3, `tied midpoint must lock to tie.y=40, got ${rope.points[midIdx].y}`);

  // Snip tie -> rope drops back down under gravity!
  for (let i = 0; i < 60; i++) {
    stepVerletRope(rope, { x: 0, y: 100 }, { x: 400, y: 100 }, [], 16.67);
  }
  const afterSnipY = rope.points[midIdx].y;
  assert.ok(afterSnipY > 110, `snipped rope must fall back under gravity, got ${afterSnipY}`);

  const ropeDriver = createPhysicsRopeDriver();
  const ropeRes = ropeDriver.buildPath({ id: "e-rope-2", source: "a", target: "b" }, src, dst, {
    ...baseCtx,
    ties: [{ id: "tie-2", x: 300, y: 120, radius: 10, edgeIds: ["e-rope-2"] }],
  });
  assert.ok(ropeRes.d.startsWith("M ") && ropeRes.d.includes(" Q "));

  // Organic Vine growth: progress 0 -> start, 0.5 -> midpoint, 1.0 -> dst
  const vine0 = evalOrganicVine("e-vine", { x: 0, y: 0 }, { x: 200, y: 0 }, 0);
  const vineHalf = evalOrganicVine("e-vine", { x: 0, y: 0 }, { x: 200, y: 0 }, 0.5);
  const vineFull = evalOrganicVine("e-vine", { x: 0, y: 0 }, { x: 200, y: 0 }, 1.0);
  assert.equal(vine0.length, 1);
  assert.ok(vineHalf[vineHalf.length - 1].x > 80 && vineHalf[vineHalf.length - 1].x < 120);
  assert.ok(Math.abs(vineFull[vineFull.length - 1].x - 200) < 1e-3);
  const vinePath = organicVineDriver.buildPath(
    { id: "e-vine", source: "a", target: "b", data: { progress: 0.75 } },
    src,
    dst,
    baseCtx,
  );
  assert.ok(vinePath.d.startsWith("M "));

  // Art-Draw chord-relative encoding & smooth deformation under translation, rotation, and scaling!
  const rawStroke = [
    { x: 0, y: 0, width: 1.5 },
    { x: 100, y: -50, width: 3.2 }, // midpoint arched 50px above a 200px chord (v = -0.25)
    { x: 200, y: 0, width: 1.5 },
  ];
  const encoded = encodeArtStroke(rawStroke, { x: 0, y: 0 }, { x: 200, y: 0 });
  assert.equal(encoded.length, 3);
  assert.ok(Math.abs(encoded[1].u - 0.5) < 1e-6);
  assert.ok(Math.abs(encoded[1].v - -0.25) < 1e-6);

  // Stretch chord 2x and rotate 90 deg vertically: (10, 20) -> (10, 420), length = 400
  // Normal for downward chord (0, 1) is (-1, 0), so v = -0.25 -> offset +100 in +x!
  const deformed = evalArtStroke(encoded, { x: 10, y: 20 }, { x: 10, y: 420 });
  assert.ok(Math.abs(deformed[0].x - 10) < 1e-4 && Math.abs(deformed[0].y - 20) < 1e-4);
  assert.ok(Math.abs(deformed[1].x - 110) < 1e-4 && Math.abs(deformed[1].y - 220) < 1e-4);
  assert.ok(Math.abs(deformed[2].x - 10) < 1e-4 && Math.abs(deformed[2].y - 420) < 1e-4);
  assert.equal(deformed[1].width, 3.2);

  const artRes = artDrawDriver.buildPath(
    { id: "e-art", source: "a", target: "b", data: { artStroke: encoded } },
    src,
    dst,
    baseCtx,
  );
  assert.ok(artRes.d.startsWith("M "));
}

// 6. WebGL2NodeLayer theme-aware + grow-only bufferSubData + zero GPU resource leak proof
{
  let nextId = 1;
  const liveShaders = new Set();
  const livePrograms = new Set();
  const liveVaos = new Set();
  const liveBuffers = new Set();
  let bufferDataCalls = 0;
  let bufferSubDataCalls = 0;
  let drawInstancedCalls = 0;

  const mockGl = {
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    ARRAY_BUFFER: 0x8892,
    FLOAT: 0x1406,
    UNSIGNED_INT: 0x1405,
    DYNAMIC_DRAW: 0x88e8,
    DEPTH_TEST: 0x0b71,
    BLEND: 0x0be2,
    SRC_ALPHA: 0x0302,
    ONE_MINUS_SRC_ALPHA: 0x0303,
    ONE: 1,
    TRIANGLES: 4,
    createShader: () => { const s = { id: nextId++ }; liveShaders.add(s); return s; },
    shaderSource: () => {},
    compileShader: () => {},
    getShaderParameter: () => true,
    getShaderInfoLog: () => "",
    deleteShader: (s) => { liveShaders.delete(s); },
    createProgram: () => { const p = { id: nextId++ }; livePrograms.add(p); return p; },
    attachShader: () => {},
    linkProgram: () => {},
    getProgramParameter: () => true,
    getProgramInfoLog: () => "",
    deleteProgram: (p) => { livePrograms.delete(p); },
    createVertexArray: () => { const v = { id: nextId++ }; liveVaos.add(v); return v; },
    bindVertexArray: () => {},
    deleteVertexArray: (v) => { liveVaos.delete(v); },
    createBuffer: () => { const b = { id: nextId++ }; liveBuffers.add(b); return b; },
    bindBuffer: () => {},
    deleteBuffer: (b) => { liveBuffers.delete(b); },
    bufferData: () => { bufferDataCalls += 1; },
    bufferSubData: () => { bufferSubDataCalls += 1; },
    enableVertexAttribArray: () => {},
    vertexAttribPointer: () => {},
    vertexAttribIPointer: () => {},
    vertexAttribDivisor: () => {},
    getUniformLocation: () => ({ id: nextId++ }),
    viewport: () => {},
    disable: () => {},
    enable: () => {},
    blendFuncSeparate: () => {},
    useProgram: () => {},
    uniform1i: () => {},
    uniform1f: () => {},
    uniform2f: () => {},
    uniform3f: () => {},
    uniform4f: () => {},
    drawArrays: () => {},
    drawArraysInstanced: () => { drawInstancedCalls += 1; },
  };

  const layer = new WebGL2NodeLayer(mockGl);
  assert.equal(liveShaders.size, 0);
  const manimPaper = resolveVeinTheme("manim-paper");
  const sampleNodes = Array.from({ length: 300 }, (_, i) => ({
    id: `n-${i}`,
    position: { x: (i % 20) * 200, y: Math.floor(i / 20) * 100 },
    width: 140,
    height: 54,
    data: { shape: VEIN_SDF_SHAPES[i % 10] },
  }));
  const sampleEdges = Array.from({ length: 200 }, (_, i) => ({
    id: `e-${i}`,
    source: `n-${i}`,
    target: `n-${i + 1}`,
  }));

  layer.uploadGraph(sampleNodes, sampleEdges, new Set(["n-0"]), "n-1", "2d", "rounded", manimPaper);
  const dataCallsAfterFirst = bufferDataCalls;
  layer.uploadGraph(sampleNodes, sampleEdges, new Set(["n-2"]), null, "3d", "hexagon", manimPaper);
  assert.equal(bufferDataCalls, dataCallsAfterFirst);
  assert.ok(bufferSubDataCalls >= 4);

  const metrics = layer.render(
    { x: 0, y: 0, zoom: 1, width: 1280, height: 720, dpr: 1 },
    "2d",
    { fromX: 0, fromY: 0, toX: 120, toY: 80 },
    manimPaper,
    "numberplane",
  );
  assert.equal(metrics.nodeCount, 300);
  assert.equal(metrics.edgeCount, 200);
  assert.equal(drawInstancedCalls, 3);

  layer.dispose();
  assert.equal(livePrograms.size, 0);
  assert.equal(liveVaos.size, 0);
  assert.equal(liveBuffers.size, 0);
}

// 7. Transition Engine: Rate Functions, Critically-Damped Spring, van Wijk Camera Flights, Polyline & Node Morphs
{
  assert.equal(VEIN_RATE_FUNCS.length, 6);
  for (const fn of VEIN_RATE_FUNCS) {
    assert.equal(evalRateFunc(fn, 0), 0, `${fn}(0) must be 0`);
    assert.equal(evalRateFunc(fn, -1), 0, `${fn}(-1) must clamp to 0`);
    assert.equal(evalRateFunc(fn, Number.NaN), 0, `${fn}(NaN) must clamp to 0`);
    const atOne = evalRateFunc(fn, 1);
    assert.equal(atOne, fn === "there-and-back" ? 0 : 1, `${fn}(1) mismatch`);
  }
  assert.ok(Math.abs(manimSmooth(0.5) - 0.5) < 1e-6);
  assert.ok(Math.abs(evalRateFunc("there-and-back", 0.5) - 1) < 1e-6);
  assert.ok(Math.abs(evalRateFunc("double-smooth", 0.5) - 0.5) < 1e-6);
  // rush-into is slower early than rush-from
  assert.ok(evalRateFunc("rush-into", 0.25) < evalRateFunc("rush-from", 0.25));

  // Staggered progress: earlier item strictly leads later item mid-flight
  assert.equal(staggeredProgress(0, 0, 5, 0.4), 0);
  assert.equal(staggeredProgress(1, 4, 5, 0.4), 1);
  assert.ok(staggeredProgress(0.4, 0, 5, 0.4) > staggeredProgress(0.4, 4, 5, 0.4));

  // Critically-damped analytical spring converges smoothly without overshoot
  let sp = { value: 0, velocity: 0 };
  for (let i = 0; i < 120; i++) {
    sp = stepSpring1D(sp, 100, 1 / 60, 14);
    assert.ok(Number.isFinite(sp.value) && sp.value >= -1e-6 && sp.value <= 100.0001, `spring overshoot: ${sp.value}`);
  }
  assert.ok(Math.abs(sp.value - 100) < 1e-3, `spring did not converge: ${sp.value}`);
  // Unconditional stability on huge dt
  const bigDt = stepSpring1D({ value: 0, velocity: 500 }, 42, 10, 12);
  assert.ok(Number.isFinite(bigDt.value) && Math.abs(bigDt.value - 42) < 1e-3);

  // van Wijk & Nuij (2003) pure zoom flight
  const zoomFlight = planCameraFlight({ cx: 100, cy: 50, width: 1000 }, { cx: 100, cy: 50, width: 250 });
  assert.equal(zoomFlight.kind, "pure-zoom");
  assert.deepEqual(evalCameraFlight(zoomFlight, 0), zoomFlight.from);
  assert.deepEqual(evalCameraFlight(zoomFlight, 1), zoomFlight.to);
  assert.ok(Math.abs(evalCameraFlight(zoomFlight, 0.5).width - 500) < 1e-3, "pure zoom midpoint must be geometric mean");

  // van Wijk & Nuij (2003) long diagonal zoom+pan hyperbolic flight zooms out over the arc then back in
  const diagFlight = planCameraFlight({ cx: 0, cy: 0, width: 120 }, { cx: 2000, cy: 1500, width: 120 });
  assert.equal(diagFlight.kind, "hyperbolic");
  const midDiag = evalCameraFlight(diagFlight, 0.5);
  assert.ok(midDiag.width > 120 * 2, `hyperbolic flight must zoom out over long pan, got width=${midDiag.width}`);
  assert.ok(Math.abs(midDiag.cx - 1000) < 1e-2 && Math.abs(midDiag.cy - 750) < 1e-2);
  for (let k = 0; k <= 20; k++) {
    const sample = evalCameraFlight(diagFlight, k / 20);
    assert.ok(Number.isFinite(sample.cx) && Number.isFinite(sample.cy) && Number.isFinite(sample.width) && sample.width > 0);
  }
  // Viewport <-> CameraView roundtrip
  const vpOrig = { x: 140, y: -60, zoom: 1.5, width: 1280, height: 720, dpr: 2 };
  const vpRound = cameraViewToViewport(viewportToCameraView(vpOrig), 1280, 720, 2);
  assert.ok(Math.abs(vpRound.x - vpOrig.x) < 1e-3 && Math.abs(vpRound.y - vpOrig.y) < 1e-3 && Math.abs(vpRound.zoom - vpOrig.zoom) < 1e-4);

  // Uniform arc-length polyline resampling + morphing + SVG serialization
  const lShape = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }];
  const resampled = resamplePolyline(lShape, 21);
  assert.equal(resampled.length, 21);
  assert.deepEqual(resampled[0], { x: 0, y: 0 });
  assert.deepEqual(resampled[20], { x: 100, y: 100 });
  for (let i = 1; i < resampled.length; i++) {
    const segLen = Math.hypot(resampled[i].x - resampled[i - 1].x, resampled[i].y - resampled[i - 1].y);
    assert.ok(Math.abs(segLen - 10) < 1e-4, `expected uniform 10px segment, got ${segLen}`);
  }
  const straight = [{ x: 0, y: 0 }, { x: 100, y: 100 }];
  const morphedMid = morphPolylines(lShape, straight, 0.5, 17);
  assert.equal(morphedMid.length, 17);
  assert.ok(morphedMid[8].x > 50 && morphedMid[8].x < 100 && morphedMid[8].y > 0 && morphedMid[8].y < 50);
  const svgD = polylinesToSvgPath(morphedMid);
  assert.ok(svgD.startsWith("M ") && svgD.includes(" L "));

  // Node interpolation: topological rank stagger + enter/exit opacity fade
  const fromNodes = [
    { id: "a", position: { x: 0, y: 0 }, width: 100, height: 40, fillRgba: 0x0000_00ff, data: {} },
    { id: "b", position: { x: 0, y: 100 }, width: 100, height: 40, fillRgba: 0x0000_00ff, data: {} },
    { id: "old", position: { x: 50, y: 50 }, width: 100, height: 40, fillRgba: 0xffff_ffff, data: {} },
  ];
  const toNodes = [
    { id: "a", position: { x: 200, y: 0 }, width: 140, height: 60, fillRgba: 0xffff_ffff, data: {} },
    { id: "b", position: { x: 200, y: 100 }, width: 140, height: 60, fillRgba: 0xffff_ffff, data: {} },
    { id: "new", position: { x: 300, y: 200 }, width: 120, height: 50, fillRgba: 0x58c4_ddff, data: {} },
  ];
  const ranks = new Map([["a", 0], ["b", 2], ["new", 2]]);
  const midNodes = interpolateNodes(fromNodes, toNodes, 0.45, { rateFunc: "manim-smooth", stagger: 0.4, ranks });
  const midA = midNodes.find((n) => n.id === "a");
  const midB = midNodes.find((n) => n.id === "b");
  const midNew = midNodes.find((n) => n.id === "new");
  const midOld = midNodes.find((n) => n.id === "old");
  assert.ok(midA && midB && midA.position.x > midB.position.x, "rank 0 node must lead rank 2 node");
  assert.ok(midNew && midNew.transitionOpacity > 0 && midNew.transitionOpacity < 1, "entering node must fade in");
  assert.ok(midOld && midOld.transitionOpacity > 0 && midOld.transitionOpacity < 1, "exiting node must fade out");

  const endNodes = interpolateNodes(fromNodes, toNodes, 1.0, { ranks });
  assert.equal(endNodes.length, 3);
  assert.equal(endNodes.find((n) => n.id === "old"), undefined, "exiting node must be gone at t=1");
}

// 8. Declarative Infinite Subgraph Portal Zoom (extraction, opacity ramp, multi-level recursive path)
{
  assert.equal(DEFAULT_PORTAL_ZOOM_THRESHOLD, 1.35);
  assert.equal(extractNodeSubgraph({ label: "plain" }), null);

  const level2Sub = {
    title: "Micro Kernel",
    liveValue: "0.42 ms",
    nodes: [
      { id: "m1", position: { x: 0, y: 0 }, width: 120, height: 48, data: { label: "SIMD Pack" } },
      { id: "m2", position: { x: 220, y: 0 }, width: 120, height: 48, data: { label: "Write CSR" } },
    ],
    edges: [{ id: "me1", source: "m1", target: "m2" }],
  };
  const level1Sub = {
    title: "Signal Router",
    liveValue: "gain 1.40×",
    nodes: [
      { id: "s1", position: { x: 0, y: 0 }, width: 150, height: 54, data: { label: "Normalize" } },
      { id: "s2", position: { x: 240, y: 80 }, width: 180, height: 70, data: { label: "Kernel", subgraph: level2Sub } },
    ],
    edges: [{ id: "se1", source: "s1", target: "s2", animated: true }],
  };
  const rootNodes = [
    { id: "r0", position: { x: 0, y: 0 }, width: 160, height: 60, data: { label: "Input" } },
    { id: "r1", position: { x: 260, y: 0 }, width: 320, height: 180, data: { label: "Portal", subgraph: level1Sub } },
  ];
  const rootEdges = [{ id: "re1", source: "r0", target: "r1" }];

  assert.ok(extractNodeSubgraph(rootNodes[1].data) !== null);
  assert.equal(computePortalOpacity(0.5, 1.35), 0.32);
  assert.ok(computePortalOpacity(1.35, 1.35) > 0.7 && computePortalOpacity(1.35, 1.35) < 1);
  assert.equal(computePortalOpacity(2.2, 1.35), 1);

  const bounds = computeSubgraphBounds(level1Sub.nodes);
  assert.equal(bounds.minX, 0);
  assert.equal(bounds.width, 420);
  assert.equal(bounds.height, 150);

  const fitVp = computeSubgraphFitViewport(level1Sub, 1280, 720, 2);
  assert.ok(fitVp.zoom >= 0.45 && fitVp.zoom <= 1.45);

  const depth0 = resolvePortalPath(rootNodes, rootEdges, []);
  assert.equal(depth0.breadcrumbs.length, 0);
  assert.equal(depth0.nodes.length, 2);

  const depth1 = resolvePortalPath(rootNodes, rootEdges, ["r1"]);
  assert.deepEqual(depth1.breadcrumbs, [{ nodeId: "r1", title: "Signal Router" }]);
  assert.equal(depth1.nodes.length, 2);
  assert.equal(depth1.activeSubgraph?.liveValue, "gain 1.40×");

  // Recursive infinite depth: Root -> r1 (Signal Router) -> s2 (Micro Kernel)
  const depth2 = resolvePortalPath(rootNodes, rootEdges, ["r1", "s2"]);
  assert.deepEqual(depth2.breadcrumbs, [
    { nodeId: "r1", title: "Signal Router" },
    { nodeId: "s2", title: "Micro Kernel" },
  ]);
  assert.equal(depth2.nodes[0]?.id, "m1");
  assert.equal(depth2.activeSubgraph?.liveValue, "0.42 ms");

  // Keyboard accessibility: Enter dives into focused portal; Escape/Backspace ascends; editable inputs suppressed
  assert.deepEqual(
    resolvePortalKeyAction("Enter", { isEditableTarget: false, focusedPortalNodeId: "r1", portalDepth: 0 }),
    { kind: "enter", nodeId: "r1" },
  );
  assert.deepEqual(
    resolvePortalKeyAction("Escape", { isEditableTarget: false, focusedPortalNodeId: null, portalDepth: 2 }),
    { kind: "ascend", nextDepth: 1 },
  );
  assert.deepEqual(
    resolvePortalKeyAction("Backspace", { isEditableTarget: false, focusedPortalNodeId: null, portalDepth: 1 }),
    { kind: "ascend", nextDepth: 0 },
  );
  assert.equal(
    resolvePortalKeyAction("Escape", { isEditableTarget: false, focusedPortalNodeId: null, portalDepth: 0 }),
    null,
  );
  assert.equal(
    resolvePortalKeyAction("Backspace", { isEditableTarget: true, focusedPortalNodeId: null, portalDepth: 2 }),
    null,
  );
  assert.equal(
    resolvePortalKeyAction("Enter", { isEditableTarget: true, focusedPortalNodeId: "r1", portalDepth: 0 }),
    null,
  );
  assert.equal(isEditableEventTarget({ tagName: "INPUT" }), true);
  assert.equal(isEditableEventTarget({ tagName: "textarea" }), true);
  assert.equal(isEditableEventTarget({ isContentEditable: true }), true);
  assert.equal(isEditableEventTarget({ tagName: "DIV" }), false);
  assert.equal(isEditableEventTarget(null), false);
}

// 9. Compiled dist/ smoke checks (when built via `tsc -p tsconfig.build.json`)
const here = dirname(fileURLToPath(import.meta.url));
const distWebgl = join(here, "dist", "WebGL2NodeLayer.js");
const distTheme = join(here, "dist", "theme.js");
const distPortal = join(here, "dist", "portal.js");
const distConn = join(here, "dist", "connections", "index.js");
const distEase = join(here, "dist", "transitions", "easing.js");
const distFlight = join(here, "dist", "transitions", "cameraFlight.js");
const distMorph = join(here, "dist", "transitions", "morph.js");
const distIndexDts = join(here, "dist", "index.d.ts");
let distVerified = false;
if (existsSync(distWebgl)) {
  assert.ok(existsSync(distIndexDts), "dist/index.d.ts must exist");
  assert.ok(existsSync(distTheme), "dist/theme.js must exist");
  assert.ok(existsSync(distPortal), "dist/portal.js must exist");
  assert.ok(existsSync(distConn), "dist/connections/index.js must exist");
  assert.ok(existsSync(distEase), "dist/transitions/easing.js must exist");
  assert.ok(existsSync(distFlight), "dist/transitions/cameraFlight.js must exist");
  assert.ok(existsSync(distMorph), "dist/transitions/morph.js must exist");
  const modW = await import(distWebgl);
  const modT = await import(distTheme);
  const modP = await import(distPortal);
  const modC = await import(distConn);
  const modE = await import(distEase);
  const modF = await import(distFlight);
  const modM = await import(distMorph);
  assert.equal(modW.WEBGL2_AUTO_THRESHOLD, 250);
  assert.equal(modT.resolveVeinTheme("manim").bg, "#0A0D12");
  assert.equal(modP.DEFAULT_PORTAL_ZOOM_THRESHOLD, 1.35);
  assert.equal(Object.keys(modC.DEFAULT_CONNECTION_DRIVERS).length, 5);
  assert.equal(modE.VEIN_RATE_FUNCS.length, 6);
  assert.equal(modF.planCameraFlight({ cx: 0, cy: 0, width: 100 }, { cx: 0, cy: 0, width: 50 }).kind, "pure-zoom");
  assert.equal(modM.resamplePolyline([{ x: 0, y: 0 }, { x: 10, y: 0 }], 5).length, 5);
  // 10. Curve-chord V-arrowheads, directed/undirected, explicit ports, marquee, clipboard+edges, undo/redo, KiCad Tag Portals!
  const distArrows = join(here, "dist", "arrows.js");
  assert.ok(existsSync(distArrows), "dist/arrows.js must exist");
  const modA = await import(distArrows);
  const vHead = modA.computePolylineArrowhead([{ x: 0, y: 0 }, { x: 120, y: 0 }], true, "arrow", 2);
  assert.ok(vHead && vHead.d.startsWith("M ") && !vHead.filled, "V-arrow must be open stroked chevron");
  const undir = modA.setEdgeDirection({ id: "e1", source: "a", target: "b" }, "undirected");
  assert.equal(undir.arrowheadStart, "none");
  assert.equal(undir.arrowheadEnd, "none");
  const bidir = modA.setEdgeDirection({ id: "e1", source: "a", target: "b" }, "bidirectional", "diamond");
  assert.equal(bidir.arrowheadStart, "diamond");
  assert.equal(bidir.arrowheadEnd, "diamond");

  const sampleNodes = [
    {
      id: "n1",
      position: { x: 10, y: 20 },
      width: 160,
      height: 80,
      data: { label: "Oscillator" },
      inputs: [{ id: "en", label: "EN", direction: "in" }],
      outputs: [
        { id: "clk", label: "CLK", direction: "out", tag: "CLK_100M" },
        { id: "out", label: "OUT", direction: "out" },
      ],
    },
    {
      id: "n2",
      position: { x: 240, y: 20 },
      width: 160,
      height: 80,
      data: { label: "ALU" },
      inputs: [
        { id: "a", label: "A", direction: "in" },
        { id: "clk_in", label: "CLK", direction: "in", tag: "CLK_100M" },
      ],
      outputs: [{ id: "sum", label: "SUM", direction: "out" }],
    },
  ];
  const sampleEdges = [
    { id: "e1", source: "n1", target: "n2", sourceHandle: "out", targetHandle: "a", direction: "directed" },
  ];
  assert.equal(modA.getNodePorts(sampleNodes[0]).outputs.length, 2);
  assert.deepEqual(modA.selectNodesInMarquee(sampleNodes, { x: 0, y: 0, width: 420, height: 120 }), ["n1", "n2"]);
  const clip = modA.copySubgraphSelection(sampleNodes, sampleEdges, new Set(["n1", "n2"]));
  assert.ok(clip && clip.nodes.length === 2 && clip.edges.length === 1);
  const pasted = modA.pasteSubgraphSelection(clip, sampleNodes, sampleEdges, 36);
  assert.equal(pasted.nodes.length, 4);
  assert.equal(pasted.edges.length, 2, "paste must duplicate internal connections cleanly");
  assert.equal(pasted.edges[1].source, pasted.pastedNodeIds[0]);
  assert.equal(pasted.edges[1].target, pasted.pastedNodeIds[1]);

  let hist = modA.createGraphHistory();
  hist = modA.pushGraphHistory(hist, { nodes: sampleNodes, edges: sampleEdges });
  const u1 = modA.undoGraphHistory(hist, { nodes: pasted.nodes, edges: pasted.edges });
  assert.equal(u1.snapshot?.nodes.length, 2);
  const r1 = modA.redoGraphHistory(u1.history, u1.snapshot);
  assert.equal(r1.snapshot?.nodes.length, 4);

  const portals = modA.collectTagPortals(sampleNodes);
  const tagLinks = modA.resolveTagLinks(portals);
  assert.equal(tagLinks.length, 1);
  assert.equal(tagLinks[0].tag, "CLK_100M");
  assert.equal(tagLinks[0].bidirectional, false);
  assert.equal(tagLinks[0].from.nodeId, "n1");
  assert.equal(tagLinks[0].to.nodeId, "n2");

  // Bidirectional tag portals emit a single deduplicated bidirectional link (`bidirectional: true`)
  const bidirNodes = [
    {
      id: "b1",
      position: { x: 0, y: 0 },
      data: { label: "Bus A" },
      outputs: [{ id: "io", label: "SDA", direction: "inout", tag: "I2C_SDA" }],
    },
    {
      id: "b2",
      position: { x: 300, y: 0 },
      data: { label: "Bus B" },
      inputs: [{ id: "io", label: "SDA", direction: "inout", tag: "I2C_SDA" }],
    },
  ];
  const bidirPortals = modA.collectTagPortals(bidirNodes);
  assert.equal(bidirPortals.length, 2);
  assert.equal(bidirPortals[0].role, "bidirectional");
  assert.equal(bidirPortals[1].role, "bidirectional");
  const bidirLinks = modA.resolveTagLinks(bidirPortals);
  assert.equal(bidirLinks.length, 1, "pairwise bidirectional tags must not duplicate into 2 overlapping links");
  assert.equal(bidirLinks[0].bidirectional, true);
  distVerified = true;
}

console.log(
  JSON.stringify(
    {
      package: "@vein/react",
      status: "PASS",
      themes: VEIN_FLOW_THEMES.length,
      backgrounds: VEIN_BACKGROUND_VARIANTS.length,
      connectionDrivers: Object.keys(DEFAULT_CONNECTION_DRIVERS),
      rateFuncs: VEIN_RATE_FUNCS.length,
      hardCapDomLeases: MAX_DOM_LEASES_HARD_CAP,
      sdfShapes: VEIN_SDF_SHAPES.length,
      gpuLeakCheck: "0 leaked programs/VAOs/VBOs",
      distVerified,
    },
    null,
    2,
  ),
);
