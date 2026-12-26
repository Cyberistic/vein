import { useId, useRef, type PointerEvent as ReactPointerEvent } from 'react'

interface RotaryKnobProps {
  readonly label: string
  readonly value: number
  readonly min: number
  readonly max: number
  readonly defaultValue: number
  readonly unit?: string
  readonly format?: (v: number) => string
  readonly accent?: string
  readonly onChange: (next: number) => void
}

const START_ANG = -135
const SWEEP_ANG = 270
const TICK_COUNT = 11

function polarToCart(cx: number, cy: number, r: number, deg: number): [number, number] {
  const rad = ((deg - 90) * Math.PI) / 180
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)]
}

function arcPath(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const [sx, sy] = polarToCart(cx, cy, r, startDeg)
  const [ex, ey] = polarToCart(cx, cy, r, endDeg)
  const largeArc = Math.abs(endDeg - startDeg) > 180 ? 1 : 0
  return `M ${sx.toFixed(2)} ${sy.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${ex.toFixed(2)} ${ey.toFixed(2)}`
}

export function RotaryKnob({
  label,
  value,
  min,
  max,
  defaultValue,
  unit = '',
  format,
  accent = '#f0ac5f',
  onChange,
}: RotaryKnobProps) {
  const uid = useId().replace(/:/g, '')
  const dragRef = useRef<{ startY: number; startVal: number } | null>(null)
  const norm = Math.max(0, Math.min(1, (value - min) / Math.max(1e-6, max - min)))
  const angle = START_ANG + norm * SWEEP_ANG

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = { startY: e.clientY, startVal: value }
  }

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const d = dragRef.current
    if (!d) return
    e.stopPropagation()
    const dy = d.startY - e.clientY
    const span = max - min
    const sensitivity = e.shiftKey ? 420 : 145
    const next = Math.max(min, Math.min(max, d.startVal + (dy / sensitivity) * span))
    onChange(next)
  }

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>): void => {
    dragRef.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
  }

  const display = format ? format(value) : `${value.toFixed(value >= 100 ? 0 : value >= 10 ? 1 : 2)}${unit}`

  return (
    <div
      className="knob-unit"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onDoubleClick={(e) => {
        e.stopPropagation()
        onChange(defaultValue)
      }}
      title={`${label}: ${display} (drag vertically, double-click to reset)`}
    >
      <svg className="knob-svg" width="54" height="54" viewBox="0 0 54 54">
        <defs>
          <linearGradient id={`brass-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#e5c58e" />
            <stop offset="32%" stopColor="#9c7b4c" />
            <stop offset="68%" stopColor="#4c3c27" />
            <stop offset="100%" stopColor="#cfa96f" />
          </linearGradient>
          <radialGradient id={`cap-${uid}`} cx="36%" cy="30%" r="72%">
            <stop offset="0%" stopColor="#353842" />
            <stop offset="52%" stopColor="#171920" />
            <stop offset="100%" stopColor="#090a0e" />
          </radialGradient>
          <radialGradient id={`ring-${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="64%" stopColor="#1d2028" />
            <stop offset="86%" stopColor="#2f333f" />
            <stop offset="100%" stopColor="#0b0c10" />
          </radialGradient>
        </defs>

        {/* Precision engraved calibration ticks */}
        {Array.from({ length: TICK_COUNT }, (_, i) => {
          const deg = START_ANG + (i / (TICK_COUNT - 1)) * SWEEP_ANG
          const lit = i / (TICK_COUNT - 1) <= norm + 0.02
          const [x1, y1] = polarToCart(27, 27, 22.8, deg)
          const [x2, y2] = polarToCart(27, 27, 24.8, deg)
          return (
            <line
              key={i}
              x1={x1.toFixed(1)}
              y1={y1.toFixed(1)}
              x2={x2.toFixed(1)}
              y2={y2.toFixed(1)}
              stroke={lit ? accent : 'rgba(236, 239, 244, 0.22)'}
              strokeWidth={i === 0 || i === 5 || i === 10 ? '1.3' : '0.9'}
              strokeLinecap="round"
            />
          )
        })}

        {/* Recessed LED collar track */}
        <path
          d={arcPath(27, 27, 20.2, START_ANG, START_ANG + SWEEP_ANG)}
          fill="none"
          stroke="rgba(236, 239, 244, 0.11)"
          strokeWidth="2.3"
          strokeLinecap="round"
        />
        {norm > 0.005 && (
          <>
            <path
              d={arcPath(27, 27, 20.2, START_ANG, angle)}
              fill="none"
              stroke={accent}
              strokeOpacity="0.34"
              strokeWidth="5.4"
              strokeLinecap="round"
            />
            <path
              d={arcPath(27, 27, 20.2, START_ANG, angle)}
              fill="none"
              stroke={accent}
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          </>
        )}

        {/* Grounded cast shadow onto anodized faceplate */}
        <ellipse cx="28.6" cy="30.2" rx="15.4" ry="14.8" fill="rgba(0, 0, 0, 0.65)" />

        {/* Machined brushed-brass chamfered collar */}
        <circle cx="27" cy="27" r="15.2" fill={`url(#brass-${uid})`} />
        <circle cx="27" cy="27" r="13.8" fill={`url(#ring-${uid})`} stroke="rgba(255, 255, 255, 0.14)" strokeWidth="0.7" />

        {/* Concentric turned-metal cap */}
        <circle cx="27" cy="27" r="11.6" fill={`url(#cap-${uid})`} stroke="rgba(255, 255, 255, 0.12)" strokeWidth="0.6" />
        <circle cx="27" cy="27" r="8.2" fill="none" stroke="rgba(255, 255, 255, 0.06)" strokeWidth="0.7" />
        <circle cx="27" cy="27" r="4.6" fill="none" stroke="rgba(255, 255, 255, 0.05)" strokeWidth="0.6" />

        {/* Precision machined pointer */}
        <g transform={`rotate(${angle.toFixed(1)} 27 27)`}>
          <line
            x1="27"
            y1="25.5"
            x2="27"
            y2="14.2"
            stroke="#f5efe4"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <circle cx="27" cy="14.5" r="1.45" fill={accent} />
        </g>
      </svg>
      <span className="knob-label">{label}</span>
      <span className="knob-val">{display}</span>
    </div>
  )
}
