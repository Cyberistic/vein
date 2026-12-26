import {
  type PatchRoutes,
  type PresetId,
  type SynthParams,
  type SynthTelemetry,
} from '../synth/types'

interface VeinDspWasmExports {
  readonly memory: WebAssembly.Memory
  readonly __wasm_call_ctors?: () => void
  readonly blood_alloc: (bytes: number, align: number) => number
  readonly blood_free: (ptr: number, bytes: number) => void
  readonly vein_dsp_abi_version: () => number
  readonly vein_dsp_create: (presetId: number) => bigint
  readonly vein_dsp_create_sr: (presetId: number, sampleRate: number) => bigint
  readonly vein_dsp_destroy: (handle: bigint) => number
  readonly vein_dsp_load_preset: (handle: bigint, presetId: number) => number
  readonly vein_dsp_note_on: (handle: bigint, midi: number, velocity: number) => number
  readonly vein_dsp_note_off: (handle: bigint) => number
  readonly vein_dsp_set_param: (handle: bigint, paramId: number, value: number) => number
  readonly vein_dsp_clear_cables: (handle: bigint) => number
  readonly vein_dsp_add_cable: (handle: bigint, srcMod: number, dstParam: number, amount: number) => number
  readonly vein_dsp_render_block: (
    handle: bigint,
    outLPtr: number,
    outLLen: number,
    outRPtr: number,
    outRLen: number,
  ) => number
  readonly vein_dsp_get_rms: (handle: bigint) => number
  readonly vein_dsp_module_level: (handle: bigint, modId: number) => number
}

export type DspRuntimeStatus =
  | { readonly kind: 'loading' }
  | {
      readonly kind: 'blood-wasm'
      readonly rawBytes: number
      readonly abiVersion: string
      readonly workletWasmActive: boolean
    }
  | { readonly kind: 'fallback'; readonly reason: string }

const WAVE_TO_BLOOD: readonly number[] = [1, 2, 3, 0] // SAW->1, SQR->2, TRI->3, SIN->0
const LFO_TO_BLOOD: readonly number[] = [0, 3, 2, 4]  // SIN->0, TRI->3, SQR->2, S&H->4

export function presetIdToIndex(id: PresetId): number {
  if (id === 'blood-cathedral') return 1
  if (id === 'cyber-pulse') return 2
  return 0
}

function softClip(x: number): number {
  const c = x > 4.0 ? 4.0 : x < -4.0 ? -4.0 : x
  return Math.tanh(c)
}

/** In-place radix-2 Cooley-Tukey 64-point FFT producing 32 live magnitude bins in [0, 1]. */
function computeSpectrum32(samples: Float32Array, outBins: Float32Array): void {
  const N = 64
  const re = new Float32Array(N)
  const im = new Float32Array(N)
  for (let i = 0; i < N; i += 1) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1))
    re[i] = (samples[i * 2] ?? 0) * w
  }
  let j = 0
  for (let i = 1; i < N; i += 1) {
    let bit = N >> 1
    while (j & bit) {
      j ^= bit
      bit >>= 1
    }
    j ^= bit
    if (i < j) {
      const tr = re[i]!
      re[i] = re[j]!
      re[j] = tr
    }
  }
  for (let len = 2; len <= N; len <<= 1) {
    const half = len >> 1
    const ang = (-2 * Math.PI) / len
    const wRe = Math.cos(ang)
    const wIm = Math.sin(ang)
    for (let i = 0; i < N; i += len) {
      let curRe = 1
      let curIm = 0
      for (let k = 0; k < half; k += 1) {
        const uRe = re[i + k]!
        const uIm = im[i + k]!
        const vRe = re[i + k + half]! * curRe - im[i + k + half]! * curIm
        const vIm = re[i + k + half]! * curIm + im[i + k + half]! * curRe
        re[i + k] = uRe + vRe
        im[i + k] = uIm + vIm
        re[i + k + half] = uRe - vRe
        im[i + k + half] = uIm - vIm
        const nextRe = curRe * wRe - curIm * wIm
        curIm = curRe * wIm + curIm * wRe
        curRe = nextRe
      }
    }
  }
  for (let b = 0; b < 32; b += 1) {
    const mag = Math.hypot(re[b + 1] ?? 0, im[b + 1] ?? 0) / 8.0
    const db = Math.min(1, Math.pow(mag, 0.54))
    outBins[b] = outBins[b]! * 0.52 + db * 0.48
  }
}

export class EurorackAudioEngine {
  private ctx: AudioContext | null = null
  private workletNode: AudioWorkletNode | null = null
  private analyser: AnalyserNode | null = null
  private fftRaw = new Uint8Array(128)
  private audioEnabled = false
  private workletReady = false
  private workletWasmActive = false

  // Real freestanding 0-import Blood WASM (`vein-dsp.wasm`) main-thread instance + bytes for AudioWorklet
  private wasmBytes: ArrayBuffer | null = null
  private wasm: VeinDspWasmExports | null = null
  private wasmHandle = 0n
  private outLPtr = 0
  private outRPtr = 0
  private status: DspRuntimeStatus = { kind: 'loading' }
  private statusListener: ((s: DspRuntimeStatus) => void) | null = null

  // Minimal fallback preview phase (used ONLY if WASM fails to load)
  private fbPhase = 0
  private fbEnv = 0
  private lastMidi = 36
  private lastVel = 0.9
  private gateOpen = false
  private presetIndex = 0
  private params: SynthParams
  private routes: PatchRoutes

  public readonly telemetry: SynthTelemetry = {
    scope: new Float32Array(128),
    spectrum: new Float32Array(32),
    rms: {
      vco1: 0,
      vco2: 0,
      lfo: 0,
      adsr: 0,
      vcf: 0,
      drive: 0,
      delay: 0,
      masterL: 0,
      masterR: 0,
      subBass: 0,
    },
  }

  constructor(
    initialParams: SynthParams,
    initialRoutes: PatchRoutes,
    onStatusChange?: (s: DspRuntimeStatus) => void,
  ) {
    this.params = { ...initialParams }
    this.routes = { ...initialRoutes }
    this.statusListener = onStatusChange ?? null
    void this.bootWasm(new URL('./vein-dsp.wasm', window.location.href).href)
  }

  private emitStatus(next: DspRuntimeStatus): void {
    this.status = next
    this.statusListener?.(next)
  }

  public get runtimeStatus(): DspRuntimeStatus {
    return this.status
  }

  public get isAudioPlaying(): boolean {
    return this.audioEnabled && this.ctx?.state === 'running'
  }

  private async bootWasm(url: string): Promise<void> {
    try {
      const resp = await fetch(url)
      if (!resp.ok) {
        this.emitStatus({ kind: 'fallback', reason: `HTTP ${resp.status} fetching ${url}` })
        return
      }
      const bytes = await resp.arrayBuffer()
      this.wasmBytes = bytes
      const inst = await WebAssembly.instantiate(bytes.slice(0), {})
      const ex = inst.instance.exports as unknown as VeinDspWasmExports
      ex.__wasm_call_ctors?.()

      // Main-thread Blood WASM synth renders muted visual preview at 16 kHz (identical 48 kHz binary!)
      const handle = ex.vein_dsp_create_sr(this.presetIndex, 16000)
      if (!handle || handle === 0n) {
        this.emitStatus({ kind: 'fallback', reason: 'vein_dsp_create_sr returned invalid handle' })
        return
      }
      const outLPtr = ex.blood_alloc(128 * 4, 4)
      const outRPtr = ex.blood_alloc(128 * 4, 4)
      if (!outLPtr || !outRPtr) {
        ex.vein_dsp_destroy(handle)
        this.emitStatus({ kind: 'fallback', reason: 'blood_alloc failed for 128-sample block' })
        return
      }

      this.wasm = ex
      this.wasmHandle = handle
      this.outLPtr = outLPtr
      this.outRPtr = outRPtr
      this.syncWasmParams()

      // Trigger active note if sequencer already started
      if (this.gateOpen) {
        const tuned = Math.max(12, Math.min(108, this.lastMidi + Math.round(this.params.vco1Coarse)))
        ex.vein_dsp_note_on(handle, tuned, this.lastVel)
      }

      // If AudioWorklet already mounted, transfer a copy of vein-dsp.wasm straight into it!
      if (this.workletNode) {
        this.workletNode.port.postMessage({ type: 'wasm', wasmBytes: bytes.slice(0) })
      }

      const abi = ex.vein_dsp_abi_version() >>> 0
      const abiVersion = `${(abi >>> 16) & 0xffff}.${abi & 0xffff}`
      this.emitStatus({
        kind: 'blood-wasm',
        rawBytes: bytes.byteLength,
        abiVersion,
        workletWasmActive: this.workletWasmActive,
      })
    } catch (err) {
      this.emitStatus({
        kind: 'fallback',
        reason: err instanceof Error ? err.message : String(err),
      })
    }
  }

  private syncWasmParams(): void {
    const ex = this.wasm
    const h = this.wasmHandle
    if (!ex || h === 0n) return
    const p = this.params
    const r = this.routes
    const set = (id: number, val: number): void => {
      ex.vein_dsp_set_param(h, id, val)
    }

    set(0, WAVE_TO_BLOOD[p.vco1Wave] ?? 1)
    set(1, WAVE_TO_BLOOD[p.vco2Wave] ?? 2)
    set(2, p.vco2Semi + p.vco2Detune / 100.0)
    set(3, r.vco1ToVcf ? 0.92 : 0.0)
    set(4, r.vco2ToVcf ? p.vco2Mix * 1.15 : 0.0)
    set(5, r.subToVcf ? p.vco1Sub * 1.1 : 0.0)
    set(6, LFO_TO_BLOOD[p.lfoShape] ?? 0)
    set(7, p.lfoRate)
    set(8, p.cutoff)
    set(9, p.resonance)
    set(10, r.adsrToVcf ? p.envAmt * 5600.0 : 0.0)
    set(11, p.attack)
    set(12, p.decay)
    set(13, p.sustain)
    set(14, p.release)
    set(15, r.vcfToDrive ? 1.0 + p.drive * 14.0 * p.driveMix : 1.0)
    set(16, p.delayTime)
    set(17, Math.min(0.98, p.delayTime * 1.33))
    set(18, r.driveToDelay ? p.delayFeedback : 0.0)
    set(19, r.driveToDelay && r.delayToMaster ? p.delayWet : 0.0)
    set(20, r.delayToMaster || r.directVcfToMaster ? p.masterVol * 1.45 : 0.0)

    ex.vein_dsp_clear_cables(h)
    if (r.lfoToVcf) ex.vein_dsp_add_cable(h, 3, 2, p.lfoDepth * 2400.0)
    if (r.lfoToFm) ex.vein_dsp_add_cable(h, 3, 1, p.lfoDepth * 3.5)
    if (r.adsrToVcf) ex.vein_dsp_add_cable(h, 5, 2, p.envAmt * 1600.0)
  }

  public async toggleAudio(): Promise<boolean> {
    if (!this.audioEnabled) {
      await this.enableAudio()
      return this.audioEnabled
    }
    this.audioEnabled = false
    if (this.ctx && this.ctx.state === 'running') {
      await this.ctx.suspend()
    }
    return false
  }

  public async enableAudio(): Promise<void> {
    if (typeof window === 'undefined' || typeof AudioContext === 'undefined') return
    if (!this.ctx) {
      const ctx = new AudioContext({ sampleRate: 48000 })
      this.ctx = ctx
      try {
        await ctx.audioWorklet.addModule(new URL('./vein-dsp-worklet.js', window.location.href).href)
        const node = new AudioWorkletNode(ctx, 'vein-eurorack-processor', {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [2],
          processorOptions: {
            wasmBytes: this.wasmBytes ? this.wasmBytes.slice(0) : null,
            presetIndex: this.presetIndex,
            params: this.params,
            routes: this.routes,
          },
        })
        const analyser = ctx.createAnalyser()
        analyser.fftSize = 256
        analyser.smoothingTimeConstant = 0.72
        node.connect(analyser)
        analyser.connect(ctx.destination)

        node.port.onmessage = (ev: MessageEvent) => {
          const data = ev.data as {
            type?: string
            scope?: number[]
            rms?: SynthTelemetry['rms']
          } | null
          if (!data) return
          if (data.type === 'wasmReady') {
            this.workletWasmActive = true
            if (this.status.kind === 'blood-wasm') {
              this.emitStatus({ ...this.status, workletWasmActive: true })
            }
            return
          }
          if (data.type !== 'telemetry') return
          if (data.scope) {
            for (let i = 0; i < 128; i += 1) {
              this.telemetry.scope[i] = data.scope[i] ?? 0
            }
          }
          if (data.rms) {
            Object.assign(this.telemetry.rms, data.rms)
          }
        }

        this.workletNode = node
        this.analyser = analyser
        this.fftRaw = new Uint8Array(analyser.frequencyBinCount)
        this.workletReady = true
      } catch {
        this.workletReady = false
      }
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume()
    }
    this.audioEnabled = true
  }

  public loadPreset(id: PresetId, nextParams: SynthParams, nextRoutes: PatchRoutes): void {
    this.presetIndex = presetIdToIndex(id)
    this.params = { ...nextParams }
    this.routes = { ...nextRoutes }
    if (this.wasm && this.wasmHandle !== 0n) {
      this.wasm.vein_dsp_load_preset(this.wasmHandle, this.presetIndex)
      this.syncWasmParams()
    }
    if (this.workletReady && this.workletNode) {
      this.workletNode.port.postMessage({ type: 'preset', presetIndex: this.presetIndex })
      this.workletNode.port.postMessage({ type: 'params', params: this.params })
      this.workletNode.port.postMessage({ type: 'routes', routes: this.routes })
    }
  }

  public setParams(next: SynthParams): void {
    this.params = { ...next }
    this.syncWasmParams()
    if (this.workletReady && this.workletNode) {
      this.workletNode.port.postMessage({ type: 'params', params: this.params })
    }
  }

  public setRoutes(next: PatchRoutes): void {
    this.routes = { ...next }
    this.syncWasmParams()
    if (this.workletReady && this.workletNode) {
      this.workletNode.port.postMessage({ type: 'routes', routes: this.routes })
    }
  }

  public noteOnMidi(midi: number, accent = false): void {
    this.lastMidi = midi
    this.lastVel = accent ? 1.0 : 0.85
    this.gateOpen = true
    this.fbEnv = this.lastVel
    if (this.wasm && this.wasmHandle !== 0n) {
      const tuned = Math.max(12, Math.min(108, midi + Math.round(this.params.vco1Coarse)))
      this.wasm.vein_dsp_note_on(this.wasmHandle, tuned, this.lastVel)
    }
    if (this.workletReady && this.workletNode) {
      this.workletNode.port.postMessage({ type: 'noteOn', midi, velocity: this.lastVel })
    }
  }

  public noteOff(): void {
    this.gateOpen = false
    if (this.wasm && this.wasmHandle !== 0n) {
      this.wasm.vein_dsp_note_off(this.wasmHandle)
    }
    if (this.workletReady && this.workletNode) {
      this.workletNode.port.postMessage({ type: 'noteOff' })
    }
  }

  /** Step one visual frame: reads live AudioWorklet FFT when live, or renders straight from Blood WASM `vein_dsp_render_block` when muted! */
  public stepVisualFrame(): SynthTelemetry {
    if (this.isAudioPlaying && this.workletReady && this.analyser) {
      this.analyser.getByteFrequencyData(this.fftRaw)
      for (let b = 0; b < 32; b += 1) {
        const srcIdx = Math.min(this.fftRaw.length - 1, Math.floor(Math.pow(b / 31, 1.45) * 72))
        const v = (this.fftRaw[srcIdx] ?? 0) / 255
        this.telemetry.spectrum[b] = this.telemetry.spectrum[b]! * 0.45 + v * 0.55
      }
      return this.telemetry
    }

    // REAL Blood WASM `vein-dsp.wasm` rendering 2x128 samples directly in linear memory!
    const ex = this.wasm
    const h = this.wasmHandle
    if (ex && h !== 0n) {
      let sumL = 0
      let sumR = 0
      let rendered = 0
      // Render 2 blocks (256 samples @ 16 kHz ~= 16 ms = 1 60fps frame) for authentic real-time envelope timing
      for (let blk = 0; blk < 2; blk += 1) {
        rendered = ex.vein_dsp_render_block(h, this.outLPtr, 128, this.outRPtr, 128)
      }
      if (rendered > 0) {
        const buf = ex.memory.buffer
        const viewL = new Float32Array(buf, this.outLPtr, rendered)
        const viewR = new Float32Array(buf, this.outRPtr, rendered)
        for (let i = 0; i < rendered; i += 1) {
          const l = viewL[i]!
          const r = viewR[i]!
          this.telemetry.scope[i] = l
          sumL += l * l
          sumR += r * r
        }
        const invN = 1 / rendered
        const rmsL = Math.sqrt(sumL * invN)
        const rmsR = Math.sqrt(sumR * invN)
        const wasmRms = ex.vein_dsp_get_rms(h)
        Object.assign(this.telemetry.rms, {
          vco1: ex.vein_dsp_module_level(h, 0),
          vco2: ex.vein_dsp_module_level(h, 1),
          subBass: Math.min(1, Math.max(ex.vein_dsp_module_level(h, 2), wasmRms) * 1.45),
          lfo: ex.vein_dsp_module_level(h, 3),
          vcf: ex.vein_dsp_module_level(h, 4),
          adsr: ex.vein_dsp_module_level(h, 5),
          delay: ex.vein_dsp_module_level(h, 6),
          drive: ex.vein_dsp_module_level(h, 7),
          masterL: rmsL,
          masterR: rmsR,
        })
        computeSpectrum32(this.telemetry.scope, this.telemetry.spectrum)
        return this.telemetry
      }
    }

    // Minimal clean fallback ONLY while WASM is fetching or if fetch failed
    const hz = 440 * Math.pow(2, (this.lastMidi - 69) / 12)
    const dt = Math.min(0.45, hz / 16000)
    let sum = 0
    for (let i = 0; i < 128; i += 1) {
      this.fbPhase = (this.fbPhase + dt) % 1.0
      this.fbEnv *= this.gateOpen ? 0.999 : 0.994
      const s = softClip((2.0 * this.fbPhase - 1.0) * this.fbEnv * 0.5)
      this.telemetry.scope[i] = s
      sum += s * s
    }
    const rms = Math.sqrt(sum / 128)
    Object.assign(this.telemetry.rms, {
      vco1: rms,
      vco2: rms * 0.7,
      lfo: 0.3,
      adsr: this.fbEnv,
      vcf: rms,
      drive: rms,
      delay: rms * 0.3,
      masterL: rms,
      masterR: rms,
      subBass: rms,
    })
    computeSpectrum32(this.telemetry.scope, this.telemetry.spectrum)
    return this.telemetry
  }

  public dispose(): void {
    this.workletNode?.disconnect()
    this.analyser?.disconnect()
    if (this.ctx) {
      void this.ctx.close()
    }
    if (this.wasm) {
      if (this.outLPtr) this.wasm.blood_free(this.outLPtr, 128 * 4)
      if (this.outRPtr) this.wasm.blood_free(this.outRPtr, 128 * 4)
      if (this.wasmHandle !== 0n) this.wasm.vein_dsp_destroy(this.wasmHandle)
    }
    this.wasm = null
    this.wasmHandle = 0n
    this.outLPtr = 0
    this.outRPtr = 0
    this.ctx = null
    this.workletNode = null
    this.analyser = null
  }
}
