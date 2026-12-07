/**
 * 封面涟漪（备用组件，当前预览用 StageFx）。
 *
 * 参考 Mineradio 的 ripples-cover-depth：每次鼓点从封面高光位置荡开一圈。
 * 环的年龄用墙钟时间，音频时间只负责产生新环——否则暂停时会卡在最后一帧。
 */
import { dprCap, frameDue } from '../core/perf/frameLoop'
import { useEffect, useRef } from 'react'
import { currentEnergy } from '../core/audio/energy'
import { hexRgb } from '../core/bg/palette'
import { wave } from '../state/wave'

type Ring = { born: number; x: number; y: number; hue: string }

const LIFE_MS = 1600

export default function Ripples({
  amount,
  anchor,
  colors,
  songId,
}: {
  /** 0~1 */
  amount: number
  /** 封面高光的屏幕位置 0~1 */
  anchor: { x: number; y: number }
  colors: string[]
  songId: string
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const params = useRef({ amount, anchor, colors, songId })
  params.current = { amount, anchor, colors, songId }

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const still =
      typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
    if (still) return

    let raf = 0
    let last = 0
    let bi = 0
    let lastT = -1
    let lastSong = ''
    let rings: Ring[] = []
    let W = 0
    let H = 0

    const resize = () => {
      const dpr = dprCap()
      W = Math.max(320, Math.round((window.innerWidth * dpr) / 2))
      H = Math.max(180, Math.round((window.innerHeight * dpr) / 2))
      canvas.width = W
      canvas.height = H
    }

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      if (!frameDue('ripples', now, last, 33)) return
      last = now
      const rawT = wave.instance?.getCurrentTime?.() ?? 0
      const t = Number.isFinite(rawT) ? Math.max(0, rawT) : 0
      const { amount: amt, anchor: a, colors: cs, songId: sid } = params.current

      if (sid !== lastSong || lastT < 0 || t < lastT - 0.05) {
        lastSong = sid
        bi = 0
        rings = []
      }
      lastT = t
      const energy = currentEnergy(sid)
      if (energy && energy.beats.length) {
        if (bi === 0 && t > 0.2) {
          while (bi < energy.beats.length && energy.beats[bi] < t - 0.12) bi++
        }
        while (bi < energy.beats.length && energy.beats[bi] <= t) {
          const bt = energy.beats[bi]
          if (t - bt < 0.12 && amt > 0.01 && rings.length < 6) {
            const hue = cs[(rings.length + bi) % Math.max(1, cs.length)] || '#ffffff'
            rings.push({ born: now, x: a.x, y: a.y, hue })
          }
          bi++
        }
      }

      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, W, H)
      if (amt > 0.01) {
        ctx.globalCompositeOperation = 'lighter'
        rings = rings.filter((r) => now - r.born < LIFE_MS)
        const min = Math.min(W, H)
        for (const r of rings) {
          const p = Math.max(0, (now - r.born) / LIFE_MS)
          const rad = min * (0.06 + p * 0.36)
          const alpha = (1 - p) * (1 - p) * 0.5 * amt
          if (alpha < 0.01 || !Number.isFinite(rad)) continue
          const cx = r.x * W
          const cy = r.y * H
          const g = ctx.createRadialGradient(cx, cy, rad * 0.55, cx, cy, rad)
          g.addColorStop(0, 'rgba(255,255,255,0)')
          const [cr, cg, cb] = hexRgb(r.hue).split(',').map(Number)
          g.addColorStop(0.8, `rgba(${cr},${cg},${cb},${alpha})`)
          g.addColorStop(1, 'rgba(255,255,255,0)')
          ctx.fillStyle = g
          ctx.beginPath()
          ctx.arc(cx, cy, rad, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.globalCompositeOperation = 'source-over'
      }
    }

    resize()
    raf = requestAnimationFrame(loop)
    const onResize = () => resize()
    window.addEventListener('resize', onResize)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', onResize)
    }
  }, [])

  return <canvas ref={ref} className="ripples" aria-hidden />
}
