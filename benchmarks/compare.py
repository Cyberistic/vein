#!/usr/bin/env python3
"""Compare current Vein benchmark & size receipts against archived baselines.

Usage:
  python3 benchmarks/compare.py
  python3 benchmarks/compare.py --markdown
  python3 benchmarks/compare.py --native benchmarks/results.json --browser benchmarks/browser-results.json
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BENCH = ROOT / "benchmarks"
BASELINES = BENCH / "baselines"


def load_json(path: Path) -> dict | None:
    if not path.exists():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def fmt_pct(before: float, after: float) -> str:
    if before == 0:
        return "n/a"
    delta = (after - before) / before * 100.0
    sign = "+" if delta > 0 else ""
    return f"{sign}{delta:.1f}%"


def fmt_ratio(before: float, after: float) -> str:
    if after <= 0 or before <= 0:
        return "n/a"
    return f"{before / after:.2f}x"


def flag_regression(before: float, after: float, lower_is_better: bool = True, threshold_pct: float = 5.0) -> str:
    if before <= 0:
        return ""
    pct = (after - before) / before * 100.0
    if lower_is_better and pct > threshold_pct:
        return " [REGRESSION]"
    if not lower_is_better and pct < -threshold_pct:
        return " [REGRESSION]"
    if lower_is_better and pct < -threshold_pct:
        return " [IMPROVED]"
    return ""


def compare_browser(base: dict, cur: dict, regressions: list[str]) -> list[str]:
    lines: list[str] = ["## Browser D10 Kill Screen Comparison (Baseline vs Current)", ""]
    lines.append(
        "| Scale | Runner | Metric | Before | After | Delta | Speedup / Ratio | Status |"
    )
    lines.append("|---:|---|---|---:|---:|---:|---:|---|")

    base_sum = base.get("summary", {})
    cur_sum = cur.get("summary", {})
    all_scales = sorted(set(base_sum.keys()) | set(cur_sum.keys()), key=lambda s: int(s))

    metrics = [
        ("mount_ms", "Mount -> Paint (ms)"),
        ("pan_p95_ms", "Pan/Zoom p95 (ms)"),
        ("pan_work_p50_ms", "Frame Work p50 (ms)"),
        ("js_heap_mb", "JS Heap (MB)"),
    ]

    for scale in all_scales:
        b_runners = base_sum.get(scale, {})
        c_runners = cur_sum.get(scale, {})
        for runner in ["vein-wasm", "react-flow-tuned", "canvas2d-baseline"]:
            b = b_runners.get(runner)
            c = c_runners.get(runner)
            if c is None:
                continue
            if c.get("status") != "ok":
                lines.append(
                    f"| {int(scale):,} | `{runner}` | status | "
                    f"{b.get('status', 'new') if b else 'new'} | **{c.get('status')}** | — | — | {c.get('note', '')} |"
                )
                continue
            for key, label in metrics:
                c_val = c.get(key, {}).get("median")
                if c_val is None:
                    continue
                if b and b.get("status") == "ok" and key in b:
                    b_val = b[key]["median"]
                    delta = fmt_pct(b_val, c_val)
                    ratio = fmt_ratio(b_val, c_val)
                    flag = flag_regression(b_val, c_val, lower_is_better=True)
                    if "REGRESSION" in flag and runner == "vein-wasm":
                        regressions.append(f"browser/{scale}/{runner}/{key}: {b_val} -> {c_val} ({delta})")
                    lines.append(
                        f"| {int(scale):,} | `{runner}` | {label} | {b_val:.2f} | **{c_val:.2f}** | {delta} | {ratio} | {flag.strip() or 'ok'} |"
                    )
                else:
                    lines.append(
                        f"| {int(scale):,} | `{runner}` | {label} | *(new)* | **{c_val:.2f}** | — | — | NEW SCALE |"
                    )
            # Also report WASM linear memory if present on vein-wasm
            if runner == "vein-wasm" and c.get("wasm_memory_mb") is not None:
                c_wm = float(c["wasm_memory_mb"])
                b_wm = float(b["wasm_memory_mb"]) if b and b.get("wasm_memory_mb") is not None else None
                if b_wm is not None:
                    delta = fmt_pct(b_wm, c_wm)
                    ratio = fmt_ratio(b_wm, c_wm)
                    flag = flag_regression(b_wm, c_wm, lower_is_better=True)
                    if "REGRESSION" in flag:
                        regressions.append(f"browser/{scale}/{runner}/wasm_memory_mb: {b_wm} -> {c_wm} ({delta})")
                    lines.append(
                        f"| {int(scale):,} | `{runner}` | WASM Linear Mem (MB) | {b_wm:.2f} | **{c_wm:.2f}** | {delta} | {ratio} | {flag.strip() or 'ok'} |"
                    )
                else:
                    lines.append(
                        f"| {int(scale):,} | `{runner}` | WASM Linear Mem (MB) | *(new)* | **{c_wm:.2f}** | — | — | NEW SCALE |"
                    )
    lines.append("")
    return lines


def compare_native(base: dict, cur: dict, regressions: list[str]) -> list[str]:
    lines: list[str] = ["## Native Blood Kernel Comparison (N=20 Fresh Processes)", ""]
    lines.append("| Workload | Before Med (ns) | After Med (ns) | Delta | Speedup | RSS Before -> After (KiB) | Status |")
    lines.append("|---|---:|---:|---:|---:|---:|---|")

    bw = base.get("workloads", {})
    cw = cur.get("workloads", {})
    for name in cw:
        c_med = float(cw[name]["primary_ns"]["median"])
        c_rss = int(cw[name]["peak_rss_kib_median"])
        if name in bw:
            b_med = float(bw[name]["primary_ns"]["median"])
            b_rss = int(bw[name]["peak_rss_kib_median"])
            delta = fmt_pct(b_med, c_med)
            ratio = fmt_ratio(b_med, c_med)
            flag = flag_regression(b_med, c_med, lower_is_better=True)
            if "REGRESSION" in flag:
                regressions.append(f"native/{name}: {b_med}ns -> {c_med}ns ({delta})")
            lines.append(
                f"| `{name}` | {b_med:,.1f} | **{c_med:,.1f}** | {delta} | {ratio} | {b_rss:,} -> {c_rss:,} | {flag.strip() or 'ok'} |"
            )
        else:
            lines.append(
                f"| `{name}` | *(new)* | **{c_med:,.1f}** | — | — | — -> {c_rss:,} | NEW |"
            )
    lines.append("")
    return lines


def compare_sizes(base: dict, cur_wasm_sizes: dict | None, regressions: list[str]) -> list[str]:
    lines: list[str] = ["## Artifact Binary & Linear Memory Sizes", ""]
    lines.append("| Artifact | Baseline (Wave 8) | Current | Delta | Status |")
    lines.append("|---|---:|---:|---:|---|")
    b_art = base.get("artifacts", {})

    if cur_wasm_sizes:
        # Support both flat dict or nested `vein.wasm` / `vein-core.wasm` structures.
        full = (
            cur_wasm_sizes.get("vein_wasm")
            or cur_wasm_sizes.get("vein.wasm")
            or cur_wasm_sizes.get("full")
            or cur_wasm_sizes
        )
        core = (
            cur_wasm_sizes.get("vein_core_wasm")
            or cur_wasm_sizes.get("vein-core.wasm")
            or cur_wasm_sizes.get("core")
        )
        pairs = [
            ("vein.wasm (raw)", b_art.get("vein_v2_raw_bytes"), full.get("raw_bytes")),
            ("vein.wasm (gzip)", b_art.get("vein_v2_gzip_bytes"), full.get("gzip_bytes")),
            ("vein.wasm (brotli)", b_art.get("vein_v2_brotli_bytes"), full.get("brotli_bytes")),
            ("1M LOD WASM mem", b_art.get("lod_1m_wasm_memory_bytes"), full.get("lod_1m_wasm_memory_bytes")),
        ]
        for label, bv, cv in pairs:
            if bv is not None and cv is not None:
                delta = fmt_pct(float(bv), float(cv))
                flag = flag_regression(float(bv), float(cv), lower_is_better=True)
                if "REGRESSION" in flag:
                    regressions.append(f"size/{label}: {bv} -> {cv} ({delta})")
                lines.append(f"| {label} | {int(bv):,} B | **{int(cv):,} B** | {delta} | {flag.strip() or 'ok'} |")
        if isinstance(core, dict):
            for k in ("raw_bytes", "gzip_bytes", "brotli_bytes", "lod_1m_wasm_memory_bytes"):
                if core.get(k) is not None:
                    lines.append(f"| vein-core.wasm ({k}) | *(new)* | **{int(core[k]):,} B** | — | NEW SLIM PROFILE |")
    else:
        for k, v in b_art.items():
            lines.append(f"| `{k}` | {int(v):,} B | *(baseline recorded)* | — | archived |")
    lines.append("")
    return lines


def main() -> int:
    parser = argparse.ArgumentParser(description="Compare Vein benchmark & size receipts against Wave 8 baselines.")
    parser.add_argument("--base-native", type=Path, default=BASELINES / "wave8-native.json")
    parser.add_argument("--base-browser", type=Path, default=BASELINES / "wave8-browser.json")
    parser.add_argument("--base-sizes", type=Path, default=BASELINES / "wave8-sizes.json")
    parser.add_argument("--native", type=Path, default=BENCH / "results.json")
    parser.add_argument("--browser", type=Path, default=BENCH / "browser-results.json")
    parser.add_argument("--sizes", type=Path, default=ROOT / "js" / "wasm" / "sizes.json")
    parser.add_argument(
        "--markdown",
        action="store_true",
        help="Emit GitHub-flavored Markdown tables (default format)",
    )
    parser.add_argument("--fail-on-regression", action="store_true", help="Exit 1 if any regression > 5%% is flagged")
    args = parser.parse_args()

    regressions: list[str] = []
    out: list[str] = ["# Vein Benchmark Delta Report (vs Wave 8 Baselines)", ""]

    b_browser = load_json(args.base_browser)
    c_browser = load_json(args.browser)
    if b_browser and c_browser:
        out.extend(compare_browser(b_browser, c_browser, regressions))

    b_native = load_json(args.base_native)
    c_native = load_json(args.native)
    if b_native and c_native:
        out.extend(compare_native(b_native, c_native, regressions))

    b_sizes = load_json(args.base_sizes)
    c_sizes = load_json(args.sizes)
    if b_sizes:
        out.extend(compare_sizes(b_sizes, c_sizes, regressions))

    if regressions:
        out.append(f"Regressions (> 5%): {len(regressions)}")
        for r in regressions:
            out.append(f"- {r}")
    else:
        out.append("Regressions (> 5%): 0")

    print("\n".join(out))
    if args.fail_on_regression and regressions:
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
