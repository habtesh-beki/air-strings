/**
 * The hub. Camera frames (~30 fps) drive gestures and plucking; requestAnimationFrame
 * (~60 fps) drives physics and drawing. React only hears about changes to `Snapshot`.
 */
import { AudioEngine, type Sound } from './audio/AudioEngine'
import { STAGE } from './config'
import { distToSegment } from './geometry'
import { Calibration, type Thresholds } from './gestures/Calibration'
import { GestureStateMachine, type GestureState } from './gestures/GestureStateMachine'
import { PluckDetector, type Pluck } from './gestures/StringCollision'
import type { Tuning } from './music/tuning'
import { TrackingClient } from './net/TrackingClient'
import { drawHands } from './render/HandSkeleton'
import { Effects } from './render/Particles'
import { drawStrings, drawTrash, hueFor } from './render/StringCanvas'
import { PLUCK_FINGERS, SIDES, type FramePacket, type Hands, type Vec } from './types'

export interface Settings { tuning: Tuning; sound: Sound; thresholds: Thresholds | null }
export interface Snapshot {
  connected: boolean
  cameraOn: boolean
  playing: boolean
  state: GestureState
  count: number
  selected: { id: number; note: string } | null
  calibration: 'open' | 'pinch' | null
  message: string | null
  stats: { fps: number; inferenceMs: number }
  settings: Settings
}

const STORAGE_KEY = 'air-strings-settings'
const DEFAULTS: Settings = {
  tuning: { mode: 'pentatonic', custom: 'C4 D4 E4 G4 A4 C5' },
  sound: { enabled: true, volume: 0.8, decay: 2.2, brightness: 0.6, tone: 'harp' },
  thresholds: null,
}
function loadSettings(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    return {
      tuning: { ...DEFAULTS.tuning, ...saved.tuning },
      sound: { ...DEFAULTS.sound, ...saved.sound },
      thresholds: saved.thresholds ?? null,
    }
  } catch {
    return DEFAULTS
  }
}

export class Instrument {
  private settings = loadSettings()
  machine = new GestureStateMachine(this.settings.tuning)
  private plucker = new PluckDetector()
  private audio = new AudioEngine(this.settings.sound)
  private effects = new Effects()
  private hands: Hands = {}
  private image: ImageBitmap | null = null
  private client: TrackingClient
  private ctx: CanvasRenderingContext2D | null = null
  private raf = 0
  private lastTick = 0
  private lastFrame = 0
  private frameMs = 0 // smoothed interval; averaging intervals is burst-proof
  private inferenceMs = 0
  private connected = false
  private cameraOn = false
  private playing = false
  private message: { text: string; until: number } | null = null
  private calibration: Calibration | null = null
  private listeners = new Set<() => void>()
  private snapshot!: Snapshot
  private snapshotKey = ''

  constructor() {
    this.client = new TrackingClient({
      onFrame: (packet, image) => this.onFrame(packet, image),
      onCamera: (on) => { this.cameraOn = on; if (!on) this.dropCamera(); this.publish() },
      onConnection: (connected) => {
        this.connected = connected
        if (!connected) { this.cameraOn = false; this.dropCamera() } else this.sendThresholds()
        this.publish()
      },
      onError: (text) => this.say(text, 6000),
    })
    this.publish()
  }

  // ---- lifecycle -----------------------------------------------------------
  attach(canvas: HTMLCanvasElement) {
    canvas.width = STAGE.width
    canvas.height = STAGE.height
    this.ctx = canvas.getContext('2d')
    this.client.connect()
    this.lastTick = performance.now()
    this.raf = requestAnimationFrame(this.tick)
  }
  detach() {
    cancelAnimationFrame(this.raf)
    this.client.close()
    this.audio.silence()
  }

  // ---- per camera frame ----------------------------------------------------
  private onFrame(packet: FramePacket, image: ImageBitmap) {
    this.image?.close()
    this.image = image
    const now = performance.now()
    if (this.lastFrame) this.frameMs += (this.frameMs ? 0.1 : 1) * (now - this.lastFrame - this.frameMs)
    this.lastFrame = now
    this.inferenceMs = packet.inferenceMs
    const hands: Hands = {}
    for (const side of SIDES) {
      const h = packet.hands[side]
      if (h) hands[side] = { ...h, points: h.landmarks.map(([x, y]) => ({ x: x * STAGE.width, y: y * STAGE.height })) }
    }
    this.processHands(hands, now)
  }

  processHands(hands: Hands, now: number) {
    this.hands = hands
    if (this.calibration) return this.calibrate(hands, now)
    if (!this.playing) return

    for (const event of this.machine.update(hands, now)) {
      if (event.type === 'rejected') this.say(event.reason)
      else {
        const { a, b, freq, midi, id } = event.string
        this.effects.burst(a, hueFor(midi))
        this.effects.burst(b, hueFor(midi))
        if (event.type === 'created') this.audio.pluck(id, freq, 0.3, 0.35) // soft "born" chime
        this.plucker.reset()
      }
    }

    const strings = this.machine.playable(now)
    for (const side of SIDES) {
      const hand = hands[side]
      if (!hand || !this.machine.canPluck(side, hand, now)) continue
      for (const finger of PLUCK_FINGERS) {
        for (const pluck of this.plucker.update(`${side}${finger}`, hand.points[finger], strings, now)) {
          this.pluck(pluck, now)
        }
      }
    }
    this.plucker.prune(now)
  }

  private pluck(p: Pluck, now: number) {
    const s = this.machine.find(p.stringId)
    if (!s) return
    const velocity = Math.max(0.25, Math.min(1, p.speed / 2500))
    s.wave.decaySeconds = this.settings.sound.decay
    s.wave.pluck(p.along, p.direction * (18 + 40 * velocity))
    this.audio.pluck(s.id, s.freq, p.along, velocity)
    this.effects.burst(p.point, hueFor(s.midi), Math.round(6 + 14 * velocity))
    this.machine.notePluck(now)
  }

  // ---- per display frame ---------------------------------------------------
  private tick = (now: number) => {
    const dt = Math.min(0.05, (now - this.lastTick) / 1000)
    this.lastTick = now
    for (const s of this.machine.strings) s.wave.update(dt)
    this.draw(now, dt)
    if (this.message && now > this.message.until) this.message = null
    this.publish()
    this.raf = requestAnimationFrame(this.tick)
  }

  private draw(now: number, dt: number) {
    const ctx = this.ctx
    if (!ctx) return
    const { width, height } = STAGE
    ctx.fillStyle = '#05060f'
    ctx.fillRect(0, 0, width, height)
    if (this.image) {
      ctx.drawImage(this.image, 0, 0, width, height)
      ctx.fillStyle = 'rgba(5,6,20,0.45)' // darken so neon reads on any background
      ctx.fillRect(0, 0, width, height)
    }
    drawStrings(ctx, this.machine, now)
    drawTrash(ctx, this.machine)
    drawHands(ctx, this.hands)
    this.effects.draw(ctx, dt)
  }

  // ---- commands from the UI ------------------------------------------------
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => void this.listeners.delete(fn) }
  getSnapshot = () => this.snapshot

  startCamera() { this.client.send({ type: 'start_camera' }) }
  stopCamera() { this.client.send({ type: 'stop_camera' }) }
  async startInstrument() {
    await this.audio.start()
    this.playing = true
    if (!this.cameraOn) this.startCamera()
    this.publish()
  }
  setSound(patch: Partial<Sound>) {
    this.settings = { ...this.settings, sound: { ...this.settings.sound, ...patch } }
    this.audio.set(this.settings.sound)
    this.save()
  }
  setTuning(patch: Partial<Tuning>) {
    this.settings = { ...this.settings, tuning: { ...this.settings.tuning, ...patch } }
    this.machine.setTuning(this.settings.tuning)
    this.save()
  }
  clearAll() { this.machine.clear(); this.plucker.reset(); this.effects.clear(); this.audio.silence(); this.publish() }
  undo() { this.machine.undo(); this.plucker.reset(); this.publish() }
  deleteSelected() {
    if (this.machine.selectedId !== null) this.machine.remove(this.machine.selectedId)
    this.publish()
  }
  stepNote(delta: number) {
    const id = this.machine.selectedId
    if (id === null) return
    this.machine.stepNote(id, delta)
    const s = this.machine.find(id)
    if (s) { s.wave.pluck(0.5, 30); this.audio.pluck(id, s.freq, 0.5, 0.6) }
    this.publish()
  }
  /** Mouse/touch on the stage selects a string (for delete and retune). */
  selectAt(p: Vec) {
    const hit = this.machine.strings.find((s) => distToSegment(p, s.a, s.b) < 45)
    this.machine.selectedId = hit?.id ?? null
    this.publish()
  }
  startCalibration() {
    this.calibration = new Calibration(performance.now())
    this.machine.resetHands()
    this.publish()
  }
  resetCalibration() {
    this.settings = { ...this.settings, thresholds: { on: 0.35, off: 0.60 } }
    this.sendThresholds()
    this.save()
    this.say('Pinch thresholds reset')
  }

  // ---- internals -----------------------------------------------------------
  private calibrate(hands: Hands, now: number) {
    const cal = this.calibration!
    if (cal.phase(now) !== 'done') {
      cal.sample(Object.values(hands).filter((h) => !h.stale).map((h) => h.ratio), now)
      return
    }
    const result = cal.result()
    this.calibration = null
    if (!result) return this.say('Calibration failed: show your hands, open then pinched', 5000)
    this.settings = { ...this.settings, thresholds: result }
    this.sendThresholds()
    this.save()
    this.say('Calibrated ✓')
  }
  private sendThresholds() {
    if (this.settings.thresholds) this.client.send({ type: 'set_thresholds', ...this.settings.thresholds })
  }
  private dropCamera() {
    this.image?.close()
    this.image = null
    this.hands = {}
    this.lastFrame = 0
    this.frameMs = 0
    this.calibration = null
    this.machine.resetHands()
    this.plucker.reset()
  }
  private say(text: string, ms = 2200) {
    this.message = { text, until: performance.now() + ms }
    this.publish()
  }
  private save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings)) } catch { /* private mode */ }
    this.publish()
  }
  private publish() {
    const now = performance.now()
    const selected = this.machine.selectedId === null ? null : this.machine.find(this.machine.selectedId)
    const phase = this.calibration?.phase(now)
    const next: Snapshot = {
      connected: this.connected,
      cameraOn: this.cameraOn,
      playing: this.playing,
      state: this.machine.state(now),
      count: this.machine.strings.length,
      selected: selected ? { id: selected.id, note: selected.note } : null,
      calibration: phase === 'open' || phase === 'pinch' ? phase : null,
      message: this.message?.text ?? null,
      stats: { fps: this.frameMs ? Math.round(1000 / this.frameMs) : 0, inferenceMs: Math.round(this.inferenceMs) },
      settings: this.settings,
    }
    const key = JSON.stringify(next)
    if (key === this.snapshotKey) return
    this.snapshotKey = key
    this.snapshot = next
    for (const fn of this.listeners) fn()
  }
}
