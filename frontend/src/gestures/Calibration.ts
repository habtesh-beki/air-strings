/** Measures YOUR open and pinched ratios, then places the two thresholds between them. */
export interface Thresholds { on: number; off: number }
export const PHASE_MS = 3000
const SETTLE_MS = 1000 // ignore samples while the user is still moving into the pose

export class Calibration {
  private open: number[] = []
  private closed: number[] = []
  constructor(private start: number) {}

  get phaseStart() { return this.start }
  phase(now: number): 'open' | 'pinch' | 'done' {
    const t = now - this.start
    return t < PHASE_MS ? 'open' : t < 2 * PHASE_MS ? 'pinch' : 'done'
  }
  sample(ratios: number[], now: number) {
    const phase = this.phase(now)
    if (phase === 'done' || (now - this.start) % PHASE_MS < SETTLE_MS) return
    ;(phase === 'open' ? this.open : this.closed).push(...ratios)
  }
  result(): Thresholds | null {
    if (this.open.length < 10 || this.closed.length < 10) return null
    const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]
    const open = median(this.open)
    const closed = median(this.closed)
    if (open - closed < 0.25) return null // the two poses were too similar to tell apart
    return { on: closed + (open - closed) * 0.22, off: closed + (open - closed) * 0.42 }
  }
}
