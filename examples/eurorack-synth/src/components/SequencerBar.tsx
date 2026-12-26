import {
  KEYBOARD_KEYS,
  midiToName,
  type SequencerStep,
} from '../synth/types'

interface SequencerBarProps {
  readonly steps: readonly SequencerStep[]
  readonly activeStep: number
  readonly seqPlaying: boolean
  readonly bpm: number
  readonly activeMidi: number | null
  readonly onToggleSeq: () => void
  readonly onBpmChange: (bpm: number) => void
  readonly onToggleStep: (index: number) => void
  readonly onStepPitchShift: (index: number, delta: number) => void
  readonly onKeyDownNote: (midi: number) => void
  readonly onKeyUpNote: (midi: number) => void
}

export function SequencerBar({
  steps,
  activeStep,
  seqPlaying,
  bpm,
  activeMidi,
  onToggleSeq,
  onBpmChange,
  onToggleStep,
  onStepPitchShift,
  onKeyDownNote,
  onKeyUpNote,
}: SequencerBarProps) {
  return (
    <footer className="seq-dock" aria-label="16-Step Sequencer and Playable Keyboard">
      <div className="seq-left">
        <div className="seq-transport">
          <button
            type="button"
            className={`rack-btn ${seqPlaying ? 'is-live' : ''}`}
            onClick={onToggleSeq}
            data-testid="seq-play-btn"
          >
            {seqPlaying ? '■ SEQ RUN' : '▶ SEQ STOP'}
          </button>
          <label className="bpm-control">
            <span>BPM</span>
            <input
              type="range"
              min={68}
              max={175}
              step={1}
              value={bpm}
              onChange={(e) => onBpmChange(Number(e.target.value))}
            />
            <strong>{bpm}</strong>
          </label>
        </div>

        <div className="seq-grid" role="group" aria-label="16-Step Pattern">
          {steps.map((step, i) => {
            const isPlayhead = i === activeStep
            return (
              <div
                key={i}
                className={`seq-cell ${step.active ? 'is-on' : ''} ${step.accent ? 'is-accent' : ''} ${
                  isPlayhead ? 'is-playhead' : ''
                }`}
              >
                <button
                  type="button"
                  className="seq-step-btn"
                  onClick={() => onToggleStep(i)}
                  onWheel={(e) => {
                    e.preventDefault()
                    onStepPitchShift(i, e.deltaY < 0 ? 1 : -1)
                  }}
                  title={`Step ${i + 1}: ${midiToName(step.midi)} (click to toggle, scroll to transpose)`}
                  data-testid={`seq-step-${i}`}
                >
                  <span className="seq-led" />
                  <span className="seq-note">{step.active ? midiToName(step.midi) : '---'}</span>
                  <span className="seq-idx">{(i + 1).toString().padStart(2, '0')}</span>
                </button>
              </div>
            )
          })}
        </div>
      </div>

      <div className="kbd-panel" aria-label="Playable Keyboard A-K">
        <div className="kbd-head">
          <span>KEYS</span>
          <span>A W S E D F T G Y H U J K</span>
        </div>
        <div className="kbd-keys">
          {KEYBOARD_KEYS.map((k) => {
            const isPressed = activeMidi === k.midi
            return (
              <button
                key={k.key}
                type="button"
                className={`piano-key ${k.isSharp ? 'is-sharp' : 'is-natural'} ${isPressed ? 'is-active' : ''}`}
                onPointerDown={() => onKeyDownNote(k.midi)}
                onPointerUp={() => onKeyUpNote(k.midi)}
                onPointerLeave={() => {
                  if (isPressed) onKeyUpNote(k.midi)
                }}
                data-testid={`key-${k.key}`}
              >
                <span className="pk-char">{k.key.toUpperCase()}</span>
                <span className="pk-note">{k.note}</span>
              </button>
            )
          })}
        </div>
      </div>
    </footer>
  )
}
