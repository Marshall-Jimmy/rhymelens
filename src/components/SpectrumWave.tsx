/**
 * 实时频谱波浪
 *
 * 数据来自 wavesurfer 已解码的 PCM：按当前播放位置取 2048 个采样，
 * 加 Hann 窗做 FFT，取对数分布的频带能量，平滑后画成上下镜像的波浪。
 *
 * 为什么不用 AnalyserNode：wavesurfer 内部已经占用了 audio 元素的
 * MediaElementSource，再建一个会抛 InvalidStateError；而且用 PCM 窗口
 * 可以做到「暂停/拖动时也显示该位置的频谱」，比抓实时输出更稳。
 */
import { dprCap, frameDue } from '../core/perf/frameLoop'
import { useEffect, useRef } from 'react'
import { wave } from '../state/wave'
import { usePlayer } from '../state/player'

const FFT_SIZE = 2048
const BANDS = 40
const reduceMotion = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** 原地 radix-2 FFT（输入实部/虚部，长度必须是 2 的幂） */
function fft(re: Float32Array, im: Float32Array) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      let t = re[i]
      re[i] = re[j]
      re[j] = t
      t = im[i]
      im[i] = im[j]
      im[j] = t
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len
    const wr = Math.cos(ang)
    const wi = Math.sin(ang)
    for (let i = 0; i < n; i += len) {
      let cr = 1
      let ci = 0
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k]
        const ui = im[i + k]
        const jr = re[i + k + len / 2]
        const ji = im[i + k + len / 2]
        const vr = jr * cr - ji * ci
        const vi = jr * ci + ji * cr
        re[i + k] = ur + vr
        im[i + k] = ui + vi
        re[i + k + len / 2] = ur - vr
        im[i + k + len / 2] = ui - vi
        const ncr = cr * wr - ci * wi
        ci = cr * wi + ci * wr
        cr = ncr
      }
    }
  }
}

export default function SpectrumWave({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const smooth = useRef<Float32Array>(new Float32Array(BANDS))
  const peak = useRef<Float32Array>(new Float32Array(BANDS))

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const still = reduceMotion()
    let raf = 0
    let last = 0
    let cssW = 0
    let cssH = 0

    const resize = () => {
      const dpr = dprCap()
      const r = canvas.getBoundingClientRect()
      cssW = Math.max(1, r.width)
      cssH = Math.max(1, r.height)
      canvas.width = Math.round(cssW * dpr)
      canvas.height = Math.round(cssH * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }

    /** 从解码后的 PCM 里算当前时刻的频带能量（0~1） */
    const analyse = (): Float32Array | null => {
      const ws = wave.instance
      const buf = ws?.getDecodedData?.()
      if (!ws || !buf) return null
      const ch = buf.getChannelData(0)
      const sr = buf.sampleRate
      const t = ws.getCurrentTime()
      const start = Math.max(0, Math.min(ch.length - FFT_SIZE, Math.floor(t * sr)))
      if (start < 0) return null

      const re = new Float32Array(FFT_SIZE)
      const im = new Float32Array(FFT_SIZE)
      for (let i = 0; i < FFT_SIZE; i++) {
        // Hann 窗，减少频谱泄漏
        const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1))
        re[i] = (ch[start + i] || 0) * w
      }
      fft(re, im)

      // 对数分频：低频密、高频疏，视觉上更接近人耳
      const out = new Float32Array(BANDS)
      const nyq = sr / 2
      for (let b = 0; b < BANDS; b++) {
        const f0 = 30 * Math.pow(nyq / 30, b / BANDS)
        const f1 = 30 * Math.pow(nyq / 30, (b + 1) / BANDS)
        let i0 = Math.floor((f0 / nyq) * (FFT_SIZE / 2))
        let i1 = Math.floor((f1 / nyq) * (FFT_SIZE / 2))
        i0 = Math.max(1, Math.min(FFT_SIZE / 2 - 1, i0))
        i1 = Math.max(i0 + 1, Math.min(FFT_SIZE / 2, i1))
        let sum = 0
        for (let i = i0; i < i1; i++) sum += Math.hypot(re[i], im[i])
        const avg = sum / (i1 - i0)
        // 压缩动态范围，让弱频段也看得见
        out[b] = Math.min(1, Math.pow(avg / 90, 0.62))
      }
      return out
    }

    const draw = (now: number) => {
      const w = cssW
      const h = cssH
      const mid = h * 0.58
      ctx.clearRect(0, 0, w, h)

      const target = analyse()
      const sm = smooth.current
      const pk = peak.current
      if (target) {
        for (let i = 0; i < BANDS; i++) {
          // 上升快、回落慢：跳动更有生命力
          const v = target[i]
          sm[i] = v > sm[i] ? sm[i] * 0.35 + v * 0.65 : sm[i] * 0.88 + v * 0.12
          pk[i] = Math.max(pk[i] * 0.965, sm[i])
        }
      } else {
        for (let i = 0; i < BANDS; i++) {
          sm[i] *= 0.9
          pk[i] *= 0.94
        }
      }

      // 用左右对称的平滑曲线画「波浪」：中间低、两端收
      const pts: { x: number; y: number }[] = []
      for (let i = 0; i < BANDS; i++) {
        const x = (i / (BANDS - 1)) * w
        const edge = 0.35 + 0.65 * Math.sin((i / (BANDS - 1)) * Math.PI) ** 0.5 // 轻微收边，波浪贯穿全宽
        const amp = sm[i] * h * 0.62 * edge
        pts.push({ x, y: mid - amp })
      }

      const paint = (fill: string | CanvasGradient, line: string) => {
        ctx.beginPath()
        ctx.moveTo(pts[0].x, mid)
        // 上半：用二次曲线穿过每个点
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i]
          const b = pts[i + 1]
          ctx.quadraticCurveTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2)
        }
        ctx.lineTo(w, mid)
        // 下半镜像
        for (let i = pts.length - 1; i > 0; i--) {
          const a = pts[i]
          const b = pts[i - 1]
          ctx.quadraticCurveTo(a.x, mid + (mid - a.y), (a.x + b.x) / 2, mid + (mid - (a.y + b.y) / 2))
        }
        ctx.closePath()
        ctx.fillStyle = fill
        ctx.fill()
        ctx.strokeStyle = line
        ctx.lineWidth = 1
        ctx.stroke()
      }

      // 渐变取封面色（Background 写进根节点的 --cover-1/2），没有就用韵色
      const rootStyle = getComputedStyle(document.documentElement)
      const c1 = rootStyle.getPropertyValue('--cover-1').trim() || '#ff4d5e'
      const c2 = rootStyle.getPropertyValue('--cover-2').trim() || '#a98bff'
      const g = ctx.createLinearGradient(0, 0, w, 0)
      g.addColorStop(0, `${c1}22`)
      g.addColorStop(0.5, `${c2}55`)
      g.addColorStop(1, `${c1}22`)

      ctx.shadowColor = `${c2}66`
      ctx.shadowBlur = 12
      paint(g, `${c2}99`)
      ctx.shadowBlur = 0

      // 峰值点：细小的亮点，增加层次
      ctx.fillStyle = `${c2}bb`
      for (let i = 0; i < BANDS; i += 4) {
        const edge = 0.35 + 0.65 * Math.sin((i / (BANDS - 1)) * Math.PI) ** 0.5
        const y = mid - pk[i] * h * 0.62 * edge
        ctx.fillRect((i / (BANDS - 1)) * w - 0.5, y, 1, 1)
      }
    }

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      // 30fps 足够；暂停时降到 ~10fps，省电
      const playing = usePlayer.getState().playing
      const gap = playing ? 33 : 100
      if (!frameDue('spectrum', now, last, gap)) return
      last = now
      draw(now)
    }

    resize()
    if (still) {
      // 减少动效：画一次静态波形（用整首的平均频谱）
      draw(0)
    } else {
      raf = requestAnimationFrame(loop)
    }

    const onResize = () => {
      resize()
      draw(performance.now())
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
  }, [])

  return <canvas ref={ref} className={className ?? 'spectrum-canvas'} aria-hidden />
}
