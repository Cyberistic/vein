// Pure zero-dependency WebAudio API procedural cinema foley for VEIN // Vascular Origin:
// - Sub-bass arterial heartbeat (S1 lub + S2 dub) locked to live cardiac BPM
// - Lowpass laminar fluid flow + resonant wet-membrane tension sweep
// - Subtle high-frequency capillary pulse shimmer
// - Smooth crossfade from visceral wet foley -> pure harmonic crystalline chime as crystallize 0 -> 1
// Browser autoplay safe: AudioContext is created strictly on explicit user opt-in and disposed cleanly.

export class VascularFoleyEngine {
  #ctx: AudioContext | null = null
  #master: GainNode | null = null
  #flowFilter: BiquadFilterNode | null = null
  #flowGain: GainNode | null = null
  #wetFilter: BiquadFilterNode | null = null
  #wetGain: GainNode | null = null
  #shimmerFilter: BiquadFilterNode | null = null
  #shimmerGain: GainNode | null = null
  #chimeGain: GainNode | null = null
  #chimeOscs: OscillatorNode[] = []
  #noiseSrc: AudioBufferSourceNode | null = null

  #enabled = false
  #disposed = false
  #lastPhase = 0
  #firedLub = false
  #firedDub = false

  get enabled(): boolean {
    return this.#enabled
  }

  async setEnabled(on: boolean): Promise<boolean> {
    if (this.#disposed) return false
    if (!on) {
      this.#enabled = false
      if (this.#ctx && this.#master) {
        const t = this.#ctx.currentTime
        this.#master.gain.cancelScheduledValues(t)
        this.#master.gain.setTargetAtTime(0.0001, t, 0.06)
      }
      return false
    }

    if (typeof window === 'undefined') return false
    const AudioCtor =
      window.AudioContext ??
      (window as unknown as { readonly webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtor) return false

    if (this.#ctx === null) {
      this.#initGraph(new AudioCtor())
    }
    if (this.#ctx && this.#ctx.state === 'suspended') {
      await this.#ctx.resume()
    }
    if (this.#disposed || this.#ctx === null || this.#master === null) {
      return false
    }
    this.#enabled = true
    const t = this.#ctx.currentTime
    this.#master.gain.cancelScheduledValues(t)
    this.#master.gain.setTargetAtTime(0.58, t, 0.12)
    return true
  }

  #initGraph(ctx: AudioContext): void {
    this.#ctx = ctx

    const master = ctx.createGain()
    master.gain.value = 0.0001
    master.connect(ctx.destination)
    this.#master = master

    // Generate 3-second seamless pink/brown organic noise buffer for fluid & capillary foley
    const len = ctx.sampleRate * 3
    const buf = ctx.createBuffer(1, len, ctx.sampleRate)
    const ch = buf.getChannelData(0)
    let b0 = 0, b1 = 0, b2 = 0
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1
      b0 = 0.996 * b0 + w * 0.055
      b1 = 0.985 * b1 + w * 0.095
      b2 = 0.940 * b2 + w * 0.145
      ch[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2) * 0.85))
    }

    const src = ctx.createBufferSource()
    src.buffer = buf
    src.loop = true

    // 1. Deep laminar arterial blood-flow lowpass bed
    const flowFilter = ctx.createBiquadFilter()
    flowFilter.type = 'lowpass'
    flowFilter.frequency.value = 210
    flowFilter.Q.value = 2.2
    const flowGain = ctx.createGain()
    flowGain.gain.value = 0.24
    src.connect(flowFilter)
    flowFilter.connect(flowGain)
    flowGain.connect(master)

    // 2. Wet viscous membrane surface resonance bandpass
    const wetFilter = ctx.createBiquadFilter()
    wetFilter.type = 'bandpass'
    wetFilter.frequency.value = 860
    wetFilter.Q.value = 6.2
    const wetGain = ctx.createGain()
    wetGain.gain.value = 0.06
    src.connect(wetFilter)
    wetFilter.connect(wetGain)
    wetGain.connect(master)

    // 3. Subtle high-frequency capillary pulse shimmer
    const shimmerFilter = ctx.createBiquadFilter()
    shimmerFilter.type = 'bandpass'
    shimmerFilter.frequency.value = 3100
    shimmerFilter.Q.value = 4.5
    const shimmerGain = ctx.createGain()
    shimmerGain.gain.value = 0.015
    src.connect(shimmerFilter)
    shimmerFilter.connect(shimmerGain)
    shimmerGain.connect(master)

    src.start()
    this.#noiseSrc = src
    this.#flowFilter = flowFilter
    this.#flowGain = flowGain
    this.#wetFilter = wetFilter
    this.#wetGain = wetGain
    this.#shimmerFilter = shimmerFilter
    this.#shimmerGain = shimmerGain

    // 4. Harmonic crystalline chime chord (D4, A4, E5, F#5) fading in as crystallize -> 1.0
    const chimeGain = ctx.createGain()
    chimeGain.gain.value = 0.0001
    chimeGain.connect(master)
    this.#chimeGain = chimeGain

    const freqs = [293.66, 440.0, 659.25, 739.99]
    const weights = [0.24, 0.18, 0.11, 0.08]
    for (let i = 0; i < freqs.length; i++) {
      const osc = ctx.createOscillator()
      osc.type = 'sine'
      osc.frequency.value = freqs[i]!
      const g = ctx.createGain()
      g.gain.value = weights[i]!
      osc.connect(g)
      g.connect(chimeGain)
      osc.start()
      this.#chimeOscs.push(osc)
    }
  }

  #triggerThump(startHz: number, endHz: number, peakGain: number, durSec: number): void {
    if (!this.#ctx || !this.#master) return
    const t = this.#ctx.currentTime
    const osc = this.#ctx.createOscillator()
    const lp = this.#ctx.createBiquadFilter()
    const env = this.#ctx.createGain()

    osc.type = 'sine'
    osc.frequency.setValueAtTime(startHz, t)
    osc.frequency.exponentialRampToValueAtTime(endHz, t + durSec * 0.72)

    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(145, t)

    env.gain.setValueAtTime(0.0001, t)
    env.gain.linearRampToValueAtTime(peakGain, t + 0.014)
    env.gain.exponentialRampToValueAtTime(0.0001, t + durSec)

    osc.connect(lp)
    lp.connect(env)
    env.connect(this.#master)
    osc.start(t)
    osc.stop(t + durSec + 0.02)
  }

  /** Synchronize procedural foley parameters every frame with live sim heartbeat, drag tension & morph. */
  update(
    timeSec: number,
    bpm: number,
    aorticPulse: number,
    dragTension: number,
    crystallize: number,
  ): void {
    if (!this.#enabled || !this.#ctx) return
    const t = this.#ctx.currentTime
    const organic = Math.max(0, 1 - crystallize * 1.15)
    const crystal = Math.max(0, Math.min(1, (crystallize - 0.18) / 0.82))

    // Detect S1 (lub) & S2 (dub) heartbeat transitions locked to sim period
    const period = 60 / Math.max(30, bpm)
    const phase = (timeSec % period) / period
    if (phase < this.#lastPhase) {
      this.#firedLub = false
      this.#firedDub = false
    }
    this.#lastPhase = phase

    if (!this.#firedLub && phase >= 0.10) {
      this.#firedLub = true
      if (organic > 0.04) {
        this.#triggerThump(66, 34, 0.56 * organic, 0.24)
      }
    }
    if (!this.#firedDub && phase >= 0.32) {
      this.#firedDub = true
      if (organic > 0.04) {
        this.#triggerThump(78, 40, 0.34 * organic, 0.18)
      }
    }

    // Modulate viscous flow, wet surface resonance & capillary shimmer
    const tension = Math.min(1, dragTension)
    this.#flowFilter?.frequency.setTargetAtTime(175 + aorticPulse * 290 + tension * 140, t, 0.05)
    this.#flowGain?.gain.setTargetAtTime((0.18 + aorticPulse * 0.16) * organic, t, 0.06)

    this.#wetFilter?.frequency.setTargetAtTime(760 + aorticPulse * 520 + tension * 680, t, 0.04)
    this.#wetGain?.gain.setTargetAtTime((0.035 + aorticPulse * 0.055 + tension * 0.09) * organic, t, 0.05)

    this.#shimmerFilter?.frequency.setTargetAtTime(2600 + aorticPulse * 1400, t, 0.05)
    this.#shimmerGain?.gain.setTargetAtTime((0.008 + aorticPulse * 0.028) * organic, t, 0.05)

    // Smoothly bloom harmonic crystalline chime as veins crystallize into Manim vector graph
    this.#chimeGain?.gain.setTargetAtTime(
      Math.max(0.0001, crystal * crystal * (0.14 + aorticPulse * 0.08)),
      t,
      0.08,
    )
  }

  dispose(): void {
    if (this.#disposed) return
    this.#disposed = true
    this.#enabled = false
    try {
      this.#noiseSrc?.stop()
    } catch {
      // already stopped
    }
    for (const osc of this.#chimeOscs) {
      try {
        osc.stop()
      } catch {
        // already stopped
      }
    }
    this.#chimeOscs = []
    if (this.#ctx !== null) {
      void this.#ctx.close()
      this.#ctx = null
    }
  }
}
