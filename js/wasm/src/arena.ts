// Host-owned output arena backed by Blood's freestanding `blood_alloc`/`blood_free`.
// Views are derived straight over `WebAssembly.Memory.buffer` (zero-copy) and
// refreshed automatically whenever `memory.grow` detaches the underlying ArrayBuffer.

import type { VeinWasmExports } from "./abi.ts";

export interface ArenaSlot {
  readonly ptr: number;
  readonly byteLen: number;
}

export class WasmArena {
  readonly #exports: VeinWasmExports;
  readonly #allocations: Map<number, number> = new Map();

  constructor(exports: VeinWasmExports) {
    this.#exports = exports;
  }

  get memory(): WebAssembly.Memory {
    return this.#exports.memory;
  }

  alloc(byteLen: number, align = 16): ArenaSlot {
    if (!Number.isInteger(byteLen) || byteLen <= 0) {
      throw new Error(`vein: invalid arena allocation byteLen=${byteLen}`);
    }
    const ptr = this.#exports.blood_alloc(byteLen, align) >>> 0;
    if (ptr === 0) {
      throw new Error(`vein: blood_alloc(${byteLen}, ${align}) failed (out of WASM memory)`);
    }
    this.#allocations.set(ptr, byteLen);
    return { ptr, byteLen };
  }

  free(slot: ArenaSlot): void {
    const tracked = this.#allocations.get(slot.ptr);
    if (tracked === undefined) {
      return;
    }
    this.#allocations.delete(slot.ptr);
    this.#exports.blood_free(slot.ptr, tracked);
  }

  u8View(slot: ArenaSlot, byteCount = slot.byteLen): Uint8Array {
    return new Uint8Array(this.#exports.memory.buffer, slot.ptr, byteCount);
  }

  f32View(slot: ArenaSlot, count = slot.byteLen >>> 2): Float32Array {
    return new Float32Array(this.#exports.memory.buffer, slot.ptr, count);
  }

  f64View(slot: ArenaSlot, count = slot.byteLen >>> 3): Float64Array {
    return new Float64Array(this.#exports.memory.buffer, slot.ptr, count);
  }

  u32View(slot: ArenaSlot, count = slot.byteLen >>> 2): Uint32Array {
    return new Uint32Array(this.#exports.memory.buffer, slot.ptr, count);
  }

  dataView(slot: ArenaSlot): DataView {
    return new DataView(this.#exports.memory.buffer, slot.ptr, slot.byteLen);
  }

  freeAll(): void {
    for (const [ptr, byteLen] of this.#allocations) {
      this.#exports.blood_free(ptr, byteLen);
    }
    this.#allocations.clear();
  }
}
