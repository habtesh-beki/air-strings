/**
 * Damped 1D wave equation with fixed ends, solved by finite differences:
 *
 *   u_tt = c^2 u_xx - gamma u_t
 *
 * u[i] is the sideways displacement (px) of point i. The visual frequency is far below the
 * audible one on purpose: a 262 Hz string would be an invisible blur at 60 fps.
 */
export const SEGMENTS = 64
const DT = 1 / 1200 // fixed step, so behaviour does not depend on frame rate

export class StringWave {
  u = new Float64Array(SEGMENTS + 1)
  private prev = new Float64Array(SEGMENTS + 1)
  private next = new Float64Array(SEGMENTS + 1)
  private acc = 0
  active = false

  /** `visualHz` must stay below 1 / (2 * SEGMENTS * DT) = 9.375 for stability. */
  constructor(public visualHz = 6, public decaySeconds = 2.2) {}

  /** A pluck is a triangle with its corner at the pluck point, released from rest. */
  pluck(position: number, amplitude: number) {
    const p = Math.max(0.06, Math.min(0.94, position))
    for (let i = 1; i < SEGMENTS; i++) {
      const s = i / SEGMENTS
      const d = amplitude * (s < p ? s / p : (1 - s) / (1 - p))
      this.u[i] += d // added to both time levels: displacement without extra velocity
      this.prev[i] += d
    }
    this.active = true
  }

  update(seconds: number) {
    if (!this.active) return
    this.acc = Math.min(this.acc + seconds, 0.05)
    while (this.acc >= DT) {
      this.step()
      this.acc -= DT
    }
    let peak = 0
    for (let i = 0; i <= SEGMENTS; i++) peak = Math.max(peak, Math.abs(this.u[i]), Math.abs(this.prev[i]))
    if (peak < 0.15) this.reset()
  }

  private step() {
    const { u, prev, next } = this
    const r = Math.min(0.999, 2 * this.visualHz * SEGMENTS * DT) // Courant number c*dt/dx
    const keep = 1 - (13.8 / this.decaySeconds) * DT // -60 dB after decaySeconds
    const soften = 0.012 // extra damping of fine ripples, like string stiffness losses
    for (let i = 1; i < SEGMENTS; i++) {
      const lap = u[i - 1] - 2 * u[i] + u[i + 1]
      const lapPrev = prev[i - 1] - 2 * prev[i] + prev[i + 1]
      next[i] = u[i] + keep * (u[i] - prev[i]) + r * r * lap + soften * (lap - lapPrev)
    }
    this.prev = u
    this.u = next
    this.next = prev
  }

  reset() {
    this.u.fill(0)
    this.prev.fill(0)
    this.next.fill(0)
    this.acc = 0
    this.active = false
  }
}

export const visualHzFor = (freq: number) =>
  Math.max(3.5, Math.min(8.5, 3.5 + (5 * Math.log2(freq / 130.8)) / 3))
