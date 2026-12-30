import { motion } from 'framer-motion'

const STEPS = [
  ['🤏 🤏', 'Pinch with both hands'],
  ['↔️', 'Pull apart to stretch a string'],
  ['✋', 'Let go: the string stays'],
  ['👆', 'Swipe a fingertip through it to play'],
  ['🤏', 'Pinch a string to move it (both ends: stretch)'],
  ['🗑️', 'Drag it into the delete circle and hold'],
]

export function GestureGuide({ onClose }: { onClose: () => void }) {
  return (
    <motion.div className="guide" initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.94 }} onClick={onClose}>
      <h2>How to play</h2>
      <ol>
        {STEPS.map(([icon, text], i) => (
          <motion.li key={text} initial={{ x: -30, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ delay: i * 0.06 }}>
            <span>{icon}</span>{text}
          </motion.li>
        ))}
      </ol>
      <p>Tap to close</p>
    </motion.div>
  )
}
