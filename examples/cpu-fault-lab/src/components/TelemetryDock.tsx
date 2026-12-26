// Left Dock: Live 6502 Architectural Registers, 8x8 Zero-Page LED Matrix & ROM Disassembly.

import React from "react";
import { getRomMeta } from "../roms";
import { hex8, type CpuSnapshot, type DisasmLine, type ProgramId } from "../types";

interface TelemetryDockProps {
  readonly snapshot: CpuSnapshot | null;
  readonly programId: ProgramId;
  readonly selectedLane: number;
  readonly romListing: readonly DisasmLine[];
}

export function TelemetryDock({
  snapshot,
  programId,
  selectedLane,
  romListing,
}: TelemetryDockProps): React.JSX.Element {
  const rom = getRomMeta(programId);
  const golden = snapshot?.lanes[0] ?? null;
  const lane = snapshot?.lanes[selectedLane] ?? golden;
  const cycle = snapshot?.summary.cycle ?? 0;

  const flagZ = ((lane?.flags ?? 0) & 1) !== 0;
  const flagC = ((lane?.flags ?? 0) & 2) !== 0;
  const flagN = ((lane?.flags ?? 0) & 4) !== 0;

  return (
    <aside className="dock dock-left">
      {/* 1. Architectural Register Deck */}
      <div className="panel-section">
        <div className="panel-head">
          <span className="panel-title">Registers · L{selectedLane}</span>
          <span className="pill-mono" data-testid="cycle-readout">
            CLK #{cycle}
          </span>
        </div>

        <div className="reg-grid">
          {(
            [
              ["A", lane?.a ?? 0, golden?.a ?? 0],
              ["X", lane?.x ?? 0, golden?.x ?? 0],
              ["Y", lane?.y ?? 0, golden?.y ?? 0],
              ["PC", lane?.pc ?? 0, golden?.pc ?? 0],
            ] as const
          ).map(([label, val, gVal]) => {
            const diff = selectedLane > 0 && val !== gVal;
            return (
              <div key={label} className={`reg-cell ${diff ? "diverged" : ""}`}>
                <span className="reg-name">{label}</span>
                <strong className="reg-val" data-testid={`reg-${label}`}>
                  {hex8(val)}
                </strong>
                {diff && <span className="reg-gold">G:{hex8(gVal)}</span>}
              </div>
            );
          })}
        </div>

        <div className="flags-row">
          <span className="flags-title">Status Flags</span>
          <span className={`flag-led ${flagN ? "on" : ""}`}>N</span>
          <span className={`flag-led ${flagZ ? "on" : ""}`}>Z</span>
          <span className={`flag-led ${flagC ? "on" : ""}`}>C</span>
          {lane?.xCorrupted && <span className="flag-led hazard">X!</span>}
        </div>
      </div>

      {/* 2. Live 8x8 Zero-Page LED Matrix (ZP[0..7]) */}
      <div className="panel-section">
        <div className="panel-head">
          <span className="panel-title">Zero-Page Matrix</span>
          <span className="pill-mono">ZP[$00..$07]</span>
        </div>
        <div className="led-matrix" role="img" aria-label="8x8 Zero-Page hardware LED matrix">
          {Array.from({ length: 8 }, (_, row) => {
            const byteVal = lane?.zp[row] ?? 0;
            const goldByte = golden?.zp[row] ?? 0;
            return Array.from({ length: 8 }, (__, col) => {
              const bitMask = 1 << (7 - col);
              const on = (byteVal & bitMask) !== 0;
              const goldOn = (goldByte & bitMask) !== 0;
              const diff = selectedLane > 0 && on !== goldOn;
              return (
                <div
                  key={`${row}-${col}`}
                  className={`led-px ${on ? "on" : ""} ${diff ? "diverged" : ""}`}
                  title={`ZP[$0${row}] bit ${7 - col} = ${on ? 1 : 0}${diff ? ` (Golden=${goldOn ? 1 : 0})` : ""}`}
                />
              );
            });
          })}
        </div>
      </div>

      {/* 3. Live 6502 ROM Disassembly */}
      <div className="panel-section disasm-section">
        <div className="panel-head">
          <span className="panel-title">6502 Disassembly</span>
          <span className="pill-mono">{rom.shortName} · {hex8(lane?.pc ?? 0)}</span>
        </div>
        <div className="disasm-list">
          {romListing.map((line) => {
            const isGoldPc = golden !== null && golden.pc === line.addr;
            const isLanePc = lane !== null && lane.pc === line.addr;
            return (
              <div
                key={line.addr}
                className={`disasm-row ${isLanePc ? "active-lane" : ""} ${isGoldPc ? "active-gold" : ""}`}
              >
                <span className="disasm-addr">{hex8(line.addr)}</span>
                <span className="disasm-bytes">{line.bytes}</span>
                <span className="disasm-op">{line.mnemonic}</span>
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
