import type { Vec } from '../types'
import { StringWave, visualHzFor } from '../physics/StringPhysics'
import { frequency, midiForLength, noteName, type Tuning } from '../music/tuning'
import { dist } from '../geometry'

export interface VString {
  id: number
  a: Vec
  b: Vec
  offset: number // manual retune in scale steps
  midi: number
  freq: number
  note: string
  createdAt: number
  wave: StringWave // vibration state
}

export const stringLength = (s: VString) => dist(s.a, s.b)
export const stringAngle = (s: VString) => (Math.atan2(s.b.y - s.a.y, s.b.x - s.a.x) * 180) / Math.PI

export function retune(s: VString, tuning: Tuning) {
  s.midi = midiForLength(stringLength(s), tuning, s.offset)
  s.freq = frequency(s.midi)
  s.note = noteName(s.midi)
  s.wave.visualHz = visualHzFor(s.freq)
}

export function makeString(id: number, a: Vec, b: Vec, tuning: Tuning, now: number): VString {
  const s: VString = { id, a, b, offset: 0, midi: 0, freq: 0, note: '', createdAt: now, wave: new StringWave() }
  retune(s, tuning)
  return s
}
