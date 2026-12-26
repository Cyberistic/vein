export type ModuleId =
  | 'vco1'
  | 'vco2'
  | 'lfo'
  | 'adsr'
  | 'vcf'
  | 'drive'
  | 'delay'
  | 'scope'
  | 'fft'
  | 'master'

export type JackSignalKind = 'audio' | 'cv' | 'tap'

export interface JackDef {
  readonly id: string
  readonly label: string
  readonly dir: 'in' | 'out'
  readonly kind: JackSignalKind
}

export interface ModuleLayout {
  readonly id: ModuleId
  readonly title: string
  readonly subtitle: string
  readonly hp: number
  readonly accent: string
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly jacks: readonly JackDef[]
}

export interface PatchCable {
  readonly id: string
  readonly fromModule: ModuleId
  readonly fromJack: string
  readonly toModule: ModuleId
  readonly toJack: string
  readonly kind: JackSignalKind
  readonly color: string
}

export interface SynthParams {
  vco1Wave: number // 0=SAW, 1=SQR, 2=TRI, 3=SIN
  vco1Coarse: number // -12..+12 semitones
  vco1Sub: number // 0..1
  vco2Wave: number // 0..3
  vco2Semi: number // -12..+12
  vco2Detune: number // -40..+40 cents
  vco2Mix: number // 0..1
  lfoRate: number // 0.1..14 Hz
  lfoDepth: number // 0..1
  lfoShape: number // 0=SIN, 1=TRI, 2=SQR, 3=S&H
  attack: number // 0.004..1.2 s
  decay: number // 0.03..1.4 s
  sustain: number // 0..1
  release: number // 0.04..1.8 s
  cutoff: number // 80..12000 Hz
  resonance: number // 0..0.95
  envAmt: number // 0..1
  drive: number // 0..1
  driveTone: number // 0..1
  driveMix: number // 0..1
  delayTime: number // 0.06..0.72 s
  delayFeedback: number // 0..0.82
  delayWet: number // 0..0.85
  masterVol: number // 0..1
}

export interface PatchRoutes {
  readonly vco1ToVcf: boolean
  readonly subToVcf: boolean
  readonly vco2ToVcf: boolean
  readonly lfoToVcf: boolean
  readonly lfoToFm: boolean
  readonly adsrToVcf: boolean
  readonly vcfToDrive: boolean
  readonly driveToDelay: boolean
  readonly delayToMaster: boolean
  readonly directVcfToMaster: boolean
  readonly scopeConnected: boolean
  readonly fftConnected: boolean
}

export interface SequencerStep {
  readonly active: boolean
  readonly midi: number
  readonly accent: boolean
}

export type PresetId = 'arterial-acid' | 'blood-cathedral' | 'cyber-pulse'

export interface SynthTelemetry {
  readonly scope: Float32Array // 128 samples in [-1, 1]
  readonly spectrum: Float32Array // 32 FFT magnitude bins in [0, 1]
  readonly rms: {
    readonly vco1: number
    readonly vco2: number
    readonly lfo: number
    readonly adsr: number
    readonly vcf: number
    readonly drive: number
    readonly delay: number
    readonly masterL: number
    readonly masterR: number
    readonly subBass: number
  }
}

export const WAVE_LABELS: readonly string[] = ['SAW', 'SQR', 'TRI', 'SIN']
export const LFO_LABELS: readonly string[] = ['SIN', 'TRI', 'SQR', 'S&H']

export const CABLE_COLORS: Readonly<Record<JackSignalKind, string>> = {
  audio: '#dc1f3a',
  cv: '#f0ac5f',
  tap: '#58c4dd',
}

export interface PianoKeyDef {
  readonly key: string
  readonly note: string
  readonly midi: number
  readonly isSharp: boolean
}

export const KEYBOARD_KEYS: readonly PianoKeyDef[] = [
  { key: 'a', note: 'C2', midi: 36, isSharp: false },
  { key: 'w', note: 'C#2', midi: 37, isSharp: true },
  { key: 's', note: 'D2', midi: 38, isSharp: false },
  { key: 'e', note: 'D#2', midi: 39, isSharp: true },
  { key: 'd', note: 'E2', midi: 40, isSharp: false },
  { key: 'f', note: 'F2', midi: 41, isSharp: false },
  { key: 't', note: 'F#2', midi: 42, isSharp: true },
  { key: 'g', note: 'G2', midi: 43, isSharp: false },
  { key: 'y', note: 'G#2', midi: 44, isSharp: true },
  { key: 'h', note: 'A2', midi: 45, isSharp: false },
  { key: 'u', note: 'A#2', midi: 46, isSharp: true },
  { key: 'j', note: 'B2', midi: 47, isSharp: false },
  { key: 'k', note: 'C3', midi: 48, isSharp: false },
]

export function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12)
}

export function midiToName(midi: number): string {
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
  const oct = Math.floor(midi / 12) - 1
  return `${names[((midi % 12) + 12) % 12]!}${oct}`
}

export function deriveRoutes(cables: readonly PatchCable[]): PatchRoutes {
  const has = (fromM: ModuleId, fromJ: string | null, toM: ModuleId, toJ: string | null): boolean =>
    cables.some(
      (c) =>
        c.fromModule === fromM &&
        (fromJ === null || c.fromJack === fromJ) &&
        c.toModule === toM &&
        (toJ === null || c.toJack === toJ),
    )

  return {
    vco1ToVcf: has('vco1', 'out', 'vcf', null),
    subToVcf: has('vco1', 'sub', 'vcf', null),
    vco2ToVcf: has('vco2', 'out', 'vcf', null),
    lfoToVcf: has('lfo', 'cv', 'vcf', null),
    lfoToFm: has('lfo', 'cv', 'vco2', 'fm'),
    adsrToVcf: has('adsr', 'env', 'vcf', null),
    vcfToDrive: has('vcf', 'lp4', 'drive', 'in'),
    driveToDelay: has('drive', 'out', 'delay', 'in'),
    delayToMaster: has('delay', 'out', 'master', 'in'),
    directVcfToMaster: has('vcf', 'lp4', 'master', 'in') || has('drive', 'out', 'master', 'in'),
    scopeConnected: cables.some((c) => c.toModule === 'scope'),
    fftConnected: cables.some((c) => c.toModule === 'fft'),
  }
}

export const INITIAL_MODULES: readonly ModuleLayout[] = [
  // Row 1 (Sources & Modulators & Filter)
  {
    id: 'vco1',
    title: 'VCO-1',
    subtitle: 'POLYBLEP PRIMARY',
    hp: 14,
    accent: '#dc1f3a',
    x: 20,
    y: 16,
    width: 242,
    height: 288,
    jacks: [
      { id: 'out', label: 'OUT', dir: 'out', kind: 'audio' },
      { id: 'sub', label: 'SUB', dir: 'out', kind: 'audio' },
    ],
  },
  {
    id: 'vco2',
    title: 'VCO-2',
    subtitle: 'HARMONIC / FM',
    hp: 14,
    accent: '#dc1f3a',
    x: 278,
    y: 16,
    width: 242,
    height: 288,
    jacks: [
      { id: 'fm', label: 'FM IN', dir: 'in', kind: 'cv' },
      { id: 'out', label: 'OUT', dir: 'out', kind: 'audio' },
    ],
  },
  {
    id: 'lfo',
    title: 'LFO',
    subtitle: 'MODULATOR',
    hp: 10,
    accent: '#f75c40',
    x: 536,
    y: 16,
    width: 196,
    height: 288,
    jacks: [{ id: 'cv', label: 'CV OUT', dir: 'out', kind: 'cv' }],
  },
  {
    id: 'adsr',
    title: 'ADSR',
    subtitle: 'ENVELOPE GEN',
    hp: 14,
    accent: '#f75c40',
    x: 748,
    y: 16,
    width: 256,
    height: 288,
    jacks: [{ id: 'env', label: 'ENV OUT', dir: 'out', kind: 'cv' }],
  },
  {
    id: 'vcf',
    title: 'BLOOD VCF',
    subtitle: '4-POLE LADDER',
    hp: 16,
    accent: '#f7091d',
    x: 1020,
    y: 16,
    width: 284,
    height: 288,
    jacks: [
      { id: 'in1', label: 'IN1', dir: 'in', kind: 'audio' },
      { id: 'in2', label: 'IN2', dir: 'in', kind: 'audio' },
      { id: 'subIn', label: 'SUB', dir: 'in', kind: 'audio' },
      { id: 'cutCv', label: 'CUT', dir: 'in', kind: 'cv' },
      { id: 'envIn', label: 'ENV', dir: 'in', kind: 'cv' },
      { id: 'lp4', label: 'OUT', dir: 'out', kind: 'audio' },
    ],
  },

  // Row 2 (FX, Live Scopes & Master Output)
  {
    id: 'drive',
    title: 'OVERDRIVE',
    subtitle: 'ARTERIAL SHAPER',
    hp: 12,
    accent: '#dc1f3a',
    x: 20,
    y: 326,
    width: 230,
    height: 274,
    jacks: [
      { id: 'in', label: 'IN', dir: 'in', kind: 'audio' },
      { id: 'out', label: 'OUT', dir: 'out', kind: 'audio' },
    ],
  },
  {
    id: 'delay',
    title: 'STEREO DELAY',
    subtitle: 'PING-PONG TAPE',
    hp: 12,
    accent: '#dc1f3a',
    x: 266,
    y: 326,
    width: 236,
    height: 274,
    jacks: [
      { id: 'in', label: 'IN', dir: 'in', kind: 'audio' },
      { id: 'out', label: 'OUT', dir: 'out', kind: 'audio' },
    ],
  },
  {
    id: 'scope',
    title: 'OSCILLOSCOPE',
    subtitle: 'CRT PHOSPHOR TAP',
    hp: 16,
    accent: '#f7f2e8',
    x: 518,
    y: 326,
    width: 278,
    height: 274,
    jacks: [{ id: 'tap', label: 'TAP IN', dir: 'in', kind: 'tap' }],
  },
  {
    id: 'fft',
    title: 'FFT SPECTRUM',
    subtitle: '32-BAND ANALYZER',
    hp: 16,
    accent: '#f7f2e8',
    x: 812,
    y: 326,
    width: 278,
    height: 274,
    jacks: [{ id: 'tap', label: 'TAP IN', dir: 'in', kind: 'tap' }],
  },
  {
    id: 'master',
    title: 'MASTER OUT',
    subtitle: '48 kHz STEREO BUS',
    hp: 10,
    accent: '#f7091d',
    x: 1106,
    y: 326,
    width: 198,
    height: 274,
    jacks: [
      { id: 'in', label: 'MIX IN', dir: 'in', kind: 'audio' },
      { id: 'mon', label: 'MON', dir: 'out', kind: 'tap' },
    ],
  },
]
