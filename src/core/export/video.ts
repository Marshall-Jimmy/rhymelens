import type { Mark, Song } from '../lyrics/types'
import type { Preset } from '../preset/types'
import { paletteFromImage, veilRgb, hexRgb } from '../bg/palette'
import { ART_ZOOM, coverToScreen } from '../bg/geom'
import { rippleSeeds } from '../bg/ripple'
import { charTimesFor, litCountFor } from '../lyrics/clock'
import { createSettler } from './settle'
import { setHeavyTask } from '../perf/frameLoop'
import { graphemes, spanToGraphemes } from '../lyrics/textSpan'
import { cameraAt } from '../bg/camera'
import { buildStars, drawStars } from '../bg/starRiver'
import { energyFor, beatAt } from '../audio/energy'
import { wave } from '../../state/wave'
import { audioUrlFor } from '../import/netease'

export type RenderOpts = {
  song: Song
  preset: Preset
  /** 每行的最终染色（已合并手动覆盖） */
  marks: Mark[][]
  /** 行尾标签文字，null 表示不显示 */
  tags: (string | null)[]
  /** 歌词整体偏移 */
  offset: number
  /** 开始/结束秒；不填则整首 */
  startAt?: number
  endAt?: number
  /** 编码档位 */
  codec?: CodecMode
  /** 是否把音频录进去 */
  withAudio?: boolean
}

export type ExportProgress = {
  phase: 'prepare' | 'recording' | 'done' | 'error'
  ratio: number
  message: string
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

/** 把 hex / rgba 颜色转成 canvas 可用的带 alpha 版本 */
function withAlpha(color: string, alpha: number): string {
  if (color.startsWith('#')) {
    const h = color.slice(1)
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h
    const n = parseInt(full, 16)
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`
  }
  if (color.startsWith('rgba')) return color.replace(/,\s*[\d.]+\)$/, `,${alpha})`)
  if (color.startsWith('rgb')) return color.replace('rgb(', 'rgba(').replace(')', `,${alpha})`)
  return color
}

/** 由字符串派生一组稳定随机色，保证「随机」模式在预览和导出时一致 */
function paletteFor(seed: string): string[] {  let h = 2166136261
  for (const ch of seed) {
    h ^= ch.charCodeAt(0)
    h = Math.imul(h, 16777619)
  }
  const hues: number[] = []
  for (let i = 0; i < 3; i++) {
    h = Math.imul(h ^ (h >>> 13), 1274126177)
    hues.push(Math.abs(h % 360))
  }
  return hues.map((hu) => `hsl(${hu} 82% 58%)`)
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

/** 找到当前行下标（与 LyricStage 的二分逻辑一致） */
function currentIndex(times: number[], t: number): number {
  if (!times.length) return -1
  let lo = 0
  let hi = times.length - 1
  let hit = 0
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (times[mid] <= t) {
      hit = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  return t < times[0] ? 0 : hit
}

/**
 * 封面柔光背景贴图（缓存）。
 *
 * 视觉规则必须和屏幕上的 Background.tsx 一致：
 *   结构层（轻度柔化的封面）+ 显影层（更清晰的 soft-light 原图）+ 高光位置的光晕 + 主色压暗遮罩。
 * 差别只在于这里是 canvas 实现，而且只算一次。
 */
const SPRITE_CACHE = new Map<string, HTMLCanvasElement>()

/** 取色只做一次：sprite 和星河流都要用，避免逐帧重算 32×32 采样 */
const PAL_CACHE = new Map<string, ReturnType<typeof paletteFromImage>>()

function coverPal(coverImg: HTMLImageElement) {
  const k = coverImg.currentSrc || coverImg.src || 'cover'
  if (!PAL_CACHE.has(k)) PAL_CACHE.set(k, paletteFromImage(coverImg))
  return PAL_CACHE.get(k) ?? null
}

/** 星河流的粒子表：确定性生成，导出和预览一致 */
let STAR_CACHE: ReturnType<typeof buildStars> | null = null
function starCache() {
  if (!STAR_CACHE) STAR_CACHE = buildStars(220, 7)
  return STAR_CACHE
}

function coverSprite(p: Preset, coverImg: HTMLImageElement, W: number, H: number) {
  const src = coverImg.currentSrc || coverImg.src || 'cover'
  const key = [
    src,
    W,
    H,
    p.bg.blur,
    p.bg.dim,
    p.bg.reveal,
    p.bg.glow ? 1 : 0,
    p.bg.colors.join(','),
  ].join('|')
  const hit = SPRITE_CACHE.get(key)
  if (hit) return hit

  const pal = coverPal(coverImg)
  const dominant = pal?.dominant || p.bg.colors[0] || '#4a6cff'
  const veil = veilRgb(dominant)

  const cv = document.createElement('canvas')
  cv.width = W
  cv.height = H
  const c = cv.getContext('2d')
  if (!c) return null

  c.fillStyle = '#07080c'
  c.fillRect(0, 0, W, H)

  // 封面按 cover 铺满后再放大 ART_ZOOM 倍，和 CSS 的 inset 算法一致
  const iw = coverImg.naturalWidth || coverImg.width || 1
  const ih = coverImg.naturalHeight || coverImg.height || 1
  const side = Math.max(W, H) * ART_ZOOM
  const s = side / Math.max(iw, ih)
  const dw = iw * s
  const dh = ih * s
  const dx = (W - dw) / 2
  const dy = (H - dh) / 2

  // 结构层：轻度柔化，保住构图
  c.save()
  c.filter = `blur(${Math.max(0, p.bg.blur)}px) saturate(0.98) brightness(0.74) contrast(1.02)`
  c.globalAlpha = 0.94
  c.drawImage(coverImg, dx, dy, dw, dh)
  c.restore()

  // 显影层：更小模糊的原图，soft-light 叠上去做一次 unsharp
  if (p.bg.reveal > 0.01) {
    c.save()
    c.globalCompositeOperation = 'soft-light'
    c.globalAlpha = Math.min(1, p.bg.reveal)
    c.filter = 'blur(9px) saturate(1.1) contrast(1.08)'
    c.drawImage(coverImg, dx, dy, dw, dh)
    c.restore()
  }

  // 光晕：钉在封面的高光位置
  if (p.bg.glow) {
    const [gx, gy] = pal?.bright
      ? coverToScreen(pal.bright.x, pal.bright.y, W, H)
      : [0.22, 0.14]
    const g1 = c.createRadialGradient(W * gx, H * gy, 0, W * gx, H * gy, W * 0.46)
    g1.addColorStop(0, withAlpha(pal?.bright?.color || dominant, 0.2))
    g1.addColorStop(1, 'rgba(0,0,0,0)')
    c.fillStyle = g1
    c.fillRect(0, 0, W, H)

    const g2 = c.createRadialGradient(
      W * (1 - gx), H * (1 - gy), 0, W * (1 - gx), H * (1 - gy), W * 0.5,
    )
    g2.addColorStop(0, withAlpha(dominant, 0.12))
    g2.addColorStop(1, 'rgba(0,0,0,0)')
    c.fillStyle = g2
    c.fillRect(0, 0, W, H)
  }

  // 遮罩：用主色压暗后的近黑，和背景同一色系
  const veilGrad = c.createLinearGradient(0, 0, 0, H)
  veilGrad.addColorStop(0, `rgba(${veil},0.44)`)
  veilGrad.addColorStop(0.3, `rgba(${veil},0.16)`)
  veilGrad.addColorStop(0.78, `rgba(${veil},0.5)`)
  veilGrad.addColorStop(1, `rgba(${veil},0.92)`)
  c.fillStyle = veilGrad
  c.fillRect(0, 0, W, H)

  const vig = c.createRadialGradient(W * 0.5, H * 0.4, Math.min(W, H) * 0.2, W * 0.5, H * 0.4, Math.min(W, H) * 0.78)
  vig.addColorStop(0, `rgba(${veil},0)`)
  vig.addColorStop(1, `rgba(${veil},0.4)`)
  c.fillStyle = vig
  c.fillRect(0, 0, W, H)

  // 只留最近三张，避免大画布常驻
  if (SPRITE_CACHE.size >= 3) {
    const first = SPRITE_CACHE.keys().next().value
    if (first) SPRITE_CACHE.delete(first)
  }
  SPRITE_CACHE.set(key, cv)
  return cv
}


/** 舞台里那张倾斜封面背板（导出用，和 .stage-plate 对齐） */
function drawPlate(
  ctx: CanvasRenderingContext2D,
  coverImg: HTMLImageElement,
  W: number,
  H: number,
  amount: number,
) {
  const side = Math.min(H * 0.64, W * 0.4)
  const cx = W * 0.52
  const cy = H * 0.46
  ctx.save()
  // 与 .stage-plate 对齐：0.24 × 强度，模糊 6px
  ctx.globalAlpha = amount * 0.24
  ctx.translate(cx, cy)
  ctx.rotate((-6 * Math.PI) / 180)
  ctx.filter = 'blur(6px) saturate(1.08) brightness(0.86)'
  const r = side * 0.05
  ctx.beginPath()
  ctx.roundRect(-side / 2, -side / 2, side, side, r)
  ctx.clip()
  ctx.drawImage(coverImg, -side / 2, -side / 2, side, side)
  ctx.restore()

  // 一道淡边，压住封面的硬角
  ctx.save()
  ctx.globalAlpha = amount * 0.16
  ctx.translate(cx, cy)
  ctx.rotate((-6 * Math.PI) / 180)
  ctx.strokeStyle = 'rgba(255,255,255,0.5)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.roundRect(-side / 2, -side / 2, side, side, r)
  ctx.stroke()
  ctx.restore()
}

/** 涟漪：把最近 1.5s 内的拍点画成扩散的光环 */
function drawRipples(
  ctx: CanvasRenderingContext2D,
  map: ReturnType<typeof energyFor>,
  t: number,
  W: number,
  H: number,
  colors: string[],
  amount: number,
) {
  if (!map) return
  const LIFE = 1.5
  const min = Math.min(W, H)
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  for (let i = 0; i < map.beats.length; i++) {
    const bt = map.beats[i]
    if (bt > t) break
    const age = t - bt
    if (age > LIFE) continue
    const p = age / LIFE
    const fi = Math.min(map.level.length - 1, Math.max(0, Math.round(bt * map.frameRate)))
    const bass = map.level[fi] || 0
    const seeds = rippleSeeds(i, { x: 0.5, y: 0.42 }, bass)
    for (let k = 0; k < seeds.length; k++) {
      const seed = seeds[k]
      const rad = min * (0.04 + p * 0.46) * (0.8 + seed.strength * 0.28)
      const alpha = (1 - p) * (1 - p) * 0.42 * amount * Math.min(1.25, seed.strength)
      if (alpha < 0.01) continue
      const color = colors[(i + k) % Math.max(1, colors.length)] || '#ffffff'
      const [cr, cg, cb] = hexRgb(color).split(',').map(Number)
      const cx = seed.x * W
      const cy = seed.y * H
      const g = ctx.createRadialGradient(cx, cy, rad * 0.62, cx, cy, rad)
      g.addColorStop(0, `rgba(${cr},${cg},${cb},0)`)
      g.addColorStop(0.85, `rgba(${cr},${cg},${cb},${alpha})`)
      g.addColorStop(1, `rgba(${cr},${cg},${cb},0)`)
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(cx, cy, rad, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.restore()
}

/** 画一帧到 canvas —— 与屏幕上的歌词舞台保持同样的视觉规则 */
export function drawFrame(
  ctx: CanvasRenderingContext2D,
  opts: RenderOpts,
  time: number,
  coverImg: HTMLImageElement | null,
  /** 高速导出时由 Rust 抽帧提供的视频帧；不传就退回「取当前帧」 */
  videoFrame?: CanvasImageSource | null,
) {
  const { song, preset, marks, tags, offset } = opts
  // 尺寸兜底：0 宽画布会让 drawImage 直接抛 InvalidStateError
  const W = Math.max(1, Math.round(Number(preset.stage.width) || 0))
  const H = Math.max(1, Math.round(Number(preset.stage.height) || 0))
  const p = preset

  ctx.save()
  ctx.clearRect(0, 0, W, H)

  // ---- 背景 ----
  const colors = p.bg.mode === 'random' ? paletteFor(song.id) : p.bg.colors
  if (p.bg.mode === 'black') {
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, W, H)
  } else if (p.bg.mode === 'solid') {
    ctx.fillStyle = p.bg.color
    ctx.fillRect(0, 0, W, H)
  } else if (p.bg.mode === 'gradient' || p.bg.mode === 'random') {
    const g = ctx.createLinearGradient(0, 0, W, H)
    colors.forEach((c, i) => g.addColorStop(colors.length === 1 ? 0 : i / (colors.length - 1), c))
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, H)
    if (p.bg.glow) {
      const g2 = ctx.createRadialGradient(W * 0.2, H * 0.1, 0, W * 0.2, H * 0.1, W * 0.6)
      g2.addColorStop(0, withAlpha(colors[0] || '#fff', 0.28))
      g2.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = g2
      ctx.fillRect(0, 0, W, H)
    }
    // 渐变背景也需要压暗，否则歌词看不清
    ctx.fillStyle = `rgba(6,6,10,${clamp(p.bg.dim, 0, 1)})`
    ctx.fillRect(0, 0, W, H)
  } else if (p.bg.mode === 'video') {
    // 视频背景：优先用 Rust 抽好的那一帧（逐帧可复现）；
    // 没有的话（静帧导出 / 抽帧失败）退回取播放器当前帧。
    ctx.fillStyle = '#07080c'
    ctx.fillRect(0, 0, W, H)
    const vid = document.querySelector<HTMLVideoElement>('.stage-bg__art--video video')
    const source: CanvasImageSource | null =
      videoFrame ?? (vid && vid.videoWidth > 0 ? vid : null)
    if (source) {
      const vw =
        source instanceof HTMLImageElement
          ? source.naturalWidth
          : source instanceof ImageBitmap
            ? source.width
            : (source as HTMLVideoElement).videoWidth
      const vh =
        source instanceof HTMLImageElement
          ? source.naturalHeight
          : source instanceof ImageBitmap
            ? source.height
            : (source as HTMLVideoElement).videoHeight
      if (vw > 0 && vh > 0) {
        const cam = cameraAt(time, energyFor(song.id, wave.instance?.getDecodedData?.()), p.bg.camera, W)
        const s0 = Math.max(W / vw, H / vh) * ART_ZOOM
        const dw = vw * s0
        const dh = vh * s0
        ctx.save()
        ctx.translate(W / 2 + cam.x, H / 2 + cam.y)
        ctx.rotate((cam.rot * Math.PI) / 180)
        ctx.scale(cam.scale, cam.scale)
        ctx.globalAlpha = 0.92
        ctx.drawImage(source, -dw / 2, -dh / 2, dw, dh)
        ctx.restore()
      }
    }
    // 视频同样要压一层遮罩，否则歌词在亮画面上读不出来
    const vr = veilRgb(coverImg ? coverPal(coverImg)?.dominant || '#4a6cff' : '#4a6cff')
    const vg = ctx.createLinearGradient(0, 0, 0, H)
    vg.addColorStop(0, `rgba(${vr},0.44)`)
    vg.addColorStop(0.3, `rgba(${vr},0.16)`)
    vg.addColorStop(0.78, `rgba(${vr},0.5)`)
    vg.addColorStop(1, `rgba(${vr},0.92)`)
    ctx.fillStyle = vg
    ctx.fillRect(0, 0, W, H)
  } else {
    // cover：封面柔光 —— 结构层 + 显影层 + 光晕 + 遮罩，全部预渲染成一张贴图。
    // 以前每帧都要跑一次 92px 的 canvas blur，是导出慢的主要原因；
    // 静态背景没必要逐帧重算。
    ctx.fillStyle = '#07080c'
    ctx.fillRect(0, 0, W, H)
    if (coverImg) {
      const sprite = coverSprite(p, coverImg, W, H)
      if (sprite) {
        // 电影镜头：和屏幕上的 cameraAt 同一套参数，按时间算出来，逐帧确定
        const cam = cameraAt(time, energyFor(song.id, wave.instance?.getDecodedData?.()), p.bg.camera, W)
        ctx.save()
        ctx.translate(W / 2 + cam.x, H / 2 + cam.y)
        ctx.rotate((cam.rot * Math.PI) / 180)
        ctx.scale(cam.scale, cam.scale)
        ctx.drawImage(sprite, -W / 2, -H / 2)
        ctx.restore()
      }
    } else {
      const g = ctx.createLinearGradient(0, 0, W, H)
      g.addColorStop(0, 'rgba(255,77,94,0.22)')
      g.addColorStop(1, 'rgba(74,166,255,0.18)')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, W, H)
    }
  }

  const pal = coverImg ? coverPal(coverImg) : null

  // 星河流：和屏幕上同一个绘制函数；遮罩已经压在贴图里，
  // 这里乘 0.75 近似「被遮罩压掉的亮度」，保证成片和预览观感接近
  if (p.bg.particles > 0.01 && p.bg.mode !== 'black' && p.bg.mode !== 'solid') {
    const cols = [
      pal?.colors[1] || p.bg.colors[1] || p.bg.colors[0],
      pal?.colors[2] || p.bg.colors[2] || p.bg.colors[0],
    ].filter(Boolean) as string[]
    drawStars(ctx, starCache(), time, W, H, cols, p.bg.particles * 0.75)
  }

  // 封面背板：舞台里那张倾斜的大封套，导出里也要有
  if (p.bg.backplate > 0.01 && coverImg) {
    drawPlate(ctx, coverImg, W, H, p.bg.backplate)
  }

  // 涟漪 + 节拍闪光：都由拍点算出来，所以逐帧可复现
  const energy = energyFor(song.id, wave.instance?.getDecodedData?.())
  const beat = beatAt(energy, time)
  if (p.bg.ripple > 0.01 && energy) {
    drawRipples(ctx, energy, time, W, H, pal?.colors || p.bg.colors, p.bg.ripple)
  }
  if (p.bg.beat > 0.01 && beat.impulse > 0) {
    ctx.save()
    ctx.globalCompositeOperation = 'screen'
    const g = ctx.createRadialGradient(W / 2, H * 0.38, 0, W / 2, H * 0.38, Math.max(W, H) * 0.55)
    const a = p.bg.beat * beat.impulse * 0.13
    g.addColorStop(0, `rgba(255,255,255,${a})`)
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, H)
    ctx.restore()
  }

  if (p.bg.grain) {
    // 轻量噪点：稀疏小点，避免每帧生成大图
    ctx.fillStyle = 'rgba(255,255,255,0.035)'
    for (let i = 0; i < 260; i++) {
      const x = (i * 9973) % W
      const y = (i * 7919 + Math.floor(time * 8)) % H
      ctx.fillRect(x, y, 1, 1)
    }
  }

  // ---- 左上曲名水印 ----
  if (p.lyric.showWatermark) {
    ctx.fillStyle = 'rgba(245,247,251,0.055)'
    ctx.font = `900 ${Math.round(W * 0.05)}px ${p.font.family}`
    ctx.fillText(song.title, W * 0.045, H * 0.11)
    ctx.fillStyle = 'rgba(245,247,251,0.045)'
    ctx.font = `500 ${Math.round(W * 0.011)}px ${p.font.family}`
    ctx.fillText(song.artist.toUpperCase(), W * 0.045, H * 0.14)
  }

  // ---- 右侧封面 ----
  if (p.bg.mode === 'cover' && p.bg.showCover && coverImg) {
    const side = clamp(W * 0.19, 180, 248)
    const x = W - side - W * 0.035
    const y = (H - side) / 2
    ctx.save()
    ctx.shadowColor = 'rgba(0,0,0,0.9)'
    ctx.shadowBlur = 60
    ctx.drawImage(coverImg, x, y, side, side)
    ctx.restore()
  }

  // ---- 歌词 ----
  const times = song.lines.map((l) => l.t)
  const idx = currentIndex(times, time - offset + 0.04)
  const lh = p.font.lineHeight
  const anchorY = H * 0.38
  const trackY = anchorY - idx * lh - lh / 2
  const baseX = W * 0.045

  ctx.textBaseline = 'middle'
  const visibleFrom = Math.max(0, Math.floor((-trackY) / lh) - 1)
  const visibleTo = Math.min(song.lines.length - 1, Math.ceil((H - trackY) / lh) + 1)

  for (let i = visibleFrom; i <= visibleTo; i++) {
    const line = song.lines[i]
    const y = trackY + i * lh + lh / 2
    const state = i === idx ? 'now' : i < idx ? 'past' : 'future'
    const color =
      state === 'now' ? p.lyric.nowColor : state === 'past' ? p.lyric.pastColor : p.lyric.futureColor
    // 3D 舞台的平面近似：离当前行越远，字号略微收一点（屏幕上靠 translateZ + perspective 实现）
    const dist = Math.min(6, Math.abs(i - idx))
    const size = p.font.size * (state === 'now' ? p.lyric.activeScale : 0.92 - dist * 0.012)
    const alpha = state === 'now' ? 1 : p.lyric.dimOpacity

    // 上下淡出遮罩
    let maskAlpha = 1
    if (p.lyric.mask) {
      const edge = H * 0.16
      if (y < edge) maskAlpha = clamp(y / edge, 0, 1)
      else if (y > H - edge) maskAlpha = clamp((H - y) / edge, 0, 1)
    }

    ctx.save()
    ctx.globalAlpha = alpha * maskAlpha

    if (state === 'now' && p.lyric.activeGlow > 0) {
      ctx.shadowColor = withAlpha(p.lyric.nowColor, 0.18)
      ctx.shadowBlur = p.lyric.activeGlow
    }

    // 对齐偏移
    let lineWidth = 0
    const chars = graphemes(line.text)
    ctx.font = `${p.font.weight} ${Math.round(size)}px ${p.font.family}`
    if (p.lyric.align !== 'left') {
      lineWidth = chars.reduce((sum, ch) => sum + (ctx.measureText(ch).width + p.font.letterSpacing * size), 0)
    }
    const ox = p.lyric.align === 'center' ? (W - lineWidth) / 2 : p.lyric.align === 'right' ? W - W * 0.045 - lineWidth : baseX + (state === 'now' ? 2 : 0)

    // 韵色映射
    const colorAt = new Map<number, { color: string; near?: boolean }>()
    for (const mk of marks[i] || []) {
      const [a, b] = spanToGraphemes(line.text, { start: mk.at, end: mk.at + (mk.len || 1) })
      for (let k = a; k <= b; k++) {
        colorAt.set(k, { color: p.rhyme.palette[mk.color] || '#fff', near: mk.near })
      }
    }

    // 逐字点亮的读头：和屏幕上同一套估算，成片里也能看到「唱到哪儿了」
    const litTimes = state === 'now' && p.lyric.lit ? charTimesFor(song.lines, i, offset) : null
    const litCount = litTimes?.length ? litCountFor(litTimes, time, offset) : Infinity

    let cx = ox
    for (let ci = 0; ci < chars.length; ci++) {
      const ch = chars[ci]
      const hit = colorAt.get(ci)
      ctx.font = `${p.font.weight} ${Math.round(size)}px ${p.font.family}`
      if ('letterSpacing' in ctx) (ctx as any).letterSpacing = `${p.font.letterSpacing * size}px`
      const cw = ctx.measureText(ch).width + p.font.letterSpacing * size

      const drawColor = hit ? hit.color : ci >= litCount ? withAlpha(color, 0.32) : color
      if (hit) {
        ctx.save()
        if (p.rhyme.glow > 0) {
          ctx.shadowColor = withAlpha(drawColor, state === 'now' ? 0.9 : 0.5)
          ctx.shadowBlur = p.rhyme.glow
        }
        ctx.fillStyle = drawColor
        ctx.fillText(ch, cx, y)
        ctx.restore()
        if (hit.near && p.rhyme.nearUnderline) {
          ctx.save()
          ctx.strokeStyle = drawColor
          ctx.lineWidth = 1
          ctx.setLineDash([2, 2])
          ctx.beginPath()
          ctx.moveTo(cx, y + size * 0.42)
          ctx.lineTo(cx + cw, y + size * 0.42)
          ctx.stroke()
          ctx.restore()
        }
      } else {
        if (p.lyric.style === 'outline') {
          ctx.lineWidth = 1.4
          ctx.strokeStyle = drawColor
          ctx.strokeText(ch, cx, y)
          ctx.fillStyle = withAlpha('#ffffff', 0.06)
          ctx.fillText(ch, cx, y)
        } else if (p.lyric.style === 'neon') {
          ctx.save()
          ctx.shadowColor = drawColor
          ctx.shadowBlur = size * 0.5
          ctx.fillStyle = drawColor
          ctx.fillText(ch, cx, y)
          ctx.shadowBlur = size * 0.2
          ctx.fillText(ch, cx, y)
          ctx.restore()
        } else if (p.lyric.style === 'shadow') {
          ctx.save()
          ctx.shadowColor = 'rgba(0,0,0,0.85)'
          ctx.shadowBlur = size * 0.3
          ctx.fillStyle = drawColor
          ctx.fillText(ch, cx, y)
          ctx.restore()
        } else {
          ctx.fillStyle = drawColor
          ctx.fillText(ch, cx, y)
        }
      }
      cx += cw
    }

    // 行尾标签
    if (p.lyric.showTag && tags[i]) {
      ctx.font = `700 ${Math.round(size * 0.3)}px ${p.font.family}`
      ctx.fillStyle = withAlpha(p.lyric.nowColor, state === 'now' ? 0.9 : 0.45)
      ctx.fillText(`· ${tags[i]}`, cx + size * 0.32, y)
    }

    ctx.restore()
  }

  ctx.restore()
}

export type CodecMode = 'balanced' | 'fast' | 'quality'

/** 编码档位：fast=VP8 更省 CPU，quality=VP9 更清晰，balanced=VP9+Opus */
export function pickMime(mode: CodecMode = 'balanced', withAudio = true): string {
  const vp9 = withAudio ? 'video/webm;codecs=vp9,opus' : 'video/webm;codecs=vp9'
  const vp8 = withAudio ? 'video/webm;codecs=vp8,opus' : 'video/webm;codecs=vp8'
  const candidates =
    mode === 'fast'
      ? [vp8, 'video/webm', vp9]
      : mode === 'quality'
        ? [vp9, 'video/webm;codecs=vp9', vp8, 'video/webm']
        : [vp9, vp8, 'video/webm']
  for (const m of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) return m
  }
  return ''
}

export function canExport(): { ok: boolean; reason: string } {
  if (typeof document === 'undefined') return { ok: false, reason: '当前环境不支持导出' }
  const test = document.createElement('canvas')
  if (!test.captureStream) return { ok: false, reason: '当前浏览器不支持画布录制，请用 Chrome / Edge' }
  if (typeof MediaRecorder === 'undefined') return { ok: false, reason: '当前浏览器不支持 MediaRecorder' }
  if (!pickMime()) return { ok: false, reason: '找不到可用的视频编码格式' }
  return { ok: true, reason: '' }
}

/**
 * 实时录制歌词视频。用真实时间推进，保证音画同步；导出耗时约等于歌曲时长。
 */
async function exportVideoInner(
  opts: RenderOpts,
  onProgress: (p: ExportProgress) => void,
  signal?: AbortSignal,
): Promise<Blob> {
  const check = canExport()
  if (!check.ok) throw new Error(check.reason)
  const cancelled = () => {
    const e = new Error('已取消导出')
    e.name = 'AbortError'
    return e
  }
  if (signal?.aborted) throw cancelled()
  const wantAudio = opts.withAudio !== false

  onProgress({ phase: 'prepare', ratio: 0, message: '准备字体与封面…' })
  await document.fonts?.ready
  const coverImg = opts.song.cover ? await loadImage(opts.song.cover) : null

  const canvas = document.createElement('canvas')
  canvas.width = opts.preset.stage.width
  canvas.height = opts.preset.stage.height
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) throw new Error('无法创建画布')

  const fps = clamp(opts.preset.stage.fps, 12, 60)
  const canvasStream = canvas.captureStream(fps)
  const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()]

  let audio: HTMLAudioElement | null = null
  let audioCtx: AudioContext | null = null
  let audioReady = false
  const startAt = opts.startAt ?? 0
  const endAt = opts.endAt ?? opts.song.duration
  const total = Math.max(0.1, endAt - startAt)

  /**
   * 关键：先把音频真正播起来，再决定是否把音轨交给 MediaRecorder。
   * 一个「存在但不出声」的音轨会让 Chromium 把整段录制写成 0 字节。
   */
  if (wantAudio) {
    try {
      audio = new Audio(audioUrlFor(opts.song))
      audio.crossOrigin = 'anonymous'
      audio.preload = 'auto'
      audio.currentTime = startAt
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('音频加载超时')), 8000)
        const ok = () => { clearTimeout(timer); resolve() }
        audio!.addEventListener('canplaythrough', ok, { once: true })
        audio!.addEventListener('loadeddata', ok, { once: true })
        audio!.addEventListener('error', () => { clearTimeout(timer); reject(new Error('音频加载失败')) }, { once: true })
        audio!.load()
      })
      await audio.play()
      audioCtx = new AudioContext()
      const src = audioCtx.createMediaElementSource(audio)
      const dest = audioCtx.createMediaStreamDestination()
      src.connect(dest)
      // 只有确认音频真的在播（currentTime 会推进）才加音轨，
      // 否则「存在但无声」的音轨会让 Chromium 录出 0 字节文件
      await new Promise((r) => setTimeout(r, 120))
      if (!audio.paused && audio.currentTime > startAt) {
        tracks.push(...dest.stream.getAudioTracks())
        audioReady = true
      }
      audio.pause()
      audio.currentTime = startAt
    } catch {
      // 释放已经创建的元素与 AudioContext，不能只把变量置空
      if (audio) {
        audio.pause()
        audio.src = ''
      }
      void audioCtx?.close().catch(() => {})
      audio = null
      audioCtx = null
      audioReady = false
    }
    if (signal?.aborted) throw cancelled()
  }

  const stream = new MediaStream(tracks)
  const mime = pickMime(opts.codec || 'balanced', audioReady)
  const recorder = new MediaRecorder(stream, {
    mimeType: mime,
    videoBitsPerSecond: 6_000_000,
    audioBitsPerSecond: 192_000,
  })
  const chunks: BlobPart[] = []
  recorder.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data)
  }

  onProgress({
    phase: 'prepare',
    ratio: 0,
    message: audioReady ? '开始录制…' : '音频不可用，仅导出画面…',
  })

  return new Promise<Blob>((resolve, reject) => {
    let raf = 0
    // 成功 / 失败 / 取消只能走一个终态；abort 后 onstop 再触发也不会重复 resolve
    const settler = createSettler<Blob | Error>(
      () => {
        cancelAnimationFrame(raf)
        if (audio) {
          audio.pause()
          audio.src = ''
        }
        void audioCtx?.close().catch(() => {})
        canvasStream.getTracks().forEach((t) => t.stop())
        stream.getTracks().forEach((t) => t.stop())
        signal?.removeEventListener('abort', onAbort)
      },
      (ok, value) => {
        if (ok) resolve(value as Blob)
        else reject(value as Error)
      },
    )
    const settle = settler.settle

    const onAbort = () => {
      try {
        recorder.stop()
      } catch {
        /* 还没 start：直接收尾 */
      }
      settle(false, cancelled())
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    if (signal?.aborted) {
      settle(false, cancelled())
      return
    }

    recorder.onerror = () => settle(false, new Error('录制失败'))
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: mime || 'video/webm' })
      onProgress({ phase: 'done', ratio: 1, message: '导出完成' })
      settle(true, blob)
    }

    recorder.start(1000)
    if (audio) {
      // 音频已在录制前预热并验证可播，这里只需恢复播放
      audio.play().catch(() => {})
    }

    const wallStart = performance.now()
    const tick = () => {
      if (settler.settled() || signal?.aborted) return
      const elapsed = (performance.now() - wallStart) / 1000
      const t = startAt + elapsed
      drawFrame(ctx, opts, t, coverImg)
      const ratio = clamp(elapsed / total, 0, 1)
      onProgress({
        phase: 'recording',
        ratio,
        message: `录制中 ${ratio < 1 ? `${Math.round(ratio * 100)}%` : '收尾…'}`,
      })
      if (ratio >= 1) {
        try {
          recorder.stop()
        } catch {
          settle(true, new Blob(chunks, { type: mime || 'video/webm' }))
        }
        return
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
  })
}

/** 包装一层：导出全程标记重任务，背景帧循环与频谱暂时停画 */
export async function exportVideo(
  opts: RenderOpts,
  onProgress: (p: ExportProgress) => void,
  signal?: AbortSignal,
): Promise<Blob> {
  setHeavyTask(true)
  try {
    return await exportVideoInner(opts, onProgress, signal)
  } finally {
    setHeavyTask(false)
  }
}

/** 导出高清静帧：复用同一套 drawFrame，按倍率放大画布后再交给 PNG 编码器 */
export async function renderStill(
  opts: RenderOpts,
  time: number,
  scale = 2,
): Promise<Blob> {
  const base = document.createElement('canvas')
  base.width = opts.preset.stage.width
  base.height = opts.preset.stage.height
  const ctx = base.getContext('2d', { alpha: false })
  if (!ctx) throw new Error('无法创建画布')

  const cover = opts.song.cover
    ? await loadImage(opts.song.cover.startsWith('/') ? opts.song.cover : `/ne/cover/${encodeURIComponent(opts.song.cover)}`)
    : null
  drawFrame(ctx, opts, time, cover)

  const size = clamp(Math.round(scale), 1, 4)
  if (size === 1) {
    return await new Promise<Blob>((resolve, reject) => {
      base.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG 编码失败'))), 'image/png')
    })
  }

  const out = document.createElement('canvas')
  out.width = base.width * size
  out.height = base.height * size
  const octx = out.getContext('2d', { alpha: false })
  if (!octx) throw new Error('无法创建高清画布')
  octx.imageSmoothingEnabled = true
  octx.imageSmoothingQuality = 'high'
  octx.drawImage(base, 0, 0, out.width, out.height)
  return await new Promise<Blob>((resolve, reject) => {
    out.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG 编码失败'))), 'image/png')
  })
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}
