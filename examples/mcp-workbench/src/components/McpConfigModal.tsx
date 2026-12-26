import { useState } from 'react'
import { MCP_FIXED_TOOLS } from '../model/mcpSim.ts'

interface McpConfigModalProps {
  readonly open: boolean
  readonly onClose: () => void
}

type ClientTab = 'desktop' | 'editor' | 'stdio'

const CONFIGS: Record<ClientTab, { readonly title: string; readonly pathHint: string; readonly json: string }> = {
  desktop: {
    title: 'Desktop MCP',
    pathHint: 'mcp_client_config.json',
    json: JSON.stringify(
      {
        mcpServers: {
          vein: {
            command: '/path/to/vein/bin/vein-mcp',
            args: [],
            env: { VEIN_MCP_MAX_LINE_BYTES: '4194304' },
          },
        },
      },
      null,
      2,
    ),
  },
  editor: {
    title: 'IDE Bridge',
    pathHint: '.mcp/servers.json',
    json: JSON.stringify(
      {
        mcpServers: {
          'vein-graph': {
            command: './bin/vein-mcp',
            args: ['--stdio'],
          },
        },
      },
      null,
      2,
    ),
  },
  stdio: {
    title: 'CLI Stdio',
    pathHint: 'vein-mcp --stdio (JSON-RPC 2.0)',
    json: JSON.stringify(
      {
        name: 'vein',
        transport: 'stdio',
        command: '/path/to/vein/bin/vein-mcp',
        protocolVersion: '2026-07-28',
        binarySizeKb: 746,
      },
      null,
      2,
    ),
  },
}

export function McpConfigModal({ open, onClose }: McpConfigModalProps) {
  const [tab, setTab] = useState<ClientTab>('desktop')
  const [copied, setCopied] = useState(false)

  if (!open) return null
  const cfg = CONFIGS[tab]

  const handleCopy = () => {
    void navigator.clipboard?.writeText(cfg.json)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1600)
  }

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="vein-mcp Stdio Configuration">
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <h2>VEIN-MCP // STDIO BINARY CONFIG</h2>
            <p className="modal-sub">
              Standalone 746 KB native Blood binary (<code>apps/vein-mcp</code>) · 0 unsafe · 4 MiB line guard · 10 fixed stateless tools
            </p>
          </div>
          <button type="button" className="modal-close" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="modal-tabs">
          {(['desktop', 'editor', 'stdio'] as const).map((k) => (
            <button
              key={k}
              type="button"
              className={`tab-pill ${tab === k ? 'active' : ''}`}
              onClick={() => setTab(k)}
            >
              {CONFIGS[k].title}
            </button>
          ))}
        </div>

        <div className="config-box">
          <div className="config-meta">
            <span>{cfg.pathHint}</span>
            <button type="button" className="copy-btn" onClick={handleCopy}>
              {copied ? 'COPIED ✓' : 'COPY JSON'}
            </button>
          </div>
          <pre className="config-pre">{cfg.json}</pre>
        </div>

        <div className="tool-matrix">
          <h3>FIXED 10-TOOL STATELESS MCP SURFACE</h3>
          <div className="tool-grid">
            {MCP_FIXED_TOOLS.map((t, i) => (
              <div key={t.name} className="tool-chip">
                <span className="tool-idx">{String(i + 1).padStart(2, '0')}</span>
                <div>
                  <div className="tool-name">{t.name}</div>
                  <div className="tool-desc">{t.desc}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
