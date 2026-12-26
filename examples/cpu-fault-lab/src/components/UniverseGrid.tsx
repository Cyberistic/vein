// Right Dock: 64-Universe Parallel Execution Matrix (8x8 Live Grid) + Selected Universe Diff Inspector.

import React from "react";
import {
  BLOCK_META,
  FAULT_KIND_LABEL,
  hex8,
  type CpuSnapshot,
  type FaultKind,
  type LaneState,
} from "../types";

interface UniverseGridProps {
  readonly snapshot: CpuSnapshot | null;
  readonly selectedLane: number;
  readonly onSelectLane: (lane: number) => void;
  readonly onSetLaneFault: (lane: number, siteId: number, kind: FaultKind) => void;
}

function laneStatusClass(lane: LaneState): "golden" | "x-corrupt" | "detected" | "masked" | "clean" {
  if (lane.lane === 0) return "golden";
  if (lane.xCorrupted) return "x-corrupt";
  if (lane.diverged) return "detected";
  if (lane.faultKind !== 0) return "masked";
  return "clean";
}

function laneStatusLabel(lane: LaneState): string {
  if (lane.lane === 0) return "Golden Reference";
  if (lane.xCorrupted) return "X-Hazard";
  if (lane.diverged) return "Diverged";
  if (lane.faultKind !== 0) return "Masked";
  return "Fault-Free";
}

export function UniverseGrid({
  snapshot,
  selectedLane,
  onSelectLane,
  onSetLaneFault,
}: UniverseGridProps): React.JSX.Element {
  const summary = snapshot?.summary;
  const lanes = snapshot?.lanes ?? [];
  const sites = snapshot?.sites ?? [];
  const golden = lanes[0] ?? null;
  const active = lanes[selectedLane] ?? golden;

  const activeFaults = summary?.activeFaultCount ?? 0;
  const detectedTotal = (summary?.detectedCount ?? 0) + (summary?.xCorruptedCount ?? 0);
  const coveragePct = activeFaults > 0 ? Math.min(100, Math.round((detectedTotal / activeFaults) * 100)) : 0;

  const targetSite =
    active && active.faultSite >= 0 && active.faultSite < sites.length
      ? sites[active.faultSite]!
      : null;

  return (
    <aside className="dock dock-right">
      <div className="panel-section">
        <div className="panel-head">
          <span className="panel-title">64-Universe Matrix</span>
          <span className="pill-accent" data-testid="step-latency-badge">
            {summary
              ? summary.lastStepUs >= 1
                ? `${summary.lastStepUs.toFixed(0)} µs / 64×`
                : "< 0.1 ms / 64×"
              : "—"}
          </span>
        </div>

        <div className="kpi-row">
          <div className="kpi-box">
            <div className="kpi-label">Detected</div>
            <div className="kpi-val crimson" data-testid="kpi-detected">
              {summary?.detectedCount ?? 0}
            </div>
          </div>
          <div className="kpi-box">
            <div className="kpi-label">X-Corrupt</div>
            <div className="kpi-val amber" data-testid="kpi-xcorrupt">
              {summary?.xCorruptedCount ?? 0}
            </div>
          </div>
          <div className="kpi-box">
            <div className="kpi-label">Masked</div>
            <div className="kpi-val slate" data-testid="kpi-masked">
              {summary?.silentCount ?? 0}
            </div>
          </div>
        </div>

        <div className="coverage-row">
          <div className="coverage-head">
            <span>Fault Coverage ({activeFaults}/63 armed)</span>
            <strong data-testid="kpi-coverage">{coveragePct}%</strong>
          </div>
          <div className="coverage-track">
            <div className="coverage-fill" style={{ width: `${coveragePct}%` }} />
          </div>
        </div>

        <div className="universe-grid" role="grid" aria-label="64 simultaneous fault universes">
          {lanes.map((ln) => {
            const cls = laneStatusClass(ln);
            const isSel = ln.lane === selectedLane;
            const kindTag =
              ln.lane === 0
                ? "G"
                : ln.faultKind === 1
                  ? "0"
                  : ln.faultKind === 2
                    ? "1"
                    : ln.faultKind === 3
                      ? "X"
                      : "";
            return (
              <button
                key={ln.lane}
                type="button"
                data-lane={ln.lane}
                className={`lane-tile ${cls} ${isSel ? "selected" : ""}`}
                title={`Lane #${ln.lane}: ${laneStatusLabel(ln)} · A=${hex8(ln.a)} PC=${hex8(ln.pc)}`}
                onClick={() => onSelectLane(ln.lane)}
              >
                <span className="lane-num">{ln.lane === 0 ? "L0" : ln.lane}</span>
                {kindTag && <span className="lane-kind">{kindTag}</span>}
              </button>
            );
          })}
        </div>

        <div className="grid-legend">
          <span><i className="sw golden" />Golden</span>
          <span><i className="sw detected" />Detected</span>
          <span><i className="sw x-corrupt" />X-Hazard</span>
          <span><i className="sw masked" />Masked</span>
        </div>
      </div>

      {/* Selected Universe Inspector */}
      {active && golden && (
        <div className="panel-section lane-inspector">
          <div className="panel-head">
            <span className="panel-title">Universe Lane {active.lane}</span>
            <span className={`status-pill ${laneStatusClass(active)}`} data-testid="lane-status-pill">
              {laneStatusLabel(active)}
            </span>
          </div>

          <div className="fault-site-card">
            <div className="fault-site-label">Probe Site</div>
            <div className="fault-site-name" data-testid="lane-fault-site">
              {active.lane === 0
                ? "Locked Golden Lane (fault-free)"
                : targetSite
                  ? `#${targetSite.siteId} ${targetSite.name} (${BLOCK_META[targetSite.blockId]?.name ?? ""})`
                  : "None — click any gate on schematic"}
            </div>
            {active.lane > 0 && (
              <div className="fault-kind-row">
                {(
                  [
                    [0, "None"],
                    [1, "SA0"],
                    [2, "SA1"],
                    [3, "X"],
                  ] as readonly [FaultKind, string][]
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    data-lane-fault-kind={lbl}
                    className={`mini-btn ${active.faultKind === k ? "active-amber" : ""}`}
                    onClick={() => {
                      const site = active.faultSite >= 0 ? active.faultSite : (active.lane - 1) % Math.max(1, sites.length);
                      onSetLaneFault(active.lane, site, k);
                    }}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="diff-table">
            <div className="diff-head">
              <span>Reg</span>
              <span>Golden</span>
              <span>Lane {active.lane}</span>
            </div>
            {(
              [
                ["A", hex8(golden.a), hex8(active.a), golden.a !== active.a],
                ["X", hex8(golden.x), hex8(active.x), golden.x !== active.x],
                ["Y", hex8(golden.y), hex8(active.y), golden.y !== active.y],
                ["PC", hex8(golden.pc), hex8(active.pc), golden.pc !== active.pc],
                [
                  "NZC",
                  `${(golden.flags >> 2) & 1}${golden.flags & 1}${(golden.flags >> 1) & 1}`,
                  `${(active.flags >> 2) & 1}${active.flags & 1}${(active.flags >> 1) & 1}`,
                  golden.flags !== active.flags,
                ],
              ] as const
            ).map(([reg, gVal, lVal, diff]) => (
              <div key={reg} className={`diff-row ${diff ? "diverged" : ""}`}>
                <span>{reg}</span>
                <span>{gVal}</span>
                <span>{lVal}</span>
              </div>
            ))}
          </div>
          {active.xCorrupted && (
            <div className="x-alert">
              X-UNKNOWN MASK: 0x{active.xMask.toString(16).toUpperCase().padStart(2, "0")} ({FAULT_KIND_LABEL[active.faultKind]})
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
