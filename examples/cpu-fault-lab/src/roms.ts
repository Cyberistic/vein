// Authentic MOS 6502 disassembler + metadata for all 3 built-in ROMs in `packages/cpu6502/isa.blood`.

import { hex8, type DisasmLine, type ProgramId, type RomProgramMeta } from "./types";

const OP_TABLE: Record<number, { readonly mn: string; readonly len: 1 | 2 | 3; readonly mode: "imp" | "imm" | "zp" | "rel" | "abs" }> = {
  0xa9: { mn: "LDA", len: 2, mode: "imm" },
  0xa2: { mn: "LDX", len: 2, mode: "imm" },
  0xa0: { mn: "LDY", len: 2, mode: "imm" },
  0x69: { mn: "ADC", len: 2, mode: "imm" },
  0x65: { mn: "ADC", len: 2, mode: "zp" },
  0xe9: { mn: "SBC", len: 2, mode: "imm" },
  0x29: { mn: "AND", len: 2, mode: "imm" },
  0x09: { mn: "ORA", len: 2, mode: "imm" },
  0x49: { mn: "EOR", len: 2, mode: "imm" },
  0x0a: { mn: "ASL A", len: 1, mode: "imp" },
  0x4a: { mn: "LSR A", len: 1, mode: "imp" },
  0xe6: { mn: "INC", len: 2, mode: "zp" },
  0xc6: { mn: "DEC", len: 2, mode: "zp" },
  0xe8: { mn: "INX", len: 1, mode: "imp" },
  0xc8: { mn: "INY", len: 1, mode: "imp" },
  0xaa: { mn: "TAX", len: 1, mode: "imp" },
  0x8a: { mn: "TXA", len: 1, mode: "imp" },
  0xa8: { mn: "TAY", len: 1, mode: "imp" },
  0x98: { mn: "TYA", len: 1, mode: "imp" },
  0xc9: { mn: "CMP", len: 2, mode: "imm" },
  0xd0: { mn: "BNE", len: 2, mode: "rel" },
  0xf0: { mn: "BEQ", len: 2, mode: "rel" },
  0x4c: { mn: "JMP", len: 3, mode: "abs" },
  0x85: { mn: "STA", len: 2, mode: "zp" },
  0xa5: { mn: "LDA", len: 2, mode: "zp" },
  0x18: { mn: "CLC", len: 1, mode: "imp" },
  0x38: { mn: "SEC", len: 1, mode: "imp" },
  0xea: { mn: "NOP", len: 1, mode: "imp" },
};

/** Disassemble live 64-byte ROM fetched directly from `vein_cpu6502_read_rom()`. */
export function disassembleRom(rom: Uint8Array): DisasmLine[] {
  const lines: DisasmLine[] = [];
  let pc = 0;
  // Trim trailing NOP padding so the listing stays tight & scannable
  let end = rom.length;
  while (end > 4 && rom[end - 1] === 0xea && rom[end - 2] === 0xea) {
    end -= 1;
  }
  while (pc < end) {
    const op = rom[pc] ?? 0xea;
    const spec = OP_TABLE[op] ?? { mn: "NOP", len: 1 as const, mode: "imp" as const };
    const b1 = rom[(pc + 1) & 63] ?? 0;
    const b2 = rom[(pc + 2) & 63] ?? 0;
    const hexByte = (v: number): string => v.toString(16).toUpperCase().padStart(2, "0");

    let bytes = hexByte(op);
    let mnemonic = spec.mn;
    if (spec.len === 2) {
      bytes = `${hexByte(op)} ${hexByte(b1)}`;
      if (spec.mode === "imm") mnemonic = `${spec.mn} #${hex8(b1)}`;
      else if (spec.mode === "zp") mnemonic = `${spec.mn} ${hex8(b1)}`;
      else if (spec.mode === "rel") {
        const signed = b1 >= 128 ? b1 - 256 : b1;
        const target = (pc + 2 + signed) & 0x3f;
        mnemonic = `${spec.mn} ${hex8(target)}`;
      }
    } else if (spec.len === 3) {
      bytes = `${hexByte(op)} ${hexByte(b1)} ${hexByte(b2)}`;
      mnemonic = `${spec.mn} ${hex8(b1)}`;
    }

    lines.push({ addr: pc, bytes, mnemonic, comment: "" });
    pc += spec.len;
  }
  return lines;
}

export const ROM_PROGRAMS: readonly RomProgramMeta[] = [
  {
    id: 0,
    key: "1",
    name: "FIBONACCI",
    shortName: "FIBONACCI",
    description: "Computes 1..233 into ZP[0..7] via CLC/LDA/ADC/STA/CMP/BNE",
    listing: [],
  },
  {
    id: 1,
    key: "2",
    name: "PULSE MATRIX",
    shortName: "PULSE MATRIX",
    description: "Animates 8x8 Zero-Page LED matrix via ASL/ORA/EOR/LSR/AND/INC/DEC",
    listing: [],
  },
  {
    id: 2,
    key: "3",
    name: "BITWISE CHECKSUM",
    shortName: "CHECKSUM",
    description: "Running arithmetic/bitwise checksum across all 28 opcodes",
    listing: [],
  },
];

export function getRomMeta(id: ProgramId): RomProgramMeta {
  return ROM_PROGRAMS[id] ?? ROM_PROGRAMS[0]!;
}
