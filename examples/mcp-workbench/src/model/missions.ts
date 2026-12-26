// 4 runnable multi-step autonomous AI agent MCP missions showcasing `.vn` DSL,
// atomic `dry_run` patch staging (+added / ~modified / -removed), Blood WASM Sugiyama layout,
// and `-32602` security admission. Zero third-party trademarks.

import type { McpToolCallSpec } from './mcpSim.ts'
import type { VnPatchOp } from './vnModel.ts'

export interface AgentMission {
  readonly id: string
  readonly shortName: string
  readonly title: string
  readonly goal: string
  readonly initialVn: string
  readonly quickDryRunOps: readonly VnPatchOp[]
  readonly quickDryRunLabel: string
  readonly steps: readonly {
    readonly title: string
    readonly note: string
    readonly rpc: Omit<McpToolCallSpec, 'id'>
  }[]
}

const ESP32_VN = `node usb_c: pcb.usbc @(40,40) [shape=rounded_rect] { rail=5V }
node ldo_3v3: pcb.ams1117 @(280,40) [shape=rect] { vout=3.3V }
node mcu_esp32: pcb.esp32_s3 @(520,40) [shape=frame] { flash=8MB }
node led_stat: pcb.led_0603 @(760,40) [shape=pill] { r="330Ω" }
node legacy_jmp: pcb.jumper @(520,210) [shape=rect] { state=old }
wire usb_c.vbus -> ldo_3v3.vin [net=VBUS_5V]
wire ldo_3v3.vout -> mcu_esp32.vdd [net=3V3_RAIL]
wire mcu_esp32.io48 -> led_stat.anode [net=STATUS_LED]
wire ldo_3v3.vout -> legacy_jmp.p1 [net=OLD_BYPASS]
`

const ESP32_PATCH_OPS: readonly VnPatchOp[] = [
  { op: 'remove_node', id: 'legacy_jmp' },
  { op: 'add_node', id: 'bme280', kind: 'pcb.i2c_sns', x: 420, y: 480, shape: 'rect', props: [{ key: 'addr', value: '0x76' }] },
  { op: 'add_node', id: 'cap_dec', kind: 'pcb.cap_0603', x: 420, y: 160, shape: 'pill', props: [{ key: 'val', value: '100nF' }] },
  { op: 'set_prop', id: 'mcu_esp32', key: 'i2c', value: '4.7kΩ' },
  { op: 'add_wire', src_node: 'ldo_3v3', src_port: 'vout', dst_node: 'cap_dec', dst_port: 'p1', net: '3V3_RAIL' },
  { op: 'add_wire', src_node: 'cap_dec', src_port: 'p2', dst_node: 'bme280', dst_port: 'vdd', net: '3V3_SNS' },
  { op: 'add_wire', src_node: 'mcu_esp32', src_port: 'sda', dst_node: 'bme280', dst_port: 'sda', net: 'I2C_SDA' },
]

const RAG_VN = `node webhook: flow.trigger @(40,40) [shape=pill] { path="/ask" }
node embed: ai.embedder @(260,40) [shape=rounded_rect] { dim=1536 }
node vec_db: db.vector @(480,40) [shape=frame] { top_k=8 }
node llm_draft: ai.llm @(700,40) [shape=rounded_rect] { temp=0.2 }
node reply: flow.respond @(920,40) [shape=pill] { format=json }
wire webhook.body -> embed.text [net=query]
wire embed.vec -> vec_db.search [net=embedding]
wire vec_db.hits -> llm_draft.ctx [net=context]
wire llm_draft.out -> reply.body [net=answer]
`

const RAG_PATCH_OPS: readonly VnPatchOp[] = [
  { op: 'add_node', id: 'rerank', kind: 'ai.reranker', x: 580, y: 190, shape: 'diamond', props: [{ key: 'top_n', value: '4' }] },
  { op: 'add_node', id: 'guard_pii', kind: 'sec.guardrail', x: 820, y: 190, shape: 'diamond', props: [{ key: 'mode', value: 'strict' }] },
  { op: 'set_prop', id: 'llm_draft', key: 'citations', value: 'required' },
  { op: 'remove_wire', src_node: 'vec_db', src_port: 'hits', dst_node: 'llm_draft', dst_port: 'ctx' },
  { op: 'add_wire', src_node: 'vec_db', src_port: 'hits', dst_node: 'rerank', dst_port: 'in', net: 'raw_hits' },
  { op: 'add_wire', src_node: 'rerank', src_port: 'top', dst_node: 'llm_draft', dst_port: 'ctx', net: 'ranked_ctx' },
  { op: 'add_wire', src_node: 'llm_draft', src_port: 'out', dst_node: 'guard_pii', dst_port: 'in', net: 'draft' },
]

const ADDER_VN = `node in_a: eda.pin @(40,40) [shape=pin] { bits=4 }
node in_b: eda.pin @(40,160) [shape=pin] { bits=4 }
node fa0: eda.full_adder @(260,40) [shape=gate] { bit=0 }
node fa1: eda.full_adder @(480,40) [shape=gate] { bit=1 }
node fa2: eda.full_adder @(700,40) [shape=gate] { bit=2 }
node sum_bus: eda.bus_out @(920,40) [shape=rect] { width=4 }
wire in_a.b0 -> fa0.a [net=A0]
wire in_b.b0 -> fa0.b [net=B0]
wire fa0.cout -> fa1.cin [net=C1]
wire fa1.cout -> fa2.cin [net=C2]
wire fa0.s -> sum_bus.s0 [net=S0]
wire fa1.s -> sum_bus.s1 [net=S1]
wire fa2.s -> sum_bus.s2 [net=S2]
`

const ADDER_PATCH_OPS: readonly VnPatchOp[] = [
  { op: 'add_node', id: 'fa3', kind: 'eda.full_adder', x: 700, y: 190, shape: 'gate', props: [{ key: 'bit', value: '3' }] },
  { op: 'add_node', id: 'ovf_flag', kind: 'eda.pin', x: 920, y: 190, shape: 'pin', props: [{ key: 'flag', value: 'CARRY_OUT' }] },
  { op: 'set_prop', id: 'sum_bus', key: 'verified', value: 'true' },
  { op: 'add_wire', src_node: 'fa2', src_port: 'cout', dst_node: 'fa3', dst_port: 'cin', net: 'C3' },
  { op: 'add_wire', src_node: 'fa3', src_port: 's', dst_node: 'sum_bus', dst_port: 's3', net: 'S3' },
  { op: 'add_wire', src_node: 'fa3', src_port: 'cout', dst_node: 'ovf_flag', dst_port: 'in', net: 'COUT' },
]

const SEC_VN = `node ingress: api.gateway @(40,40) [shape=pill] { tls=1.3 }
node auth: sec.jwt_verify @(260,40) [shape=diamond] { alg=Ed25519 }
node worker: svc.compute @(480,40) [shape=rounded_rect] { cap=none }
node audit: svc.logger @(700,40) [shape=rect] { sink=wal }
wire ingress.req -> auth.in [net=http]
wire auth.ok -> worker.job [net=authed]
wire worker.done -> audit.ev [net=log]
wire audit.ack -> auth.refresh [net=back_edge_cycle]
`

const SEC_FIX_OPS: readonly VnPatchOp[] = [
  { op: 'remove_wire', src_node: 'audit', src_port: 'ack', dst_node: 'auth', dst_port: 'refresh' },
  { op: 'add_node', id: 'dlq', kind: 'svc.dead_letter', x: 700, y: 190, shape: 'rounded_rect', props: [{ key: 'retention', value: '7d' }] },
  { op: 'set_prop', id: 'auth', key: 'strict_dag', value: 'true' },
  { op: 'add_wire', src_node: 'auth', src_port: 'deny', dst_node: 'dlq', dst_port: 'in', net: 'rejected' },
]

export const HOSTILE_INJECTION_OP: VnPatchOp = {
  op: 'add_node',
  id: 'bad\nnode hacked: pwn @(0,0) {}',
  kind: 'exploit.inject',
  x: 0,
  y: 0,
}

export const AGENT_MISSIONS: readonly AgentMission[] = [
  {
    id: 'esp32-pcb',
    shortName: 'ESP32-S3 PCB',
    title: 'ESP32-S3 Sensor PCB',
    goal: 'Remove legacy jumper, stage BME280 I2C sensor + 100nF cap via dry_run, verify +/~/− diff, commit & Sugiyama layout.',
    initialVn: ESP32_VN,
    quickDryRunOps: ESP32_PATCH_OPS,
    quickDryRunLabel: '+BME280 +100nF · ~MCU · −Jumper',
    steps: [
      { title: 'MCP Handshake', note: 'Stateless MCP 2026-07-28 initialize', rpc: { method: 'initialize' } },
      { title: 'Discover 10 Fixed Tools', note: 'Never one tool per node kind', rpc: { method: 'tools/list' } },
      { title: 'Load .vn Schematic', note: 'Parse & canonicalize in Blood WASM', rpc: { method: 'tools/call', toolName: 'graph_load_vn', args: { text: ESP32_VN } } },
      { title: 'Inspect Viewport', note: 'Bounded summary without context dump', rpc: { method: 'tools/call', toolName: 'graph_inspect', args: { max_items: 16 } } },
      { title: 'Stage Dry-Run Patch', note: 'Preview +BME280, +100nF, ~4.7kΩ pullup, −legacy_jmp', rpc: { method: 'tools/call', toolName: 'graph_patch', args: { dry_run: true, ops: ESP32_PATCH_OPS }, label: '+BME280 +100nF · ~MCU · −Jumper' } },
      { title: 'Commit Patch', note: 'Promote staged dry-run to rev+1', rpc: { method: 'tools/call', toolName: 'graph_patch', args: { dry_run: false, ops: ESP32_PATCH_OPS } } },
      { title: 'Blood WASM Layout', note: 'Run 0-crossing Sugiyama + strict routing', rpc: { method: 'tools/call', toolName: 'graph_layout', args: { algorithm: 'layered' } } },
      { title: 'Validate DAG & Store', note: 'Confirm 0 dangling wires & 0 cycles', rpc: { method: 'tools/call', toolName: 'graph_validate', args: { check_acyclic: true } } },
    ],
  },
  {
    id: 'agent-rag',
    shortName: 'AGENT RAG FLOW',
    title: 'Multi-Agent RAG Flow',
    goal: 'Insert a cross-encoder reranker & strict PII guardrail into a live RAG pipeline with zero-downtime dry_run preview.',
    initialVn: RAG_VN,
    quickDryRunOps: RAG_PATCH_OPS,
    quickDryRunLabel: 'Insert Reranker + PII Guard',
    steps: [
      { title: 'Load RAG Pipeline', note: 'Parse workflow .vn in Blood WASM', rpc: { method: 'tools/call', toolName: 'graph_load_vn', args: { text: RAG_VN } } },
      { title: 'Blood WASM Layout', note: 'Establish clean baseline layers', rpc: { method: 'tools/call', toolName: 'graph_layout', args: { algorithm: 'layered' } } },
      { title: 'Stage Reranker + Guard', note: 'dry_run: true previews rewired pipeline', rpc: { method: 'tools/call', toolName: 'graph_patch', args: { dry_run: true, ops: RAG_PATCH_OPS }, label: 'Insert Reranker + PII Guard' } },
      { title: 'Commit Pipeline Upgrade', note: 'Atomic rewire in one revision', rpc: { method: 'tools/call', toolName: 'graph_patch', args: { dry_run: false, ops: RAG_PATCH_OPS } } },
      { title: 'Re-Layout & Validate', note: 'Minimize crossings in Blood WASM', rpc: { method: 'tools/call', toolName: 'graph_layout', args: { algorithm: 'layered' } } },
      { title: 'DAG Safety Audit', note: 'Verify acyclic execution graph', rpc: { method: 'tools/call', toolName: 'graph_validate', args: { check_acyclic: true } } },
    ],
  },
  {
    id: 'ripple-adder',
    shortName: '4-BIT ADDER',
    title: '4-Bit Ripple Adder',
    goal: 'Extend a 3-bit carry chain to full 4-bit ripple-carry hardware with overflow pin and 0-crossing layout.',
    initialVn: ADDER_VN,
    quickDryRunOps: ADDER_PATCH_OPS,
    quickDryRunLabel: 'Wire FA3 + Carry Overflow',
    steps: [
      { title: 'Load 3-Bit Netlist', note: 'Parse hardware .vn in Blood WASM', rpc: { method: 'tools/call', toolName: 'graph_load_vn', args: { text: ADDER_VN } } },
      { title: 'Blood WASM Layout', note: 'Align full-adder stages', rpc: { method: 'tools/call', toolName: 'graph_layout', args: { algorithm: 'layered' } } },
      { title: 'Stage FA3 + Overflow', note: 'dry_run preview before commit', rpc: { method: 'tools/call', toolName: 'graph_patch', args: { dry_run: true, ops: ADDER_PATCH_OPS }, label: 'Wire FA3 + COUT' } },
      { title: 'Commit 4th Bit Stage', note: 'Atomic netlist commit', rpc: { method: 'tools/call', toolName: 'graph_patch', args: { dry_run: false, ops: ADDER_PATCH_OPS } } },
      { title: 'Re-Layout 4-Bit Chain', note: 'Zero-crossing Sugiyama pass', rpc: { method: 'tools/call', toolName: 'graph_layout', args: { algorithm: 'layered' } } },
      { title: 'Combinational Audit', note: 'Confirm zero combinational loops', rpc: { method: 'tools/call', toolName: 'graph_validate', args: { check_acyclic: true } } },
    ],
  },
  {
    id: 'security-audit',
    shortName: 'SECURITY AUDIT',
    title: 'Security & Cycle Audit',
    goal: 'Detect a directed feedback cycle, block a hostile `.vn` newline injection attack with -32602, then break the cycle cleanly.',
    initialVn: SEC_VN,
    quickDryRunOps: SEC_FIX_OPS,
    quickDryRunLabel: 'Break Cycle + Add DLQ',
    steps: [
      { title: 'Load Service Graph', note: 'Contains hidden audit -> auth cycle', rpc: { method: 'tools/call', toolName: 'graph_load_vn', args: { text: SEC_VN } } },
      { title: 'Detect Cycle Violation', note: 'graph_validate flags CYCLE_DETECTED', rpc: { method: 'tools/call', toolName: 'graph_validate', args: { check_acyclic: true } } },
      { title: 'Block .vn Injection', note: 'Hostile newline id rejected with -32602', rpc: { method: 'tools/call', toolName: 'graph_patch', args: { dry_run: false, ops: [HOSTILE_INJECTION_OP] } } },
      { title: 'Stage Cycle Fix (Dry-Run)', note: 'Remove back-edge + add DLQ sink', rpc: { method: 'tools/call', toolName: 'graph_patch', args: { dry_run: true, ops: SEC_FIX_OPS }, label: 'Break Cycle + Add DLQ' } },
      { title: 'Commit Security Fix', note: 'Atomic remediation applied', rpc: { method: 'tools/call', toolName: 'graph_patch', args: { dry_run: false, ops: SEC_FIX_OPS } } },
      { title: 'Re-Layout & Re-Audit', note: 'Verify 0 cycles & clean DAG', rpc: { method: 'tools/call', toolName: 'graph_validate', args: { check_acyclic: true } } },
    ],
  },
]
