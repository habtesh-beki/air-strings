import { describe, expect, it } from 'vitest'
import { CONFIG } from '../config'
import { GestureStateMachine, type GestureEvent } from '../gestures/GestureStateMachine'
import { PluckDetector, intersectSegments } from '../gestures/StringCollision'
import { makeString } from '../gestures/strings'
import type { Hand, Hands, Vec } from '../types'

const tuning = { mode: 'pentatonic' as const, custom: '' }
const hand = (p: Vec, pinching: boolean): Hand => ({
  points: Array.from({ length: 21 }, () => ({ ...p })), pinching, ratio: pinching ? 0.1 : 0.9, stale: false,
})

/** Drives the state machine at 30 fps. */
function rig() {
  const m = new GestureStateMachine(tuning)
  let t = 1000
  const events: GestureEvent[] = []
  const frames = (hands: (k: number) => Hands, ms: number) => {
    const n = Math.ceil(ms / 33)
    for (let i = 1; i <= n; i++) { t += 33; events.push(...m.update(hands(i / n), t)) }
  }
  const create = (a: Vec, b: Vec) => {
    const lerp = (p: Vec, q: Vec, k: number) => ({ x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k })
    const c = lerp(a, b, 0.5)
    frames((k) => ({ left: hand(lerp(c, a, k), true), right: hand(lerp(c, b, k), true) }), 500)
    frames(() => ({ left: hand(a, true), right: hand(b, true) }), 200)
    frames(() => ({ left: hand(a, false), right: hand(b, false) }), 400)
  }
  return { m, frames, create, events, now: () => t }
}

describe('string creation', () => {
  it('stretches a preview, then persists the string after the hands leave', () => {
    const r = rig()
    r.frames(() => ({ left: hand({ x: 500, y: 800 }, true), right: hand({ x: 580, y: 800 }, true) }), 100)
    expect(r.m.state(r.now())).toBe('BOTH_HANDS_PINCHING')
    r.frames((k) => ({ left: hand({ x: 500 - 300 * k, y: 800 }, true), right: hand({ x: 580 + 300 * k, y: 800 }, true) }), 500)
    expect(r.m.state(r.now())).toBe('CREATING_STRING')
    r.frames(() => ({ left: hand({ x: 200, y: 800 }, true), right: hand({ x: 880, y: 800 }, true) }), 200)
    r.frames(() => ({ left: hand({ x: 200, y: 800 }, false), right: hand({ x: 880, y: 800 }, false) }), 100)
    r.frames(() => ({}), 2000)
    expect(r.m.strings).toHaveLength(1)
    expect(r.m.strings[0].a.x).toBeCloseTo(200, 0)
  })

  it('finalizes when only one hand releases, and does not create a second one', () => {
    const r = rig()
    const l = { x: 200, y: 800 }, rr = { x: 880, y: 800 }
    r.frames(() => ({ left: hand(l, true), right: hand(rr, true) }), 500)
    r.frames(() => ({ left: hand(l, false), right: hand(rr, true) }), 500)
    r.frames(() => ({ left: hand(l, false), right: hand(rr, false) }), 200)
    expect(r.m.strings).toHaveLength(1)
  })

  it('rejects too-short strings, duplicates, and one-handed pinches', () => {
    const r = rig()
    r.create({ x: 500, y: 800 }, { x: 560, y: 800 })
    r.frames((k) => ({ left: hand({ x: 100 + 800 * k, y: 500 }, true) }), 800)
    r.frames(() => ({ left: hand({ x: 900, y: 500 }, false) }), 500)
    expect(r.m.strings).toHaveLength(0)
    r.create({ x: 200, y: 800 }, { x: 880, y: 800 })
    r.m.strings[0].a = { x: 200, y: 800 }
    expect(r.m.strings).toHaveLength(1)
  })

  it('keeps the string if hands leave the view while stretching', () => {
    const r = rig()
    r.frames(() => ({ left: hand({ x: 200, y: 800 }, true), right: hand({ x: 880, y: 800 }, true) }), 500)
    r.frames(() => ({}), CONFIG.lostGraceMs + 200)
    r.frames(() => ({ left: hand({ x: 200, y: 800 }, false), right: hand({ x: 880, y: 800 }, false) }), 200)
    expect(r.m.strings).toHaveLength(1)
  })

  it('does not save a momentary double pinch that vanishes', () => {
    const r = rig()
    r.frames(() => ({ left: hand({ x: 200, y: 800 }, true), right: hand({ x: 880, y: 800 }, true) }), 100)
    r.frames(() => ({}), CONFIG.lostGraceMs + 200)
    expect(r.m.strings).toHaveLength(0)
  })

  it('survives a short dropout', () => {
    const r = rig()
    const both = () => ({ left: hand({ x: 200, y: 800 }, true), right: hand({ x: 880, y: 800 }, true) })
    r.frames(both, 400)
    r.frames(() => ({}), 300)
    r.frames(both, 300)
    r.frames(() => ({ left: hand({ x: 200, y: 800 }, false), right: hand({ x: 880, y: 800 }, false) }), 100)
    expect(r.m.strings).toHaveLength(1)
  })

  it('caps the count, keeps strings independent, gives longer strings lower notes, and undoes', () => {
    const r = rig()
    for (let i = 0; i < CONFIG.maxStrings + 2; i++) r.create({ x: 100, y: 150 + i * 120 }, { x: 400 + i * 40, y: 150 + i * 120 })
    expect(r.m.strings).toHaveLength(CONFIG.maxStrings)
    expect(r.m.strings[0].freq).toBeGreaterThan(r.m.strings[11].freq)
    r.m.strings[0].wave.pluck(0.5, 40)
    expect(r.m.strings[1].wave.active).toBe(false)
    r.m.undo()
    expect(r.m.strings).toHaveLength(CONFIG.maxStrings - 1)
  })
})

describe('editing', () => {
  const l = { x: 200, y: 800 }, rr = { x: 880, y: 800 }

  it('moves a grabbed string', () => {
    const r = rig()
    r.create(l, rr)
    r.frames(() => ({ left: hand({ x: 500, y: 800 }, true) }), 100)
    r.frames((k) => ({ left: hand({ x: 500, y: 800 + 300 * k }, true) }), 300)
    r.frames(() => ({ left: hand({ x: 500, y: 1100 }, false) }), 100)
    expect(r.m.strings).toHaveLength(1)
    expect(r.m.strings[0].a.y).toBeCloseTo(1100, 0)
  })

  it('stretches by both endpoints and changes pitch', () => {
    const r = rig()
    r.create(l, rr)
    const before = r.m.strings[0].freq
    r.frames(() => ({ left: hand(l, true), right: hand(rr, true) }), 100)
    expect(r.m.state(r.now())).toBe('STRETCHING_STRING')
    r.frames((k) => ({ left: hand({ x: 200 + 200 * k, y: 800 }, true), right: hand({ x: 880 - 200 * k, y: 800 }, true) }), 300)
    r.frames(() => ({ left: hand(l, false), right: hand(rr, false) }), 100)
    expect(r.m.strings).toHaveLength(1)
    expect(r.m.strings[0].freq).toBeGreaterThan(before)
  })

  it('deletes only after a deliberate hold in the delete circle', () => {
    const r = rig()
    r.create(l, rr)
    const grab = { x: 500, y: 800 }, bin = { x: CONFIG.trash.x, y: CONFIG.trash.y }
    r.frames(() => ({ left: hand(grab, true) }), 100)
    r.frames(() => ({ left: hand(bin, true) }), 200)
    r.frames(() => ({ left: hand(bin, false) }), 100)
    expect(r.m.strings).toHaveLength(1) // left early: restored
    expect(r.m.strings[0].a).toEqual(l)
    r.frames(() => ({ left: hand(grab, true) }), 100)
    r.frames(() => ({ left: hand(bin, true) }), 900)
    r.frames(() => ({ left: hand(bin, false) }), 100)
    expect(r.m.strings).toHaveLength(0)
  })
})

describe('plucking', () => {
  const s = () => makeString(1, { x: 100, y: 500 }, { x: 900, y: 500 }, tuning, 0)
  const run = (ys: number[], x = 500, dt = 33) => {
    const d = new PluckDetector(), strings = [s()]
    return ys.flatMap((y, i) => d.update('f', { x, y }, strings, 1000 + i * dt))
  }

  it('computes the intersection', () => {
    const hit = intersectSegments({ x: 300, y: 400 }, { x: 300, y: 600 }, { x: 100, y: 500 }, { x: 900, y: 500 })!
    expect(hit.point).toEqual({ x: 300, y: 500 })
    expect(hit.along).toBeCloseTo(0.25)
  })
  it('fires once per crossing, slow or fast', () => {
    expect(run([470, 480, 490, 498, 502, 510, 520])).toHaveLength(1)
    expect(run([150, 800])).toHaveLength(1)
    expect(run([400, 600, 600, 600, 400])).toHaveLength(2)
    expect(run([400, 600, 400])).toHaveLength(1) // second crossing is inside the cooldown
  })
  it('ignores resting, trembling, touching, and passing beyond the end', () => {
    expect(run([500, 500, 500, 500])).toHaveLength(0)
    expect(run([470, 503, 497, 504, 496, 502])).toHaveLength(0)
    expect(run([400, 502, 400])).toHaveLength(0)
    expect(run([400, 600], 1000)).toHaveLength(0)
  })
  it('lets different fingers play several strings at once', () => {
    const d = new PluckDetector()
    const strings = [s(), makeString(2, { x: 100, y: 600 }, { x: 900, y: 600 }, tuning, 0)]
    const hits = ['a', 'b'].flatMap((f) => [...d.update(f, { x: 500, y: 450 }, strings, 1), ...d.update(f, { x: 500, y: 650 }, strings, 34)])
    expect(hits).toHaveLength(4)
  })
})
