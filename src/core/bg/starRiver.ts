/**
 * 星河流（粒子层）
 *
 * 参考 Mineradio 的 lyrics star-river 参数：粒子分 5 条「车道」横向流动，
 * 每条带上自己的正弦曲线、深度与呼吸，两端用 smoothstep 淡出，
 * 亮度再叠一层慢速脉冲。那边是 WebGL shader + 420 个粒子，
 * 这里用 2D canvas + 预渲染光点贴图，150 个足够，30fps 几乎不占 CPU。
 *
 * 同一份绘制函数给屏幕和导出共用，保证成片和预览一致。
 */
import { hexRgb } from './palette'

export type StarParticle = {
  seed: number
  /** 0~1，车道 + 车道内位置 */
  lane: number
  /** 0~1，越靠近 1 越靠前（更大更亮） */
  depth: number
  /** 用哪个调色板颜色 */
  tone: number
}

/** 固定的伪随机：同一个 seed 每次刷新都长一样，不会突然重排 */
function hash(n: number): number {
  const x = Math.sin(n * 12.9898) * 43758.5453123
  return x - Math.floor(x)
}

export function buildStars(count: number, salt = 1): StarParticle[] {
  const out: StarParticle[] = []
  for (let i = 0; i < count; i++) {
    const s = i * 7.13 + salt * 31.7
    out.push({
      seed: hash(s) * 1000,
      lane: hash(s + 1.7),
      depth: hash(s + 3.3),
      tone: hash(s + 5.9),
    })
  }
  return out
}

const DOT_CACHE = new Map<string, HTMLCanvasElement>()

/** 一个中心亮、边缘透明的光点；按颜色缓存，避免每帧建渐变 */
function dot(color: string): HTMLCanvasElement | null {
  const hit = DOT_CACHE.get(color)
  if (hit) return hit
  const size = 48
  const cv = document.createElement('canvas')
  cv.width = size
  cv.height = size
  const c = cv.getContext('2d')
  if (!c) return null
  const g = c.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  // 往白里提亮一大截：封面色直接当光点会像灰尘，提亮后才是「星光」，
  // 但保留一点原来的色相，整层仍然属于这首歌
  const mix = 0.62
  const light = (v: number) => Math.round(v * (1 - mix) + 232 * mix)
  const [r, gg, b] = hexRgb(color).split(',').map(Number).map(light)
  g.addColorStop(0, `rgba(255,255,255,0.98)`)
  g.addColorStop(0.28, `rgba(${r},${gg},${b},0.9)`)
  g.addColorStop(1, `rgba(${r},${gg},${b},0)`)
  c.fillStyle = g
  c.fillRect(0, 0, size, size)
  DOT_CACHE.set(color, cv)
  return cv
}

const smoothstep = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/**
 * 画一层星河流。
 * @param W/H 逻辑尺寸（调用方负责把 ctx 缩放到设备像素比）
 * @param colors 取色结果，通常 [主色, 副色, 高光色]
 * @param amount 0~1 强度
 */
export function drawStars(
  ctx: CanvasRenderingContext2D,
  stars: StarParticle[],
  t: number,
  W: number,
  H: number,
  colors: string[],
  amount: number,
) {
  if (amount <= 0.001 || !stars.length) return
  const shades = [colors[1] || colors[0] || '#9cffdf', colors[2] || colors[0] || '#fff7d2']
  const base = Math.min(W, H)
  const lanes = 5

  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  for (let i = 0; i < stars.length; i++) {
    const p = stars[i]
    const band = Math.floor(p.lane * lanes)
    const laneLocal = p.lane * lanes - band
    const speed = 0.03 + hash(p.seed * 1.71) * 0.055 + band * 0.005
    const flow = (hash(p.seed * 2.13) + t * speed) % 1
    const x = (flow - 0.5) * W * (1.08 + hash(p.seed * 5.1) * 0.18)
    const curve = Math.sin(flow * Math.PI * 2 * (0.92 + hash(p.seed * 4) * 0.46) + p.seed * 0.071 + t * 0.34)
    const breath = Math.sin(t * (0.42 + hash(p.seed * 6.9) * 0.42) + p.seed * 0.093)
    const y =
      (band - (lanes - 1) / 2) * H * 0.135 +
      curve * H * (0.2 + hash(p.seed * 9) * 0.18) +
      (laneLocal - 0.5) * H * 0.16 +
      breath * H * 0.1

    const edge = smoothstep(0, 0.18, flow) * (1 - smoothstep(0.82, 1, flow))
    const pulse = 0.62 + 0.38 * Math.sin(t * (0.9 + hash(p.seed * 8) * 0.7) + p.seed)
    const alpha = edge * pulse * amount * (0.34 + p.depth * 0.72)
    if (alpha < 0.01) continue

    const size = base * (0.005 + p.depth * 0.0095)
    const img = dot(p.tone > 0.5 ? shades[1] : shades[0])
    if (!img) continue
    ctx.globalAlpha = Math.min(1, alpha)
    ctx.drawImage(img, W / 2 + x - size / 2, H / 2 + y - size / 2, size, size)
  }
  ctx.restore()
}
