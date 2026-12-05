/**
 * 封面涟漪
 *
 * 参考 Mineradio 的 ripples-cover-depth：每次鼓点从封面高光位置荡开一圈，
 * 让「背景是这张封面」这件事从静态变成有生命的东西。
 *
 * 只用 4~6 个环，低分辨率画布 + 30fps，成本可以忽略。
 */
import { useEffect, useRef } from 'react'
import { currentEnergy } from '../core/audio/energy'
import { hexRgb } from '../core/bg/palette'
import { wave } from '../state/wave'

type Ring = { born: number; x: number; y: number; hue: string }

const LIFE = 1.6 // 一圈涟漪活多久（秒）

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
    let rings: Ring[] = []
    let W = 0
    let H = 0
    let dpr = 1

    const resize = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1)
      W = Math.max(320, Math.round((window.innerWidth * dpr) / 2))
      H = Math.max(180, Math.round((window.innerHeight * dpr) / 2))
      canvas.width = W
      canvas.height = H
    }

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      if (now - last < 33) return
      last = now
      const ws = wave.instance
      const t = ws?.getCurrentTime?.() ?? 0
      const { amount: amt, anchor: a, colors: cs, songId: sid } = params.current

      // 播放位置往回跳（拖动/重播）时重新对齐拍点游标
      const energy = currentEnergy(sid)
      if (lastT < 0 || t < lastT - 0.05) {
        bi = 0
        rings = []
        if (energy) while (bi < energy.beats.length && energy.beats[bi] <= t) bi++
      }
      lastT = t

      if (energy && energy.beats.length) {
        while (bi < energy.beats.length && energy.beats[bi] <= t) {
          const bt = energy.beats[bi]
          // 只有在刚过去 120ms 内才算「刚发生」，避免跳转后一次性刷一堆
          if (t - bt < 0.12 && amt > 0.01 && rings.length < 6) {
            const hue = cs[(rings.length + bi) % Math.max(1, cs.length)] || '#ffffff'
            rings.push({ born: t, x: a.x, y: a.y, hue })
          }
          bi++
        }
      }

      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, W, H)
      const min = Math.min(W, H)
      ctx.globalCompositeOperation = 'lighter'
      rings = rings.filter((r) => t - r.born < LIFE)
      for (const r of rings) {
        const p = Math.max(0, (t - r.born) / LIFE)
        const rad = min * (0.06 + p * 0.36)
        const alpha = (1 - p) * (1 - p) * 0.5 * amt
        if (alpha < 0.01) continue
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
