# `vein_cpu6502` — Gate-Level 8-Bit 6502 CPU & 64-Lane Parallel Fault Engine

Pure Blood (`caps: []`, zero `unsafe`) gate-level MOS 6502 CPU synthesized strictly out of `vein_exec.CircuitSim` logic gates (`Not`, `And`, `Or`, `Xor`, `Nor`, `Mux2`, `Dff`) with **zero behavioral shortcuts** inside the datapath.

Every `step_cycle()` ticks **64 simultaneous 4-state (`0 / 1 / Z / X`) universes** inside a single `@budget(max_heap_allocs: 0)` `CircuitSim.tick_clock()` call:
- **Lane 0**: Golden reference hardware (never faulted; verified bit-for-bit against `Oracle6502`).
- **Lanes 1–63**: Independent hardware fault universes injecting Stuck-At-0 (`SA0`), Stuck-At-1 (`SA1`), or Unknown (`X`) faults at any of 64 live datapath probe sites across all 5 architectural blocks (`PC`, `DECODER`, `ALU`, `REGFILE`, `ZP_RAM`).

## Supported MOS 6502 ISA (28 Real Opcodes)
`LDA #imm (0xA9)`, `LDX #imm (0xA2)`, `LDY #imm (0xA0)`, `LDA zp (0xA5)`, `STA zp (0x85)`, `ADC #imm (0x69)`, `ADC zp (0x65)`, `SBC #imm (0xE9)`, `AND #imm (0x29)`, `ORA #imm (0x09)`, `EOR #imm (0x49)`, `ASL A (0x0A)`, `LSR A (0x4A)`, `INC zp (0xE6)`, `DEC zp (0xC6)`, `INX (0xE8)`, `INY (0xC8)`, `TAX (0xAA)`, `TXA (0x8A)`, `TAY (0xA8)`, `TYA (0x98)`, `CMP #imm (0xC9)`, `BNE rel (0xD0)`, `BEQ rel (0xF0)`, `JMP abs (0x4C)`, `CLC (0x18)`, `SEC (0x38)`, `NOP (0xEA)`.

### Built-In 64-Byte Demo ROMs (`program_id`)
- `0` (`PROG_FIBONACCI`): Computes `1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233`, streaming live history into `ZP[0..7]` and looping cleanly.
- `1` (`PROG_PULSE_MATRIX`): Animates live bitwise/shift pulse patterns across the 8×8 Zero-Page LED matrix (`ZP[0..7]`).
- `2` (`PROG_CHECKSUM`): Running arithmetic/bitwise checksum exercising `ADC`, `SBC`, `AND`, `ORA`, `EOR`, `ASL`, `LSR`, `INC`, `DEC`, `CMP`, `BEQ`, `NOP`, and `JMP`.

## Architectural Blocks & 64 Probe Sites (`site_idx: 0..63`)
| Block ID | Block | Sites | Signal Wires |
|---|---|---|---|
| `0` | `PC` | `0..5` (6), `32..37` (6) | `pc_q[0..5]`, `pc_next[0..5]` |
| `1` | `DECODER` | `6..13` (8), `27..31` (5) | `op_bus[0..7]`, `we_a`, `we_x`, `we_zp`, `branch_taken`, `is_len2` |
| `2` | `ALU` | `48..55` (8), `56..63` (8) | `adder_carry[0..7]`, `alu_res[0..7]` |
| `3` | `REGFILE` | `14..21` (8), `22..26` (5) | `reg_a[0..7]`, `reg_x[0..1]`, `flag_z`, `flag_c`, `flag_n` |
| `4` | `ZP_RAM` | `38..39` (2), `40..47` (8) | `zp_addr[0..1]`, `zp_read[0..7]` |

> Note: exact `(block_id, bit_index)` for every site `0..63` is streamed live by `vein_cpu6502_read_sites()`.

## Freestanding WASM ABI (`dist/vein-cpu6502.wasm`, 0 Host Imports)

Build & verify:
```sh
sh packages/cpu6502/build-wasm.sh
```

### Runtime Memory Exports (provided automatically by Blood freestanding runtime)
- `memory`: `WebAssembly.Memory`
- `blood_alloc(byteLen: i32, align: i32) -> i32`
- `blood_free(ptr: i32, byteLen: i32)`

### Exported Functions (handles are `u64` / JS `BigInt`, slices pass `(ptr: i32, len: i32)`)
| Export | WASM Signature | Return |
|---|---|---|
| `vein_cpu6502_create` | `(program_id: i32) -> i64` | `handle` (`!= 0n`) or `0n` on invalid `program_id` |
| `vein_cpu6502_destroy` | `(handle: i64) -> i32` | `0` (`OK`) or `-1` (`E_HANDLE`) |
| `vein_cpu6502_reset` | `(handle: i64, program_id: i32) -> i32` | `0`, `-1`, or `-2` (`E_ARG`) |
| `vein_cpu6502_inject_fault` | `(handle: i64, lane: i32, site_idx: i32, kind: i32) -> i32` | `lane: 1..63`, `site_idx: 0..63`, `kind: 0=None, 1=SA0, 2=SA1, 3=X` |
| `vein_cpu6502_inject_63_preset` | `(handle: i64) -> i32` | Injects 63 mixed `SA0/SA1/X` faults across Lanes `1..63` |
| `vein_cpu6502_clear_faults` | `(handle: i64) -> i32` | Clears all faults |
| `vein_cpu6502_step` | `(handle: i64, cycles: i32) -> i32` | Steps all 64 universes (`0..=10000` cycles, 0 allocs/cycle) |
| `vein_cpu6502_gate_count` | `(handle: i64) -> i32` (`u32`) | Total `CircuitSim` gates + flip-flops |
| `vein_cpu6502_site_count` | `(handle: i64) -> i32` (`u32`) | `64` |
| `vein_cpu6502_opcode_len` | `(op: i32) -> i32` | Instruction length (`1`, `2`, or `3`) |
| `vein_cpu6502_verify_oracle` | `(program_id: i32, cycles: i32) -> i32` | `0` if Lane 0 matches `Oracle6502` bit-for-bit on all cycles |
| `vein_cpu6502_read_summary` | `(handle: i64, out_ptr: i32, out_len: i32) -> i32` | Writes `64` bytes (or `-3` if `out_len < 64`) |
| `vein_cpu6502_read_lanes` | `(handle: i64, out_ptr: i32, out_len: i32) -> i32` | Writes `1024` bytes (or `-3` if `out_len < 1024`) |
| `vein_cpu6502_read_sites` | `(handle: i64, out_ptr: i32, out_len: i32) -> i32` | Writes `1280` bytes (or `-3` if `out_len < 1280`) |
| `vein_cpu6502_read_rom` | `(handle: i64, out_ptr: i32, out_len: i32) -> i32` | Writes `64` active ROM bytes |

### Exact Binary Buffer Layouts (Little-Endian)

#### 1. `vein_cpu6502_read_summary` — `64` bytes
| Offset | Type | Field |
|---|---|---|
| `0..8` | `u64` | `cycle` |
| `8..16` | `u64` | `detected_mask` (bit `k`=1 if Lane `k` diverged from Lane 0) |
| `16..24` | `u64` | `silent_mask` (bit `k`=1 if Lane `k` has active fault & matches Lane 0) |
| `24..32` | `u64` | `x_corrupted_mask` (bit `k`=1 if Lane `k` contains any `X`/`Z` bit) |
| `32..36` | `u32` | `gate_count` |
| `36..40` | `u32` | `site_count` (`64`) |
| `40..44` | `u32` | `max_level` (combinational gate depth) |
| `44` | `u8` | `program_id` (`0..=2`) |
| `45` | `u8` | `golden_a` |
| `46` | `u8` | `golden_x` |
| `47` | `u8` | `golden_y` |
| `48` | `u8` | `golden_pc` |
| `49` | `u8` | `golden_flags` (`bit0=Z`, `bit1=C`, `bit2=N`) |
| `50` | `u8` | `golden_opcode` (`ROM[golden_pc & 63]`) |
| `51` | `u8` | `golden_operand` (`ROM[(golden_pc + 1) & 63]`) |
| `52..60` | `[u8; 8]` | `golden_zp[0..8]` (8×8 Zero-Page LED matrix rows) |
| `60` | `u8` | `active_fault_count` (`0..63`) |
| `61` | `u8` | `detected_count` |
| `62` | `u8` | `x_corrupted_count` |
| `63` | `u8` | `reserved` (`0`) |

#### 2. `vein_cpu6502_read_lanes` — `1,024` bytes (`64` lanes × `16` bytes)
For lane `k` (`0..63`) at `base = k * 16`:
| Offset | Type | Field |
|---|---|---|
| `+0` | `u8` | `a` |
| `+1` | `u8` | `x` |
| `+2` | `u8` | `y` |
| `+3` | `u8` | `pc` |
| `+4` | `u8` | `flags` (`bit0=Z`, `bit1=C`, `bit2=N`) |
| `+5` | `u8` | `status` (`0=Golden/Clean`, `1=Masked`, `2=Detected`, `3=XCorrupted`) |
| `+6` | `u8` | `fault_site` (`0..63`, or `255` if none) |
| `+7` | `u8` | `fault_kind` (`0=None`, `1=SA0`, `2=SA1`, `3=XUnknown`) |
| `+8..+16` | `[u8; 8]` | `zp[0..8]` (lane's live 8×8 LED matrix) |

#### 3. `vein_cpu6502_read_sites` — `1,280` bytes (`64` sites × `20` bytes)
For probe site `s` (`0..63`) at `base = s * 20`:
| Offset | Type | Field |
|---|---|---|
| `+0` | `u8` | `block_id` (`0=PC`, `1=DECODER`, `2=ALU`, `3=REGFILE`, `4=ZP_RAM`) |
| `+1` | `u8` | `bit_index` (`0..11`) |
| `+2` | `u8` | `golden_bit` (`0=Zero`, `1=One`, `2=Z`, `3=X`) |
| `+3` | `u8` | `faulted_lanes_count` |
| `+4..+12` | `u64` | `val_mask` (live 64-lane `Val64.val` on this wire) |
| `+12..+20` | `u64` | `unk_mask` (live 64-lane `Val64.unk` on this wire) |
