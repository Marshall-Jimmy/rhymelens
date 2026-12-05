import type { Mark, Song } from '../lyrics/types'
import type { Preset } from '../preset/types'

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
function paletteFor(seed: string): string[] {
  let h = 2166136261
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

/** 画一帧到 canvas —— 与屏幕上的歌词舞台保持同样的视觉规则 */
export function drawFrame(
  ctx: CanvasRenderingContext2D,
  opts: RenderOpts,
  time: number,
  coverImg: HTMLImageElement | null,
) {
  const { song, preset, marks, tags, offset } = opts
  const W = preset.stage.width
  const H = preset.stage.height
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
  } else {
    // cover：封面放大模糊
    ctx.fillStyle = '#08080d'
    ctx.fillRect(0, 0, W, H)
    if (coverImg) {
      ctx.save()
      ctx.filter = `blur(${p.bg.blur}px) saturate(160%) brightness(0.62)`
      ctx.globalAlpha = 0.72
      const scale = 1.52
      const iw = coverImg.naturalWidth || coverImg.width
      const ih = coverImg.naturalHeight || coverImg.height
      const s = Math.max(W / iw, H / ih) * scale
      const dw = iw * s
      const dh = ih * s
      ctx.drawImage(coverImg, (W - dw) / 2, (H - dh) / 2, dw, dh)
      ctx.restore()
    } else {
      const g = ctx.createLinearGradient(0, 0, W, H)
      g.addColorStop(0, 'rgba(255,77,94,0.22)')
      g.addColorStop(1, 'rgba(74,166,255,0.18)')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, W, H)
    }
    if (p.bg.glow) {
      const g2 = ctx.createRadialGradient(W * 0.18, H * 0.12, 0, W * 0.18, H * 0.12, W * 0.5)
      g2.addColorStop(0, 'rgba(255,77,94,0.16)')
      g2.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = g2
      ctx.fillRect(0, 0, W, H)
    }
    const veil = ctx.createLinearGradient(0, 0, 0, H)
    veil.addColorStop(0, `rgba(6,6,10,${p.bg.dim * 0.48})`)
    veil.addColorStop(0.64, `rgba(6,6,10,${p.bg.dim})`)
    veil.addColorStop(1, '#06060a')
    ctx.fillStyle = veil
    ctx.fillRect(0, 0, W, H)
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
    const size = p.font.size * (state === 'now' ? p.lyric.activeScale : 0.92)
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
    const chars = [...line.text]
    ctx.font = `${p.font.weight} ${Math.round(size)}px ${p.font.family}`
    if (p.lyric.align !== 'left') {
      lineWidth = chars.reduce((sum, ch) => sum + (ctx.measureText(ch).width + p.font.letterSpacing * size), 0)
    }
    const ox = p.lyric.align === 'center' ? (W - lineWidth) / 2 : p.lyric.align === 'right' ? W - W * 0.045 - lineWidth : baseX + (state === 'now' ? 2 : 0)

    // 韵色映射
    const colorAt = new Map<number, { color: string; near?: boolean }>()
    for (const mk of marks[i] || []) {
      for (let k = 0; k < (mk.len || 1); k++) {
        colorAt.set(mk.at + k, { color: p.rhyme.palette[mk.color] || '#fff', near: mk.near })
      }
    }

    let cx = ox
    for (let ci = 0; ci < chars.length; ci++) {
      const ch = chars[ci]
      const hit = colorAt.get(ci)
      ctx.font = `${p.font.weight} ${Math.round(size)}px ${p.font.family}`
      if ('letterSpacing' in ctx) (ctx as any).letterSpacing = `${p.font.letterSpacing * size}px`
      const cw = ctx.measureText(ch).width + p.font.letterSpacing * size

      const drawColor = hit ? hit.color : color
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
export async function exportVideo(
  opts: RenderOpts,
  onProgress: (p: ExportProgress) => void,
  signal?: AbortSignal,
): Promise<Blob> {
  const check = canExport()
  if (!check.ok) throw new Error(check.reason)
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
      audio = new Audio(opts.song.audio)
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
      audio = null
      audioCtx = null
      audioReady = false
    }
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
    const cleanup = () => {
      if (audio) {
        audio.pause()
        audio.src = ''
      }
      audioCtx?.close().catch(() => {})
      canvasStream.getTracks().forEach((t) => t.stop())
      stream.getTracks().forEach((t) => t.stop())
      signal?.removeEventListener('abort', onAbort)
    }

    const onAbort = () => {
      try {
        recorder.stop()
      } catch {
        /* ignore */
      }
      cleanup()
      reject(new Error('已取消导出'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })

    recorder.onerror = () => {
      cleanup()
      reject(new Error('录制失败'))
    }

    recorder.onstop = () => {
      cleanup()
      const blob = new Blob(chunks, { type: mime || 'video/webm' })
      onProgress({ phase: 'done', ratio: 1, message: '导出完成' })
      resolve(blob)
    }

    recorder.start(1000)

    const wallStart = performance.now()
    if (audio) {
      // 音频已在录制前预热并验证可播，这里只需恢复播放
      audio.play().catch(() => {})
    }

    const tick = () => {
      if (signal?.aborted) return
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
          /* ignore */
        }
        return
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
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
