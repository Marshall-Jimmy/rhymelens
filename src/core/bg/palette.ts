/**
 * 封面取色：把封面缩到 32×32，按色相分桶挑出主色，
 * 供流体 / 极光背景使用。结果按 URL 缓存，跨曲目切换不重复计算。
 */

export type CoverPalette = {
  /** 从封面采到的主色，通常 3~5 个，已按面积排序 */
  colors: string[]
  /** 最突出的一个颜色，用于单色背景/边框呼应 */
  dominant: string
  /** cover = 真的从封面色相采到；fallback = 封面无彩色，用明度推导的灰调 */
  source: 'cover' | 'fallback'
  /**
   * 封面上最亮那一块的位置与颜色（归一化到封面 0~1 坐标）。
   * 用来把背景光晕钉在「封面真正亮的地方」——光从画面里透出来，
   * 而不是永远从左上角打一盏固定的灯。
   */
  bright?: { x: number; y: number; color: string }
}

const CACHE = new Map<string, CoverPalette>()
const LS_PREFIX = 'rhymelens.covercolor.v2:'

function hashKey(url: string): string {
  let h = 2166136261
  for (let i = 0; i < url.length; i++) {
    h ^= url.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(36)
}

function toHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`
}

/** 取色结果往往偏暗偏灰，直接铺背景会「脏」。
 *  这里把亮度和饱和度提到适合做渲染背景的区间，同时保留色相。 */
function hslBoost(r: number, g: number, b: number): string {
  const [h, s, l] = rgbToHsl(r, g, b)
  // 亮度控制在 0.46~0.62，饱和度至少 0.58
  const nl = Math.max(0.4, Math.min(0.56, 0.34 + l * 0.42))
  const ns = Math.max(0.46, Math.min(0.82, s * 1.12))
  // hsl → rgb
  const c = (1 - Math.abs(2 * nl - 1)) * ns
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = nl - c / 2
  let rr = 0
  let gg = 0
  let bb = 0
  if (h < 60) [rr, gg, bb] = [c, x, 0]
  else if (h < 120) [rr, gg, bb] = [x, c, 0]
  else if (h < 180) [rr, gg, bb] = [0, c, x]
  else if (h < 240) [rr, gg, bb] = [0, x, c]
  else if (h < 300) [rr, gg, bb] = [x, 0, c]
  else [rr, gg, bb] = [c, 0, x]
  return toHex((rr + m) * 255, (gg + m) * 255, (bb + m) * 255)
}

/** 直接按 hsl 生成 hex（fallback 用，不经过 rgb 取色） */
function hslBoost2(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l - c / 2
  let rr = 0
  let gg = 0
  let bb = 0
  if (h < 60) [rr, gg, bb] = [c, x, 0]
  else if (h < 120) [rr, gg, bb] = [x, c, 0]
  else if (h < 180) [rr, gg, bb] = [0, c, x]
  else if (h < 240) [rr, gg, bb] = [0, x, c]
  else if (h < 300) [rr, gg, bb] = [x, 0, c]
  else [rr, gg, bb] = [c, 0, x]
  return toHex((rr + m) * 255, (gg + m) * 255, (bb + m) * 255)
}

/** 把颜色转成 hsl，便于按色相分桶 */
function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  const d = max - min
  if (!d) return [0, 0, l]
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = 0
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6
  else if (max === gn) h = ((bn - rn) / d + 2) / 6
  else h = ((rn - gn) / d + 4) / 6
  return [h * 360, s, l]
}

/** 加载图片；跨域时加 anonymous，失败返回 null */
function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    const timer = window.setTimeout(() => resolve(null), 8000)
    img.onload = () => {
      window.clearTimeout(timer)
      resolve(img)
    }
    img.onerror = () => {
      window.clearTimeout(timer)
      resolve(null)
    }
    img.src = url
  })
}

/** 真正的取色实现：缩图 → 过滤过暗/过灰 → 色相分桶 → 取每桶代表色 */
function analyze(img: HTMLImageElement): CoverPalette | null {
  try {
    const N = 32
    const canvas = document.createElement('canvas')
    canvas.width = N
    canvas.height = N
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.drawImage(img, 0, 0, N, N)
    const { data } = ctx.getImageData(0, 0, N, N)

    type Bucket = { weight: number; r: number; g: number; b: number }
    const buckets = new Map<number, Bucket>()

    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3]
      if (a < 180) continue // 透明像素不算
      const r = data[i]
      const g = data[i + 1]
      const b = data[i + 2]
      const [h, s, l] = rgbToHsl(r, g, b)
      // 剔除过暗、过亮、灰（没有色相，做背景很脏）
      if (l < 0.1 || l > 0.92) continue
      if (s < 0.14) continue
      const key = Math.floor(h / 24) // 15 个 24° 色相桶
      const w = 1 + s * 2 // 越鲜艳权重越高
      const bucket = buckets.get(key) ?? { weight: 0, r: 0, g: 0, b: 0 }
      // 权重必须一致参与颜色和计数，否则算出来的颜色会明显偏暗
      bucket.weight += w
      bucket.r += r * w
      bucket.g += g * w
      bucket.b += b * w
      buckets.set(key, bucket)
    }

    const ranked = [...buckets.entries()]
      .sort((a, b) => b[1].weight - a[1].weight)
      .slice(0, 5)
      .map(([, v]) =>
        // 按同一个权重做加权平均
        hslBoost(v.r / v.weight, v.g / v.weight, v.b / v.weight),
      )

    // 高光锚点：最亮的那一小撮像素在哪儿、是什么颜色。
    // 背景光晕照这个位置打，视觉上就是「封面本身在发光」。
    const lums: { i: number; v: number }[] = []
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 180) continue
      lums.push({ i, v: data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114 })
    }
    lums.sort((a, b) => b.v - a.v)
    const take = Math.min(lums.length, Math.max(8, Math.floor(lums.length * 0.06)))
    let bx = 0
    let by = 0
    let br = 0
    let bg2 = 0
    let bb = 0
    for (let k = 0; k < take; k++) {
      const { i } = lums[k]
      bx += (i / 4) % N
      by += Math.floor(i / 4 / N)
      br += data[i]
      bg2 += data[i + 1]
      bb += data[i + 2]
    }
    const bright =
      take > 0 && lums[0].v > 70
        ? {
            x: bx / take / (N - 1),
            y: by / take / (N - 1),
            color: hslBoost(br / take, bg2 / take, bb / take),
          }
        : undefined

    if (!ranked.length) {
      // 黑白 / 极低饱和封面：采不到色相，但也不能退回与封面无关的固定色。
      // 用整张图的平均明度推一组低饱和冷调，视觉上仍属于这张封面。
      let sumR = 0
      let sumG = 0
      let sumB = 0
      let npx = 0
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 180) continue
        sumR += data[i]
        sumG += data[i + 1]
        sumB += data[i + 2]
        npx++
      }
      const lum = npx ? (sumR / npx * 0.299 + sumG / npx * 0.587 + sumB / npx * 0.114) / 255 : 0.4
      // 亮封面给浅灰蓝，暗封面给深蓝灰
      // 灰调也要能看见：亮度落在 0.46~0.66，带一点冷蓝，接近电影灰
      const base = lum > 0.55 ? 0.64 : 0.48
      const tone = (l2: number, sat = 0.1) => hslBoost2(212, sat, Math.max(0.3, Math.min(0.72, l2)))
      return {
        colors: [tone(base, 0.2), tone(base * 0.82, 0.24), tone(base * 1.12, 0.14)],
        dominant: tone(base, 0.2),
        source: 'fallback',
      }
    }
    return { colors: ranked, dominant: ranked[0], source: 'cover', bright }
  } catch {
    // 跨域未授权 / 画布被污染都会走这里
    return null
  }
}

/** hex → "r,g,b"，给 CSS 的 rgba(var(--x), a) 用 */
export function hexRgb(hex: string): string {
  const h = (hex || '').replace('#', '')
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h
  const n = parseInt(full, 16)
  if (!Number.isFinite(n)) return '120,140,255'
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`
}

/** 压暗遮罩用的近黑色：以中性近黑为主、只染一点点主色。
 *  染多了暖色封面会变成一坨棕，看起来"脏"；染一点点才有整幅图同色的观感。 */
export function veilRgb(hex: string): string {
  const [r, g, b] = hexRgb(hex).split(',').map(Number)
  const mix = (base: number, v: number, floor: number) =>
    Math.round(base * 0.66 + Math.max(floor, v * 0.22) * 0.34)
  return [mix(6, r, 6), mix(6, g, 6), mix(9, b, 9)].join(',')
}

/** 同步版本：已经拿到图片对象时直接分析（导出路径用，不想等 Promise） */
export function paletteFromImage(img: HTMLImageElement): CoverPalette | null {
  return analyze(img)
}

/** 跨域封面走本地代理才能取色；同源封面直接读 */
export function coverSource(url: string | undefined | null): string {
  if (!url) return ''
  if (url.startsWith('/') || url.startsWith('data:') || url.startsWith('blob:')) return url
  if (/^https?:\/\//i.test(url)) return `/ne/cover?url=${encodeURIComponent(url)}`
  return url
}

/** 取封面主色；命中缓存直接返回 */
export async function coverPalette(url: string | undefined | null): Promise<CoverPalette | null> {
  if (!url) return null
  const cached = CACHE.get(url)
  if (cached) return cached

  const lsKey = LS_PREFIX + hashKey(url)
  try {
    const raw = localStorage.getItem(lsKey)
    if (raw) {
      const parsed = JSON.parse(raw) as CoverPalette
      if (parsed?.colors?.length) {
        CACHE.set(url, parsed)
        return parsed
      }
    }
  } catch {
    /* 忽略损坏的缓存 */
  }

  const img = await loadImage(url)
  const result = img ? analyze(img) : null

  if (result) {
    CACHE.set(url, result)
    try {
      localStorage.setItem(lsKey, JSON.stringify(result))
    } catch {
      /* 容量不足就只放内存 */
    }
  }
  return result
}

/** 缓存里同步取（用于首帧渲染，避免闪一下默认色） */
export function paletteSync(url: string | undefined | null): CoverPalette | null {
  if (!url) return null
  return CACHE.get(url) ?? null
}
