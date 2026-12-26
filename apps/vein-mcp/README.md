# `vein-mcp` — Pure Blood Stdio MCP Server

Standalone native JSON-RPC 2.0 stdio server exposing Vein's 10 fixed stateless graph tools (`graph_inspect`, `graph_patch`, `graph_validate`, `graph_layout`, `graph_route`, `graph_export_vn`, `graph_import_vn`, `graph_query_neighbors`, `graph_drc`, `graph_diff_vn`) with zero runtime dependencies and zero `unsafe`.

## Build

```sh
export PATH="$HOME/.blood/bin:$PATH"
WS=$(mktemp -d) && trap 'rm -rf "$WS"' EXIT
cp -R packages "$WS/packages" && mkdir -p "$WS/apps" && cp -R apps/vein-mcp "$WS/apps/vein-mcp"
printf 'Workspace {\n  members: ["packages/*", "apps/vein-mcp"]\n}\n' > "$WS/workspace.blood"
(cd "$WS" && blood load . && blood build vein_mcp_cli.main -o /tmp/vein-mcp)
/tmp/vein-mcp --version
```

## Wire into Claude Code / OpenCode / Antigravity

Add `vein` to your `mcpServers` JSON config:

```json
{
  "mcpServers": {
    "vein": {
      "command": "/usr/local/bin/vein-mcp",
      "args": []
    }
  }
}
```
