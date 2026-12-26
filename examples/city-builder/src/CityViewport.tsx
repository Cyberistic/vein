// Pure raw-WebGL2 (@vein/gl3d) 3D City, Utility X-Ray, and 2D Blueprint Viewport for VEIN METROPOLIS.
// Zero Three.js dependencies; uses Gl3dEngine, OrbitCamera, rayPlaneY, rayBox, createTube, instancing, and ACES bloom.

import { useEffect, useRef, useState } from 'react'
import {
  Gl3dEngine,
  OrbitCamera,
  createPlane,
  createTube,
  mat4ComposeTRS,
  mat4Identity,
  rayBox,
  rayPlaneY,
  v3Dot,
  v3Len,
  v3Sub,
  type MeshHandle,
  type PbrMaterial,
  type Ray,
  type Vec3,
} from '../../../js/gl3d/dist/index.js'
import {
  BUILDING_SPECS,
  canPlaceBuilding,
  type BuildingKind,
  type CityEdge,
  type CityNode,
  type CityState,
  type HarborTheme,
  type InfraKind,
  type ViewMode,
} from './citySim'
import { createCityMeshLibrary, hexToLinear, PARK_TREE_OFFSETS } from './buildingMeshes'

export type ToolMode =
  | { kind: 'select' }
  | { kind: 'build'; building: BuildingKind }
  | { kind: 'wire'; infra: InfraKind }
  | { kind: 'cut' }
  | { kind: 'upgrade' }

interface CityViewportProps {
  state: CityState
  viewMode: ViewMode
  harborTheme: HarborTheme
  tool: ToolMode
  selectedNodeId: number | null
  selectedEdgeId: number | null
  wireSourceId: number | null
  onSelectNode: (nodeId: number | null) => void
  onSelectEdge: (edgeId: number | null) => void
  onPlaceAt: (kind: BuildingKind, x: number, z: number) => void
  onWireClick: (nodeId: number) => void
  onCutEdge: (edgeId: number) => void
  onUpgradeNode: (nodeId: number) => void
}

interface LabelOverlay {
  id: number
  tag: string
  x: number
  y: number
  unpowered: boolean
  kind: BuildingKind
}

interface EdgeGpuEntry {
  readonly edge: CityEdge
  readonly mesh: MeshHandle
  readonly stripeMesh: MeshHandle | null
  readonly p0: Vec3
  readonly pMid: Vec3
  readonly p1: Vec3
  readonly color: Vec3
  readonly emissive: Vec3
  readonly emissiveIntensity: number
  readonly opacity: number
}

interface PulseRecord {
  readonly edgeKind: InfraKind
  readonly p0: Vec3
  readonly pMid: Vec3
  readonly p1: Vec3
  phase: number
  readonly speed: number
  readonly dir: number
}

function evalQuadBezier(p0: Vec3, pMid: Vec3, p1: Vec3, t: number): Vec3 {
  const u = 1 - t
  return [
    u * u * p0[0] + 2 * u * t * pMid[0] + t * t * p1[0],
    u * u * p0[1] + 2 * u * t * pMid[1] + t * t * p1[1],
    u * u * p0[2] + 2 * u * t * pMid[2] + t * t * p1[2],
  ]
}

function evalQuadTangent(p0: Vec3, pMid: Vec3, p1: Vec3, t: number): Vec3 {
  return [
    2 * (1 - t) * (pMid[0] - p0[0]) + 2 * t * (p1[0] - pMid[0]),
    2 * (1 - t) * (pMid[1] - p0[1]) + 2 * t * (p1[1] - pMid[1]),
    2 * (1 - t) * (pMid[2] - p0[2]) + 2 * t * (p1[2] - pMid[2]),
  ]
}

// Minimum Euclidean distance between a 3D ray and a line segment (for effortless edge picking/cutting)
function raySegmentDistance(ray: Ray, a: Vec3, b: Vec3): number {
  const u = ray.dir
  const v = v3Sub(b, a)
  const w = v3Sub(ray.origin, a)
  const aDot = v3Dot(u, u)
  const bDot = v3Dot(u, v)
  const cDot = v3Dot(v, v)
  const dDot = v3Dot(u, w)
  const eDot = v3Dot(v, w)
  const denom = aDot * cDot - bDot * bDot
  let sc: number
  let tc: number
  if (denom < 1e-6) {
    sc = 0
    tc = cDot > 1e-6 ? Math.max(0, Math.min(1, eDot / cDot)) : 0
  } else {
    sc = Math.max(0, (bDot * eDot - cDot * dDot) / denom)
    tc = Math.max(0, Math.min(1, (aDot * eDot - bDot * dDot) / denom))
    // Re-clamp sc against clamped tc
    sc = Math.max(0, (tc * bDot - dDot) / Math.max(1e-6, aDot))
  }
  const pRay: Vec3 = [ray.origin[0] + u[0] * sc, ray.origin[1] + u[1] * sc, ray.origin[2] + u[2] * sc]
  const pSeg: Vec3 = [a[0] + v[0] * tc, a[1] + v[1] * tc, a[2] + v[2] * tc]
  return v3Len(v3Sub(pRay, pSeg))
}

const IDENTITY = mat4Identity()
const COL_WHITE = hexToLinear(0xf7f2e8)
const COL_WARM_WIN = hexToLinear(0xffdca0)
const COL_WARM_EMIT = hexToLinear(0xffb44c)
const COL_DARK_WIN = hexToLinear(0x131620)
const COL_CRIMSON = hexToLinear(0xf7091d)
const COL_CRIMSON_EMIT = hexToLinear(0xe61e3c)
const COL_CYAN = hexToLinear(0x4ee8f5)
const COL_CYAN_EMIT = hexToLinear(0x26c6da)
const COL_GOLD = hexToLinear(0xf0b44c)
const COL_TRUNK = hexToLinear(0x3a2520)
const COL_CANOPY = hexToLinear(0xb41d38)
const COL_CANOPY_EMIT = hexToLinear(0x5a0b1c)
const COL_ISLAND = hexToLinear(0x1a1e2a)
const COL_ISLAND_BP = hexToLinear(0x0d1526)
const COL_SEAWALL = hexToLinear(0x2c3142)
const COL_GRID = hexToLinear(0x481a28)
const COL_GRID_BP = hexToLinear(0x1f3a56)

export function CityViewport({
  state,
  viewMode,
  harborTheme,
  tool,
  selectedNodeId,
  selectedEdgeId,
  wireSourceId,
  onSelectNode,
  onSelectEdge,
  onPlaceAt,
  onWireClick,
  onCutEdge,
  onUpgradeNode,
}: CityViewportProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [labels, setLabels] = useState<LabelOverlay[]>([])
  const [hoverHint, setHoverHint] = useState<string | null>(null)

  const latestProps = useRef({
    state,
    viewMode,
    harborTheme,
    tool,
    selectedNodeId,
    selectedEdgeId,
    wireSourceId,
    onSelectNode,
    onSelectEdge,
    onPlaceAt,
    onWireClick,
    onCutEdge,
    onUpgradeNode,
  })
  latestProps.current = {
    state,
    viewMode,
    harborTheme,
    tool,
    selectedNodeId,
    selectedEdgeId,
    wireSourceId,
    onSelectNode,
    onSelectEdge,
    onPlaceAt,
    onWireClick,
    onCutEdge,
    onUpgradeNode,
  }

  const syncEdgesRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const canvas = document.createElement('canvas')
    canvas.style.width = '100%'
    canvas.style.height = '100%'
    canvas.style.display = 'block'
    container.appendChild(canvas)

    const engine = new Gl3dEngine(canvas, {
      antialias: true,
      maxDpr: 2,
      bloom: {
        enabled: true,
        threshold: 0.78,
        strength: 0.5,
        radius: 1.05,
      },
      lighting: {
        background: hexToLinear(0x0a0508),
        backgroundTop: hexToLinear(0x160a14),
        exposure: 1.18,
        fogDensity: 0.0046,
        fogColor: hexToLinear(0x0e060a),
        keyDir: [0.52, 0.78, 0.42],
        keyColor: [1.0, 0.94, 0.85],
        keyIntensity: 2.35,
        rimDir: [-0.65, 0.35, -0.58],
        rimColor: [0.92, 0.14, 0.28],
        rimIntensity: 1.35,
        ambientSky: [0.16, 0.2, 0.32],
        ambientGround: [0.06, 0.018, 0.028],
        ambientIntensity: 0.72,
        softboxIntensity: 1.15,
      },
    })

    const lib = createCityMeshLibrary(engine)
    const waterMesh = engine.createMesh(createPlane(340, 340, 1, 1, 'xz'))
    const waterModel = mat4ComposeTRS([0, -0.78, 0])
    const islandModel = mat4ComposeTRS([0, -0.7, 0])
    const seawallModel = mat4ComposeTRS([0, -0.15, 0])

    const camera = new OrbitCamera({
      yaw: 0.72,
      pitch: 0.66,
      dist: 54,
      target: [0, 0, 1],
      fovDeg: 42,
      near: 0.5,
      far: 320,
      minDist: 18,
      maxDist: 92,
      minPitch: 0.26,
      maxPitch: 1.52,
      damping: 10,
    })

    let edgeEntries: EdgeGpuEntry[] = []
    let pulses: PulseRecord[] = []
    let hoveredEdgeId: number | null = null
    let ghostState: { visible: boolean; x: number; z: number; radius: number; valid: boolean } = {
      visible: false,
      x: 0,
      z: 0,
      radius: 2.2,
      valid: true,
    }

    // Instanced buffers for park trees + animated traffic cars & utility pulses
    const maxCars = 128
    const maxOrbs = 128
    const maxTrees = 128
    const carMats = new Float32Array(maxCars * 16)
    const carCols = new Float32Array(maxCars * 4)
    const orbMats = new Float32Array(maxOrbs * 16)
    const orbCols = new Float32Array(maxOrbs * 4)
    const trunkMats = new Float32Array(maxTrees * 16)
    const canopyMats = new Float32Array(maxTrees * 16)
    const tmpMat = new Float32Array(16)

    const rebuildEdgesAndTrees = (): void => {
      for (const e of edgeEntries) {
        e.mesh.dispose()
        e.stripeMesh?.dispose()
      }
      edgeEntries = []
      pulses = []

      const { state: st, viewMode: vm, selectedEdgeId: selEdge, tool: curTool } = latestProps.current
      const nodeMap = new Map<number, CityNode>()
      for (const n of st.nodes) nodeMap.set(n.id, n)

      const isXray = vm === 'xray'
      const isBlueprint = vm === 'blueprint'

      // Rebuild instanced park trees
      let treeCount = 0
      for (const n of st.nodes) {
        if (n.kind !== 'Park') continue
        for (const [tx, tz, th] of PARK_TREE_OFFSETS) {
          if (treeCount >= maxTrees) break
          mat4ComposeTRS([n.x + tx, 0.22 + th * 0.5, n.z + tz], [0, 0, 0], [1, th, 1], tmpMat)
          trunkMats.set(tmpMat, treeCount * 16)
          mat4ComposeTRS([n.x + tx, 0.35 + th + 0.3, n.z + tz], [0, 0, 0], [1, 1, 1], tmpMat)
          canopyMats.set(tmpMat, treeCount * 16)
          treeCount += 1
        }
      }
      lib.treeTrunkMesh.setInstances(trunkMats, undefined, treeCount)
      lib.treeCanopyMesh.setInstances(canopyMats, undefined, treeCount)

      // Rebuild edges via createTube
      for (const e of st.edges) {
        const a = nodeMap.get(e.src)
        const b = nodeMap.get(e.dst)
        if (!a || !b) continue
        const archA = lib.archetypes[a.kind]
        const archB = lib.archetypes[b.kind]
        const isSel = selEdge === e.id || hoveredEdgeId === e.id
        const isCutHighlight = curTool.kind === 'cut' && hoveredEdgeId === e.id

        let p0: Vec3
        let pMid: Vec3
        let p1: Vec3
        let tubeRadius = 0.08
        let color: Vec3 = hexToLinear(0x555b6e)
        let emissive: Vec3 = [0, 0, 0]
        let emissiveIntensity = 0
        let opacity = 0.94

        if (e.kind === 'Road') {
          const y = isXray || isBlueprint ? 0.14 : 0.07
          p0 = [a.x, y, a.z]
          p1 = [b.x, y, b.z]
          pMid = [(a.x + b.x) * 0.5, y, (a.z + b.z) * 0.5]
          tubeRadius = isXray ? 0.16 : isBlueprint ? 0.26 : 0.42
          if (isCutHighlight) {
            color = COL_CRIMSON
            emissive = COL_CRIMSON_EMIT
            emissiveIntensity = 1.4
          } else if (isSel) {
            color = COL_WHITE
            emissive = COL_WHITE
            emissiveIntensity = 0.9
          } else if (isXray || isBlueprint) {
            color = e.active ? COL_GOLD : hexToLinear(0x594726)
            emissive = e.active ? COL_GOLD : [0, 0, 0]
            emissiveIntensity = e.active ? 0.8 : 0
          } else {
            color = hexToLinear(0x1c202c)
          }
        } else if (e.kind === 'PowerLine') {
          const ya = isBlueprint ? 0.55 : archA.pylonTopY
          const yb = isBlueprint ? 0.55 : archB.pylonTopY
          const span = Math.hypot(b.x - a.x, b.z - a.z)
          const sag = isBlueprint ? 0 : Math.min(2.1, span * 0.11)
          p0 = [a.x, ya, a.z]
          p1 = [b.x, yb, b.z]
          pMid = [(a.x + b.x) * 0.5, Math.max(0.75, (ya + yb) * 0.5 - sag), (a.z + b.z) * 0.5]
          tubeRadius = isSel || isCutHighlight ? 0.16 : isXray || isBlueprint ? 0.12 : 0.08
          if (isCutHighlight || isSel) {
            color = COL_WHITE
            emissive = COL_WHITE
            emissiveIntensity = 1.6
          } else if (e.active) {
            color = COL_CRIMSON
            emissive = COL_CRIMSON_EMIT
            emissiveIntensity = 1.55
          } else {
            color = hexToLinear(0x3a2028)
            opacity = 0.48
          }
        } else {
          // WaterPipe
          const y = isXray || isBlueprint ? 0.34 : 0.15
          p0 = [a.x, y, a.z]
          p1 = [b.x, y, b.z]
          pMid = [(a.x + b.x) * 0.5, y, (a.z + b.z) * 0.5]
          tubeRadius = isSel || isCutHighlight ? 0.15 : isXray || isBlueprint ? 0.11 : 0.07
          if (isCutHighlight) {
            color = COL_CRIMSON
            emissive = COL_CRIMSON_EMIT
            emissiveIntensity = 1.5
          } else if (isSel) {
            color = COL_WHITE
            emissive = COL_WHITE
            emissiveIntensity = 1.2
          } else if (e.active) {
            color = COL_CYAN
            emissive = COL_CYAN_EMIT
            emissiveIntensity = isXray || isBlueprint ? 1.35 : 0.85
            opacity = vm === '3d' ? 0.52 : 0.94
          } else {
            color = hexToLinear(0x1a3842)
            opacity = 0.42
          }
        }

        const tubeGeo = createTube([p0, pMid, p1], tubeRadius, 7, e.kind === 'PowerLine' ? 14 : 5, false)
        const mesh = engine.createMesh(tubeGeo)
        let stripeMesh: MeshHandle | null = null
        if (e.kind === 'Road' && vm === '3d') {
          stripeMesh = engine.createMesh(
            createTube(
              [
                [a.x, 0.14, a.z],
                [(a.x + b.x) * 0.5, 0.14, (a.z + b.z) * 0.5],
                [b.x, 0.14, b.z],
              ],
              0.055,
              5,
              3,
              false,
            ),
          )
        }

        edgeEntries.push({ edge: e, mesh, stripeMesh, p0, pMid, p1, color, emissive, emissiveIntensity, opacity })

        if (e.active) {
          if (e.kind === 'Road') {
            pulses.push({
              edgeKind: 'Road',
              p0,
              pMid,
              p1,
              phase: (e.id * 0.37) % 1,
              speed: 0.18 + (e.id % 4) * 0.03,
              dir: e.id % 2 === 0 ? 1 : -1,
            })
          } else if (e.kind === 'PowerLine') {
            pulses.push({
              edgeKind: 'PowerLine',
              p0,
              pMid,
              p1,
              phase: (e.id * 0.29) % 1,
              speed: 0.45,
              dir: 1,
            })
          } else if (isXray || isBlueprint) {
            pulses.push({
              edgeKind: 'WaterPipe',
              p0,
              pMid,
              p1,
              phase: (e.id * 0.41) % 1,
              speed: 0.36,
              dir: 1,
            })
          }
        }
      }
    }

    syncEdgesRef.current = rebuildEdgesAndTrees
    rebuildEdgesAndTrees()

    // Raycast picking helpers using OrbitCamera.screenRay + rayBox + rayPlaneY + raySegmentDistance
    const rayFromEvent = (ev: PointerEvent): Ray => {
      const rect = canvas.getBoundingClientRect()
      return camera.screenRay(ev.clientX, ev.clientY, rect)
    }

    const pickNodeId = (ray: Ray): number | null => {
      const { state: st } = latestProps.current
      let bestId: number | null = null
      let bestT = Infinity
      for (const n of st.nodes) {
        const arch = lib.archetypes[n.kind]
        const [hx, hy, hz] = arch.boundsHalf
        const t = rayBox(ray, [n.x - hx, 0, n.z - hz], [n.x + hx, hy * 2.1 + 0.5, n.z + hz])
        if (t !== null && t < bestT) {
          bestT = t
          bestId = n.id
        }
      }
      return bestId
    }

    const pickEdgeId = (ray: Ray): number | null => {
      let bestId: number | null = null
      let bestDist = 1.05
      for (const entry of edgeEntries) {
        // Check both halves of quadratic curve for accurate sagged powerline picking
        const d1 = raySegmentDistance(ray, entry.p0, entry.pMid)
        const d2 = raySegmentDistance(ray, entry.pMid, entry.p1)
        const d = Math.min(d1, d2)
        if (d < bestDist) {
          bestDist = d
          bestId = entry.edge.id
        }
      }
      return bestId
    }

    let draggingOrbit = false
    let draggingPan = false
    let downX = 0
    let downY = 0
    let moved = false
    let prevViewMode: ViewMode = latestProps.current.viewMode

    const onPointerDown = (ev: PointerEvent): void => {
      downX = ev.clientX
      downY = ev.clientY
      moved = false
      const ray = rayFromEvent(ev)
      const isBp = latestProps.current.viewMode === 'blueprint'
      if (ev.button === 2 || ev.altKey) {
        draggingOrbit = !isBp
        draggingPan = isBp
      } else if (ev.button === 1 || ev.shiftKey) {
        draggingPan = true
      } else if (ev.button === 0 && latestProps.current.tool.kind === 'select') {
        const hitNode = pickNodeId(ray)
        const hitEdge = hitNode === null ? pickEdgeId(ray) : null
        if (hitNode === null && hitEdge === null) {
          draggingOrbit = !isBp
          draggingPan = isBp
        }
      }
    }

    const onPointerMove = (ev: PointerEvent): void => {
      if (Math.hypot(ev.clientX - downX, ev.clientY - downY) > 4) moved = true

      if (draggingOrbit) {
        camera.targetYaw -= (ev.movementX || 0) * 0.006
        camera.targetPitch = Math.max(0.28, Math.min(1.42, camera.targetPitch + (ev.movementY || 0) * 0.006))
        return
      }
      if (draggingPan) {
        const scale = camera.dist * 0.0014
        const cosY = Math.cos(camera.yaw)
        const sinY = Math.sin(camera.yaw)
        const mx = ev.movementX || 0
        const my = ev.movementY || 0
        camera.targetFocus[0] = Math.max(-22, Math.min(22, camera.targetFocus[0] - (cosY * mx + sinY * my) * scale))
        camera.targetFocus[2] = Math.max(-22, Math.min(22, camera.targetFocus[2] - (-sinY * mx + cosY * my) * scale))
        return
      }

      const ray = rayFromEvent(ev)
      const { tool: curTool, state: st } = latestProps.current
      if (curTool.kind === 'build') {
        const pt = rayPlaneY(ray, 0)
        if (pt) {
          const sx = Math.round(pt[0] * 2) / 2
          const sz = Math.round(pt[2] * 2) / 2
          const spec = BUILDING_SPECS[curTool.building]
          const check = canPlaceBuilding(st, curTool.building, sx, sz)
          ghostState = { visible: true, x: sx, z: sz, radius: spec.radius, valid: check.ok }
          setHoverHint(check.ok ? `Place ${spec.shortLabel} ($${spec.cost})` : check.reason)
        } else {
          ghostState.visible = false
          setHoverHint(null)
        }
      } else {
        ghostState.visible = false
        if (curTool.kind === 'cut') {
          const eid = pickEdgeId(ray)
          if (eid !== hoveredEdgeId) {
            hoveredEdgeId = eid
            rebuildEdgesAndTrees()
          }
          setHoverHint(eid !== null ? `Click to SEVER Vein Edge #${eid}` : 'Click any power line, pipe, or road to cut')
        } else {
          if (hoveredEdgeId !== null) {
            hoveredEdgeId = null
            rebuildEdgesAndTrees()
          }
          setHoverHint(null)
        }
      }
    }

    const onPointerUp = (ev: PointerEvent): void => {
      const wasDrag = moved && (draggingOrbit || draggingPan)
      draggingOrbit = false
      draggingPan = false
      if (wasDrag || ev.button !== 0) return

      const ray = rayFromEvent(ev)
      const props = latestProps.current
      if (props.tool.kind === 'build') {
        const pt = rayPlaneY(ray, 0)
        if (pt) {
          props.onPlaceAt(props.tool.building, Math.round(pt[0] * 2) / 2, Math.round(pt[2] * 2) / 2)
        }
        return
      }
      if (props.tool.kind === 'wire') {
        const nid = pickNodeId(ray)
        if (nid !== null) props.onWireClick(nid)
        return
      }
      if (props.tool.kind === 'cut') {
        const eid = pickEdgeId(ray)
        if (eid !== null) props.onCutEdge(eid)
        return
      }
      if (props.tool.kind === 'upgrade') {
        const nid = pickNodeId(ray)
        if (nid !== null) props.onUpgradeNode(nid)
        return
      }

      const nid = pickNodeId(ray)
      if (nid !== null) {
        props.onSelectNode(nid)
        props.onSelectEdge(null)
        return
      }
      const eid = pickEdgeId(ray)
      if (eid !== null) {
        props.onSelectEdge(eid)
        props.onSelectNode(null)
        return
      }
      props.onSelectNode(null)
      props.onSelectEdge(null)
    }

    const onWheel = (ev: WheelEvent): void => {
      ev.preventDefault()
      const factor = ev.deltaY > 0 ? 1.09 : 0.91
      camera.targetDist = Math.max(camera.minDist, Math.min(camera.maxDist, camera.targetDist * factor))
    }

    const onContextMenu = (ev: MouseEvent): void => ev.preventDefault()
    const onResize = (): void => {
      engine.resize()
    }

    canvas.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    canvas.addEventListener('wheel', onWheel, { passive: false })
    canvas.addEventListener('contextmenu', onContextMenu)
    window.addEventListener('resize', onResize)

    let rafId = 0
    let lastTime = performance.now()
    let labelTimer = 0
    const nodeModel = new Float32Array(16)
    const beaconModel = new Float32Array(16)
    const ringModel = new Float32Array(16)

    const animate = (now: number): void => {
      rafId = requestAnimationFrame(animate)
      const dt = Math.min(0.05, Math.max(0.004, (now - lastTime) * 0.001))
      lastTime = now
      const tSec = now * 0.001

      const {
        state: st,
        viewMode: vm,
        harborTheme: theme,
        selectedNodeId: selNode,
        wireSourceId: wSrc,
      } = latestProps.current

      // Smoothly transition camera pitch/dist when switching to/from 2D Blueprint
      if (vm !== prevViewMode) {
        if (vm === 'blueprint') {
          camera.targetPitch = 1.49
          camera.targetYaw = 0
          camera.targetDist = 66
          camera.targetFocus = [0, 0, 0]
        } else if (prevViewMode === 'blueprint') {
          camera.targetPitch = 0.66
          camera.targetYaw = 0.72
          camera.targetDist = 54
          camera.targetFocus = [0, 0, 1]
        }
        prevViewMode = vm
      }

      camera.update(dt)
      engine.resize()

      // Dynamic lighting per ViewMode & HarborTheme
      const isXray = vm === 'xray'
      const isBp = vm === 'blueprint'
      const isBlood = theme === 'blood'
      if (isBp) {
        engine.setLighting({
          background: hexToLinear(0x060b14),
          backgroundTop: hexToLinear(0x0b1528),
          fogDensity: 0,
          rimColor: [0.35, 0.72, 0.96],
          rimIntensity: 0.9,
        })
      } else if (isXray) {
        engine.setLighting({
          background: hexToLinear(0x05060b),
          backgroundTop: hexToLinear(0x0a0d18),
          fogDensity: 0.0038,
          fogColor: hexToLinear(0x05060b),
          rimColor: [0.42, 0.78, 0.98],
          rimIntensity: 1.25,
        })
      } else {
        engine.setLighting({
          background: hexToLinear(isBlood ? 0x0a0508 : 0x050a14),
          backgroundTop: hexToLinear(isBlood ? 0x160913 : 0x0b182c),
          fogDensity: 0.0044,
          fogColor: hexToLinear(isBlood ? 0x0e060b : 0x060d18),
          rimColor: isBlood ? [0.95, 0.14, 0.28] : [0.32, 0.68, 0.98],
          rimIntensity: 1.35,
        })
      }

      engine.beginFrame(camera)
      const aspect = Math.max(1, engine.width) / Math.max(1, engine.height)
      const vp = camera.viewProjMatrix(aspect)

      // 1. Animated Blood Harbor / Night Ocean GLSL 300 es Water Plane
      if (!isBp) {
        engine.drawMeshWithProgram(
          waterMesh,
          lib.waterProgram,
          {
            uViewProj: vp,
            uModel: waterModel,
            uTime: tSec,
            uBlood: isBlood ? 1.0 : 0.0,
          },
          { depthTest: true, depthWrite: true, doubleSided: true },
        )
      }

      // 2. Obsidian Architectural Island Slab + Metallic Seawall Trim + Blueprint Grid
      engine.drawMesh(lib.islandMesh, islandModel, {
        color: isBp ? COL_ISLAND_BP : COL_ISLAND,
        colorMap: isBp ? null : lib.islandTexture,
        metallic: 0.18,
        roughness: 0.74,
        clearcoat: 0.25,
        clearcoatRoughness: 0.42,
      })
      engine.drawMesh(lib.seawallMesh, seawallModel, {
        color: COL_SEAWALL,
        metallic: 0.68,
        roughness: 0.34,
        fresnelColor: isBlood ? COL_CRIMSON : COL_CYAN,
        fresnelPower: 3.0,
        fresnelIntensity: 0.32,
      })
      engine.drawMesh(lib.gridLinesMesh, IDENTITY, {
        color: isBp ? COL_GRID_BP : COL_GRID,
        opacity: isBp ? 0.65 : 0.42,
        blend: 'alpha',
        depthWrite: false,
      })

      // 3. Instanced Park Trees (trunks + glowing crimson canopies)
      if (lib.treeTrunkMesh.instanceCount > 0) {
        engine.drawMesh(lib.treeTrunkMesh, IDENTITY, {
          color: COL_TRUNK,
          roughness: 0.85,
          metallic: 0.05,
          opacity: isXray ? 0.2 : 1.0,
          blend: isXray ? 'alpha' : 'opaque',
          depthWrite: !isXray,
        })
        engine.drawMesh(lib.treeCanopyMesh, IDENTITY, {
          color: COL_CANOPY,
          emissive: COL_CANOPY_EMIT,
          emissiveIntensity: 0.65,
          roughness: 0.46,
          metallic: 0.1,
          clearcoat: 0.35,
          opacity: isXray ? 0.22 : 1.0,
          blend: isXray ? 'alpha' : 'opaque',
          depthWrite: !isXray,
        })
      }

      // 4. All 9 Procedural PBR Building Nodes (Smoked-Glass Bodies, Steel Accents, Live Windows, Wire Hulls & Baseplate Rings)
      for (const n of st.nodes) {
        const arch = lib.archetypes[n.kind]
        const spec = BUILDING_SPECS[n.kind]
        const isUnpowered = spec.needsPower && !n.powered
        const isSelected = selNode === n.id
        const isWireSrc = wSrc === n.id

        let yScale = 1
        if (n.placedAt > 0) {
          const age = Math.min(1, (now - n.placedAt) / 280)
          yScale = Math.max(0.12, 1 - Math.pow(1 - age, 3))
        }
        mat4ComposeTRS([n.x, 0, n.z], [0, 0, 0], [1, yScale, 1], nodeModel)

        const specLin = hexToLinear(spec.colorHex)
        const bodyMat: PbrMaterial = {
          color: arch.bodyColor,
          metallic: arch.bodyMetallic,
          roughness: arch.bodyRoughness,
          clearcoat: 0.52,
          clearcoatRoughness: 0.22,
          fresnelColor: isSelected ? COL_WHITE : isUnpowered ? COL_CRIMSON : specLin,
          fresnelPower: 3.2,
          fresnelIntensity: isSelected ? 0.85 : isUnpowered ? 0.65 : 0.36,
          opacity: isXray ? 0.16 : 1.0,
          blend: isXray ? 'alpha' : 'opaque',
          depthWrite: !isXray,
        }
        engine.drawMesh(arch.bodyMesh, nodeModel, bodyMat)

        if (arch.accentMesh) {
          engine.drawMesh(arch.accentMesh, nodeModel, {
            color: arch.accentColor,
            metallic: 0.78,
            roughness: 0.3,
            opacity: isXray ? 0.18 : 1.0,
            blend: isXray ? 'alpha' : 'opaque',
            depthWrite: !isXray,
          })
        }

        if (arch.windowMesh) {
          const winLit = !isUnpowered
          const isPowerNode = n.kind === 'PowerPlant' || n.kind === 'Substation'
          engine.drawMesh(arch.windowMesh, nodeModel, {
            color: !winLit ? COL_DARK_WIN : isPowerNode ? COL_CRIMSON : COL_WARM_WIN,
            emissive: !winLit ? [0, 0, 0] : isPowerNode ? COL_CRIMSON_EMIT : COL_WARM_EMIT,
            emissiveIntensity: !winLit ? 0 : isPowerNode ? 1.85 : isBp ? 1.05 : 1.55,
            roughness: 0.18,
            metallic: 0.12,
            opacity: isXray ? 0.3 : 1.0,
            blend: isXray ? 'alpha' : 'opaque',
            depthWrite: !isXray,
          })
        }

        if (arch.beaconMesh) {
          const pulse =
            n.kind === 'PowerPlant' || n.kind === 'Skyscraper' ? 1 + Math.sin(tSec * 4.2 + n.id) * 0.14 : 1
          mat4ComposeTRS(
            [n.x + arch.beaconOffset[0], arch.beaconOffset[1] * yScale, n.z + arch.beaconOffset[2]],
            [0, 0, 0],
            [pulse, pulse * yScale, pulse],
            beaconModel,
          )
          let bCol = COL_CRIMSON
          let bEmit = COL_CRIMSON_EMIT
          let bInt = n.powered || n.kind === 'PowerPlant' ? 1.9 : 0.08
          if (n.kind === 'WaterTower' || n.kind === 'Park') {
            bCol = COL_CYAN
            bEmit = COL_CYAN_EMIT
            bInt = 1.65
          } else if (n.kind === 'RoadHub') {
            bCol = COL_GOLD
            bEmit = COL_GOLD
            bInt = 1.1
          }
          engine.drawMesh(arch.beaconMesh, beaconModel, {
            color: bCol,
            emissive: bEmit,
            emissiveIntensity: bInt,
            roughness: 0.18,
            metallic: 0.2,
          })
        }

        // Glowing Vein Node Port Baseplate Ring
        const ringCol = isWireSrc ? COL_CYAN : isSelected ? COL_WHITE : isUnpowered ? COL_CRIMSON : specLin
        const ringOp = isWireSrc || isSelected || isUnpowered ? 0.95 : isXray || isBp ? 0.85 : 0.45
        mat4ComposeTRS([n.x, 0.09, n.z], [0, 0, 0], [spec.radius * 0.92, 0.25, spec.radius * 0.92], ringModel)
        engine.drawMesh(lib.nodeRingMesh, ringModel, {
          color: ringCol,
          emissive: ringCol,
          emissiveIntensity: isWireSrc || isSelected || isUnpowered ? 1.6 : 0.9,
          opacity: ringOp,
          blend: 'alpha',
          depthWrite: false,
        })

        // Wireframe bounding hull for X-Ray, Blueprint, Selected, WireSource, or Blackout
        if (isXray || isBp || isSelected || isWireSrc || isUnpowered) {
          engine.drawMesh(arch.wireMesh, nodeModel, {
            color: ringCol,
            opacity: isWireSrc || isSelected || isUnpowered ? 0.95 : isXray ? 0.72 : 0.48,
            blend: 'alpha',
            depthWrite: false,
          })
        }
      }

      // 5. Infrastructure Tubes (Roads + Gold Center Stripes, Overhead PowerLines, WaterPipes)
      for (const e of edgeEntries) {
        engine.drawMesh(e.mesh, IDENTITY, {
          color: e.color,
          emissive: e.emissive,
          emissiveIntensity: e.emissiveIntensity,
          roughness: 0.35,
          metallic: 0.3,
          opacity: e.opacity,
          blend: e.opacity < 0.99 ? 'alpha' : 'opaque',
          depthWrite: e.opacity >= 0.9,
        })
        if (e.stripeMesh) {
          engine.drawMesh(e.stripeMesh, IDENTITY, {
            color: e.edge.active ? COL_GOLD : hexToLinear(0x453b28),
            emissive: e.edge.active ? COL_GOLD : [0, 0, 0],
            emissiveIntensity: e.edge.active ? 0.85 : 0,
            roughness: 0.3,
            metallic: 0.35,
          })
        }
      }

      // 6. Instanced Animated Traffic Vehicles & Power/Water Flow Orbs
      let carCount = 0
      let orbCount = 0
      for (const p of pulses) {
        p.phase = (p.phase + dt * p.speed * p.dir + 1) % 1
        const pos = evalQuadBezier(p.p0, p.pMid, p.p1, p.phase)
        if (p.edgeKind === 'Road') {
          if (carCount >= maxCars) continue
          const tan = evalQuadTangent(p.p0, p.pMid, p.p1, p.phase)
          const heading = Math.atan2(tan[0] * p.dir, tan[2] * p.dir)
          mat4ComposeTRS([pos[0], pos[1] + 0.25, pos[2]], [0, heading, 0], [1, 1, 1], tmpMat)
          carMats.set(tmpMat, carCount * 16)
          carCols[carCount * 4] = COL_WHITE[0]
          carCols[carCount * 4 + 1] = COL_WHITE[1]
          carCols[carCount * 4 + 2] = COL_WHITE[2]
          carCols[carCount * 4 + 3] = 1
          carCount += 1
        } else {
          if (orbCount >= maxOrbs) continue
          mat4ComposeTRS(pos, [0, 0, 0], [1, 1, 1], tmpMat)
          orbMats.set(tmpMat, orbCount * 16)
          const c = p.edgeKind === 'PowerLine' ? COL_CRIMSON : COL_CYAN
          orbCols[orbCount * 4] = c[0]
          orbCols[orbCount * 4 + 1] = c[1]
          orbCols[orbCount * 4 + 2] = c[2]
          orbCols[orbCount * 4 + 3] = 1
          orbCount += 1
        }
      }
      if (carCount > 0) {
        lib.carMesh.setInstances(carMats, carCols, carCount)
        engine.drawMesh(lib.carMesh, IDENTITY, {
          color: COL_WHITE,
          emissive: COL_GOLD,
          emissiveIntensity: 1.35,
          roughness: 0.25,
          metallic: 0.45,
        })
      }
      if (orbCount > 0) {
        lib.pulseOrbMesh.setInstances(orbMats, orbCols, orbCount)
        engine.drawMesh(lib.pulseOrbMesh, IDENTITY, {
          color: [1, 1, 1],
          emissive: [1, 1, 1],
          emissiveIntensity: 1.95,
          roughness: 0.1,
          metallic: 0.1,
        })
      }

      // 7. Interactive Hover Placement Ghost Ring
      if (ghostState.visible) {
        const gCol = ghostState.valid ? COL_CYAN : COL_CRIMSON
        mat4ComposeTRS(
          [ghostState.x, 0.2, ghostState.z],
          [0, 0, 0],
          [ghostState.radius, 0.35, ghostState.radius],
          ringModel,
        )
        engine.drawMesh(lib.ghostRingMesh, ringModel, {
          color: gCol,
          emissive: gCol,
          emissiveIntensity: 1.65,
          opacity: 0.9,
          blend: 'alpha',
          depthWrite: false,
        })
      }

      engine.endFrame()

      // 8. Projected Vein Node ID Labels (~12 Hz in Blueprint, X-Ray, Blackout, or Selected)
      labelTimer += dt
      if (labelTimer >= 0.08) {
        labelTimer = 0
        const w = container.clientWidth
        const h = container.clientHeight
        const nextLabels: LabelOverlay[] = []
        for (const n of st.nodes) {
          const spec = BUILDING_SPECS[n.kind]
          const isUnpowered = spec.needsPower && !n.powered
          const show = isBp || isXray || isUnpowered || n.id === selNode
          if (!show) continue
          const yOff = isBp ? 0.8 : lib.archetypes[n.kind].pylonTopY + 0.95
          const proj = camera.projectToScreen([n.x, yOff, n.z], w, h)
          if (!proj.visible) continue
          if (proj.x < -40 || proj.x > w + 40 || proj.y < -30 || proj.y > h + 30) continue
          nextLabels.push({
            id: n.id,
            tag: isUnpowered ? `N${n.id} · NO PWR` : `N${n.id} · ${spec.shortLabel}`,
            x: proj.x,
            y: proj.y,
            unpowered: isUnpowered,
            kind: n.kind,
          })
        }
        setLabels(nextLabels)
      }
    }

    rafId = requestAnimationFrame(animate)

    return () => {
      cancelAnimationFrame(rafId)
      canvas.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      canvas.removeEventListener('wheel', onWheel)
      canvas.removeEventListener('contextmenu', onContextMenu)
      window.removeEventListener('resize', onResize)
      for (const e of edgeEntries) {
        e.mesh.dispose()
        e.stripeMesh?.dispose()
      }
      waterMesh.dispose()
      lib.dispose()
      engine.dispose()
      if (canvas.parentNode === container) {
        container.removeChild(canvas)
      }
    }
  }, [])

  useEffect(() => {
    syncEdgesRef.current?.()
  }, [state, viewMode, harborTheme, selectedNodeId, selectedEdgeId, wireSourceId, tool])

  return (
    <div className="viewport-wrap" ref={containerRef} data-view-mode={viewMode}>
      <div className="label-layer" aria-hidden="true">
        {labels.map((lbl) => (
          <div
            key={lbl.id}
            className={`node-tag ${lbl.unpowered ? 'node-tag-blackout' : ''}`}
            style={{ transform: `translate(${Math.round(lbl.x)}px, ${Math.round(lbl.y)}px) translate(-50%, -100%)` }}
          >
            {lbl.tag}
          </div>
        ))}
      </div>
      {hoverHint !== null && <div className="hover-pill">{hoverHint}</div>}
    </div>
  )
}
