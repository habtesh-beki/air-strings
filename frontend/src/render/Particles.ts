import type { Vec } from '../types'

interface Particle { x: number; y: number; vx: number; vy: number; life: number; hue: number }
interface Flash { x: number; y: number; age: number; hue: number }

export class Effects {
  private particles: Particle[] = []
  private flashes: Flash[] = []

  burst(p: Vec, hue: number, count = 14) {
    this.flashes.push({ x: p.x, y: p.y, age: 0, hue })
    for (let i = 0; i < count && this.particles.length < 250; i++) {
      const angle = Math.random() * Math.PI * 2
      const speed = 60 + Math.random() * 320
      this.particles.push({ x: p.x, y: p.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: 1, hue })
    }
  }

  draw(ctx: CanvasRenderingContext2D, dt: number) {
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    for (const p of this.particles) {
      p.life -= dt * 1.7
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.vy += 260 * dt
      ctx.fillStyle = `hsla(${p.hue},100%,70%,${Math.max(0, p.life)})`
      ctx.beginPath()
      ctx.arc(p.x, p.y, 2 + 4 * Math.max(0, p.life), 0, Math.PI * 2)
      ctx.fill()
    }
    for (const f of this.flashes) {
      f.age += dt
      const k = f.age / 0.28
      if (k >= 1) continue
      const radius = 22 + 70 * k
      const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, radius)
      g.addColorStop(0, `rgba(255,255,255,${1 - k})`)
      g.addColorStop(0.35, `hsla(${f.hue},100%,65%,${0.8 * (1 - k)})`)
      g.addColorStop(1, `hsla(${f.hue},100%,65%,0)`)
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(f.x, f.y, radius, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
    this.particles = this.particles.filter((p) => p.life > 0)
    this.flashes = this.flashes.filter((f) => f.age < 0.28)
  }
  clear() { this.particles = []; this.flashes = [] }
}
