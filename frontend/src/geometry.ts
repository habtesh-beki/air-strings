import type { Vec } from './types'

export const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y)
export const mid = (a: Vec, b: Vec): Vec => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
export const add = (a: Vec, b: Vec): Vec => ({ x: a.x + b.x, y: a.y + b.y })
export const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y })

/** Unit normal of segment a->b. */
export function normal(a: Vec, b: Vec): Vec {
  const len = dist(a, b) || 1
  return { x: -(b.y - a.y) / len, y: (b.x - a.x) / len }
}
export const signedDistance = (p: Vec, a: Vec, b: Vec) => {
  const n = normal(a, b)
  return (p.x - a.x) * n.x + (p.y - a.y) * n.y
}
export function distToSegment(p: Vec, a: Vec, b: Vec): number {
  const d = sub(b, a)
  const l2 = d.x * d.x + d.y * d.y || 1
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / l2))
  return dist(p, { x: a.x + d.x * t, y: a.y + d.y * t })
}
