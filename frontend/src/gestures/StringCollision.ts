/**
 * Pluck = a fingertip's PATH crosses a string, not merely touching it.
 *
 * For each (finger, string) pair we remember the last position that was clearly off the
 * line (more than `deadband` px). We fire only when the finger reaches the clear zone on
 * the OTHER side, and the path between those two points intersects the string. A finger
 * resting or trembling on the string never gets there, so it cannot machine-gun, and a
 * very fast swipe still works because we test the whole path, not the current point.
 */
import { CONFIG } from '../config'
import { dist, signedDistance, sub } from '../geometry'
import type { Vec } from '../types'
import type { VString } from './strings'

export interface Intersection { point: Vec; along: number } // along: 0 at a, 1 at b

export function intersectSegments(p: Vec, q: Vec, a: Vec, b: Vec, slack = 0.02): Intersection | null {
  const r = sub(q, p)
  const s = sub(b, a)
  const cross = r.x * s.y - r.y * s.x
  if (Math.abs(cross) < 1e-9) return null
  const ap = sub(a, p)
  const t = (ap.x * s.y - ap.y * s.x) / cross // position along the finger path
  const u = (ap.x * r.y - ap.y * r.x) / cross // position along the string
  if (t < 0 || t > 1 || u < -slack || u > 1 + slack) return null
  return { point: { x: a.x + s.x * u, y: a.y + s.y * u }, along: Math.max(0, Math.min(1, u)) }
}

export interface Pluck {
  stringId: number
  point: Vec
  along: number
  speed: number     // px per second
  direction: number // +1 / -1: which way the string is pushed
}

interface Armed { anchor: Vec; sign: number; last: Vec; t: number; firedAt: number }

export class PluckDetector {
  private memory = new Map<string, Armed>()

  update(finger: string, p: Vec, strings: VString[], now: number): Pluck[] {
    const plucks: Pluck[] = []
    for (const s of strings) {
      const key = `${finger}:${s.id}`
      let m = this.memory.get(key)
      if (m && (now - m.t > 150 || dist(p, m.last) > CONFIG.maxJump)) m = undefined // lost or glitched
      const d = signedDistance(p, s.a, s.b)
      const clear = Math.abs(d) > CONFIG.deadband
      if (!m) {
        this.memory.set(key, { anchor: p, sign: clear ? Math.sign(d) : 0, last: p, t: now, firedAt: -1e9 })
        continue
      }
      const speed = dist(p, m.last) / Math.max((now - m.t) / 1000, 0.001)
      m.last = p
      m.t = now
      if (!clear) continue
      const sign = Math.sign(d)
      if (m.sign !== 0 && sign !== m.sign && now - m.firedAt >= CONFIG.pluckCooldownMs) {
        const hit = intersectSegments(m.anchor, p, s.a, s.b)
        if (hit) {
          m.firedAt = now
          plucks.push({ stringId: s.id, ...hit, speed, direction: sign })
        }
      }
      m.sign = sign
      m.anchor = p
    }
    return plucks
  }

  /** Forget fingers that did not report, so they cannot fire on reappearing. */
  prune(now: number) {
    for (const [key, m] of this.memory) if (now - m.t > 150) this.memory.delete(key)
  }
  reset() { this.memory.clear() }
}
