/**
 * 歌词舞台内的特效层。
 *
 * 为什么不在背景层做：`.lyric-stage` 是一块 `backdrop-filter` 玻璃，覆盖了九成画面，
 * 放在背景里的东西会被糊掉 + 压暗，等于白做。所以背板 / 涟漪 / 节拍闪光
 * 都放进舞台内部：在玻璃之上、歌词之下，这里是真正「被看见」的位置。
 */
import { useEffect, useRef } from 'react'
import { hexRgb } from '../core/bg/palette'
import { currentEnergy } from '../core/audio/energy'
import { rippleSeeds } from '../core/bg/ripple'
import { wave } from '../state/wave'

const reduceMotion = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

type Ring = { born: number; x: number; y: number; color: string; strength: number }
const LIFE = 1.5

export default function StageFx({
  cover,
  plate,
  ripple,
  colors: cs,
  songId,
  anchor,
}: {
  cover?: string
  /** 背板强度 0~1 */
  plate: number
  /** 涟漪强度 0~1 */
  ripple: number
  colors: string[]
  songId: string
  /** 涟漪圆心（舞台内 0~1） */
  anchor: { x: number; y: number }
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const params = useRef({ ripple, colors: cs, songId, anchor })
  params.current = { ripple, colors: cs, songId, anchor }

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    if (reduceMotion()) return

    let raf = 0
    let last = 0
    let bi = 0
    let prevT = -1
    let rings: Ring[] = []
    let W = 0
    let H = 0

    const resize = () => {
      const box = canvas.parentElement?.getBoundingClientRect()
      const w = Math.max(240, Math.round((box?.width || 800) / 2))
      const h = Math.max(140, Math.round((box?.height || 480) / 2))
      if (w === W && h === H) return
      W = w
      H = h
      canvas.width = w
      canvas.height = h
    }

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      if (now - last < 33) return
      last = now
      const t = wave.instance?.getCurrentTime?.() ?? 0
      const { ripple: amt, colors, songId: sid, anchor: a } = params.current
      const energy = currentEnergy(sid)

      if (energy) {
        if (t < prevT - 0.05) {
          bi = 0
          rings = []
        }
        while (bi < energy.beats.length && energy.beats[bi] <= t) {
          const bt = energy.beats[bi]
          if (t - bt < 0.14 && amt > 0.01 && rings.length < 6) {
            const fi = Math.min(energy.level.length - 1, Math.max(0, Math.round(bt * energy.frameRate)))
            const bass = energy.level[fi] || 0
            const seeds = rippleSeeds(bi, a, bass)
            for (let k = 0; k < seeds.length && rings.length < 6; k++) {
              const seed = seeds[k]
              rings.push({
                born: t,
                x: seed.x,
                y: seed.y,
                strength: seed.strength,
                color: colors[(bi + k) % Math.max(1, colors.length)] || '#ffffff',
              })
            }
          }
          bi++
        }
      }
      prevT = t

      if (W && H) {
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.clearRect(0, 0, W, H)
        ctx.globalCompositeOperation = 'lighter'
        rings = rings.filter((r) => t - r.born < LIFE)
        const min = Math.min(W, H)
        for (const r of rings) {
          const p = Math.max(0, (t - r.born) / LIFE)
          const rad = min * (0.04 + p * 0.46) * (0.8 + r.strength * 0.28)
          const alpha = (1 - p) * (1 - p) * 0.42 * amt * Math.min(1.25, r.strength)
          if (alpha < 0.01) continue
          const cx = r.x * W
          const cy = r.y * H
          const [cr, cg, cb] = hexRgb(r.color).split(',').map(Number)
          const g = ctx.createRadialGradient(cx, cy, rad * 0.62, cx, cy, rad)
          g.addColorStop(0, `rgba(${cr},${cg},${cb},0)`)
          g.addColorStop(0.85, `rgba(${cr},${cg},${cb},${alpha})`)
          g.addColorStop(1, `rgba(${cr},${cg},${cb},0)`)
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
    const ro = new ResizeObserver(resize)
    if (canvas.parentElement) ro.observe(canvas.parentElement)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
    }
  }, [])

  return (
    <>
      {plate > 0.01 && cover && (
        <div
          className="stage-plate"
          style={{ backgroundImage: `url("${cover}")`, ['--plate-op' as string]: String(plate) }}
        />
      )}
      {ripple > 0.01 && <canvas ref={canvasRef} className="stage-ripples" aria-hidden />}
      <div className="stage-flash" />
    </>
  )
}
