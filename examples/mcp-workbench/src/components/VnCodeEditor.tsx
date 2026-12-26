// Semantic Syntax-Highlighted .vn DSL Editor with live dry_run +/-/~ diff markers.

import { useRef } from 'react'
import type { StagedPreview } from '../model/mcpSim.ts'

interface VnCodeEditorProps {
  readonly value: string
  readonly staged: StagedPreview | null
  readonly errorLine: number | null
  readonly readOnly?: boolean
  readonly onChange?: (next: string) => void
}

type DiffLineKind = 'add' | 'mod' | 'del' | null

function classifyVnLine(line: string, staged: StagedPreview | null): DiffLineKind {
  if (staged === null) return null
  const trimmed = line.trim()
  const nodeMatch = /^node\s+([A-Za-z0-9_.-]+)\s*:/.exec(trimmed)
  if (nodeMatch !== null) {
    const id = nodeMatch[1]!
    if (staged.diff.addedNodes.includes(id)) return 'add'
    if (staged.diff.modifiedNodes.includes(id)) return 'mod'
    if (staged.diff.removedNodes.includes(id)) return 'del'
  }
  const wireMatch =
    /^wire\s+([A-Za-z0-9_.-]+)\.([A-Za-z0-9_.-]+)\s*->\s*([A-Za-z0-9_.-]+)\.([A-Za-z0-9_.-]+)(?:\s*\[net=([^\]]+)\])?/.exec(
      trimmed,
    )
  if (wireMatch !== null) {
    const base = `${wireMatch[1]}.${wireMatch[2]}->${wireMatch[3]}.${wireMatch[4]}`
    const sig = wireMatch[5] ? `${base}[${wireMatch[5].trim()}]` : base
    if (staged.diff.addedWires.includes(sig) || staged.diff.addedWires.some((s) => s.startsWith(`${base}[`))) return 'add'
    if (staged.diff.removedWires.includes(sig) || staged.diff.removedWires.some((s) => s.startsWith(`${base}[`))) return 'del'
  }
  return null
}

function renderHighlightedLine(line: string, lineIdx: number) {
  if (line.length === 0) return <span key={lineIdx}>{'\u200B'}</span>
  const trimmed = line.trimStart()
  if (trimmed.startsWith('//') || trimmed.startsWith('#')) {
    return <span className="vn-tok-comment">{line}</span>
  }

  // Tokenize cleanly for crisp semantic coloring without innerHTML
  const parts: Array<{ text: string; cls: string }> = []
  const tokenRe =
    /(\b(?:node|wire)\b|@\([^)]*\)|\[[^\]]*\]|->|"[^"]*"|\b[A-Za-z_][A-Za-z0-9_]*\.[A-Za-z0-9_]+\b|\b[A-Za-z_][A-Za-z0-9_]*\s*(?==)|[{}():,=])/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = tokenRe.exec(line)) !== null) {
    if (m.index > last) {
      const gap = line.slice(last, m.index)
      parts.push({ text: gap, cls: /^\s*[0-9]/.test(gap) ? 'vn-tok-num' : 'vn-tok-ident' })
    }
    const tok = m[0]
    let cls = 'vn-tok-punct'
    if (tok === 'node' || tok === 'wire') cls = 'vn-tok-kw'
    else if (tok === '->') cls = 'vn-tok-arrow'
    else if (tok.startsWith('@(')) cls = 'vn-tok-coord'
    else if (tok.startsWith('[')) cls = 'vn-tok-attr'
    else if (tok.startsWith('"')) cls = 'vn-tok-str'
    else if (tok.includes('.')) cls = 'vn-tok-kind'
    else if (/[A-Za-z_]/.test(tok[0] ?? '')) cls = 'vn-tok-key'
    parts.push({ text: tok, cls })
    last = m.index + tok.length
  }
  if (last < line.length) {
    const tail = line.slice(last)
    parts.push({ text: tail, cls: /^\s*[0-9]/.test(tail) ? 'vn-tok-num' : 'vn-tok-val' })
  }

  return (
    <>
      {parts.map((p, idx) => (
        <span key={idx} className={p.cls}>
          {p.text}
        </span>
      ))}
    </>
  )
}

export function VnCodeEditor({
  value,
  staged,
  errorLine,
  readOnly = false,
  onChange,
}: VnCodeEditorProps) {
  const preRef = useRef<HTMLPreElement | null>(null)
  const gutterRef = useRef<HTMLDivElement | null>(null)

  // In readOnly diff view when a dry_run patch is staged, synthesize a unified +/~/− view
  // combining staged.previewVn with the removed lines from committed `value`.
  const displayLines: readonly { readonly text: string; readonly kind: DiffLineKind; readonly lnLabel: string }[] = (() => {
    if (staged !== null && readOnly) {
      const previewLines = staged.previewVn.trimEnd().split('\n')
      const removedNodeLines: string[] = []
      const removedWireLines: string[] = []
      for (const ln of value.trimEnd().split('\n')) {
        if (classifyVnLine(ln, staged) === 'del') {
          if (ln.trimStart().startsWith('wire ')) removedWireLines.push(ln)
          else removedNodeLines.push(ln)
        }
      }
      const out: { text: string; kind: DiffLineKind; lnLabel: string }[] = []
      let lineNo = 1
      let insertedNodes = false
      for (const ln of previewLines) {
        if (!insertedNodes && ln.trimStart().startsWith('wire ')) {
          for (const rem of removedNodeLines) out.push({ text: rem, kind: 'del', lnLabel: '·' })
          insertedNodes = true
        }
        out.push({ text: ln, kind: classifyVnLine(ln, staged), lnLabel: String(lineNo++) })
      }
      if (!insertedNodes) {
        for (const rem of removedNodeLines) out.push({ text: rem, kind: 'del', lnLabel: '·' })
      }
      for (const rem of removedWireLines) out.push({ text: rem, kind: 'del', lnLabel: '·' })
      return out
    }
    return value.split('\n').map((ln, idx) => ({
      text: ln,
      kind: classifyVnLine(ln, staged),
      lnLabel: String(idx + 1),
    }))
  })()

  const syncScroll = (e: React.UIEvent<HTMLTextAreaElement>) => {
    const top = e.currentTarget.scrollTop
    const left = e.currentTarget.scrollLeft
    if (preRef.current) {
      preRef.current.scrollTop = top
      preRef.current.scrollLeft = left
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = top
    }
  }

  return (
    <div className="vn-editor-wrap">
      <div ref={gutterRef} className="vn-gutter" aria-hidden="true">
        {displayLines.map((row, i) => {
          const mark = row.kind === 'add' ? '+' : row.kind === 'mod' ? '~' : row.kind === 'del' ? '−' : ''
          return (
            <div
              key={i}
              className={`gutter-ln ${errorLine === i + 1 ? 'ln-err' : ''} ${row.kind ? `ln-${row.kind}` : ''}`}
            >
              <span className="gutter-diff">{mark}</span>
              <span>{row.lnLabel}</span>
            </div>
          )
        })}
      </div>

      <div className="vn-code-stack">
        <pre ref={preRef} className="vn-highlight-pre" aria-hidden="true">
          {displayLines.map((row, i) => (
            <div
              key={i}
              className={`vn-code-line ${errorLine === i + 1 ? 'line-err' : ''} ${row.kind ? `line-${row.kind}` : ''}`}
            >
              {renderHighlightedLine(row.text, i)}
            </div>
          ))}
        </pre>

        {!readOnly && onChange && (
          <textarea
            className="vn-textarea vn-textarea-overlay"
            spellCheck={false}
            aria-label="Live .vn Graph DSL Editor"
            value={value}
            onScroll={syncScroll}
            onChange={(e) => onChange(e.target.value)}
          />
        )}
      </div>
    </div>
  )
}
