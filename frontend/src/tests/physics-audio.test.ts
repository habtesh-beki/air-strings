import { describe, expect, it } from 'vitest'
import { synthesize } from '../audio/KarplusStrong'
import { frequency, midiForLength, noteName, parseNotes } from '../music/tuning'
import { SEGMENTS, StringWave } from '../physics/StringPhysics'

const peak = (a: ArrayLike<number>, from = 0, to = a.length) => {
  let m = 0
  for (let i = from; i < to; i++) m = Math.max(m, Math.abs(a[i]))
  return m
}

const advance = (w: StringWave, s: number) => { for (let t = 0; t < s - 1e-9; t += 0.005) w.update(0.005) }

describe('wave simulation', () => {
  it('travels, stays stable, and dies away', () => {
    for (const hz of [3.5, 8.5]) {
      const w = new StringWave(hz, 2)
      w.pluck(0.2, 50)
      const start = w.u[SEGMENTS - 13]
      advance(w, 0.1 / hz) // the wave front has not arrived yet...
      expect(Math.abs(w.u[SEGMENTS - 13] - start)).toBeLessThan(2)
      advance(w, 0.35 / hz) // ...and now it has
      expect(Math.abs(w.u[SEGMENTS - 13] - start)).toBeGreaterThan(5)
      for (let i = 0; i < 30; i++) w.update(1 / 60)
      expect(peak(w.u)).toBeLessThan(55)
      expect(w.u[0]).toBe(0)
      for (let i = 0; i < 600; i++) w.update(1 / 60)
      expect(w.active).toBe(false)
    }
  })
  it('depends on pluck position', () => {
    const a = new StringWave(), b = new StringWave()
    a.pluck(0.1, 40); b.pluck(0.5, 40)
    a.update(0.04); b.update(0.04)
    expect(a.u[16]).not.toBeCloseTo(b.u[16], 0)
  })
})

describe('Karplus–Strong', () => {
  const sampleRate = 48000
  const seeded = () => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647 }
  const pitch = (x: Float32Array, expected: number) => {
    const guess = sampleRate / expected, scores: number[] = []
    const lo = Math.floor(guess * 0.9), hi = Math.ceil(guess * 1.1)
    for (let lag = lo; lag <= hi; lag++) {
      let c = 0
      for (let i = 2000; i < 14000; i++) c += x[i] * x[i + lag]
      scores.push(c)
    }
    const i = scores.indexOf(Math.max(...scores))
    const [a, b, c] = [scores[i - 1], scores[i], scores[i + 1]]
    return sampleRate / (lo + i + (0.5 * (a - c)) / (a - 2 * b + c))
  }

  it.each([48, 60, 69, 79, 84])('is in tune at MIDI %i', (midi) => {
    const freq = frequency(midi)
    const x = synthesize({ freq, sampleRate, decay: 2, brightness: 0.6, position: 0.27, velocity: 0.8, random: seeded() })
    expect(Math.abs(1200 * Math.log2(pitch(x, freq) / freq))).toBeLessThan(8) // cents
  })
  it('decays and never clips', () => {
    const x = synthesize({ freq: 220, sampleRate, decay: 2, brightness: 1, position: 0.5, velocity: 1, random: seeded() })
    expect(peak(x)).toBeLessThan(1.5)
    expect(peak(x, x.length - 4800)).toBeLessThan(peak(x, 0, 4800) * 0.05)
  })
})

describe('tuning', () => {
  const t = { mode: 'pentatonic' as const, custom: '' }
  it('is deterministic and monotonic', () => {
    expect(noteName(60)).toBe('C4')
    expect(midiForLength(180, t)).toBe(84)
    expect(midiForLength(1300, t)).toBe(48)
    expect(midiForLength(600, t)).toBe(midiForLength(600, t))
  })
  it('parses custom notes', () => expect(parseNotes('C4 Bb3, x E4')).toEqual([58, 60, 64]))
})
