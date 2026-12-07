/**
 * 流体 / 极光背景
 *
 * 做法：在一个低分辨率 canvas（约 1/4 窗口）上画多个径向渐变色斑，
 * 缓慢漂移 + 呼吸，再用 CSS 模糊放大到全屏。GPU 只需要模糊一张小图，
 * 比全分辨率实时滤镜便宜一个量级，也不会和歌词舞台抢帧。
 *
 * canvas 是**透明底**的：下面压着封面结构层，色光叠在它上面，
 * 所以「流体」看起来是从封面里透出来的光，而不是另一套配色。
 */
import { frameDue } from '../core/perf/frameLoop'
import { useEffect, useRef } from 'react'

export type FlowMode = 'flow' | 'aurora'

type Blob = {
  /** 颜色权重：主色 1，副色依次递减 */
  weight: number
  /** 基础位置（0~1 归一化） */
  bx: number
  by: number
  /** 漂移振幅 */
  ax: number
  ay: number
  /** 相位 */
  px: number
  py: number
  /** 半径（相对短边） */
  r: number
  /** 半径呼吸幅度 */
  breathe: number
  color: string
}

const reduceMotion = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** 把 hex 转成 rgba 字符串，方便控制透明度 */
function rgba(hex: string, alpha: number): string {
  const h = hex.replace('#', '')
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h
  const n = parseInt(full, 16)
  if (!Number.isFinite(n)) return `rgba(120,140,255,${alpha})`
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`
}

function buildBlobs(colors: string[], mode: FlowMode): Blob[] {
  const palette = colors.length ? colors : ['#4a6cff', '#a44bff', '#ff4d7d', '#3fd3c6']
  const count = mode === 'flow' ? 9 : 4
  const out: Blob[] = []
  for (let i = 0; i < count; i++) {
    const c = palette[i % palette.length]
    // 用确定的伪随机，保证每次刷新布局一致（不会突然重排）
    const seed = (i * 2654435761) >>> 0
    const rnd = (k: number) => ((seed >> (k * 5)) & 255) / 255
    // 黄金角铺点：色斑在画面上分布均匀，不会全挤在一侧
    const golden = 2.399963
    const ang = i * golden + rnd(1) * 0.6
    const rad = 0.16 + 0.34 * Math.sqrt((i + 0.5) / count)
    out.push({
      bx: 0.5 + Math.cos(ang) * rad * 1.15,
      by: 0.5 + Math.sin(ang) * rad,
      ax: 0.08 + rnd(3) * 0.12,
      ay: 0.06 + rnd(4) * 0.1,
      px: rnd(5) * Math.PI * 2,
      py: rnd(6) * Math.PI * 2,
      r: (mode === 'flow' ? 0.4 : 0.32) + rnd(7) * 0.24,
      breathe: 0.18 + rnd(0) * 0.14,
      color: c,
      // 第 1 个颜色（封面主色）权重最高，后面的逐步退到背景
      weight: 1 - (i / count) * 0.55,
    })
  }
  return out
}

export default function FlowBackground({
  colors,
  mode,
  speed,
  intensity,
}: {
  colors: string[]
  mode: FlowMode
  /** 0.2 ~ 2 */
  speed: number
  /** 0.4 ~ 1.4 */
  intensity: number
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // 用 ref 存最新参数，避免每改一次滑杆就重建 rAF
  const params = useRef({ colors, mode, speed, intensity })
  params.current = { colors, mode, speed, intensity }

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const blobs = buildBlobs(colors, mode)
    let raf = 0
    let last = 0
    let elapsed = 0
    const still = reduceMotion()

    const resize = () => {
      // 低分辨率：短边约 260px，足够被模糊成大色块
      const w = Math.max(160, Math.round(window.innerWidth / 5))
      const h = Math.max(120, Math.round(window.innerHeight / 5))
      canvas.width = w
      canvas.height = h
    }

    const draw = (now: number) => {
      const w = canvas.width
      const h = canvas.height
      const { speed: sp, intensity: it, mode: md } = params.current
      const min = Math.min(w, h)

      // 透明底：让下面的封面结构层透上来
      ctx.globalCompositeOperation = 'source-over'
      ctx.clearRect(0, 0, w, h)

      // 色斑叠加：
      // flow 用 lighter（加色混合）产生"液体搅动"的融合感；
      // aurora 用 screen 让颜色更轻薄，像极光。
      ctx.globalCompositeOperation = md === 'flow' ? 'lighter' : 'screen'

      for (let i = 0; i < blobs.length; i++) {
        const b = blobs[i]
        const t = elapsed * sp
        const x = (b.bx + Math.sin(t * 0.42 + b.px) * b.ax) * w
        const y = (b.by + Math.cos(t * 0.34 + b.py) * b.ay) * h
        const r = b.r * min * (1 + Math.sin(t * 0.55 + b.px) * b.breathe) * (md === 'aurora' ? 1.25 : 1)

        const alpha = (md === 'flow' ? 0.84 : 0.5) * it * b.weight
        const grad = ctx.createRadialGradient(x, y, 0, x, y, Math.max(1, r))
        grad.addColorStop(0, rgba(b.color, alpha))
        grad.addColorStop(0.55, rgba(b.color, alpha * 0.42))
        grad.addColorStop(1, rgba(b.color, 0))
        ctx.fillStyle = grad
        ctx.beginPath()
        ctx.arc(x, y, r, 0, Math.PI * 2)
        ctx.fill()
      }

      // 极光：三条不同高度、不同相位的弧形光带，结构上明显区别于流体色斑
      if (md === 'aurora') {
        ctx.globalCompositeOperation = 'screen'
        const bands = [
          { y: 0.28, h: 0.2, c: colors[0] || '#4a6cff', a: 0.34, ph: 0 },
          { y: 0.44, h: 0.16, c: colors[1] || '#a44bff', a: 0.26, ph: 1.7 },
          { y: 0.62, h: 0.24, c: colors[2] || '#3fd3c6', a: 0.22, ph: 3.4 },
        ]
        for (const b of bands) {
          const cy = (b.y + Math.sin(elapsed * sp * 0.22 + b.ph) * 0.06) * h
          const bh = b.h * h
          const g = ctx.createLinearGradient(0, cy - bh, w, cy + bh)
          // 两端透明、中间一道亮边，形成"光幕"的观感
          g.addColorStop(0, rgba(b.c, 0))
          g.addColorStop(0.28, rgba(b.c, b.a * it * 0.7))
          g.addColorStop(0.5, rgba(b.c, b.a * it))
          g.addColorStop(0.72, rgba(b.c, b.a * it * 0.6))
          g.addColorStop(1, rgba(b.c, 0))
          ctx.fillStyle = g
          // 用椭圆弧带 + 轻微倾斜，比矩形更接近极光
          ctx.save()
          ctx.translate(w / 2, cy)
          ctx.rotate(Math.sin(elapsed * sp * 0.12 + b.ph) * 0.05)
          ctx.beginPath()
          ctx.ellipse(0, 0, w * 0.72, bh, 0, 0, Math.PI * 2)
          ctx.fill()
          ctx.restore()
        }
      }

      // 暗角（vignette）而不是整体压暗：中间保留流体色彩，四周收边
      ctx.globalCompositeOperation = 'source-over'
      const vig = ctx.createRadialGradient(w * 0.5, h * 0.46, min * 0.2, w * 0.5, h * 0.46, min * 0.95)
      vig.addColorStop(0, 'rgba(6,7,12,0.02)')
      vig.addColorStop(0.68, 'rgba(6,7,12,0.14)')
      vig.addColorStop(1, 'rgba(6,7,12,0.42)')
      ctx.fillStyle = vig
      ctx.fillRect(0, 0, w, h)

      ctx.globalCompositeOperation = 'source-over'
    }

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      // 限到约 30fps：这类慢速背景不需要 60fps，省一半功耗
      if (!frameDue('flow', now, last, 33)) return
      const dt = Math.min(0.12, (now - last) / 1000 || 0.016)
      last = now
      elapsed += dt
      draw(now)
    }

    resize()
    if (still) {
      elapsed = 2
      draw(0)
    } else {
      raf = requestAnimationFrame(loop)
    }

    const onResize = () => {
      resize()
      draw(performance.now())
    }
    window.addEventListener('resize', onResize)
    // 页面隐藏时停掉，回来再继续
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
  }, [colors.join(','), mode])

  return <canvas ref={canvasRef} className="flow-canvas" aria-hidden />
}
