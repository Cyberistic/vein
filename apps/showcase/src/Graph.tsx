import { useRef, useState, type PointerEvent } from 'react'
import type { Preset } from './data.ts'

const W = 132
const H = 48
const PAD = 12

interface Point {
  readonly x: number
  readonly y: number
}

const ends = (wire: string): readonly [string, string] => {
  const m = /^(\w+)\.\w+ -> (\w+)\.\w+$/.exec(wire)
  if (!m?.[1] || !m[2]) throw new Error(`vein: malformed wire "${wire}"`)
  return [m[1], m[2]]
}

const curve = (a: Point, b: Point): string => {
  const [x1, y1, x2, y2] = [a.x + W, a.y + H / 2, b.x, b.y + H / 2]
  const c = Math.max(48, Math.abs(x2 - x1) / 2)
  return `M${x1} ${y1} C${x1 + c} ${y1} ${x2 - c} ${y2} ${x2} ${y2}`
}

/** Draggable node graph. Remount with a new `key` to load another preset. */
export function Graph({ preset }: { readonly preset: Preset }) {
  const [pos, setPos] = useState(() => new Map(preset.nodes.map((g) => [g.id, { x: g.x, y: g.y }])))
  const [drag, setDrag] = useState<{ readonly id: string; readonly dx: number; readonly dy: number } | null>(null)
  const svg = useRef<SVGSVGElement>(null)
  const width = Math.max(...preset.nodes.map((g) => g.x)) + W
  const height = Math.max(...preset.nodes.map((g) => g.y)) + H

  const local = (e: PointerEvent): Point => {
    const ctm = svg.current?.getScreenCTM()
    if (!ctm) throw new Error('vein: graph svg is not mounted')
    return new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse())
  }
  const at = (id: string): Point => {
    const p = pos.get(id)
    if (!p) throw new Error(`vein: wire references unknown node "${id}"`)
    return p
  }

  const grab = (id: string) => (e: PointerEvent) => {
    svg.current?.setPointerCapture(e.pointerId)
    const p = local(e)
    const n = at(id)
    setDrag({ id, dx: p.x - n.x, dy: p.y - n.y })
  }
  const move = (e: PointerEvent) => {
    if (!drag) return
    const p = local(e)
    const x = Math.min(Math.max(p.x - drag.dx, 0), width - W)
    const y = Math.min(Math.max(p.y - drag.dy, 0), height - H)
    setPos((m) => new Map(m).set(drag.id, { x, y }))
  }

  return (
    <svg
      ref={svg}
      className="graph"
      viewBox={`${-PAD} ${-PAD} ${width + 2 * PAD} ${height + 2 * PAD}`}
      onPointerMove={move}
      onPointerUp={() => setDrag(null)}
    >
      {preset.wires.map((w) => {
        const [from, to] = ends(w)
        const d = curve(at(from), at(to))
        return (
          <g key={w}>
            <path className="wire" d={d} />
            <path className="flow" d={d} />
          </g>
        )
      })}
      {preset.nodes.map(({ id, kind }) => {
        const { x, y } = at(id)
        return (
          <g key={id} className={drag?.id === id ? 'node live' : 'node'} transform={`translate(${x} ${y})`} onPointerDown={grab(id)}>
            <rect width={W} height={H} />
            <text x={12} y={21}>{id}</text>
            <text x={12} y={37} className="kind">{kind}</text>
            <circle cx={0} cy={H / 2} r={3.5} />
            <circle cx={W} cy={H / 2} r={3.5} />
          </g>
        )
      })}
    </svg>
  )
}
