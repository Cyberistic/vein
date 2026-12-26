import { useEffect, useRef } from 'react'

interface CinemaViewportProps {
  readonly width: number
  readonly height: number
  readonly sourceRgba: Uint8ClampedArray<ArrayBuffer>
  readonly finalRgba: Uint8ClampedArray<ArrayBuffer>
  readonly activeMatteRgba: Uint8ClampedArray<ArrayBuffer>
  readonly wipeEnabled: boolean
  readonly wipeRatio: number
  readonly onWipeChange: (ratio: number) => void
  readonly showMattePeek: boolean
  readonly activeNodeLabel: string
  readonly lookLabel: string
  readonly evalMs: number
  readonly timecode?: string
  readonly cursorOnWipe?: boolean
}

export function CinemaViewport({
  width,
  height,
  sourceRgba,
  finalRgba,
  activeMatteRgba,
  wipeEnabled,
  wipeRatio,
  onWipeChange,
  showMattePeek,
  activeNodeLabel,
  lookLabel,
  evalMs,
  timecode = '01:08:24:12',
  cursorOnWipe = false,
}: CinemaViewportProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const draggingRef = useRef(false)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const composite = new Uint8ClampedArray(width * height * 4)
    const splitX = wipeEnabled ? Math.round(width * wipeRatio) : 0
    const rightBytes = showMattePeek ? activeMatteRgba : finalRgba

    for (let y = 0; y < height; y += 1) {
      const rowOff = y * width * 4
      for (let x = 0; x < width; x += 1) {
        const off = rowOff + x * 4
        const src = wipeEnabled && x < splitX ? sourceRgba : rightBytes
        composite[off] = src[off] ?? 0
        composite[off + 1] = src[off + 1] ?? 0
        composite[off + 2] = src[off + 2] ?? 0
        composite[off + 3] = 255
      }
    }

    const imageData = new ImageData(composite, width, height)
    ctx.putImageData(imageData, 0, 0)
  }, [width, height, sourceRgba, finalRgba, activeMatteRgba, wipeEnabled, wipeRatio, showMattePeek])

  const updateWipeFromClientX = (clientX: number) => {
    const wrap = wrapRef.current
    if (!wrap) return
    const rect = wrap.getBoundingClientRect()
    const ratio = Math.min(0.95, Math.max(0.05, (clientX - rect.left) / rect.width))
    onWipeChange(ratio)
  }

  return (
    <div className="monitor-pane">
      <div
        ref={wrapRef}
        className="monitor-frame-wrap"
        onPointerMove={(e) => {
          if (draggingRef.current && wipeEnabled) {
            updateWipeFromClientX(e.clientX)
          }
        }}
        onPointerUp={() => {
          draggingRef.current = false
        }}
        onPointerLeave={() => {
          draggingRef.current = false
        }}
      >
        <canvas
          ref={canvasRef}
          width={width}
          height={height}
          className="monitor-canvas"
          data-testid="hero-monitor-canvas"
        />

        <div className="monitor-hud-top">
          <span className="monitor-chip accent">
            {showMattePeek ? `Key Matte · ${activeNodeLabel}` : `Look · ${lookLabel}`}
          </span>
          <span className="monitor-chip">
            {timecode} · 35mm RAW · {evalMs.toFixed(1)} ms
          </span>
        </div>

        {wipeEnabled && (
          <>
            <div
              className={`wipe-divider ${cursorOnWipe ? 'is-grabbed' : ''}`}
              style={{ left: `${wipeRatio * 100}%` }}
              onPointerDown={(e) => {
                e.stopPropagation()
                draggingRef.current = true
                updateWipeFromClientX(e.clientX)
              }}
            >
              <div className="wipe-handle">⇄</div>
              {cursorOnWipe && (
                <svg className="wipe-cursor-svg" width="36" height="36" viewBox="-16 -16 40 40" aria-hidden="true">
                  <circle r={13} fill="rgba(248, 200, 84, 0.26)" stroke="#F8C854" strokeWidth={1.6} />
                  <path
                    d="M 0 0 L 0 20 L 5.2 15.2 L 9.8 22.8 L 12.8 21.0 L 8.2 13.6 L 15.2 13.6 Z"
                    fill="#FFFFFF"
                    stroke="#090D16"
                    strokeWidth={1.4}
                    strokeLinejoin="round"
                  />
                </svg>
              )}
            </div>
            <div className="monitor-hud-bottom">
              <span className="wipe-tag">Source Plate</span>
              <span className="wipe-tag">
                {showMattePeek ? 'Active Matte' : 'Graded Output'}
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
