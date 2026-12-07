import { dprCap, frameDue } from '../core/perf/frameLoop'
/**
 * 星河流的背景层。
 * 只负责开一块低分辨率画布、按 30fps 调 `drawStars`，绘制逻辑与导出共用一份。
 */
import { useEffect, useMemo, useRef } from 'react'
import { buildStars, drawStars } from '../core/bg/starRiver'
import { wave } from '../state/wave'

const reduceMotion = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

export default function StarRiver({
  colors,
  amount,
}: {
  colors: string[]
  /** 0~1 */
  amount: number
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const stars = useMemo(() => buildStars(220, 7), [])
  const params = useRef({ colors, amount })
  params.current = { colors, amount }

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const still = reduceMotion()

    let raf = 0
    let last = 0
    let dpr = 1

    const resize = () => {
      dpr = dprCap()
      // 半分辨率足够：光点本身是柔和的高斯形状，放大不会糊
      canvas.width = Math.max(320, Math.round((window.innerWidth * dpr) / 2))
      canvas.height = Math.max(180, Math.round((window.innerHeight * dpr) / 2))
    }

    const draw = (t: number) => {
      const { colors: cs, amount: amt } = params.current
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      drawStars(ctx, stars, t, canvas.width, canvas.height, cs, amt)
    }

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      if (!frameDue('stars', now, last, 33)) return
      last = now
      const t = wave.instance?.getCurrentTime?.() ?? now / 1000
      draw(t)
    }

    resize()
    if (still) {
      draw(6)
    } else {
      raf = requestAnimationFrame(loop)
    }

    const onResize = () => {
      resize()
      draw(wave.instance?.getCurrentTime?.() ?? 0)
    }
    window.addEventListener('resize', onResize)
    const onVis = () => {
      if (document.hidden) {
        cancelAnimationFrame(raf)
        raf = 0
      } else if (!still && !raf) {
        last = performance.now()
        raf = requestAnimationFrame(loop)
      }
    }
    document.addEventListener('visibilitychange', onVis)

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', onResize)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [stars])

  return <canvas ref={ref} className="star-river" aria-hidden />
}
