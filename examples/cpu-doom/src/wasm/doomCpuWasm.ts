// Zero-import freestanding Pure-Blood `vein-cpu6502.wasm` DOOM 320x200 + Bad Apple 160x120 bridge.

export const DOOM_W = 320
export const DOOM_H = 200
export const DOOM_VRAM_BYTES = DOOM_W * DOOM_H * 4

export const BADAPPLE_W = 160
export const BADAPPLE_H = 120
export const BADAPPLE_VRAM_BYTES = BADAPPLE_W * BADAPPLE_H * 4

export const DOOM_TELEM_BYTES = 64

export type FaultMode = 0 | 1 | 2 | 3

export interface DoomTelemetry {
  readonly cycles: bigint
  readonly pc: number
  readonly aluGates: number
  readonly regs: readonly number[]
  readonly health: number
  readonly ammo: number
  readonly fireCd: number
  readonly enemyHp: number
  readonly faultMode: FaultMode
  readonly cmosA: number
  readonly cmosB: number
  readonly cmosMid: number
  readonly cmosY: number // 0=Zero, 1=One, 2=Z (Hi-Z), 3=X
  readonly sawHiZ: boolean
}

interface DoomWasmExports {
  readonly memory: WebAssembly.Memory
  readonly blood_alloc: (len: number, align: number) => number
  readonly blood_free: (ptr: number, len: number) => void
  readonly vein_cpu6502_doom_create: () => bigint
  readonly vein_cpu6502_doom_destroy: (handle: bigint) => number
  readonly vein_cpu6502_doom_step: (handle: bigint, inputMask: number, faultMode: number) => number
  readonly vein_cpu6502_doom_read_vram: (handle: bigint, outPtr: number, outLen: number) => number
  readonly vein_cpu6502_doom_read_badapple: (handle: bigint, outPtr: number, outLen: number) => number
  readonly vein_cpu6502_doom_read_telemetry: (handle: bigint, outPtr: number, outLen: number) => number
}

export class DoomCpuWasm {
  readonly #ex: DoomWasmExports
  readonly #handle: bigint
  readonly #vramPtr: number
  readonly #baPtr: number
  readonly #telemPtr: number
  #disposed = false

  private constructor(
    ex: DoomWasmExports,
    handle: bigint,
    vramPtr: number,
    baPtr: number,
    telemPtr: number,
  ) {
    this.#ex = ex
    this.#handle = handle
    this.#vramPtr = vramPtr
    this.#baPtr = baPtr
    this.#telemPtr = telemPtr
  }

  static async load(url = './vein-cpu6502.wasm'): Promise<DoomCpuWasm> {
    const resp = await fetch(url)
    if (!resp.ok) throw new Error(`vein: HTTP ${resp.status} loading ${url}`)
    const bytes = await resp.arrayBuffer()
    const { instance } = await WebAssembly.instantiate(bytes, {})
    const ex = instance.exports as unknown as DoomWasmExports
    const handle = ex.vein_cpu6502_doom_create()
    if (handle === 0n) throw new Error('vein: vein_cpu6502_doom_create returned 0')
    const vramPtr = ex.blood_alloc(DOOM_VRAM_BYTES, 8) >>> 0
    const baPtr = ex.blood_alloc(BADAPPLE_VRAM_BYTES, 8) >>> 0
    const telemPtr = ex.blood_alloc(DOOM_TELEM_BYTES, 8) >>> 0
    return new DoomCpuWasm(ex, handle, vramPtr, baPtr, telemPtr)
  }

  step(inputMask: number, faultMode: FaultMode): void {
    if (this.#disposed) return
    const rc = this.#ex.vein_cpu6502_doom_step(this.#handle, inputMask, faultMode)
    if (rc !== 0) throw new Error(`vein: doom_step failed (${rc})`)
  }

  readVramInto(dst: Uint8ClampedArray): void {
    if (this.#disposed) return
    this.#ex.vein_cpu6502_doom_read_vram(this.#handle, this.#vramPtr, DOOM_VRAM_BYTES)
    dst.set(new Uint8Array(this.#ex.memory.buffer, this.#vramPtr, DOOM_VRAM_BYTES))
  }

  readBadAppleInto(dst: Uint8ClampedArray): void {
    if (this.#disposed) return
    this.#ex.vein_cpu6502_doom_read_badapple(this.#handle, this.#baPtr, BADAPPLE_VRAM_BYTES)
    dst.set(new Uint8Array(this.#ex.memory.buffer, this.#baPtr, BADAPPLE_VRAM_BYTES))
  }

  readTelemetry(): DoomTelemetry {
    this.#ex.vein_cpu6502_doom_read_telemetry(this.#handle, this.#telemPtr, DOOM_TELEM_BYTES)
    const dv = new DataView(this.#ex.memory.buffer, this.#telemPtr, DOOM_TELEM_BYTES)
    const cycles = dv.getBigUint64(0, true)
    const pc = dv.getUint32(8, true)
    const aluGates = dv.getUint32(12, true)
    const regs: number[] = []
    for (let i = 0; i < 8; i++) regs.push(dv.getInt32(16 + i * 4, true))
    return {
      cycles,
      pc,
      aluGates,
      regs,
      health: dv.getUint8(48),
      ammo: dv.getUint8(49),
      fireCd: dv.getUint8(50),
      enemyHp: dv.getUint8(51),
      faultMode: dv.getUint8(52) as FaultMode,
      cmosA: dv.getUint8(53),
      cmosB: dv.getUint8(54),
      cmosMid: dv.getUint8(55),
      cmosY: dv.getUint8(56),
      sawHiZ: dv.getUint8(57) === 1,
    }
  }

  dispose(): void {
    if (this.#disposed) return
    this.#disposed = true
    this.#ex.blood_free(this.#vramPtr, DOOM_VRAM_BYTES)
    this.#ex.blood_free(this.#baPtr, BADAPPLE_VRAM_BYTES)
    this.#ex.blood_free(this.#telemPtr, DOOM_TELEM_BYTES)
    this.#ex.vein_cpu6502_doom_destroy(this.#handle)
  }
}
