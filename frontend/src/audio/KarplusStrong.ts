/**
 * Karplus–Strong plucked string.
 *
 * A burst of noise circulates in a delay line one period long. Each trip it is averaged
 * with its neighbour (high frequencies die first, like a real string) and scaled slightly
 * down (decay). The delay length sets the pitch.
 *
 * Computed here rather than with Web Audio DelayNodes, whose feedback loops cannot be
 * shorter than 128 samples (which would cap the pitch around 375 Hz at 48 kHz).
 */
export interface PluckParams {
  freq: number
  sampleRate: number
  decay: number      // seconds to fall 60 dB
  brightness: number // 0..1
  position: number   // where along the string it was plucked, 0..1
  velocity: number   // 0..1
  random?: () => number
}

export function synthesize({ freq, sampleRate, decay, brightness, position, velocity, random = Math.random }: PluckParams): Float32Array {
  const period = sampleRate / freq
  const S = 0.5 - 0.42 * brightness // loop-filter weight: 0.5 = darkest
  // Delay = N samples + S (averaging filter) + d (all-pass). The all-pass supplies the
  // fraction, without which high notes would be audibly out of tune.
  const N = Math.floor(period - S - 0.1)
  const d = period - S - N
  const C = (1 - d) / (1 + d)

  // Excitation: noise, softened when not bright, then comb-filtered by pluck position
  // (plucking at 1/k along a string silences every k-th harmonic).
  const noise = new Float64Array(N)
  let lp = 0
  const alpha = 0.15 + 0.85 * brightness
  for (let i = 0; i < N; i++) noise[i] = lp += alpha * (random() * 2 - 1 - lp)
  const tap = Math.max(1, Math.round(Math.max(0.05, Math.min(0.95, position)) * N))
  const line = noise.map((v, i) => v - noise[(i - tap + N) % N])
  const mean = line.reduce((a, b) => a + b, 0) / N
  let peak = 1e-9
  for (let i = 0; i < N; i++) { line[i] -= mean; peak = Math.max(peak, Math.abs(line[i])) }
  for (let i = 0; i < N; i++) line[i] *= velocity / peak

  // Loop gain per period, compensating what the averaging filter removes at the fundamental.
  const w = (2 * Math.PI) / period
  const filterGain = Math.hypot(1 - S + S * Math.cos(w), S * Math.sin(w))
  const rho = Math.min(0.99999, 10 ** (-3 / (freq * decay)) / filterGain)

  const out = new Float32Array(Math.ceil(sampleRate * Math.min(decay, 4)))
  let ptr = 0, prevX = 0, apIn = 0, apOut = 0
  for (let n = 0; n < out.length; n++) {
    const x = line[ptr]
    const averaged = (1 - S) * x + S * prevX
    prevX = x
    apOut = C * averaged + apIn - C * apOut
    apIn = averaged
    out[n] = line[ptr] = rho * apOut
    ptr = (ptr + 1) % N
  }
  const fade = Math.min(out.length, Math.round(sampleRate * 0.05))
  for (let i = 0; i < fade; i++) out[out.length - 1 - i] *= i / fade
  return out
}
