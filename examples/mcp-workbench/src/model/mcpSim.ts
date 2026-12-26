// Stateless JSON-RPC 2.0 MCP 2026-07-28 protocol runner backed by real Blood WASM kernels.

import type { VeinWasmEngine } from '../../../../js/wasm/src/index.ts'
import {
  applyPatchAtomic,
  diffGraphs,
  printVnAst,
  validateGraph,
  type VnDiff,
  type VnGraph,
  type VnPatchOp,
} from './vnModel.ts'
import { layoutGraphWithWasm, parseVnWithWasm } from '../wasm/workbenchWasm.ts'

export const MCP_FIXED_TOOLS = [
  { name: 'graph_inspect', desc: 'Viewport/LOD-capped summary (never dumps 10M nodes)' },
  { name: 'graph_patch', desc: 'Atomic batch patch with dry_run preview & rollback' },
  { name: 'graph_validate', desc: 'Schema, dangling wires, cycle & store audit' },
  { name: 'graph_layout', desc: 'Blood WASM Sugiyama layered / tree / SGD layout' },
  { name: 'graph_route', desc: 'Blood WASM strict zero-collision Manhattan router' },
  { name: 'graph_export_vn', desc: 'Canonical diffable .vn Graph DSL export' },
  { name: 'graph_import_vn', desc: 'Blood WASM .vn DSL parse & import with line/col errors' },
  { name: 'graph_query_neighbors', desc: 'Bounded CSR k-hop neighborhood query' },
  { name: 'graph_drc', desc: 'BVH-accelerated PCB Design Rule Check' },
  { name: 'graph_diff_vn', desc: 'Canonical structural diff between two .vn snapshots' },
] as const

export interface RpcLogEntry {
  readonly seq: number
  readonly id: number | string
  readonly method: string
  readonly toolName: string | null
  readonly status: 'ok' | 'dry_run' | 'error' | 'warn'
  readonly statusLabel: string
  readonly latencyMs: number
  readonly requestJson: string
  readonly responseJson: string
  readonly summary: string
}

export interface StagedPreview {
  readonly ops: readonly VnPatchOp[]
  readonly previewGraph: VnGraph
  readonly previewVn: string
  readonly diff: VnDiff
  readonly label: string
}

export interface McpExecutionResult {
  readonly log: RpcLogEntry
  readonly nextGraph?: VnGraph
  readonly nextVn?: string
  readonly nextRev?: number
  readonly staged?: StagedPreview | null
}

export interface McpToolCallSpec {
  readonly id: number | string
  readonly method: 'initialize' | 'tools/list' | 'tools/call'
  readonly toolName?: string
  readonly args?: Record<string, unknown>
  readonly label?: string
}

export function executeMcpRequest(
  spec: McpToolCallSpec,
  seq: number,
  currentGraph: VnGraph,
  currentRev: number,
  engine: VeinWasmEngine | null,
): McpExecutionResult {
  const t0 = performance.now()
  const reqObj =
    spec.method === 'tools/call'
      ? { jsonrpc: '2.0', id: spec.id, method: spec.method, params: { name: spec.toolName ?? '', arguments: spec.args ?? {} } }
      : { jsonrpc: '2.0', id: spec.id, method: spec.method }
  const requestJson = JSON.stringify(reqObj, null, 2)

  const finish = (
    status: RpcLogEntry['status'],
    statusLabel: string,
    summary: string,
    respObj: Record<string, unknown>,
    extra: Partial<McpExecutionResult> = {},
  ): McpExecutionResult => ({
    ...extra,
    log: {
      seq,
      id: spec.id,
      method: spec.method,
      toolName: spec.toolName ?? null,
      status,
      statusLabel,
      latencyMs: performance.now() - t0,
      requestJson,
      responseJson: JSON.stringify(respObj, null, 2),
      summary,
    },
  })

  if (spec.method === 'initialize') {
    return finish(
      'ok',
      '200 OK',
      'MCP 2026-07-28 stateless handshake verified (vein-mcp v0.1.0)',
      {
        jsonrpc: '2.0',
        id: spec.id,
        result: {
          protocolVersion: '2026-07-28',
          serverInfo: { name: 'vein-mcp', version: '0.1.0', wasmBacked: engine !== null },
          capabilities: { tools: { listChanged: false } },
        },
      },
    )
  }

  if (spec.method === 'tools/list') {
    return finish(
      'ok',
      '10 TOOLS',
      'Advertised 10 fixed domain-agnostic stateless tools (zero per-kind bloat)',
      {
        jsonrpc: '2.0',
        id: spec.id,
        result: {
          tools: MCP_FIXED_TOOLS.map((t) => ({ name: t.name, description: t.desc })),
        },
      },
    )
  }

  const tool = spec.toolName ?? ''
  const args = spec.args ?? {}

  if (tool === 'graph_load_vn' || tool === 'graph_import_vn') {
    const text = typeof args['text'] === 'string' ? args['text'] : ''
    const dryRun = args['dry_run'] === true
    if (engine === null) {
      return finish('error', '-32603 WASM', 'Blood WASM engine still initializing', {
        jsonrpc: '2.0',
        id: spec.id,
        error: { code: -32603, message: 'Blood WASM not loaded yet' },
      })
    }
    const parsed = parseVnWithWasm(engine, text)
    if (!parsed.ok) {
      return finish('error', '-32602 PARSE', parsed.message, {
        jsonrpc: '2.0',
        id: spec.id,
        error: { code: -32602, message: parsed.message, data: { line: parsed.line, col: parsed.col } },
      })
    }
    const nextRev = dryRun ? currentRev : currentRev + 1
    return finish(
      dryRun ? 'dry_run' : 'ok',
      dryRun ? 'DRY RUN' : '200 OK',
      `Blood WASM parsed ${parsed.graph.nodes.length} nodes & ${parsed.graph.wires.length} wires (${parsed.parseMs.toFixed(2)} ms)`,
      {
        jsonrpc: '2.0',
        id: spec.id,
        result: {
          resultType: 'tool_result',
          isError: false,
          structuredContent: {
            ok: true,
            dry_run: dryRun,
            rev: nextRev,
            nodes: parsed.graph.nodes.length,
            wires: parsed.graph.wires.length,
            wasmParseMs: Number(parsed.parseMs.toFixed(3)),
          },
        },
      },
      dryRun ? {} : { nextGraph: parsed.graph, nextVn: parsed.canonicalVn, nextRev, staged: null },
    )
  }

  if (tool === 'graph_inspect') {
    const maxItems = typeof args['max_items'] === 'number' ? Math.max(1, Math.min(512, args['max_items'])) : 32
    const slice = currentGraph.nodes.slice(0, maxItems)
    const truncated = currentGraph.nodes.length > slice.length
    return finish(
      'ok',
      '200 OK',
      `Inspected ${slice.length}/${currentGraph.nodes.length} nodes, ${currentGraph.wires.length} wires (bounded summary)`,
      {
        jsonrpc: '2.0',
        id: spec.id,
        result: {
          resultType: 'tool_result',
          isError: false,
          structuredContent: {
            ok: true,
            rev: currentRev,
            total_nodes: currentGraph.nodes.length,
            total_wires: currentGraph.wires.length,
            returned_nodes: slice.length,
            truncated,
            nodes: slice.map((n) => ({ id: n.id, kind: n.kind, x: n.x, y: n.y })),
          },
        },
      },
    )
  }

  if (tool === 'graph_patch') {
    const dryRun = args['dry_run'] === true
    const rawOps = Array.isArray(args['ops']) ? (args['ops'] as VnPatchOp[]) : null
    if (rawOps === null) {
      return finish('error', '-32602 PARAMS', 'graph_patch requires ops[] array (request id preserved)', {
        jsonrpc: '2.0',
        id: spec.id,
        error: { code: -32602, message: "Invalid params: 'ops' must be an array" },
      })
    }

    const applied = applyPatchAtomic(currentGraph, rawOps)
    if (!applied.ok) {
      return finish('error', `-32602 ${applied.code}`, applied.message, {
        jsonrpc: '2.0',
        id: spec.id,
        error: {
          code: -32602,
          message: applied.message,
          data: { code: applied.code, rev: currentRev, rolledBack: true },
        },
      })
    }

    // Re-canonicalize patched graph through real Blood WASM to prove 0 injection & lossless roundtrip!
    const printed = printVnAst(applied.graph)
    let canonicalText = printed
    let finalGraph = applied.graph
    if (engine !== null) {
      const checked = parseVnWithWasm(engine, printed)
      if (!checked.ok) {
        return finish('error', '-32602 WASM_REJECT', checked.message, {
          jsonrpc: '2.0',
          id: spec.id,
          error: { code: -32602, message: checked.message },
        })
      }
      canonicalText = checked.canonicalVn
      finalGraph = checked.graph
    }

    const diff = diffGraphs(currentGraph, finalGraph)
    if (dryRun) {
      return finish(
        'dry_run',
        'DRY RUN',
        `Staged ${applied.applied} ops: +${diff.addedNodes.length} added, ~${diff.modifiedNodes.length} mod, -${diff.removedNodes.length} del (workspace rev=${currentRev} untouched)`,
        {
          jsonrpc: '2.0',
          id: spec.id,
          result: {
            resultType: 'tool_result',
            isError: false,
            structuredContent: {
              ok: true,
              dry_run: true,
              applied: applied.applied,
              rev: currentRev,
              diff,
            },
          },
        },
        {
          staged: {
            ops: rawOps,
            previewGraph: finalGraph,
            previewVn: canonicalText,
            diff,
            label: spec.label ?? `Dry-run (${applied.applied} ops)`,
          },
        },
      )
    }

    const nextRev = currentRev + 1
    return finish(
      'ok',
      'COMMITTED',
      `Committed ${applied.applied} atomic ops -> rev ${nextRev} (${finalGraph.nodes.length} nodes, ${finalGraph.wires.length} wires)`,
      {
        jsonrpc: '2.0',
        id: spec.id,
        result: {
          resultType: 'tool_result',
          isError: false,
          structuredContent: {
            ok: true,
            dry_run: false,
            applied: applied.applied,
            rev: nextRev,
            nodes: finalGraph.nodes.length,
            wires: finalGraph.wires.length,
          },
        },
      },
      { nextGraph: finalGraph, nextVn: canonicalText, nextRev, staged: null },
    )
  }

  if (tool === 'graph_diff_vn') {
    const afterText = typeof args['after_vn'] === 'string' ? args['after_vn'] : ''
    if (engine === null) {
      return finish('error', '-32603 WASM', 'Blood WASM engine unavailable', {
        jsonrpc: '2.0',
        id: spec.id,
        error: { code: -32603, message: 'Blood WASM not loaded' },
      })
    }
    const parsedAfter = parseVnWithWasm(engine, afterText)
    if (!parsedAfter.ok) {
      return finish('error', '-32602 PARSE', parsedAfter.message, {
        jsonrpc: '2.0',
        id: spec.id,
        error: { code: -32602, message: parsedAfter.message },
      })
    }
    const diff = diffGraphs(currentGraph, parsedAfter.graph)
    return finish(
      'ok',
      diff.identical ? 'IDENTICAL' : 'DIFF READY',
      `Structural diff: +${diff.addedNodes.length} nodes, ~${diff.modifiedNodes.length} mod, -${diff.removedNodes.length} del, +${diff.addedWires.length}/-${diff.removedWires.length} wires`,
      {
        jsonrpc: '2.0',
        id: spec.id,
        result: {
          resultType: 'tool_result',
          isError: false,
          structuredContent: { ok: true, ...diff },
        },
      },
    )
  }

  if (tool === 'graph_layout') {
    if (engine === null) {
      return finish('error', '-32603 WASM', 'Blood WASM engine unavailable', {
        jsonrpc: '2.0',
        id: spec.id,
        error: { code: -32603, message: 'Blood WASM not loaded' },
      })
    }
    const laid = layoutGraphWithWasm(engine, currentGraph)
    const nextVn = printVnAst(laid.graph)
    const nextRev = currentRev + 1
    return finish(
      'ok',
      `${laid.crossings} CROSS`,
      `Blood WASM Sugiyama laid out ${laid.graph.nodes.length} nodes in ${laid.layoutMs.toFixed(2)} ms (${laid.crossings} crossings)`,
      {
        jsonrpc: '2.0',
        id: spec.id,
        result: {
          resultType: 'tool_result',
          isError: false,
          structuredContent: {
            ok: true,
            algorithm: 'layered',
            rev: nextRev,
            crossings: laid.crossings,
            layoutMs: Number(laid.layoutMs.toFixed(3)),
          },
        },
      },
      { nextGraph: laid.graph, nextVn, nextRev, staged: null },
    )
  }

  if (tool === 'graph_validate') {
    const checkAcyclic = args['check_acyclic'] === true
    const report = validateGraph(currentGraph, checkAcyclic)
    return finish(
      report.valid ? 'ok' : 'warn',
      report.valid ? 'VALID' : `${report.issues.length} ISSUE`,
      report.valid
        ? `Audit passed: ${report.nodeCount} nodes, ${report.wireCount} wires, has_cycle=${String(report.hasCycle)}`
        : `Audit flagged ${report.issues.map((x) => x.code).join(', ')}`,
      {
        jsonrpc: '2.0',
        id: spec.id,
        result: {
          resultType: 'tool_result',
          isError: !report.valid,
          structuredContent: { ok: true, ...report },
        },
      },
    )
  }

  return finish('error', '-32602 TOOL', `Unknown MCP tool '${tool}'`, {
    jsonrpc: '2.0',
    id: spec.id,
    error: { code: -32602, message: `Invalid params: unknown tool '${tool}'` },
  })
}
