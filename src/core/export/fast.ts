/**
 * 高速导出：前端离屏逐帧渲染（不受实时时钟限制），交给 Rust 调 ffmpeg 编码。
 * 与 MediaRecorder 方案的区别：导出耗时 = 渲染 + 编码，而不是片段时长。
 */
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { save } from '@tauri-apps/plugin-dialog'
import { drawFrame, type RenderOpts } from './video'
import { audioUrlFor } from '../import/netease'
import { isDesktop } from '../../state/updater'
import { useBgVideo } from '../../state/bgvideo'
import { recordCost, setHeavyTask } from '../perf/frameLoop'

export type FastCodec = 'software' | 'hardware'
export type FastQuality = 'fast' | 'balanced' | 'quality'

export type FastOptions = {
  opts: RenderOpts
  fps: number
  codec: FastCodec
  quality: FastQuality
  /** 生成外挂 SRT 字幕轨（可选） */
  subtitle?: boolean
  onProgress: (ratio: number, message: string) => void
  /** 取消导出：会杀掉当前 job 的 ffmpeg 并清理临时帧 */
  signal?: AbortSignal
}

export type FastCapability = {
  available: boolean
  path: string
  nvenc: boolean
  qsv: boolean
  x264: boolean
}

export async function fastCapabilities(): Promise<FastCapability | null> {
  if (!isDesktop()) return null
  try {
    return await invoke<FastCapability>('fast_export_capabilities')
  } catch {
    return null
  }
}

function fmtSrt(t: number): string {
  const ms = Math.max(0, Math.round(t * 1000))
  const h = String(Math.floor(ms / 3600000)).padStart(2, '0')
  const m = String(Math.floor((ms % 3600000) / 60000)).padStart(2, '0')
  const s = String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')
  const milli = String(ms % 1000).padStart(3, '0')
  return `${h}:${m}:${s},${milli}`
}

function buildSrt(opts: RenderOpts): string {
  const { song, offset } = opts
  return song.lines
    .map((line, i) => {
      const start = line.t + offset
      const end = i + 1 < song.lines.length ? song.lines[i + 1].t + offset : start + 3
      return `${i + 1}\n${fmtSrt(start)} --> ${fmtSrt(end)}\n${line.text}\n`
    })
    .join('\n')
}

function toBytes(blob: Blob): Promise<Uint8Array> {
  return blob.arrayBuffer().then((b) => new Uint8Array(b))
}

/** 取音频为字节：内置曲目是同源资源，导入曲目走网络 */
async function audioBytes(url: string): Promise<Uint8Array | null> {
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    return new Uint8Array(await res.arrayBuffer())
  } catch {
    return null
  }
}

export async function fastExport({
  opts,
  fps,
  codec,
  quality,
  subtitle,
  onProgress,
  signal,
}: FastOptions): Promise<string> {
  if (!isDesktop()) throw new Error('高速导出仅桌面版可用')

  const W = opts.preset.stage.width
  const H = opts.preset.stage.height
  const startAt = opts.startAt ?? 0
  const endAt = opts.endAt ?? opts.song.duration
  const total = Math.max(0.1, endAt - startAt)
  const totalFrames = Math.max(1, Math.ceil(total * fps))
  const job = `job-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const check = () => {
    if (signal?.aborted) {
      const e = new Error('导出已取消')
      e.name = 'AbortError'
      throw e
    }
  }
  check()

  // 0. 先确认输出位置：用户取消就完全不建临时目录、不跑昂贵渲染。
  const target = await save({
    title: '导出韵脚检查视频',
    defaultPath: `${opts.song.title.replace(/[\\/:*?"<>|]/g, '_')}-韵脚检查.mp4`,
    filters: [{ name: 'MP4 视频', extensions: ['mp4'] }],
  })
  if (!target) throw new Error('已取消导出')
  check()

  // 1. 建临时目录。从这里开始的一切都必须在 finally 里清理干净。
  const dir = await invoke<string>('fast_export_begin', { job })
  let unlisten: (() => void) | null = null
  let vBatch: ImageBitmap[] = []
  const onAbort = () => {
    void invoke('fast_export_cancel', { job }).catch(() => {})
  }
  signal?.addEventListener('abort', onAbort, { once: true })
  setHeavyTask(true)
  try {
    check()

    // 1.5 视频背景：先把用户选的视频抽成逐帧 JPEG。
    // 抽帧失败就退回旧行为（静帧），不让整个导出挂掉。
    let videoFrames: { dir: string; count: number } | null = null
    if (opts.preset.bg.mode === 'video') {
      const bg = useBgVideo.getState()
      if (bg.url) {
        try {
          onProgress(0, '准备视频背景…')
          const res = await fetch(bg.url)
          const bytes = new Uint8Array(await res.arrayBuffer())
          const m = bg.name.match(/\.([a-z0-9]+)$/i)
          const ext = m ? `.${m[1].toLowerCase()}` : '.mp4'
          const input = await invoke<string>('fast_export_write_file', {
            dir,
            name: `bgvideo${ext}`,
            bytes: Array.from(bytes),
          })
          const count = await invoke<number>('fast_export_extract_video', {
            opts: { dir, input, fps, from: startAt, duration: total },
          })
          if (count > 0) videoFrames = { dir, count }
        } catch {
          // 浏览器那边还有当前帧兜底；这里不打断导出
        }
      }
    }

    // 2. 离屏渲染全部帧：用普通 canvas，但脱离 DOM、不受 rAF 限制
    const canvas = document.createElement('canvas')
    canvas.width = W
    canvas.height = H
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) throw new Error('无法创建离屏画布')

    // 封面预加载一次，避免每帧重复解码
    const coverSrc = opts.song.cover
    const cover = await new Promise<HTMLImageElement | null>((resolve) => {
      if (!coverSrc) return resolve(null)
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.onload = () => resolve(img)
      img.onerror = () => resolve(null)
      img.src = coverSrc
    })

    onProgress(0, '离屏渲染中…')
    // 按字节限流：1080p60 的单帧可能 >500KB，固定 12 张会撑大 IPC 载荷
    const MAX_BATCH_BYTES = 8 * 1024 * 1024
    let batchBytes = 0
    let batch: Uint8Array[] = []

    // 压缩帧到 JPEG：质量按档位，画面仍是同一套 drawFrame
    const jpegQuality = quality === 'quality' ? 0.9 : quality === 'fast' ? 0.7 : 0.82

    const flush = async (batchStart: number) => {
      if (!batch.length) return
      await invoke('fast_export_frames', { dir, start: batchStart, frames: batch })
      batch = []
      batchBytes = 0
    }

    const V_BATCH = 24
    let vBatchStart = -1

    for (let i = 0; i < totalFrames; i++) {
      check()
      const t = startAt + i / fps
      let videoFrame: ImageBitmap | null = null
      if (videoFrames && i < videoFrames.count) {
        if (vBatchStart < 0 || i < vBatchStart || i >= vBatchStart + vBatch.length) {
          for (const b of vBatch) b.close()
          vBatchStart = i
          const bufs = await invoke<number[][]>('fast_export_video_batch', {
            dir: videoFrames.dir,
            start: i,
            count: V_BATCH,
          })
          vBatch = await Promise.all(
            bufs.map((b) => createImageBitmap(new Blob([new Uint8Array(b)], { type: 'image/jpeg' }))),
          )
        }
        videoFrame = vBatch[i - vBatchStart] || null
      }
      const frameStart = performance.now()
      drawFrame(ctx, { ...opts, offset: opts.offset }, t, cover, videoFrame)
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', jpegQuality),
      )
      if (!blob) throw new Error(`第 ${i + 1}/${totalFrames} 帧编码失败，导出已中止`)
      const bytes = await toBytes(blob)
      recordCost('export-frame', performance.now() - frameStart)
      batch.push(bytes)
      batchBytes += bytes.length

      if (batchBytes >= MAX_BATCH_BYTES || batch.length >= 24) {
        await flush(i - batch.length + 1)
        onProgress(((i + 1) / totalFrames) * 0.6, `渲染 ${i + 1}/${totalFrames} 帧`)
        // 每批让出主线程，保持界面响应
        await new Promise((r) => setTimeout(r, 0))
      }
    }
    await flush(totalFrames - (batch.length ? batch.length - 1 : 0))

    // 3. 音频与字幕
    let audioPath: string | null = null
    if (opts.withAudio !== false) {
      const url = audioUrlFor(opts.song)
      const bytes = await audioBytes(url)
      if (bytes) {
        audioPath = await invoke<string>('fast_export_write_file', {
          dir,
          name: 'audio.mp3',
          bytes: Array.from(bytes),
        })
      }
    }

    let subtitlePath: string | null = null
    if (subtitle) {
      subtitlePath = await invoke<string>('fast_export_write_file', {
        dir,
        name: 'lyrics.srt',
        bytes: Array.from(new TextEncoder().encode(buildSrt(opts))),
      })
    }

    // 5. 监听编码进度
    unlisten = await listen<{ job: string; ratio: number; message: string }>(
      'fast-export-progress',
      (e) => {
        if (e.payload.job !== job) return
        onProgress(0.6 + e.payload.ratio * 0.4, e.payload.message)
      },
    )

    check()
    const hardware = codec === 'hardware'
    await invoke<string>('fast_export_encode', {
      opts: {
        job,
        dir,
        output: target,
        fps,
        totalFrames,
        hardware,
        quality,
        audio: audioPath,
        subtitle: subtitlePath,
      },
    })
    onProgress(1, '导出完成')
    return target
  } finally {
    setHeavyTask(false)
    signal?.removeEventListener('abort', onAbort)
    unlisten?.()
    for (const b of vBatch) b.close()
    await invoke('fast_export_cleanup', { job }).catch(() => {})
  }
}
