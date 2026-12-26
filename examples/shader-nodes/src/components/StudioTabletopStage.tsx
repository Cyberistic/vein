import { useEffect, useRef } from 'react'
import type { ShaderParams } from '../model/shaderGraph.ts'
import {
  mountStudioTabletop,
  type StudioTabletopController,
} from '../scene/StudioTabletopScene.ts'

interface StudioTabletopStageProps {
  readonly params: ShaderParams
  readonly cinematic: boolean
  readonly onCompileMs?: (ms: number) => void
  readonly onWasmReady?: (genMs: number) => void
}

export function StudioTabletopStage({
  params,
  cinematic,
  onCompileMs,
  onWasmReady,
}: StudioTabletopStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const ctrlRef = useRef<StudioTabletopController | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctrl = mountStudioTabletop(canvas, params, cinematic, onCompileMs, onWasmReady)
    ctrlRef.current = ctrl
    return () => {
      ctrl.dispose()
      ctrlRef.current = null
    }
    // Mount once per cinematic setting; subsequent parameter edits flow through updateParams
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cinematic])

  useEffect(() => {
    ctrlRef.current?.updateParams(params)
  }, [params])

  return (
    <div className="tabletop-stage" data-testid="studio-tabletop-stage">
      <canvas
        ref={canvasRef}
        className="tabletop-canvas"
        data-testid="tabletop-canvas"
        onDoubleClick={() => ctrlRef.current?.resetOrbit()}
      />
    </div>
  )
}
