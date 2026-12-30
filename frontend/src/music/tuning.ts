/** Deterministic length -> note mapping. Longer string = lower note. */
import { CONFIG } from '../config'

export type TuningMode = 'major' | 'pentatonic' | 'chromatic' | 'custom'
export interface Tuning { mode: TuningMode; custom: string }

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const STEPS = {
  major: [0, 2, 4, 5, 7, 9, 11],
  pentatonic: [0, 2, 4, 7, 9],
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
}
const LOW = 48 // C3
const HIGH = 84 // C6

export const noteName = (midi: number) => `${NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`
export const frequency = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

/** "C4 E4 G#4 Bb3" -> sorted MIDI numbers; unreadable tokens are skipped. */
export function parseNotes(text: string): number[] {
  const out = new Set<number>()
  for (const token of text.trim().split(/[\s,]+/)) {
    const m = /^([A-Ga-g])([#b]?)([1-7])$/.exec(token)
    if (!m) continue
    const base = NAMES.indexOf(m[1].toUpperCase())
    out.add(base + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12 * (Number(m[3]) + 1))
  }
  return [...out].sort((a, b) => a - b)
}

export function scaleNotes({ mode, custom }: Tuning): number[] {
  if (mode === 'custom') {
    const notes = parseNotes(custom)
    return notes.length ? notes : scaleNotes({ mode: 'pentatonic', custom })
  }
  const out: number[] = []
  for (let m = LOW; m <= HIGH; m++) if (STEPS[mode].includes(m % 12)) out.push(m)
  return out
}

/** `offset` is the user's manual per-string retune, in scale steps. */
export function midiForLength(length: number, tuning: Tuning, offset = 0): number {
  const notes = scaleNotes(tuning)
  const f = Math.max(0, Math.min(1, (length - CONFIG.minLength) / (CONFIG.maxLength - CONFIG.minLength)))
  const i = Math.round((1 - f) * (notes.length - 1)) + offset
  return notes[Math.max(0, Math.min(notes.length - 1, i))]
}
