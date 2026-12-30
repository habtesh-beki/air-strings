import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useState } from 'react'
import { CameraView } from './components/CameraView'
import { GestureGuide } from './components/GestureGuide'
import { InstrumentControls } from './components/InstrumentControls'
import { useInstrument } from './hooks/useInstrument'

const HINTS: Record<string, string> = {
  IDLE: 'Pinch both hands, then pull apart',
  LEFT_HAND_PINCHING: 'Now pinch your right hand',
  RIGHT_HAND_PINCHING: 'Now pinch your left hand',
  BOTH_HANDS_PINCHING: 'Pull your hands apart',
  CREATING_STRING: 'Let go to create it',
  STRING_CREATED: 'String created ✦',
  MOVING_STRING: 'Moving string',
  STRETCHING_STRING: 'Re-tuning by stretching',
}

export default function App() {
  const { instrument, snapshot } = useInstrument()
  const [open, setOpen] = useState(false)
  const [guide, setGuide] = useState(false)
  const [clean, setClean] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return
      if (e.key === 'h') setClean((c) => !c)
      if (e.key === 'z') instrument.undo()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [instrument])

  const { connected, playing, cameraOn, state, count, message, calibration } = snapshot
  const playingHint = state === 'PLUCKING' || (state === 'IDLE' && count >= 3) ? null : HINTS[state]
  const banner = calibration === 'open' ? 'Hold both hands OPEN'
    : calibration === 'pinch' ? 'Now PINCH both hands'
    : message ?? (playing && cameraOn ? playingHint : null)

  return (
    <main className="stage">
      <CameraView instrument={instrument} />

      <AnimatePresence mode="wait">
        {banner && (
          <motion.div key={banner} className="banner" initial={{ y: -12, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
            exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
            {banner}
          </motion.div>
        )}
      </AnimatePresence>

      {(!playing || !cameraOn) && (
        <div className="start">
          <h1>AIR<br />STRINGS</h1>
          <p>Create an instrument with your hands</p>
          <motion.button whileTap={{ scale: 0.95 }} disabled={!connected} onClick={() => instrument.startInstrument()}>
            {connected ? 'Start' : 'Waiting for backend…'}
          </motion.button>
          <button className="link" onClick={() => setGuide(true)}>How to play</button>
        </div>
      )}

      {!clean && (
        <InstrumentControls instrument={instrument} snapshot={snapshot} open={open}
          onToggle={() => setOpen((o) => !o)} onGuide={() => setGuide(true)} />
      )}
      <AnimatePresence>{guide && <GestureGuide onClose={() => setGuide(false)} />}</AnimatePresence>
    </main>
  )
}
