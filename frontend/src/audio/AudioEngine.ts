import { synthesize } from './KarplusStrong'

export const TONES = {
  harp: { label: 'Harp', decay: 1.3, brightness: 0, cutoff: 9000 },
  guitar: { label: 'Guitar', decay: 1.0, brightness: -0.2, cutoff: 3800 },
  crystal: { label: 'Crystal', decay: 1.6, brightness: 0.3, cutoff: 14000 },
}
export type Tone = keyof typeof TONES
export interface Sound { enabled: boolean; volume: number; decay: number; brightness: number; tone: Tone }

const MAX_VOICES = 16

export class AudioEngine {
  private ctx: AudioContext | null = null
  private master!: GainNode
  private voices: { stringId: number; source: AudioBufferSourceNode; gain: GainNode }[] = []

  constructor(public sound: Sound) {}

  /** Browsers only allow audio to start from a click. */
  async start() {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' })
      const limiter = this.ctx.createDynamicsCompressor() // stops big strums clipping
      limiter.threshold.value = -10
      this.master = this.ctx.createGain()
      this.master.connect(limiter).connect(this.ctx.destination)
      this.apply()
    }
    await this.ctx.resume()
  }

  set(sound: Sound) { this.sound = sound; this.apply() }
  private apply() {
    if (this.ctx) this.master.gain.setTargetAtTime(this.sound.enabled ? this.sound.volume : 0, this.ctx.currentTime, 0.02)
  }

  pluck(stringId: number, freq: number, position: number, velocity: number) {
    const ctx = this.ctx
    if (!ctx || ctx.state !== 'running' || !this.sound.enabled) return
    const tone = TONES[this.sound.tone]
    const samples = synthesize({
      freq, position, velocity,
      sampleRate: ctx.sampleRate,
      decay: this.sound.decay * tone.decay,
      brightness: Math.max(0, Math.min(1, this.sound.brightness + tone.brightness)),
    })
    const buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate)
    buffer.getChannelData(0).set(samples)

    // Re-striking a string damps its previous vibration, as on a real instrument.
    for (const v of this.voices.filter((v) => v.stringId === stringId)) this.release(v)
    while (this.voices.length >= MAX_VOICES) this.release(this.voices[0])

    const source = ctx.createBufferSource()
    source.buffer = buffer
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = tone.cutoff
    const gain = ctx.createGain()
    source.connect(filter).connect(gain).connect(this.master)
    const voice = { stringId, source, gain }
    source.onended = () => { this.voices = this.voices.filter((v) => v !== voice); gain.disconnect() }
    this.voices.push(voice)
    source.start()
  }

  private release(v: (typeof this.voices)[number]) {
    this.voices = this.voices.filter((x) => x !== v)
    v.gain.gain.setTargetAtTime(0, this.ctx!.currentTime, 0.015)
    v.source.stop(this.ctx!.currentTime + 0.08)
  }
  silence() { for (const v of [...this.voices]) this.release(v) }
}
