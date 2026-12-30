/**
 * Turns per-frame pinch states into create / move / stretch / delete actions.
 *
 * Each hand's role is decided at the moment its pinch CLOSES and never changes mid-pinch:
 *   near a string -> 'grab'; empty space -> 'anchor' (half of a new string);
 *   'spent' -> its gesture already finished, ignored until the hand opens.
 * That single rule prevents most duplicate and accidental strings.
 */
import { CONFIG } from '../config'
import { add, dist, distToSegment, mid, sub } from '../geometry'
import type { Tuning } from '../music/tuning'
import { LM, SIDES, type Hand, type Hands, type Side, type Vec } from '../types'
import { makeString, retune, type VString } from './strings'

export type GestureState =
  | 'IDLE' | 'LEFT_HAND_PINCHING' | 'RIGHT_HAND_PINCHING' | 'BOTH_HANDS_PINCHING'
  | 'CREATING_STRING' | 'STRING_CREATED' | 'PLUCKING' | 'MOVING_STRING' | 'STRETCHING_STRING'

export type GestureEvent =
  | { type: 'created'; string: VString }
  | { type: 'deleted'; string: VString }
  | { type: 'rejected'; reason: string }

type Role =
  | { kind: 'none' }
  | { kind: 'spent' }
  | { kind: 'anchor' }
  | { kind: 'grab'; id: number; end: 'a' | 'b' | null; start: Vec; origA: Vec; origB: Vec }

interface HandMemory {
  role: Role
  pos: Vec
  history: { t: number; p: Vec }[]
  lostSince: number | null
  mutedUntil: number
}

const fresh = (): HandMemory => ({ role: { kind: 'none' }, pos: { x: 0, y: 0 }, history: [], lostSince: null, mutedUntil: 0 })

export const pinchPoint = (h: Hand) => mid(h.points[LM.thumbTip], h.points[LM.indexTip])

export class GestureStateMachine {
  strings: VString[] = []
  selectedId: number | null = null
  preview: { a: Vec; b: Vec; since: number; frozen: boolean } | null = null
  trashProgress = 0
  private trashSince: number | null = null
  private hands: Record<Side, HandMemory> = { left: fresh(), right: fresh() }
  private nextId = 1
  private createdAt = -1e9
  private pluckedAt = -1e9

  constructor(public tuning: Tuning) {}

  update(input: Hands, now: number): GestureEvent[] {
    const events: GestureEvent[] = []
    for (const side of SIDES) this.updateHand(side, input[side], now, events)
    this.updateCreation(input, now, events)
    this.updateGrabs(input, now)
    return events
  }

  private updateHand(side: Side, hand: Hand | undefined, now: number, events: GestureEvent[]) {
    const m = this.hands[side]
    if (!hand) {
      m.lostSince ??= now
      if (now - m.lostSince > CONFIG.lostGraceMs && m.role.kind !== 'none') {
        // Usually the hand just left the frame: keep what was stretched.
        if (m.role.kind === 'anchor') this.finalize(m.lostSince, now, events)
        if (m.role.kind === 'grab') this.endGrab(side, now, events, false)
        m.role = { kind: 'none' }
      }
      return
    }
    m.lostSince = null
    const p = pinchPoint(hand)

    if (hand.pinching) {
      m.pos = p
      m.history.push({ t: now, p })
      while (m.history.length > 1 && now - m.history[0].t > 400) m.history.shift()
      if (m.role.kind === 'none') m.role = this.chooseRole(side, p)
    } else if (m.role.kind !== 'none') {
      if (m.role.kind === 'anchor') this.finalize(now, now, events)
      else if (m.role.kind === 'grab') this.endGrab(side, now, events, true)
      m.role = { kind: 'none' }
      m.history = []
      m.mutedUntil = now + CONFIG.handMuteMs
    }
  }

  private chooseRole(side: Side, p: Vec): Role {
    const other = this.hands[side === 'left' ? 'right' : 'left'].role
    let best: VString | null = null
    let bestDist = CONFIG.grabRadius
    for (const s of this.strings) {
      const d = distToSegment(p, s.a, s.b)
      if (d <= bestDist) { best = s; bestDist = d }
    }
    // A second hand may take an end of the string the first hand already holds.
    if (other.kind === 'grab') {
      const held = this.find(other.id)
      if (held && Math.min(dist(p, held.a), dist(p, held.b)) <= CONFIG.endpointRadius) best = held
    }
    if (!best) return { kind: 'anchor' }

    this.selectedId = best.id
    this.preview = null
    let end: 'a' | 'b' | null = null
    if (other.kind === 'grab' && other.id === best.id) {
      if (Math.min(dist(p, best.a), dist(p, best.b)) > CONFIG.endpointRadius) return { kind: 'spent' }
      end = dist(p, best.a) < dist(p, best.b) ? 'a' : 'b'
      other.end = end === 'a' ? 'b' : 'a'
      // Re-base the first hand so nothing jumps.
      const o = this.hands[side === 'left' ? 'right' : 'left']
      other.start = o.pos
      other.origA = best.a
      other.origB = best.b
    }
    return { kind: 'grab', id: best.id, end, start: p, origA: best.a, origB: best.b }
  }

  private updateCreation(input: Hands, now: number, events: GestureEvent[]) {
    const { left, right } = this.hands
    if (left.role.kind !== 'anchor' || right.role.kind !== 'anchor') {
      this.preview = null
      return
    }
    const present = !!input.left && !!input.right
    if (!this.preview) {
      if (!present) return
      if (this.strings.length >= CONFIG.maxStrings) {
        events.push({ type: 'rejected', reason: `Maximum of ${CONFIG.maxStrings} strings` })
        this.spend()
        return
      }
      this.preview = { a: left.pos, b: right.pos, since: now, frozen: false }
    }
    this.preview.frozen = !present
    if (present) {
      this.preview.a = left.pos
      this.preview.b = right.pos
    }
  }

  /** `releasedAt` is when the pinch ended or the hand was last seen. */
  private finalize(releasedAt: number, now: number, events: GestureEvent[]) {
    const preview = this.preview
    if (!preview) return // only one hand was anchoring: nothing to create
    this.preview = null
    const sample = (m: HandMemory) => {
      const target = releasedAt - CONFIG.releaseLookbackMs
      for (let i = m.history.length - 1; i >= 0; i--) if (m.history[i].t <= target) return m.history[i].p
      return m.history[0]?.p ?? m.pos
    }
    const a = sample(this.hands.left)
    const b = sample(this.hands.right)
    this.spend()

    if (releasedAt - preview.since < CONFIG.minHoldMs) return
    if (dist(a, b) < CONFIG.minLength) {
      events.push({ type: 'rejected', reason: 'Too short: pull your hands further apart' })
      return
    }
    const near = (p: Vec, q: Vec) => dist(p, q) < CONFIG.duplicateRadius
    if (this.strings.some((s) => (near(a, s.a) && near(b, s.b)) || (near(a, s.b) && near(b, s.a)))) {
      events.push({ type: 'rejected', reason: 'A string is already there' })
      return
    }
    const string = makeString(this.nextId++, a, b, this.tuning, now)
    this.strings.push(string)
    this.createdAt = now
    events.push({ type: 'created', string })
  }

  /** Both anchors are used up until those hands open. */
  private spend() {
    for (const side of SIDES) if (this.hands[side].role.kind === 'anchor') this.hands[side].role = { kind: 'spent' }
    this.preview = null
  }

  private updateGrabs(input: Hands, now: number) {
    let trashing = false
    for (const side of SIDES) {
      const m = this.hands[side]
      const role = m.role
      if (role.kind !== 'grab' || !input[side]?.pinching) continue
      const s = this.find(role.id)
      if (!s) { m.role = { kind: 'spent' }; continue }
      const delta = sub(m.pos, role.start)
      if (role.end) {
        const moved = add(role.end === 'a' ? role.origA : role.origB, delta)
        if (dist(moved, role.end === 'a' ? s.b : s.a) >= CONFIG.minLength) {
          s[role.end] = moved
          retune(s, this.tuning)
        }
      } else if (dist(m.pos, role.start) > 12) {
        s.a = add(role.origA, delta)
        s.b = add(role.origB, delta)
        if (dist(m.pos, CONFIG.trash) < CONFIG.trash.radius) {
          trashing = true
          this.trashSince ??= now
          this.trashProgress = Math.min(1, (now - this.trashSince) / CONFIG.trash.holdMs)
        }
      }
    }
    if (!trashing) { this.trashSince = null; this.trashProgress = 0 }
  }

  private endGrab(side: Side, now: number, events: GestureEvent[], deliberate: boolean) {
    const role = this.hands[side].role
    if (role.kind !== 'grab') return
    const s = this.find(role.id)
    const otherSide: Side = side === 'left' ? 'right' : 'left'
    const other = this.hands[otherSide]
    if (other.role.kind === 'grab' && other.role.id === role.id) other.role = { kind: 'spent' }
    if (!s) return
    if (!role.end && dist(this.hands[side].pos, CONFIG.trash) < CONFIG.trash.radius && this.trashSince !== null) {
      if (deliberate && now - this.trashSince >= CONFIG.trash.holdMs) {
        this.remove(s.id)
        events.push({ type: 'deleted', string: s })
      } else {
        s.a = role.origA // left the bin early: put the string back
        s.b = role.origB
      }
      this.trashSince = null
      this.trashProgress = 0
    }
    s.createdAt = now // brief mute so the releasing fingers don't pluck it
  }

  find(id: number) { return this.strings.find((s) => s.id === id) }
  remove(id: number) {
    this.strings = this.strings.filter((s) => s.id !== id)
    if (this.selectedId === id) this.selectedId = null
  }
  /** Removes the most recently created string. */
  undo() {
    const last = this.strings.reduce<VString | null>((m, s) => (!m || s.id > m.id ? s : m), null)
    if (last) this.remove(last.id)
  }
  clear() { this.strings = []; this.selectedId = null; this.resetHands() }
  resetHands() {
    this.hands = { left: fresh(), right: fresh() }
    this.preview = null
    this.trashSince = null
    this.trashProgress = 0
  }
  setTuning(tuning: Tuning) {
    this.tuning = tuning
    for (const s of this.strings) retune(s, tuning)
  }
  stepNote(id: number, delta: number) {
    const s = this.find(id)
    if (!s) return
    const before = s.midi
    s.offset += delta
    retune(s, this.tuning)
    if (s.midi === before) s.offset -= delta // already at the end of the scale
  }

  notePluck(now: number) { this.pluckedAt = now }
  get moving() { return SIDES.some((s) => this.hands[s].role.kind === 'grab') }
  /** Hands allowed to pluck: not pinching, not mid-gesture. */
  canPluck(side: Side, hand: Hand, now: number) {
    const m = this.hands[side]
    return !hand.pinching && !hand.stale && m.role.kind === 'none' && now >= m.mutedUntil
  }
  playable(now: number) {
    const held = SIDES.map((s) => this.hands[s].role).map((r) => (r.kind === 'grab' ? r.id : -1))
    return this.strings.filter((s) => !held.includes(s.id) && now - s.createdAt >= CONFIG.newStringMuteMs)
  }

  state(now: number): GestureState {
    const l = this.hands.left.role
    const r = this.hands.right.role
    if (l.kind === 'grab' || r.kind === 'grab') {
      return (l.kind === 'grab' && l.end) || (r.kind === 'grab' && r.end) ? 'STRETCHING_STRING' : 'MOVING_STRING'
    }
    if (this.preview) {
      return dist(this.preview.a, this.preview.b) >= CONFIG.minLength ? 'CREATING_STRING' : 'BOTH_HANDS_PINCHING'
    }
    if (now - this.createdAt < 700) return 'STRING_CREATED'
    if (l.kind === 'anchor') return 'LEFT_HAND_PINCHING'
    if (r.kind === 'anchor') return 'RIGHT_HAND_PINCHING'
    if (now - this.pluckedAt < 500) return 'PLUCKING'
    return 'IDLE'
  }

}
