import { CONFIG } from '../config'
import { dist, mid, normal } from '../geometry'
import type { GestureStateMachine } from '../gestures/GestureStateMachine'
import type { VString } from '../gestures/strings'
import { midiForLength, noteName } from '../music/tuning'
import { SEGMENTS } from '../physics/StringPhysics'
import type { Vec } from '../types'

export const hueFor = (midi: number) => 180 + ((midi * 37) % 160) // cyan .. magenta

/** Glow = the same path stroked wide-and-faint then thin-and-bright (cheaper than shadowBlur). */
function glow(ctx: CanvasRenderingContext2D, path: Path2D, hue: number, energy: number) {
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const layers: [number, number, number][] = [
    [34, 55, 0.08 + 0.12 * energy], [18, 60, 0.2 + 0.2 * energy], [9, 65, 0.7], [3.5, 92, 1],
  ]
  for (const [width, light, alpha] of layers) {
    ctx.lineWidth = width
    ctx.strokeStyle = `hsla(${hue},100%,${light}%,${alpha})`
    ctx.stroke(path)
  }
  ctx.restore()
}

function anchor(ctx: CanvasRenderingContext2D, p: Vec, hue: number, r = 14) {
  ctx.fillStyle = `hsla(${hue},100%,60%,0.35)`
  ctx.beginPath(); ctx.arc(p.x, p.y, r * 1.9, 0, Math.PI * 2); ctx.fill()
  ctx.fillStyle = '#fff'
  ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.6, 0, Math.PI * 2); ctx.fill()
}

function pill(ctx: CanvasRenderingContext2D, text: string, at: Vec, hue: number, scale = 1) {
  ctx.save()
  ctx.font = `700 ${Math.round(46 * scale)}px system-ui, sans-serif`
  const w = ctx.measureText(text).width + 34
  const h = 62 * scale
  const x = Math.max(w / 2 + 12, Math.min(1080 - w / 2 - 12, at.x))
  ctx.fillStyle = 'rgba(6,8,20,0.75)'
  ctx.strokeStyle = `hsl(${hue},100%,65%)`
  ctx.lineWidth = 3
  ctx.beginPath(); ctx.roundRect(x - w / 2, at.y - h / 2, w, h, h / 2); ctx.fill(); ctx.stroke()
  ctx.fillStyle = '#fff'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x, at.y + 2)
  ctx.restore()
}

function drawString(ctx: CanvasRenderingContext2D, s: VString, selected: boolean, now: number) {
  const n = normal(s.a, s.b)
  const path = new Path2D()
  let peak = 0
  for (let i = 0; i <= SEGMENTS; i++) {
    const t = i / SEGMENTS
    const u = s.wave.u[i] // the physics state IS the drawing
    peak = Math.max(peak, Math.abs(u))
    const x = s.a.x + (s.b.x - s.a.x) * t + n.x * u
    const y = s.a.y + (s.b.y - s.a.y) * t + n.y * u
    if (i === 0) path.moveTo(x, y); else path.lineTo(x, y)
  }
  const hue = hueFor(s.midi)
  const born = Math.max(0, 1 - (now - s.createdAt) / 500) // creation flare
  if (selected) {
    ctx.save()
    ctx.strokeStyle = 'rgba(255,255,255,0.45)'
    ctx.setLineDash([6, 16])
    ctx.lineWidth = 44
    ctx.beginPath(); ctx.moveTo(s.a.x, s.a.y); ctx.lineTo(s.b.x, s.b.y); ctx.globalAlpha = 0.25; ctx.stroke()
    ctx.restore()
  }
  glow(ctx, path, hue, Math.min(1, peak / 40 + born))
  anchor(ctx, s.a, hue, 14 + 14 * born)
  anchor(ctx, s.b, hue, 14 + 14 * born)
  // Label beside the string, a little off-centre so crossing strings don't stack labels.
  const at = { x: s.a.x + (s.b.x - s.a.x) * 0.3 + n.x * 52, y: s.a.y + (s.b.y - s.a.y) * 0.3 + n.y * 52 }
  pill(ctx, s.note, at, hue)
}

export function drawStrings(ctx: CanvasRenderingContext2D, m: GestureStateMachine, now: number) {
  for (const s of m.strings) drawString(ctx, s, s.id === m.selectedId, now)

  if (m.preview) {
    const { a, b, frozen } = m.preview
    const length = dist(a, b)
    const ok = length >= CONFIG.minLength
    const midi = midiForLength(length, m.tuning)
    const hue = ok ? hueFor(midi) : 45
    const path = new Path2D()
    path.moveTo(a.x, a.y)
    path.lineTo(b.x, b.y)
    ctx.save()
    ctx.globalAlpha = frozen ? 0.35 : 0.75 + 0.25 * Math.sin(now / 90)
    glow(ctx, path, hue, Math.min(1, length / 700))
    anchor(ctx, a, hue, 20)
    anchor(ctx, b, hue, 20)
    // creation indicator: a pulse travelling along the stretching string
    const t = (now / 700) % 1
    anchor(ctx, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, hue, 9)
    ctx.restore()
    const c = mid(a, b)
    pill(ctx, ok ? `${noteName(midi)} · release` : 'stretch…', { x: c.x, y: c.y - 70 }, hue, 1.05)
  }
}

export function drawTrash(ctx: CanvasRenderingContext2D, m: GestureStateMachine) {
  if (!m.moving || m.state(performance.now()) === 'STRETCHING_STRING') return
  const { x, y, radius } = CONFIG.trash
  const hot = m.trashProgress > 0
  ctx.save()
  ctx.lineWidth = 5
  ctx.strokeStyle = hot ? '#ff5470' : 'rgba(255,255,255,0.45)'
  ctx.fillStyle = hot ? 'rgba(255,84,112,0.2)' : 'rgba(6,8,20,0.5)'
  ctx.setLineDash(hot ? [] : [14, 14])
  ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
  ctx.setLineDash([])
  ctx.lineWidth = 14
  ctx.beginPath(); ctx.arc(x, y, radius + 16, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * m.trashProgress); ctx.stroke()
  ctx.fillStyle = '#fff'
  ctx.font = '700 36px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(m.trashProgress >= 1 ? 'release!' : 'delete', x, y)
  ctx.restore()
}
