import type { ReactNode } from 'react'

export function Tabs<T extends string>({ items, value, onChange }: {
  readonly items: readonly T[]
  readonly value: T
  readonly onChange: (next: T) => void
}) {
  return (
    <div className="tabs" role="tablist">
      {items.map((t) => (
        <button key={t} role="tab" aria-selected={t === value} onClick={() => onChange(t)}>
          {t}
        </button>
      ))}
    </div>
  )
}

export function Section({ id, title, rail, children }: {
  readonly id: string
  readonly title: string
  readonly rail: ReactNode
  readonly children: ReactNode
}) {
  return (
    <section id={id}>
      <aside>
        <h2>{title}</h2>
        {rail}
      </aside>
      <div className="body">{children}</div>
    </section>
  )
}

const TOKEN =
  /(\/\/.*|^\s*#.*)|("[^"]*"|'[^']*')|(@\w+)|\b(fn|let|mut|pub|priv|import|from|export|function|const|return|node|wire)\b|\b([A-Z]\w*)\b|(\b\d[\d.]*\b)/g
const CLASS = ['c', 's', 'a', 'k', 't', 'n'] as const

const paint = (line: string): ReactNode[] => {
  const out: ReactNode[] = []
  let last = 0
  for (const m of line.matchAll(TOKEN)) {
    out.push(line.slice(last, m.index))
    out.push(<span key={m.index} className={CLASS[m.slice(1).findIndex(Boolean)]}>{m[0]}</span>)
    last = m.index + m[0].length
  }
  out.push(line.slice(last))
  return out
}

/** Highlighted code. Lines starting with `- ` / `+ ` render as a diff. */
export function Code({ src }: { readonly src: string }) {
  return (
    <pre className="code">
      {src.split('\n').map((line, i) => (
        <div key={i} className={line.startsWith('- ') ? 'del' : line.startsWith('+ ') ? 'add' : undefined}>
          {paint(line)}
        </div>
      ))}
    </pre>
  )
}
