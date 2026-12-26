// Vein 48 kHz Modular Eurorack AudioWorkletProcessor
// Instantiates the REAL freestanding 0-import Blood WebAssembly synth (`vein-dsp.wasm`, 31 KB)
// directly inside AudioWorkletGlobalScope via `WebAssembly.instantiate(wasmBytes, {})`!
// Renders 128-sample blocks directly in Blood WASM linear memory (`vein_dsp_render_block`)
// with clean JS fallback ONLY if WASM bytes are unavailable or instantiation fails.

const WAVE_TO_BLOOD = [1, 2, 3, 0] // SAW->1, SQR->2, TRI->3, SIN->0
const LFO_TO_BLOOD = [0, 3, 2, 4]  // SIN->0, TRI->3, SQR->2, S&H->4

function polyBlep(t, dt) {
  if (t < dt) {
    const x = t / dt
    return x + x - x * x - 1.0
  }
  if (t > 1.0 - dt) {
    const x = (t - 1.0) / dt
    return x * x + x + x + 1.0
  }
  return 0.0
}

function softClip(x) {
  const clamped = x > 4.0 ? 4.0 : x < -4.0 ? -4.0 : x
  return Math.tanh(clamped)
}

function midiToHz(midi) {
  return 440.0 * Math.pow(2.0, (midi - 69.0) / 12.0)
}

class VeinEurorackProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super()

    // Real Blood WASM runtime handles
    this.wasm = null
    this.wasmHandle = 0n
    this.outLPtr = 0
    this.outRPtr = 0
    this.wasmReady = false

    // Active state
    this.presetIndex = 0
    this.lastMidi = 36
    this.lastVel = 0.9
    this.gateOpen = false
    this.params = {
      vco1Wave: 0,
      vco1Coarse: 0,
      vco1Sub: 0.72,
      vco2Wave: 1,
      vco2Semi: 0,
      vco2Detune: 9,
      vco2Mix: 0.42,
      lfoRate: 1.65,
      lfoDepth: 0.34,
      lfoShape: 0,
      attack: 0.006,
      decay: 0.21,
      sustain: 0.16,
      release: 0.15,
      cutoff: 540,
      resonance: 0.78,
      envAmt: 0.84,
      drive: 0.62,
      driveTone: 0.74,
      driveMix: 0.72,
      delayTime: 0.22,
      delayFeedback: 0.38,
      delayWet: 0.24,
      masterVol: 0.82,
    }
    this.routes = {
      vco1ToVcf: true,
      subToVcf: true,
      vco2ToVcf: true,
      lfoToVcf: true,
      lfoToFm: false,
      adsrToVcf: true,
      vcfToDrive: true,
      driveToDelay: true,
      delayToMaster: true,
      directVcfToMaster: false,
    }

    // Minimal fallback oscillator state (used ONLY while WASM is compiling or if load failed)
    this.fbPhase = 0.0
    this.fbEnv = 0.0

    this.frameCounter = 0
    this.scopeBuf = new Float32Array(128)

    const procOpts = options && options.processorOptions ? options.processorOptions : null
    if (procOpts) {
      if (typeof procOpts.presetIndex === 'number') this.presetIndex = procOpts.presetIndex
      if (procOpts.params) Object.assign(this.params, procOpts.params)
      if (procOpts.routes) Object.assign(this.routes, procOpts.routes)
      if (procOpts.wasmBytes instanceof ArrayBuffer) {
        this.initWasm(procOpts.wasmBytes)
      }
    }

    this.port.onmessage = (ev) => {
      const msg = ev.data
      if (!msg || typeof msg !== 'object') return
      if (msg.type === 'wasm' && msg.wasmBytes instanceof ArrayBuffer) {
        this.initWasm(msg.wasmBytes)
      } else if (msg.type === 'preset' && typeof msg.presetIndex === 'number') {
        this.presetIndex = msg.presetIndex
        if (this.wasmReady && this.wasm && this.wasmHandle !== 0n) {
          this.wasm.vein_dsp_load_preset(this.wasmHandle, this.presetIndex)
          this.syncAllWasmParams()
        }
      } else if (msg.type === 'params' && msg.params) {
        Object.assign(this.params, msg.params)
        this.syncAllWasmParams()
      } else if (msg.type === 'routes' && msg.routes) {
        Object.assign(this.routes, msg.routes)
        this.syncAllWasmParams()
      } else if (msg.type === 'noteOn') {
        const midi = typeof msg.midi === 'number' ? Math.round(msg.midi) : 36
        const vel = typeof msg.velocity === 'number' ? msg.velocity : 0.9
        this.lastMidi = midi
        this.lastVel = vel
        this.gateOpen = true
        this.fbEnv = vel
        if (this.wasmReady && this.wasm && this.wasmHandle !== 0n) {
          const tuned = Math.max(12, Math.min(108, midi + Math.round(this.params.vco1Coarse)))
          this.wasm.vein_dsp_note_on(this.wasmHandle, tuned, vel)
        }
      } else if (msg.type === 'noteOff') {
        this.gateOpen = false
        if (this.wasmReady && this.wasm && this.wasmHandle !== 0n) {
          this.wasm.vein_dsp_note_off(this.wasmHandle)
        }
      }
    }
  }

  initWasm(wasmBytes) {
    if (this.wasmReady) return
    WebAssembly.instantiate(wasmBytes, {})
      .then((res) => {
        const ex = res.instance.exports
        if (typeof ex.__wasm_call_ctors === 'function') ex.__wasm_call_ctors()
        const handle = ex.vein_dsp_create_sr(this.presetIndex, sampleRate)
        if (!handle || handle === 0n) return
        const outLPtr = ex.blood_alloc(128 * 4, 4)
        const outRPtr = ex.blood_alloc(128 * 4, 4)
        if (!outLPtr || !outRPtr) return
        this.wasm = ex
        this.wasmHandle = handle
        this.outLPtr = outLPtr
        this.outRPtr = outRPtr
        this.wasmReady = true
        this.syncAllWasmParams()
        if (this.gateOpen) {
          const tuned = Math.max(12, Math.min(108, this.lastMidi + Math.round(this.params.vco1Coarse)))
          ex.vein_dsp_note_on(handle, tuned, this.lastVel)
        }
        this.port.postMessage({
          type: 'wasmReady',
          abiVersion: Number(ex.vein_dsp_abi_version()),
          sampleRate,
        })
      })
      .catch((err) => {
        this.port.postMessage({
          type: 'wasmError',
          message: err instanceof Error ? err.message : String(err),
        })
      })
  }

  syncAllWasmParams() {
    if (!this.wasmReady || !this.wasm || this.wasmHandle === 0n) return
    const ex = this.wasm
    const h = this.wasmHandle
    const p = this.params
    const r = this.routes
    const set = (id, val) => ex.vein_dsp_set_param(h, id, val)

    set(0, WAVE_TO_BLOOD[p.vco1Wave] ?? 1)
    set(1, WAVE_TO_BLOOD[p.vco2Wave] ?? 2)
    set(2, p.vco2Semi + p.vco2Detune / 100.0)
    set(3, r.vco1ToVcf ? 0.9 : 0.0)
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
    set(20, r.delayToMaster || r.directVcfToMaster ? p.masterVol * 1.25 : 0.0)

    ex.vein_dsp_clear_cables(h)
    if (r.lfoToVcf) ex.vein_dsp_add_cable(h, 3, 2, p.lfoDepth * 2400.0)
    if (r.lfoToFm) ex.vein_dsp_add_cable(h, 3, 1, p.lfoDepth * 3.5)
    if (r.adsrToVcf) ex.vein_dsp_add_cable(h, 5, 2, p.envAmt * 1600.0)
  }

  process(_inputs, outputs) {
    const out = outputs[0]
    if (!out || out.length === 0) return true
    const outL = out[0]
    const outR = out[1] || outL
    const n = outL.length

    if (this.wasmReady && this.wasm && this.wasmHandle !== 0n) {
      const ex = this.wasm
      const frames = Math.min(128, n)
      const rendered = ex.vein_dsp_render_block(this.wasmHandle, this.outLPtr, frames, this.outRPtr, frames)
      if (rendered > 0) {
        const buf = ex.memory.buffer
        const viewL = new Float32Array(buf, this.outLPtr, rendered)
        const viewR = new Float32Array(buf, this.outRPtr, rendered)
        let sumL = 0.0
        let sumR = 0.0
        for (let i = 0; i < rendered; i += 1) {
          const l = viewL[i]
          const r = viewR[i]
          outL[i] = l
          outR[i] = r
          this.scopeBuf[i] = l
          sumL += l * l
          sumR += r * r
        }
        for (let i = rendered; i < n; i += 1) {
          outL[i] = 0.0
          outR[i] = 0.0
        }

        this.frameCounter += 1
        if ((this.frameCounter & 3) === 0) {
          const h = this.wasmHandle
          const invN = 1.0 / rendered
          this.port.postMessage({
            type: 'telemetry',
            engine: 'blood-wasm',
            scope: Array.from(this.scopeBuf),
            rms: {
              vco1: ex.vein_dsp_module_level(h, 0),
              vco2: ex.vein_dsp_module_level(h, 1),
              subBass: Math.min(1.0, ex.vein_dsp_module_level(h, 2) * 1.4),
              lfo: ex.vein_dsp_module_level(h, 3),
              vcf: ex.vein_dsp_module_level(h, 4),
              adsr: ex.vein_dsp_module_level(h, 5),
              delay: ex.vein_dsp_module_level(h, 6),
              drive: ex.vein_dsp_module_level(h, 7),
              masterL: Math.sqrt(sumL * invN),
              masterR: Math.sqrt(sumR * invN),
            },
          })
        }
        return true
      }
    }

    // Minimal clean fallback while WASM finishes instantiating (or if unavailable)
    const dt = Math.min(0.45, midiToHz(this.lastMidi) / sampleRate)
    let sum = 0.0
    for (let i = 0; i < n; i += 1) {
      this.fbPhase = (this.fbPhase + dt) % 1.0
      this.fbEnv *= this.gateOpen ? 0.9994 : 0.997
      const s = softClip((2.0 * this.fbPhase - 1.0 - polyBlep(this.fbPhase, dt)) * this.fbEnv * this.params.masterVol * 0.45)
      outL[i] = s
      outR[i] = s
      if (i < 128) this.scopeBuf[i] = s
      sum += s * s
    }
    this.frameCounter += 1
    if ((this.frameCounter & 3) === 0) {
      const rms = Math.sqrt(sum / Math.max(1, n))
      this.port.postMessage({
        type: 'telemetry',
        engine: 'fallback',
        scope: Array.from(this.scopeBuf),
        rms: {
          vco1: rms, vco2: rms * 0.7, lfo: 0.3, adsr: this.fbEnv,
          vcf: rms, drive: rms, delay: rms * 0.4, masterL: rms, masterR: rms, subBass: rms,
        },
      })
    }
    return true
  }
}

registerProcessor('vein-eurorack-processor', VeinEurorackProcessor)
