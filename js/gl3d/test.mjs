import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  Gl3dEngine,
  OrbitCamera,
  VEIN3D_ABI_VERSION,
  VEIN3D_PRESETS,
  Vein3dWasm,
  createBeveledBox,
  createBox,
  createCylinder,
  createLines,
  createPlane,
  createSphere,
  createTorus,
  createTube,
  mat4ComposeTRS,
  mat4Identity,
  mat4Invert,
  mat4LookAt,
  mat4Mul,
  mergeGeometries,
  parseWrlGeometry,
  rayBox,
  rayFromNdc,
  rayPlaneY,
  transformGeometry,
} from './dist/index.js'

// 1. Math & ray invariants (including top-down & bottom-up collinear-up mat4LookAt)
const m = mat4ComposeTRS([2, -3, 5], [0.4, 0.9, -0.2], [1.5, 0.75, 2.0])
const inv = mat4Invert(m)
const prod = mat4Mul(m, inv)
for (let r = 0; r < 4; r += 1) {
  for (let c = 0; c < 4; c += 1) {
    const want = r === c ? 1 : 0
    assert.ok(Math.abs(prod[c * 4 + r] - want) < 1e-4, `M*inv(M)[${r},${c}] = ${prod[c * 4 + r]}`)
  }
}
for (const eye of [[0, 10, 0], [0, -10, 0]]) {
  const topView = mat4LookAt(eye, [0, 0, 0], [0, 1, 0])
  const topProd = mat4Mul(topView, mat4Invert(topView))
  for (let i = 0; i < 16; i += 1) assert.ok(Number.isFinite(topView[i]), 'non-finite lookAt')
  assert.ok(Math.abs(topProd[0] - 1) < 1e-4 && Math.abs(topProd[5] - 1) < 1e-4 && Math.abs(topProd[10] - 1) < 1e-4, 'singular lookAt matrix')
}

// 2. OrbitCamera projection & raycast
const cam = new OrbitCamera({ yaw: 0, pitch: 0.4, dist: 10, target: [0, 0, 0], fovDeg: 45 })
const proj = cam.projectToScreen([0, 0, 0], 1440, 900)
assert.ok(proj.visible)
assert.ok(Math.abs(proj.x - 720) < 1e-3 && Math.abs(proj.y - 450) < 1e-3)

const invVp = mat4Invert(cam.viewProjMatrix(1440 / 900))
const centerRay = rayFromNdc(0, 0, invVp)
const planeHit = rayPlaneY(centerRay, 0)
assert.ok(planeHit !== null && Math.hypot(planeHit[0], planeHit[2]) < 1e-3)
const boxHit = rayBox(centerRay, [-1, -1, -1], [1, 1, 1])
assert.ok(boxHit !== null && boxHit > 8 && boxHit < 10)

// 3. Procedural geometry validation + strict outward CCW winding invariant on ALL triangle primitives
const triPrimitives = [
  ['box', createBox(2, 1, 3)],
  ['beveledBox', createBeveledBox(2, 1, 0.4, 0.08, 3)],
  ['sphere', createSphere(1, 24, 16)],
  ['cylinder', createCylinder(0.4, 0.6, 2, 18)],
  ['torus', createTorus(1, 0.25, 12, 24)],
  ['planeXZ', createPlane(10, 10, 4, 4, 'xz')],
  ['planeXY', createPlane(10, 10, 2, 2, 'xy')],
  ['tube', createTube([[0, 0, 0], [1, 1, 0], [2, 0.5, 1], [3, 0, 0]], [0.1, 0.06, 0.08, 0.04], 10, 20)],
  ['verticalTube', createTube([[0, 0, 0], [0, 1, 0], [0, 2, 0], [0, 3, 0]], 0.08, 10, 16)],
]
const geos = [...triPrimitives.map(([, g]) => g), createLines([[[0, 0, 0], [1, 2, 3]], [[-1, 0, 0], [1, 0, 0]]])]
for (const g of geos) {
  assert.ok(g.vertices.length > 0 && g.vertices.length % 8 === 0)
  assert.ok(g.indices.length > 0)
  const vCount = g.vertices.length / 8
  for (let i = 0; i < g.vertices.length; i += 1) {
    assert.ok(Number.isFinite(g.vertices[i]), 'non-finite vertex float')
  }
  for (let i = 0; i < g.indices.length; i += 1) {
    assert.ok(g.indices[i] < vCount, 'index out of bounds')
  }
}
for (const [name, g] of triPrimitives) {
  let checked = 0
  for (let t = 0; t < g.indices.length; t += 3) {
    const i0 = g.indices[t] * 8
    const i1 = g.indices[t + 1] * 8
    const i2 = g.indices[t + 2] * 8
    const e1x = g.vertices[i1] - g.vertices[i0]
    const e1y = g.vertices[i1 + 1] - g.vertices[i0 + 1]
    const e1z = g.vertices[i1 + 2] - g.vertices[i0 + 2]
    const e2x = g.vertices[i2] - g.vertices[i0]
    const e2y = g.vertices[i2 + 1] - g.vertices[i0 + 1]
    const e2z = g.vertices[i2 + 2] - g.vertices[i0 + 2]
    const cx = e1y * e2z - e1z * e2y
    const cy = e1z * e2x - e1x * e2z
    const cz = e1x * e2y - e1y * e2x
    const area2 = Math.hypot(cx, cy, cz)
    if (area2 < 1e-7) continue
    const nx = g.vertices[i0 + 3] + g.vertices[i1 + 3] + g.vertices[i2 + 3]
    const ny = g.vertices[i0 + 4] + g.vertices[i1 + 4] + g.vertices[i2 + 4]
    const nz = g.vertices[i0 + 5] + g.vertices[i1 + 5] + g.vertices[i2 + 5]
    assert.ok(cx * nx + cy * ny + cz * nz > 0, `inward CW winding detected in ${name} tri ${t / 3}`)
    checked += 1
  }
  assert.ok(checked > 0, `no non-degenerate triangles checked for ${name}`)
}
const merged = mergeGeometries([createBox(1, 1, 1), transformGeometry(createSphere(0.5), m)])
assert.equal(merged.indices.length, geos[0].indices.length + createSphere(0.5).indices.length)

// 4. Real KiCad 8.0.8 VRML 2.0 (.wrl) parser verification across all 9 board models
const wrlDir = join(import.meta.dirname, '../../examples/esp32-pcb/public/models')
const wrlFiles = readdirSync(wrlDir).filter((f) => f.endsWith('.wrl')).sort()
assert.equal(wrlFiles.length, 9, 'expected all 9 KiCad .wrl models')
let totalTris = 0
let totalParts = 0
for (const file of wrlFiles) {
  const parts = parseWrlGeometry(readFileSync(join(wrlDir, file), 'utf8'), 2.54)
  assert.ok(parts.length > 0, `no parts parsed from ${file}`)
  for (const part of parts) {
    assert.ok(part.geometry.indices.length >= 3 && part.geometry.indices.length % 3 === 0)
    totalTris += part.geometry.indices.length / 3
    totalParts += 1
  }
}
assert.ok(totalTris > 15000, `expected >15k real KiCad triangles, got ${totalTris}`)

// 5. Real Blood `vein-3d.wasm` end-to-end verification (zero host imports)
const wasmBytes = readFileSync(join(import.meta.dirname, '../wasm/dist/vein-3d.wasm'))
const wasm3d = await Vein3dWasm.fromBytes(wasmBytes)
assert.equal(wasm3d.abiVersion(), VEIN3D_ABI_VERSION)

const handle = wasm3d.allocScratch(256)
assert.ok(handle > 0n)
assert.equal(wasm3d.freeScratch(handle), true)
assert.equal(wasm3d.freeScratch(handle), false)

const camParams = {
  target: [0, 0, 0],
  yaw: 0,
  pitch: 0.4,
  distance: 10,
  fovYRad: Math.PI / 4,
  aspect: 16 / 9,
  near: 0.1,
  far: 200,
}
const camMats = wasm3d.cameraMatrices(camParams)
assert.equal(camMats.view.length, 16)
assert.equal(camMats.proj.length, 16)
assert.equal(camMats.viewProj.length, 16)
assert.equal(camMats.projRevZ.length, 16)
assert.ok(camMats.eye[2] > 8 && camMats.eye[1] > 3)

const trs = wasm3d.composeTrs([3, 4, 5], [0, 0, 0], [2, 2, 2])
assert.equal(trs[0], 2)
assert.equal(trs[12], 3)
assert.equal(trs[13], 4)
assert.equal(trs[14], 5)

const wPlaneHit = wasm3d.rayPlaneY(camParams, 0, 0, 0)
assert.ok(wPlaneHit !== null && Math.hypot(wPlaneHit[0], wPlaneHit[2]) < 1e-3)
const wPlaneZHit = wasm3d.rayPlaneZ(camParams, 0, 0, 0)
assert.ok(wPlaneZHit !== null && Math.abs(wPlaneZHit[2]) < 1e-3)
const wAabbHit = wasm3d.rayAabb({ origin: [0, 0, 5], dir: [0, 0, -1] }, [-1, -1, -1], [1, 1, 1])
assert.ok(wAabbHit !== null && Math.abs(wAabbHit.t - 4) < 1e-4)

const wasmMeshes = [
  ['box', wasm3d.meshBox(2, 1, 3)],
  ['beveledSlab', wasm3d.meshBeveledSlab(2, 1, 0.3, 0.08)],
  ['sphere', wasm3d.meshSphere(1, 16, 24)],
  ['cylinder', wasm3d.meshCylinder(0.4, 0.5, 2, 20, true)],
  ['torus', wasm3d.meshTorus(1.0, 0.28, 14, 28)],
  ['tube', wasm3d.meshTube([[0, 0, 0], [1, 0.5, 0], [2, 0, 0.5]], [0.1, 0.08, 0.05], 10, true)],
]
for (const [name, wm] of wasmMeshes) {
  assert.ok(wm.vertices.length > 0 && wm.vertices.length % 8 === 0)
  assert.ok(wm.indices.length > 0 && wm.indices.length % 3 === 0)
  let checked = 0
  for (let t = 0; t < wm.indices.length; t += 3) {
    const i0 = wm.indices[t] * 8
    const i1 = wm.indices[t + 1] * 8
    const i2 = wm.indices[t + 2] * 8
    const e1x = wm.vertices[i1] - wm.vertices[i0]
    const e1y = wm.vertices[i1 + 1] - wm.vertices[i0 + 1]
    const e1z = wm.vertices[i1 + 2] - wm.vertices[i0 + 2]
    const e2x = wm.vertices[i2] - wm.vertices[i0]
    const e2y = wm.vertices[i2 + 1] - wm.vertices[i0 + 1]
    const e2z = wm.vertices[i2 + 2] - wm.vertices[i0 + 2]
    const cx = e1y * e2z - e1z * e2y
    const cy = e1z * e2x - e1x * e2z
    const cz = e1x * e2y - e1y * e2x
    if (Math.hypot(cx, cy, cz) < 1e-7) continue
    const nx = wm.vertices[i0 + 3] + wm.vertices[i1 + 3] + wm.vertices[i2 + 3]
    const ny = wm.vertices[i0 + 4] + wm.vertices[i1 + 4] + wm.vertices[i2 + 4]
    const nz = wm.vertices[i0 + 5] + wm.vertices[i1 + 5] + wm.vertices[i2 + 5]
    assert.ok(cx * nx + cy * ny + cz * nz > 0, `inward CW winding in vein-3d.wasm ${name} tri ${t / 3}`)
    checked += 1
  }
  assert.ok(checked > 0, `no non-degenerate triangles in vein-3d.wasm ${name}`)
}

for (const id of Object.values(VEIN3D_PRESETS)) {
  const preset = wasm3d.materialPreset(id)
  assert.equal(preset.raw.length, 19)
  assert.ok(Math.abs(preset.colBone[0] - 0.97) < 1e-4)
  assert.ok(preset.ior >= 1.4 && preset.ior <= 2.0)
}
wasm3d.dispose()

// 6. Gl3dEngine GPU lifecycle: resize FBO reallocation, context-loss/restore, and zero-leak dispose()
{
  let seq = 1
  const live = {
    shaders: new Set(),
    programs: new Set(),
    vaos: new Set(),
    buffers: new Set(),
    fbos: new Set(),
    textures: new Set(),
    rbs: new Set(),
  }
  const listeners = new Map()
  let drawCalls = 0
  let bufferDataCalls = 0
  let bufferSubDataCalls = 0
  const mockGl = {
    VERTEX_SHADER: 0x8b31, FRAGMENT_SHADER: 0x8b30, COMPILE_STATUS: 0x8b81, LINK_STATUS: 0x8b82,
    ARRAY_BUFFER: 0x8892, ELEMENT_ARRAY_BUFFER: 0x8893, STATIC_DRAW: 0x88e4, DYNAMIC_DRAW: 0x88e8,
    FLOAT: 0x1406, UNSIGNED_INT: 0x1405, UNSIGNED_BYTE: 0x1401, HALF_FLOAT: 0x140b,
    TRIANGLES: 4, LINES: 1, FRAMEBUFFER: 0x8d40, RENDERBUFFER: 0x8d41, COLOR_ATTACHMENT0: 0x8ce0,
    DEPTH_ATTACHMENT: 0x8d00, DEPTH_COMPONENT24: 0x81a6, TEXTURE_2D: 0x0de1, TEXTURE0: 0x84c0,
    RGBA: 0x1908, RGBA8: 0x8058, RGBA16F: 0x881a, LINEAR: 0x2601, LINEAR_MIPMAP_LINEAR: 0x2703,
    TEXTURE_MIN_FILTER: 0x2801, TEXTURE_MAG_FILTER: 0x2800, TEXTURE_WRAP_S: 0x2802, TEXTURE_WRAP_T: 0x2803,
    CLAMP_TO_EDGE: 0x812f, REPEAT: 0x2901, UNPACK_FLIP_Y_WEBGL: 0x9240,
    DEPTH_TEST: 0x0b71, CULL_FACE: 0x0b44, BACK: 0x0405, BLEND: 0x0be2,
    SRC_ALPHA: 0x0302, ONE: 1, ONE_MINUS_SRC_ALPHA: 0x0303, COLOR_BUFFER_BIT: 0x4000, DEPTH_BUFFER_BIT: 0x0100,
    getExtension: () => ({}),
    createShader: () => { const o = { id: seq++ }; live.shaders.add(o); return o },
    shaderSource: () => {}, compileShader: () => {}, getShaderParameter: () => true, getShaderInfoLog: () => '',
    deleteShader: (o) => live.shaders.delete(o),
    createProgram: () => { const o = { id: seq++ }; live.programs.add(o); return o },
    attachShader: () => {}, linkProgram: () => {}, getProgramParameter: () => true, getProgramInfoLog: () => '',
    deleteProgram: (o) => live.programs.delete(o),
    createVertexArray: () => { const o = { id: seq++ }; live.vaos.add(o); return o },
    bindVertexArray: () => {}, deleteVertexArray: (o) => live.vaos.delete(o),
    createBuffer: () => { const o = { id: seq++ }; live.buffers.add(o); return o },
    bindBuffer: () => {}, bufferData: () => { bufferDataCalls += 1 }, bufferSubData: () => { bufferSubDataCalls += 1 }, deleteBuffer: (o) => live.buffers.delete(o),
    createFramebuffer: () => { const o = { id: seq++ }; live.fbos.add(o); return o },
    bindFramebuffer: () => {}, framebufferTexture2D: () => {}, framebufferRenderbuffer: () => {},
    deleteFramebuffer: (o) => live.fbos.delete(o),
    createTexture: () => { const o = { id: seq++ }; live.textures.add(o); return o },
    bindTexture: () => {}, activeTexture: () => {}, texImage2D: () => {}, texParameteri: () => {},
    pixelStorei: () => {}, generateMipmap: () => {}, deleteTexture: (o) => live.textures.delete(o),
    createRenderbuffer: () => { const o = { id: seq++ }; live.rbs.add(o); return o },
    bindRenderbuffer: () => {}, renderbufferStorage: () => {}, deleteRenderbuffer: (o) => live.rbs.delete(o),
    enableVertexAttribArray: () => {}, disableVertexAttribArray: () => {}, vertexAttribPointer: () => {},
    vertexAttribDivisor: () => {}, vertexAttrib4f: () => {}, getUniformLocation: () => ({ id: seq++ }),
    useProgram: () => {}, viewport: () => {}, clearColor: () => {}, clear: () => {},
    enable: () => {}, disable: () => {}, depthMask: () => {}, cullFace: () => {}, blendFunc: () => {},
    uniform1i: () => {}, uniform1f: () => {}, uniform2f: () => {}, uniform3f: () => {}, uniform4f: () => {},
    uniformMatrix3fv: () => {}, uniformMatrix4fv: () => {},
    drawArrays: () => { drawCalls += 1 }, drawElements: () => { drawCalls += 1 }, drawElementsInstanced: () => { drawCalls += 1 },
  }
  const mockCanvas = {
    clientWidth: 1280, clientHeight: 720, width: 1280, height: 720,
    getContext: () => mockGl,
    addEventListener: (ev, fn) => listeners.set(ev, fn),
    removeEventListener: (ev, fn) => { if (listeners.get(ev) === fn) listeners.delete(ev) },
  }
  let lostCount = 0
  let restoredCount = 0
  const eng = new Gl3dEngine(mockCanvas, {
    bloom: { enabled: true },
    onContextLost: () => { lostCount += 1 },
    onContextRestored: () => { restoredCount += 1 },
  })
  assert.equal(live.fbos.size, 3, 'scene + 2 bloom FBOs')
  assert.equal(live.textures.size, 3)
  assert.equal(live.rbs.size, 1)

  // Multiple canvas resizes must delete old FBOs/textures/RBs with 0 leaks
  mockCanvas.clientWidth = 1920; mockCanvas.clientHeight = 1080
  assert.equal(eng.resize(), true)
  mockCanvas.clientWidth = 800; mockCanvas.clientHeight = 600
  assert.equal(eng.resize(), true)
  assert.equal(live.fbos.size, 3, 'resize must not leak FBOs')
  assert.equal(live.textures.size, 3, 'resize must not leak textures')
  assert.equal(live.rbs.size, 1, 'resize must not leak renderbuffers')

  // Bloom toggle off -> on cleanly destroys & recreates FBOs
  eng.setBloom({ enabled: false })
  assert.equal(live.fbos.size, 0)
  eng.setBloom({ enabled: true })
  assert.equal(live.fbos.size, 3)

  const mesh = eng.createMesh(createBox(1, 1, 1))
  mesh.setInstances(mat4Identity(), new Float32Array([1, 1, 1, 1]), 1)
  const dataCallsAfterInit = bufferDataCalls
  mesh.setInstances(mat4Identity(), new Float32Array([0.5, 0.5, 1, 1]), 1)
  assert.equal(bufferDataCalls, dataCallsAfterInit, 'repeated setInstances must reuse GPU buffer via bufferSubData')
  assert.equal(bufferSubDataCalls, 2, 'mat + col must update via bufferSubData')
  const tex = eng.createTextureFromCanvas({ width: 64, height: 64 })
  const prog = eng.createCustomProgram('vs', 'fs')

  // webglcontextlost prevents default & pauses all rendering cleanly
  let prevented = false
  listeners.get('webglcontextlost')({ preventDefault: () => { prevented = true } })
  assert.equal(prevented, true)
  assert.equal(eng.isContextLost, true)
  assert.equal(lostCount, 1)
  const beforeLostDraws = drawCalls
  eng.beginFrame(cam)
  eng.drawMesh(mesh, mat4Identity(), { colorMap: tex })
  eng.drawFullscreenQuad(prog, {})
  eng.endFrame()
  assert.equal(drawCalls, beforeLostDraws, 'no GL draws while context is lost')

  // webglcontextrestored resumes rendering cleanly
  // Simulate browser dropping prior built-in GPU handles before restoring
  live.programs.clear(); live.vaos.clear(); live.fbos.clear(); live.textures.clear(); live.rbs.clear()
  listeners.get('webglcontextrestored')()
  assert.equal(eng.isContextLost, false)
  assert.equal(restoredCount, 1)
  assert.equal(live.fbos.size, 3)

  // dispose() cleans up all GPU handles and context event listeners
  eng.dispose()
  assert.equal(listeners.size, 0, 'context listeners must be removed on dispose')
  assert.equal(live.shaders.size, 0, '0 leaked shaders')
  assert.equal(live.programs.size, 0, '0 leaked programs')
  assert.equal(live.vaos.size, 0, '0 leaked VAOs')
  assert.equal(live.buffers.size, 0, '0 leaked buffers')
  assert.equal(live.fbos.size, 0, '0 leaked FBOs')
  assert.equal(live.textures.size, 0, '0 leaked textures')
  assert.equal(live.rbs.size, 0, '0 leaked renderbuffers')
}

console.log(
  JSON.stringify({
    ok: true,
    primitives: geos.length,
    wrlFiles: wrlFiles.length,
    wrlMergedParts: totalParts,
    wrlTotalTriangles: totalTris,
    wasm3dAbi: `0x${VEIN3D_ABI_VERSION.toString(16)}`,
    wasm3dMeshes: wasmMeshes.length,
    wasm3dPresets: Object.keys(VEIN3D_PRESETS).length,
    gpuLifecycleZeroLeaks: true,
  }),
)
