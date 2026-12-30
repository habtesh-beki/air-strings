import { AnimatePresence, motion } from 'framer-motion'
import { TONES, type Tone } from '../audio/AudioEngine'
import { CONFIG } from '../config'
import type { Instrument, Snapshot } from '../Instrument'
import type { TuningMode } from '../music/tuning'

interface Props { instrument: Instrument; snapshot: Snapshot; open: boolean; onToggle: () => void; onGuide: () => void }

export function InstrumentControls({ instrument, snapshot, open, onToggle, onGuide }: Props) {
  const { settings: { sound, tuning }, selected, cameraOn, connected, count } = snapshot
  const slider = (label: string, key: 'volume' | 'decay' | 'brightness', min: number, max: number) => (
    <label className="slider">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={0.05} value={sound[key]}
        onChange={(e) => instrument.setSound({ [key]: Number(e.target.value) })} />
    </label>
  )
  return (
    <div className="controls">
      <AnimatePresence>
        {selected && (
          <motion.div className="selection" initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 20, opacity: 0 }}>
            <button onClick={() => instrument.stepNote(-1)} aria-label="Lower note">−</button>
            <strong>{selected.note}</strong>
            <button onClick={() => instrument.stepNote(1)} aria-label="Higher note">+</button>
            <button className="danger" onClick={() => instrument.deleteSelected()}>Delete</button>
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {open && (
          <motion.div className="sheet" initial={{ y: '40%', opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: '40%', opacity: 0 }}>
            <div className="row">
              <button onClick={() => (cameraOn ? instrument.stopCamera() : instrument.startCamera())} disabled={!connected}>
                {cameraOn ? 'Stop camera' : 'Start camera'}
              </button>
              <button onClick={() => instrument.startInstrument()} disabled={!connected || snapshot.playing}>Start instrument</button>
            </div>
            <div className="row">
              <button onClick={() => instrument.undo()} disabled={!count}>Undo string</button>
              <button onClick={() => instrument.clearAll()} disabled={!count}>Clear all</button>
            </div>
            <div className="row">
              <button onClick={() => instrument.setSound({ enabled: !sound.enabled })}>Audio {sound.enabled ? 'on' : 'off'}</button>
              <button onClick={() => { instrument.startCalibration(); onToggle() }} disabled={!cameraOn}>Calibrate</button>
              <button onClick={onGuide}>Guide</button>
            </div>
            <div className="row">
              <select value={tuning.mode} onChange={(e) => instrument.setTuning({ mode: e.target.value as TuningMode })} aria-label="Tuning">
                <option value="major">C major</option>
                <option value="pentatonic">Pentatonic</option>
                <option value="chromatic">Chromatic</option>
                <option value="custom">Custom</option>
              </select>
              <select value={sound.tone} onChange={(e) => instrument.setSound({ tone: e.target.value as Tone })} aria-label="Instrument tone">
                {Object.entries(TONES).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}
              </select>
            </div>
            {tuning.mode === 'custom' && (
              <input className="custom" value={tuning.custom} placeholder="C4 E4 G4 A#4"
                onChange={(e) => instrument.setTuning({ custom: e.target.value })} />
            )}
            {slider('Volume', 'volume', 0, 1)}
            {slider('Decay', 'decay', 0.5, 4)}
            {slider('Brightness', 'brightness', 0, 1)}
            <div className="stats">
              {snapshot.stats.fps} fps · hand tracking {snapshot.stats.inferenceMs} ms · press H to hide all buttons
              <button className="link" onClick={() => instrument.resetCalibration()}>reset calibration</button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <div className="bar">
        <button onClick={() => instrument.undo()} disabled={!count} aria-label="Undo">↶</button>
        <span>{count}/{CONFIG.maxStrings} strings</span>
        <button onClick={onToggle} aria-label="Settings">{open ? '✕' : '⚙'}</button>
      </div>
    </div>
  )
}
