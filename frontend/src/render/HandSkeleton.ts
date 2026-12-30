import { pinchPoint } from '../gestures/GestureStateMachine'
import { LM, PLUCK_FINGERS, type Hands, SIDES } from '../types'

const BONES: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
]

export function drawHands(ctx: CanvasRenderingContext2D, hands: Hands) {
  for (const side of SIDES) {
    const hand = hands[side]
    if (!hand) continue
    const pts = hand.points
    ctx.save()
    ctx.globalAlpha = hand.stale ? 0.35 : 1
    ctx.lineCap = 'round'
    ctx.strokeStyle = 'rgba(57,255,136,0.75)'
    ctx.lineWidth = 4
    ctx.beginPath()
    for (const [a, b] of BONES) { ctx.moveTo(pts[a].x, pts[a].y); ctx.lineTo(pts[b].x, pts[b].y) }
    ctx.stroke()
    pts.forEach((p, i) => {
      const tip = i === LM.thumbTip || PLUCK_FINGERS.includes(i)
      ctx.fillStyle = '#39ff88'
      ctx.beginPath()
      ctx.arc(p.x, p.y, tip ? 11 : 6, 0, Math.PI * 2)
      ctx.fill()
      if (tip) { ctx.fillStyle = '#eafff2'; ctx.beginPath(); ctx.arc(p.x, p.y, 4, 0, Math.PI * 2); ctx.fill() }
    })

    // Pinch feedback: a ring that lights up when the pinch registers.
    const c = pinchPoint(hand)
    if (hand.pinching) {
      ctx.strokeStyle = '#ffe566'
      ctx.shadowColor = '#ffe566'
      ctx.shadowBlur = 25
      ctx.lineWidth = 7
      ctx.beginPath(); ctx.arc(c.x, c.y, 30, 0, Math.PI * 2); ctx.stroke()
    } else if (hand.ratio < 1) {
      ctx.strokeStyle = 'rgba(255,255,255,0.35)'
      ctx.lineWidth = 3
      ctx.beginPath(); ctx.arc(c.x, c.y, 20 + 30 * Math.min(1, hand.ratio), 0, Math.PI * 2); ctx.stroke()
    }
    ctx.font = '600 30px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = 'rgba(234,255,242,0.85)'
    ctx.fillText(side === 'left' ? 'L' : 'R', pts[LM.wrist].x, pts[LM.wrist].y + 48)
    ctx.restore()
  }
}
