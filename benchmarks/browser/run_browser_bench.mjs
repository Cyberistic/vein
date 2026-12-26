#!/usr/bin/env node
// Automated Headless Chrome CDP Paired In-Browser Benchmark Runner (D10 Kill Screen).
// Compares Vein Blood WASM vs Tuned React Flow 13 vs Plain Canvas2D Baseline on identical
// scenes (1k, 10k, 100k nodes) across paired interleaved fresh page loads, writing raw
// receipts to `benchmarks/browser-results.json`.

import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, 'dist');
const OUT_PATH = path.resolve(__dirname, '..', 'browser-results.json');
const CHROME_PATH =
  process.env.CHROME_PATH ||
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const RUNNERS = ['vein-wasm', 'react-flow-tuned', 'canvas2d-baseline'];
const SCALES = [1000, 10000, 100000, 1000000];
const ROUNDS = Number(process.env.BENCH_ROUNDS || '10');
const PORT_HTTP = 4189;
const PORT_CDP = 9241;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const k = (sorted.length - 1) * p;
  const lo = Math.floor(k);
  const hi = Math.ceil(k);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (k - lo);
}

function summarize(values) {
  const s = [...values].sort((a, b) => a - b);
  const med = percentile(s, 0.5);
  const p95 = percentile(s, 0.95);
  const mean = s.reduce((acc, v) => acc + v, 0) / Math.max(1, s.length);
  return {
    median: Number(med.toFixed(2)),
    p95: Number(p95.toFixed(2)),
    min: Number((s[0] ?? 0).toFixed(2)),
    max: Number((s[s.length - 1] ?? 0).toFixed(2)),
    mean: Number(mean.toFixed(2)),
  };
}

function startStaticServer() {
  const server = http.createServer((req, res) => {
    const rawPath = (req.url || '/').split('?')[0] || '/';
    const rel = rawPath === '/' ? 'index.html' : rawPath.replace(/^\/+/, '');
    const filePath = path.join(DIST_DIR, rel);
    if (!filePath.startsWith(DIST_DIR) || !fs.existsSync(filePath)) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    const ext = path.extname(filePath);
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    });
    fs.createReadStream(filePath).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(PORT_HTTP, '127.0.0.1', () => resolve(server));
  });
}

class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.id = 1;
    this.pending = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    });
    ws.addEventListener('close', () => {
      for (const { reject } of this.pending.values()) {
        reject(new Error('CDP target closed (tab crash/OOM)'));
      }
      this.pending.clear();
    });
  }

  static async connect(wsUrl) {
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    return new CdpClient(ws);
  }

  send(method, params = {}) {
    const id = this.id++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evalJs(expression) {
    const res = await this.send('Runtime.evaluate', { expression, returnByValue: true });
    return res.result ? res.result.value : undefined;
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // ignore close errors
    }
  }
}

async function runSinglePage(runner, scale, timeoutMs) {
  // Create a fresh CDP target per sample to isolate heap, layout cache, and React Flow state.
  const target = await (
    await fetch(`http://127.0.0.1:${PORT_CDP}/json/new?about:blank`, { method: 'PUT' })
  ).json();

  const cdp = await CdpClient.connect(target.webSocketDebuggerUrl);
  const tStart = Date.now();
  try {
    await cdp.send('Page.enable');
    await cdp.send('HeapProfiler.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const url = `http://127.0.0.1:${PORT_HTTP}/?runner=${runner}&n=${scale}&autorun=1`;
    await cdp.send('Page.navigate', { url });

    while (Date.now() - tStart < timeoutMs) {
      let done = false;
      const remaining = Math.max(50, timeoutMs - (Date.now() - tStart));
      try {
        done = Boolean(
          await Promise.race([
            cdp.evalJs('window.__VEIN_BENCH_DONE__ === true'),
            sleep(Math.min(500, remaining)).then(() => false),
          ]),
        );
      } catch {
        // page still loading / tab crashed
        return {
          runner,
          scale,
          status: 'oom_or_crash',
          error: 'tab crashed or closed during run',
          elapsedMs: Date.now() - tStart,
        };
      }
      if (done) {
        const res = await cdp.evalJs('window.__VEIN_BENCH_RESULT__');
        let cdpHeapMb = null;
        try {
          await cdp.send('HeapProfiler.collectGarbage');
          const usage = await cdp.send('Runtime.getHeapUsage');
          cdpHeapMb = Number((usage.usedSize / (1024 * 1024)).toFixed(2));
        } catch {
          // keep fallback
        }
        return {
          ...res,
          jsHeapMb: cdpHeapMb ?? res.jsHeapMb,
        };
      }
      await sleep(60);
    }

    return {
      runner,
      scale,
      status: 'timeout',
      error: `exceeded ${timeoutMs}ms budget`,
      elapsedMs: Date.now() - tStart,
    };
  } finally {
    cdp.close();
    try {
      await fetch(`http://127.0.0.1:${PORT_CDP}/json/close/${target.id}`);
    } catch {
      // ignore close errors
    }
  }
}

async function main() {
  if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    throw new Error('dist/ not found; run `nub run build` in benchmarks/browser first');
  }

  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vein-browser-bench-'));
  const server = await startStaticServer();

  const chromeFlags = [
    '--headless=new',
    `--remote-debugging-port=${PORT_CDP}`,
    `--user-data-dir=${profileDir}`,
    '--window-size=1280,800',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--disable-frame-rate-limit',
    '--disable-gpu-vsync',
    '--no-first-run',
    '--no-default-browser-check',
    'about:blank',
  ];

  const chrome = spawn(CHROME_PATH, chromeFlags, { stdio: ['ignore', 'ignore', 'ignore'] });

  const cleanup = () => {
    try {
      chrome.kill('SIGTERM');
    } catch {
      // ignore
    }
    try {
      server.close();
    } catch {
      // ignore
    }
    try {
      fs.rmSync(profileDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  };
  process.on('exit', cleanup);
  process.on('SIGINT', () => {
    cleanup();
    process.exit(130);
  });
  process.on('SIGTERM', () => {
    cleanup();
    process.exit(143);
  });

  // Wait for Chrome CDP ready.
  let chromeVer = 'unknown';
  for (let i = 0; i < 60; i++) {
    try {
      const v = await (await fetch(`http://127.0.0.1:${PORT_CDP}/json/version`)).json();
      chromeVer = v.Browser || 'Chrome';
      break;
    } catch {
      await sleep(120);
    }
  }

  // Probe actual WebGL renderer string in headless Chrome.
  const probeTarget = await (
    await fetch(`http://127.0.0.1:${PORT_CDP}/json/new?about:blank`, { method: 'PUT' })
  ).json();
  let webglRenderer = 'unknown';
  try {
    const cdp = await CdpClient.connect(probeTarget.webSocketDebuggerUrl);
    webglRenderer = String(
      await cdp.evalJs(`(() => {
        const c = document.createElement('canvas');
        const gl = c.getContext('webgl2') || c.getContext('webgl');
        if (!gl) return 'none';
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      })()`),
    );
    cdp.close();
  } finally {
    await fetch(`http://127.0.0.1:${PORT_CDP}/json/close/${probeTarget.id}`).catch(() => {});
  }

  const rfPkg = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'node_modules/@xyflow/react/package.json'), 'utf8'),
  );
  const wasmBytes = fs.statSync(path.join(DIST_DIR, 'vein.wasm')).size;

  console.error(
    `[browser-bench] ${chromeVer} | GPU=${webglRenderer} | @xyflow/react=${rfPkg.version} | vein.wasm=${wasmBytes}B | rounds=${ROUNDS}`,
  );

  const rawByScale = {};
  const summaryByScale = {};

  for (const scale of SCALES) {
    const perRunner = {
      'vein-wasm': [],
      'react-flow-tuned': [],
      'canvas2d-baseline': [],
    };
    // Track per-runner timeout/OOM cleanly at huge scales (100k / 1M) without retrying dead tabs 10x.
    const halted = new Set();

    // Interleaved paired rounds (round-robin across all 3 runners each round).
    for (let r = 0; r < ROUNDS; r++) {
      for (const runner of RUNNERS) {
        if (halted.has(runner)) continue;
        const timeoutMs =
          scale >= 100000 && runner !== 'vein-wasm' ? 20000 : 25000;
        let sample;
        try {
          sample = await runSinglePage(runner, scale, timeoutMs);
        } catch (err) {
          sample = {
            runner,
            scale,
            status: 'oom_or_crash',
            error: err instanceof Error ? err.message : String(err),
          };
        }
        perRunner[runner].push(sample);
        if (sample.status !== 'ok' && scale >= 100000 && runner !== 'vein-wasm') {
          halted.add(runner);
          console.error(
            `  [scale=${scale}] ${runner} round ${r + 1}: ${String(sample.status).toUpperCase()} (${sample.error || sample.elapsedMs + 'ms'}) — halting further ${scale} retries`,
          );
        }
      }
    }

    rawByScale[String(scale)] = perRunner;
    summaryByScale[String(scale)] = {};

    for (const runner of RUNNERS) {
      const samples = perRunner[runner];
      const ok = samples.filter((s) => s.status === 'ok');
      const timeouts = samples.filter((s) => s.status === 'timeout');
      if (ok.length === 0) {
        summaryByScale[String(scale)][runner] = {
          n_ok: 0,
          n_timeout: timeouts.length,
          status: timeouts.length > 0 ? 'timeout' : 'error',
          note: samples[0]?.error || 'failed',
        };
      } else {
        const s = {
          n_ok: ok.length,
          n_timeout: timeouts.length,
          status: 'ok',
          mount_ms: summarize(ok.map((x) => x.mountToPaintMs)),
          pan_p50_ms: summarize(ok.map((x) => x.panP50Ms)),
          pan_p95_ms: summarize(ok.map((x) => x.panP95Ms)),
          pan_p99_ms: summarize(ok.map((x) => x.panP99Ms)),
          pan_work_p50_ms: summarize(ok.map((x) => x.panWorkP50Ms)),
          edit_ms: summarize(ok.map((x) => x.editToPaintMs)),
          js_heap_mb: summarize(ok.map((x) => x.jsHeapMb).filter((v) => typeof v === 'number')),
          dom_nodes_median: Math.round(percentile(ok.map((x) => x.domNodes).sort((a, b) => a - b), 0.5)),
          wasm_zero_copy: ok[0]?.wasmZeroCopy ?? null,
          wasm_memory_mb: ok[0]?.wasmMemoryMb ?? null,
        };
        summaryByScale[String(scale)][runner] = s;
        console.error(
          `  scale=${String(scale).padStart(6)} ${runner.padEnd(18)} ` +
            `mount=${String(s.mount_ms.median).padStart(7)}ms ` +
            `pan_p95=${String(s.pan_p95_ms.median).padStart(6)}ms ` +
            `work_p50=${String(s.pan_work_p50_ms.median).padStart(6)}ms ` +
            `edit=${String(s.edit_ms.median).padStart(6)}ms ` +
            `heap=${String(s.js_heap_mb.median).padStart(6)}MB ` +
            `dom=${s.dom_nodes_median}`,
        );
      }
    }
  }

  let cpu = os.cpus()[0]?.model || 'unknown';
  try {
    if (process.platform === 'darwin') {
      cpu = execSync('sysctl -n machdep.cpu.brand_string', { encoding: 'utf8' }).trim();
    }
  } catch {
    // ignore
  }

  const output = {
    schema_version: 'vein-browser-bench-v1',
    timestamp_utc: new Date().toISOString(),
    environment: {
      os: `${os.platform()} ${os.release()} ${os.arch()}`,
      cpu,
      ram_gib: Number((os.totalmem() / 1024 ** 3).toFixed(1)),
      loadavg: os.loadavg().map((v) => Number(v.toFixed(2))),
      browser: chromeVer,
      webgl_renderer: webglRenderer,
      chrome_flags: chromeFlags.filter((f) => !f.startsWith('--user-data-dir')),
      react_flow_version: rfPkg.version,
      vein_wasm_bytes: wasmBytes,
      rounds_per_runner: ROUNDS,
      interleaved_paired: true,
      viewport: '1280x800 @ 1x DPR',
    },
    summary: summaryByScale,
    raw: rawByScale,
  };

  fs.writeFileSync(OUT_PATH, JSON.stringify(output, null, 2) + '\n', 'utf8');
  console.error(`[browser-bench] wrote receipts -> ${OUT_PATH}`);
  cleanup();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
