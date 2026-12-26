import { useEffect, useRef, useState } from 'react'
import {
  Gl3dEngine,
  OrbitCamera,
  mat4ComposeTRS,
  mat4Mul,
  type CustomProgramHandle,
  type PbrMaterial,
} from '../../../../js/gl3d/dist/index.js'
import type { CompileResult } from '../compiler/compileGraph'
import type { PreviewShape } from '../graph/types'
import {
  buildPreviewShape,
  buildStudioStage,
  type HeroBuildResult,
  type StudioStageResult,
} from './shaderballGeometry'

interface ShaderballViewportProps {
  readonly compileResult: CompileResult
  readonly shape: PreviewShape
  readonly onShapeChange: (shape: PreviewShape) => void
  readonly turntable: boolean
  readonly onToggleTurntable: () => void
  readonly presetTagline: string
  readonly codeOpen: boolean
  readonly onToggleCode: () => void
}

const SHAPES: readonly { readonly id: PreviewShape; readonly label: string }[] = [
  { id: 'shaderball', label: 'SHADERBALL' },
  { id: 'sphere', label: 'SPHERE' },
  { id: 'torusKnot', label: 'TORUS KNOT' },
  { id: 'fluidSlab', label: 'FLUID SLAB' },
]

const FALLBACK_MAT: PbrMaterial = {
  color: [0.24, 0.024, 0.062],
  roughness: 0.2,
  metallic: 0.1,
  clearcoat: 0.8,
}

const VS_PREAMBLE = `#version 300 es
precision highp float;
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 uv;
uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform vec3 cameraPosition;
`

const FS_PREAMBLE = `#version 300 es
precision highp float;
uniform vec3 cameraPosition;
`

export function ShaderballViewport({
  compileResult,
  shape,
  onShapeChange,
  turntable,
  onToggleTurntable,
  presetTagline,
  codeOpen,
  onToggleCode,
}: ShaderballViewportProps) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const [codeTab, setCodeTab] = useState<'glsl' | 'wgsl'>('glsl')
  const [copied, setCopied] = useState(false)
  const [glError, setGlError] = useState<string | null>(null)

  const turntableRef = useRef(turntable)
  turntableRef.current = turntable

  const sceneRef = useRef<{
    engine: Gl3dEngine
    camera: OrbitCamera
    stage: StudioStageResult
    heroBuild: HeroBuildResult | null
    shaderProg: CustomProgramHandle | null
    resetCamera: () => void
  } | null>(null)

  // Initialize raw WebGL2 @vein/gl3d lookdev studio once
  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const canvas = document.createElement('canvas')
    canvas.style.width = '100%'
    canvas.style.height = '100%'
    canvas.style.display = 'block'
    host.appendChild(canvas)

    const engine = new Gl3dEngine(canvas, {
      antialias: true,
      maxDpr: 2,
      bloom: { enabled: false },
      lighting: {
        background: [0.039, 0.039, 0.039],
        backgroundTop: [0.044, 0.041, 0.047],
        exposure: 1.05,
        keyDir: [-2.6, 3.8, 3.0],
        keyColor: [0.97, 0.951, 0.912],
        keyIntensity: 2.3,
        rimDir: [3.2, 2.0, -2.5],
        rimColor: [0.97, 0.951, 0.912],
        rimIntensity: 1.65,
        ambientSky: [0.22, 0.10, 0.14],
        ambientGround: [0.08, 0.02, 0.04],
        ambientIntensity: 0.72,
        softboxIntensity: 0.95,
      },
    })

    const stage = buildStudioStage(engine)

    const camera = new OrbitCamera({
      yaw: 0.38,
      pitch: 0.26,
      dist: 6.7,
      target: [0, -0.22, 0],
      fovDeg: 34,
      near: 0.1,
      far: 60,
      minDist: 2.35,
      maxDist: 9.0,
      minPitch: -0.55,
      maxPitch: 1.18,
      damping: 10,
      enablePan: false,
    })

    const detachOrbit = camera.attach(canvas)
    const resetCamera = (): void => {
      camera.targetYaw = 0.38
      camera.targetPitch = 0.26
      camera.targetDist = 6.7
      camera.targetFocus = [0, -0.22, 0]
    }
    const onDblClick = (): void => resetCamera()
    canvas.addEventListener('dblclick', onDblClick)

    let pointerDown = false
    const onDown = (): void => { pointerDown = true }
    const onUp = (): void => { pointerDown = false }
    canvas.addEventListener('pointerdown', onDown)
    window.addEventListener('pointerup', onUp)

    sceneRef.current = {
      engine,
      camera,
      stage,
      heroBuild: null,
      shaderProg: null,
      resetCamera,
    }

    let rafId = 0
    const startTime = performance.now()
    let lastTick = startTime
    let heroYaw = 0
    const modelMat = new Float32Array(16)

    const animate = (now: number): void => {
      rafId = requestAnimationFrame(animate)
      const dt = Math.min(0.05, (now - lastTick) / 1000)
      lastTick = now
      const elapsed = (now - startTime) / 1000

      const ctx = sceneRef.current
      if (!ctx) return

      if (turntableRef.current && !pointerDown) {
        heroYaw += dt * 0.42
      }
      ctx.camera.update(dt)

      ctx.engine.beginFrame(ctx.camera)
      const aspect = ctx.engine.width / Math.max(1, ctx.engine.height)
      const viewMat = ctx.camera.viewMatrix()
      const projMat = ctx.camera.projMatrix(aspect)
      const vpMat = ctx.camera.viewProjMatrix(aspect)
      const eye = ctx.camera.eye()

      // 1. Studio obsidian cyclorama floor + calibration rings
      ctx.engine.drawMeshWithProgram(
        ctx.stage.floorMesh,
        ctx.stage.floorProgram,
        {
          uModel: ctx.stage.floorModel,
          uViewProj: vpMat,
        },
        { depthTest: true, depthWrite: true, doubleSided: true },
      )

      // 2. Anodized chamfered calibration pedestal + crimson & bone rings
      for (const item of ctx.stage.pbrItems) {
        ctx.engine.drawMesh(item.mesh, item.localMatrix, item.material)
      }

      // 3. Hero preview geometry (live Blood-compiled GLSL ES 3.00 shader + gimbal hardware)
      if (ctx.heroBuild) {
        const heroRootMat = mat4ComposeTRS([0, 0.08, 0], [0, heroYaw, 0], [1, 1, 1])

        for (const item of ctx.heroBuild.shaderItems) {
          mat4Mul(heroRootMat, item.localMatrix, modelMat)
          if (ctx.shaderProg) {
            ctx.engine.drawMeshWithProgram(
              item.mesh,
              ctx.shaderProg,
              {
                modelMatrix: modelMat,
                viewMatrix: viewMat,
                projectionMatrix: projMat,
                cameraPosition: eye,
                uTime: elapsed,
              },
              { depthTest: true, depthWrite: true, doubleSided: true },
            )
          } else {
            ctx.engine.drawMesh(item.mesh, modelMat, FALLBACK_MAT)
          }
        }

        for (const item of ctx.heroBuild.pbrItems) {
          mat4Mul(heroRootMat, item.localMatrix, modelMat)
          ctx.engine.drawMesh(item.mesh, modelMat, item.material)
        }
      }

      ctx.engine.endFrame()
    }

    rafId = requestAnimationFrame(animate)

    return () => {
      cancelAnimationFrame(rafId)
      detachOrbit()
      canvas.removeEventListener('dblclick', onDblClick)
      canvas.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointerup', onUp)
      sceneRef.current?.heroBuild?.dispose()
      sceneRef.current?.shaderProg?.dispose()
      stage.dispose()
      engine.dispose()
      if (canvas.parentNode === host) host.removeChild(canvas)
      sceneRef.current = null
    }
  }, [])

  // Hot-swap compiled GLSL ES 3.00 WebGL2 program on every graph edit (zero flash, zero leaks)
  useEffect(() => {
    const ctx = sceneRef.current
    if (!ctx || !compileResult.ok) return

    try {
      const nextProg = ctx.engine.createCustomProgram(
        `${VS_PREAMBLE}\n${compileResult.vertexShader}`,
        `${FS_PREAMBLE}\n${compileResult.fragmentShader}`,
      )
      ctx.shaderProg?.dispose()
      ctx.shaderProg = nextProg
      setGlError(null)
    } catch (err: unknown) {
      setGlError(err instanceof Error ? err.message : String(err))
    }
  }, [compileResult])

  // Switch hero geometry whenever preview shape changes
  useEffect(() => {
    const ctx = sceneRef.current
    if (!ctx) return

    ctx.heroBuild?.dispose()
    ctx.heroBuild = buildPreviewShape(ctx.engine, shape)
  }, [shape])

  const codeText = compileResult.ok
    ? codeTab === 'glsl'
      ? compileResult.glslDisplay
      : compileResult.wgslDisplay
    : `// Compilation Error:\n// ${compileResult.error}`

  const handleCopy = (): void => {
    void navigator.clipboard?.writeText(codeText).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1400)
    })
  }

  return (
    <section className="viewport-pane" aria-label="3D Shaderball Lookdev Viewport">
      <div className="viewport-canvas-host" ref={hostRef} />

      {/* Top viewport toolbar: shape switcher & turntable */}
      <div className="vp-toolbar">
        <div className="vp-shape-group" role="group" aria-label="Preview Geometry">
          {SHAPES.map((s) => (
            <button
              key={s.id}
              type="button"
              className={`vp-pill ${shape === s.id ? 'is-active' : ''}`}
              onClick={() => onShapeChange(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="vp-actions">
          <button
            type="button"
            className={`vp-pill ${turntable ? 'is-active' : ''}`}
            onClick={onToggleTurntable}
            title="Toggle studio turntable rotation"
          >
            <span className={`vp-dot ${turntable ? 'is-live' : ''}`} />
            TURNTABLE
          </button>
          <button
            type="button"
            className="vp-pill"
            onClick={() => sceneRef.current?.resetCamera()}
            title="Reset camera view (or double-click canvas)"
          >
            RESET CAM
          </button>
        </div>
      </div>

      {/* Bottom telemetry bar */}
      <div className="vp-hud-bottom">
        <div className="vp-telemetry">
          <span className={`vp-status-badge ${compileResult.ok && !glError ? 'is-ok' : 'is-err'}`}>
            <span className="vp-status-dot" />
            {compileResult.ok && !glError ? 'GLSL ES 3.00 LIVE' : 'COMPILE HALTED'}
          </span>
          <span className="vp-metric" data-testid="compile-ms">
            {compileResult.compileMs.toFixed(2)} ms
          </span>
          <span className="vp-sep">/</span>
          <span className="vp-metric" data-testid="active-counts">
            {compileResult.activeNodeCount} NODES · {compileResult.activeWireCount} WIRES
          </span>
        </div>

        <div className="vp-tagline">{presetTagline}</div>
      </div>

      {(!compileResult.ok || glError !== null) && (
        <div className="vp-error-banner" role="alert">
          <strong>GRAPH ERROR:</strong> {!compileResult.ok ? compileResult.error : glError} — keeping last valid shader live.
        </div>
      )}

      {/* Slide-over GLSL / WGSL live code drawer */}
      {codeOpen && (
        <aside className="code-drawer" aria-label="Generated Shader Code">
          <div className="code-drawer-head">
            <div className="code-tabs">
              <button
                type="button"
                className={`code-tab ${codeTab === 'glsl' ? 'is-active' : ''}`}
                onClick={() => setCodeTab('glsl')}
              >
                GLSL ES 3.00
              </button>
              <button
                type="button"
                className={`code-tab ${codeTab === 'wgsl' ? 'is-active' : ''}`}
                onClick={() => setCodeTab('wgsl')}
              >
                WGSL
              </button>
            </div>
            <div className="code-drawer-actions">
              <button type="button" className="vp-pill" onClick={handleCopy}>
                {copied ? 'COPIED' : 'COPY'}
              </button>
              <button type="button" className="vp-pill" onClick={onToggleCode}>
                CLOSE
              </button>
            </div>
          </div>
          <pre className="code-drawer-body" data-testid="shader-code-output">
            <code>{codeText}</code>
          </pre>
        </aside>
      )}
    </section>
  )
}
