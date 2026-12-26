import {
  CABLE_COLORS,
  type PatchCable,
  type PresetId,
  type SequencerStep,
  type SynthParams,
} from './types'

export interface SynthPreset {
  readonly id: PresetId
  readonly label: string
  readonly tagline: string
  readonly bpm: number
  readonly params: SynthParams
  readonly steps: readonly SequencerStep[]
  readonly cables: readonly PatchCable[]
}

function makeSteps(notes: readonly (number | null)[], accents: readonly number[]): readonly SequencerStep[] {
  const accentSet = new Set(accents)
  return notes.map((midi, i) => ({
    active: midi !== null,
    midi: midi ?? 36,
    accent: accentSet.has(i),
  }))
}

export const SYNTH_PRESETS: readonly SynthPreset[] = [
  {
    id: 'arterial-acid',
    label: 'ARTERIAL ACID BASS',
    tagline: '132 BPM · 303 resonant saw + sub · punchy ladder squelch · crimson overdrive',
    bpm: 132,
    params: {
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
    },
    steps: makeSteps(
      [36, null, 36, 48, 39, null, 36, 43, 36, null, 41, 43, 36, 48, null, 46],
      [0, 3, 7, 13],
    ),
    cables: [
      { id: 'c1', fromModule: 'vco1', fromJack: 'out', toModule: 'vcf', toJack: 'in1', kind: 'audio', color: CABLE_COLORS.audio },
      { id: 'c2', fromModule: 'vco1', fromJack: 'sub', toModule: 'vcf', toJack: 'subIn', kind: 'audio', color: '#b81832' },
      { id: 'c3', fromModule: 'vco2', fromJack: 'out', toModule: 'vcf', toJack: 'in2', kind: 'audio', color: '#e52b47' },
      { id: 'c4', fromModule: 'lfo', fromJack: 'cv', toModule: 'vcf', toJack: 'cutCv', kind: 'cv', color: CABLE_COLORS.cv },
      { id: 'c5', fromModule: 'adsr', fromJack: 'env', toModule: 'vcf', toJack: 'envIn', kind: 'cv', color: '#e09542' },
      { id: 'c6', fromModule: 'vcf', fromJack: 'lp4', toModule: 'drive', toJack: 'in', kind: 'audio', color: '#f02240' },
      { id: 'c7', fromModule: 'drive', fromJack: 'out', toModule: 'delay', toJack: 'in', kind: 'audio', color: CABLE_COLORS.audio },
      { id: 'c8', fromModule: 'delay', fromJack: 'out', toModule: 'master', toJack: 'in', kind: 'audio', color: '#f0ac5f' },
      { id: 'c9', fromModule: 'master', fromJack: 'mon', toModule: 'scope', toJack: 'tap', kind: 'tap', color: CABLE_COLORS.tap },
      { id: 'c10', fromModule: 'master', fromJack: 'mon', toModule: 'fft', toJack: 'tap', kind: 'tap', color: '#39b2ce' },
    ],
  },
  {
    id: 'blood-cathedral',
    label: 'BLOOD CATHEDRAL PAD',
    tagline: '88 BPM · wide detuned fifths · slow breathing VCF sweep · stereo cathedral ping-pong',
    bpm: 88,
    params: {
      vco1Wave: 0,
      vco1Coarse: 0,
      vco1Sub: 0.48,
      vco2Wave: 2,
      vco2Semi: 7,
      vco2Detune: 18,
      vco2Mix: 0.78,
      lfoRate: 0.42,
      lfoDepth: 0.68,
      lfoShape: 0,
      attack: 0.34,
      decay: 0.78,
      sustain: 0.68,
      release: 0.92,
      cutoff: 1240,
      resonance: 0.42,
      envAmt: 0.44,
      drive: 0.24,
      driveTone: 0.56,
      driveMix: 0.35,
      delayTime: 0.44,
      delayFeedback: 0.66,
      delayWet: 0.58,
      masterVol: 0.78,
    },
    steps: makeSteps(
      [36, null, null, null, 43, null, null, null, 39, null, null, null, 41, null, null, null],
      [0, 8],
    ),
    cables: [
      { id: 'p1', fromModule: 'vco1', fromJack: 'out', toModule: 'vcf', toJack: 'in1', kind: 'audio', color: CABLE_COLORS.audio },
      { id: 'p2', fromModule: 'vco1', fromJack: 'sub', toModule: 'vcf', toJack: 'subIn', kind: 'audio', color: '#a81228' },
      { id: 'p3', fromModule: 'vco2', fromJack: 'out', toModule: 'vcf', toJack: 'in2', kind: 'audio', color: CABLE_COLORS.audio },
      { id: 'p4', fromModule: 'lfo', fromJack: 'cv', toModule: 'vcf', toJack: 'cutCv', kind: 'cv', color: CABLE_COLORS.cv },
      { id: 'p5', fromModule: 'adsr', fromJack: 'env', toModule: 'vcf', toJack: 'envIn', kind: 'cv', color: '#f75c40' },
      { id: 'p6', fromModule: 'vcf', fromJack: 'lp4', toModule: 'drive', toJack: 'in', kind: 'audio', color: '#f7091d' },
      { id: 'p7', fromModule: 'drive', fromJack: 'out', toModule: 'delay', toJack: 'in', kind: 'audio', color: CABLE_COLORS.audio },
      { id: 'p8', fromModule: 'delay', fromJack: 'out', toModule: 'master', toJack: 'in', kind: 'audio', color: '#f7091d' },
      { id: 'p9', fromModule: 'master', fromJack: 'mon', toModule: 'scope', toJack: 'tap', kind: 'tap', color: CABLE_COLORS.tap },
      { id: 'p10', fromModule: 'master', fromJack: 'mon', toModule: 'fft', toJack: 'tap', kind: 'tap', color: '#d8cfc2' },
    ],
  },
  {
    id: 'cyber-pulse',
    label: 'CYBER PULSE ARP',
    tagline: '142 BPM · FM-modulated square arp · crisp filter pings · reactive spectrum peaks',
    bpm: 142,
    params: {
      vco1Wave: 1,
      vco1Coarse: 0,
      vco1Sub: 0.36,
      vco2Wave: 0,
      vco2Semi: 12,
      vco2Detune: -8,
      vco2Mix: 0.64,
      lfoRate: 6.4,
      lfoDepth: 0.56,
      lfoShape: 2,
      attack: 0.005,
      decay: 0.14,
      sustain: 0.12,
      release: 0.16,
      cutoff: 1680,
      resonance: 0.72,
      envAmt: 0.92,
      drive: 0.48,
      driveTone: 0.86,
      driveMix: 0.54,
      delayTime: 0.16,
      delayFeedback: 0.52,
      delayWet: 0.36,
      masterVol: 0.8,
    },
    steps: makeSteps(
      [36, 43, 48, 43, 39, 46, 48, 43, 41, 48, 46, 43, 38, 45, 48, 47],
      [0, 2, 6, 8, 12, 14],
    ),
    cables: [
      { id: 'a1', fromModule: 'vco1', fromJack: 'out', toModule: 'vcf', toJack: 'in1', kind: 'audio', color: CABLE_COLORS.audio },
      { id: 'a2', fromModule: 'vco2', fromJack: 'out', toModule: 'vcf', toJack: 'in2', kind: 'audio', color: CABLE_COLORS.audio },
      { id: 'a3', fromModule: 'lfo', fromJack: 'cv', toModule: 'vco2', toJack: 'fm', kind: 'cv', color: '#f75c40' },
      { id: 'a4', fromModule: 'lfo', fromJack: 'cv', toModule: 'vcf', toJack: 'cutCv', kind: 'cv', color: CABLE_COLORS.cv },
      { id: 'a5', fromModule: 'adsr', fromJack: 'env', toModule: 'vcf', toJack: 'envIn', kind: 'cv', color: '#f75c40' },
      { id: 'a6', fromModule: 'vcf', fromJack: 'lp4', toModule: 'drive', toJack: 'in', kind: 'audio', color: '#f7091d' },
      { id: 'a7', fromModule: 'drive', fromJack: 'out', toModule: 'delay', toJack: 'in', kind: 'audio', color: CABLE_COLORS.audio },
      { id: 'a8', fromModule: 'delay', fromJack: 'out', toModule: 'master', toJack: 'in', kind: 'audio', color: '#f7091d' },
      { id: 'a9', fromModule: 'master', fromJack: 'mon', toModule: 'scope', toJack: 'tap', kind: 'tap', color: CABLE_COLORS.tap },
      { id: 'a10', fromModule: 'master', fromJack: 'mon', toModule: 'fft', toJack: 'tap', kind: 'tap', color: '#d8cfc2' },
    ],
  },
]

export function getPreset(id: PresetId): SynthPreset {
  return SYNTH_PRESETS.find((p) => p.id === id) ?? SYNTH_PRESETS[0]!
}
