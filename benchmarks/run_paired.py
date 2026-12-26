#!/usr/bin/env python3
"""Vein Paired N=20 Fresh-Process Benchmark Harness (Plan 013 Gate G1).

Runs each workload in its own fresh OS process, verifies semantic checksums,
computes median / p95 / min / max / CV% / 95% bootstrap CI across all samples
(never discarding outliers), performs A/A noise calibration on the host, and
writes raw observed receipts to `benchmarks/results.json`.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import platform
import random
import statistics
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

WORKLOADS: list[str] = [
    "spatial_100k",
    "spatial_1m",
    "lod_1m",
    "exec_circuit",
    "exec_reactive",
    "layout_layered_1k",
    "layout_tree_10k",
    "crdt_move_10k",
    "sync_vgp_10k",
    "render_drawlist",
    "routing_1k",
    "pcb_drc",
    "city_tick_1k",
    "fluid_64",
    "cnn_forward",
    "render3d_kernel",
    "layout_shake_64",
    "pcb_autoroute_esp32",
    "render_transition_1k",
]


def percentile(sorted_vals: list[float], p: float) -> float:
    if not sorted_vals:
        return 0.0
    k = (len(sorted_vals) - 1) * p
    lo = math.floor(k)
    hi = math.ceil(k)
    if lo == hi:
        return sorted_vals[lo]
    return sorted_vals[lo] + (sorted_vals[hi] - sorted_vals[lo]) * (k - lo)


def bootstrap_median_ci(samples: list[float], resamples: int = 2000, seed: int = 20261223) -> tuple[float, float]:
    if not samples:
        return (0.0, 0.0)
    rng = random.Random(seed)
    n = len(samples)
    meds: list[float] = []
    for _ in range(resamples):
        draw = [samples[rng.randrange(n)] for _ in range(n)]
        meds.append(statistics.median(draw))
    meds.sort()
    return (percentile(meds, 0.025), percentile(meds, 0.975))


def summarize(samples: list[float]) -> dict[str, float]:
    s = sorted(samples)
    med = statistics.median(s)
    mean = statistics.fmean(s)
    stdev = statistics.stdev(s) if len(s) > 1 else 0.0
    cv_pct = (stdev / mean * 100.0) if mean > 0 else 0.0
    ci_lo, ci_hi = bootstrap_median_ci(s)
    return {
        "median": round(med, 2),
        "p95": round(percentile(s, 0.95), 2),
        "min": round(s[0], 2),
        "max": round(s[-1], 2),
        "mean": round(mean, 2),
        "cv_pct": round(cv_pct, 2),
        "ci95_lo": round(ci_lo, 2),
        "ci95_hi": round(ci_hi, 2),
    }


def run_once(binary: str, workload: str, timeout_s: int) -> dict[str, object]:
    proc = subprocess.run(
        [binary, "--json", workload],
        capture_output=True,
        text=True,
        timeout=timeout_s,
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(
            f"vein-bench failed for {workload} (rc={proc.returncode}): "
            f"stdout={proc.stdout.strip()} stderr={proc.stderr.strip()}"
        )
    line = proc.stdout.strip().splitlines()[-1]
    data = json.loads(line)
    if not data.get("valid", False):
        raise RuntimeError(f"semantic checksum failed for {workload}: {data}")
    return data


def aa_calibration(binary: str, workload: str, pairs: int, timeout_s: int) -> dict[str, object]:
    """Interleaved A/A calibration (same binary on both sides) to quantify host noise."""
    a_vals: list[float] = []
    b_vals: list[float] = []
    ratios: list[float] = []
    for _ in range(pairs):
        ra = run_once(binary, workload, timeout_s)
        rb = run_once(binary, workload, timeout_s)
        va = float(ra["primary_ns"])
        vb = float(rb["primary_ns"])
        a_vals.append(va)
        b_vals.append(vb)
        if va > 0:
            ratios.append(vb / va)
    ci_lo, ci_hi = bootstrap_median_ci(ratios)
    ratio_med = statistics.median(ratios) if ratios else 1.0
    return {
        "workload": workload,
        "pairs": pairs,
        "median_ratio_b_over_a": round(ratio_med, 4),
        "ci95_lo": round(ci_lo, 4),
        "ci95_hi": round(ci_hi, 4),
        "a_stats_ns": summarize(a_vals),
        "b_stats_ns": summarize(b_vals),
        "ci_includes_one": ci_lo <= 1.0 <= ci_hi,
    }


def collect_host_info(binary: str) -> dict[str, object]:
    def cmd_out(cmd: list[str]) -> str:
        try:
            return subprocess.check_output(cmd, text=True, stderr=subprocess.DEVNULL).strip()
        except Exception:
            return "unknown"

    load1, load5, load15 = os.getloadavg() if hasattr(os, "getloadavg") else (0.0, 0.0, 0.0)
    cpu_brand = cmd_out(["sysctl", "-n", "machdep.cpu.brand_string"]) if sys.platform == "darwin" else platform.processor()
    mem_bytes_s = cmd_out(["sysctl", "-n", "hw.memsize"]) if sys.platform == "darwin" else "0"
    blood_ver = cmd_out(["blood", "--version"])
    return {
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        "os": platform.platform(),
        "machine": platform.machine(),
        "cpu": cpu_brand,
        "ram_gib": round(int(mem_bytes_s) / (1024**3), 1) if mem_bytes_s.isdigit() and int(mem_bytes_s) > 0 else None,
        "loadavg_start": [round(load1, 2), round(load5, 2), round(load15, 2)],
        "blood_version": blood_ver,
        "binary": binary,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Run N=20 fresh-process Vein benchmarks and write JSON receipts.")
    parser.add_argument("--binary", default="/tmp/vein-bench", help="Path to compiled vein-bench binary")
    parser.add_argument("--n", type=int, default=20, help="Fresh-process samples per workload (default: 20)")
    parser.add_argument("--aa-pairs", type=int, default=10, help="Interleaved A/A calibration pairs (default: 10)")
    parser.add_argument("--timeout", type=int, default=30, help="Per-process timeout in seconds")
    parser.add_argument("--out", default="benchmarks/results.json", help="Output JSON receipts file")
    parser.add_argument("--workloads", nargs="*", default=WORKLOADS, help="Subset of workloads to execute")
    args = parser.parse_args()

    host = collect_host_info(args.binary)
    print(f"[vein-bench] host={host['cpu']} load={host['loadavg_start']} n={args.n}", file=sys.stderr)

    aa = aa_calibration(args.binary, "exec_reactive", args.aa_pairs, args.timeout)
    print(
        f"[vein-bench] A/A calibration (exec_reactive, {args.aa_pairs} pairs): "
        f"ratio={aa['median_ratio_b_over_a']} CI95=[{aa['ci95_lo']}, {aa['ci95_hi']}] "
        f"cv_a={aa['a_stats_ns']['cv_pct']}%",
        file=sys.stderr,
    )

    results: dict[str, object] = {}
    t_suite0 = time.monotonic()
    for w in args.workloads:
        raw_primary: list[float] = []
        raw_secondary: list[float] = []
        raw_rss: list[int] = []
        checksums: set[int] = set()
        allocs_seen: set[int] = set()
        last_summary = ""
        last_ops = 0

        for _ in range(args.n):
            sample = run_once(args.binary, w, args.timeout)
            raw_primary.append(float(sample["primary_ns"]))
            raw_secondary.append(float(sample["secondary_ns"]))
            raw_rss.append(int(sample["peak_rss_kib"]))
            checksums.add(int(sample["checksum"]))
            allocs_seen.add(int(sample["allocs"]))
            last_summary = str(sample["summary"])
            last_ops = int(sample["ops"])

        if len(checksums) != 1:
            raise RuntimeError(f"non-deterministic checksum across runs for {w}: {sorted(checksums)}")

        p_stats = summarize(raw_primary)
        s_stats = summarize(raw_secondary)
        rss_med = int(statistics.median(raw_rss))
        results[w] = {
            "n": args.n,
            "ops": last_ops,
            "checksum": next(iter(checksums)),
            "allocs": max(allocs_seen),
            "peak_rss_kib_median": rss_med,
            "primary_ns": p_stats,
            "secondary_ns": s_stats,
            "raw_primary_ns": raw_primary,
            "raw_secondary_ns": raw_secondary,
            "raw_rss_kib": raw_rss,
            "summary": last_summary,
        }
        print(
            f"  {w:18s} median={p_stats['median']:10.1f}ns p95={p_stats['p95']:10.1f}ns "
            f"cv={p_stats['cv_pct']:5.1f}% allocs={max(allocs_seen)} rss={rss_med}KiB",
            file=sys.stderr,
        )

    load1_end, load5_end, load15_end = os.getloadavg() if hasattr(os, "getloadavg") else (0.0, 0.0, 0.0)
    host["loadavg_end"] = [round(load1_end, 2), round(load5_end, 2), round(load15_end, 2)]
    host["suite_wall_s"] = round(time.monotonic() - t_suite0, 2)

    payload = {
        "schema_version": "vein-bench-receipts-v1",
        "protocol": {
            "samples_per_workload": args.n,
            "fresh_process_per_sample": True,
            "outlier_policy": "retain_all_report_median_p95_bootstrap_ci95",
            "bootstrap_resamples": 2000,
            "build_flags": "blood build benchmarks.main --opt 3 (default overflow checks enabled)",
            "scope": "headless_blood_engine_only_excluding_browser_dom_and_gpu_raster",
        },
        "host": host,
        "aa_calibration": aa,
        "workloads": results,
    }

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    print(f"[vein-bench] wrote receipts -> {out_path}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
