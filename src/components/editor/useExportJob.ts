/** 导出页的全部任务状态与动作；组件只负责渲染，卸载时统一取消 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Song } from '../../core/lyrics/types'
import type { SchemeAnalysis } from '../../core/rhyme/scheme'
import type { Preset } from '../../core/preset/types'
import { usePreset } from '../../state/preset'
import { usePlayer } from '../../state/player'
import {
  canExport,
  downloadBlob,
  drawFrame,
  exportVideo,
  renderStill,
  type ExportProgress,
} from '../../core/export/video'
import {
  fastCapabilities,
  fastExport,
  type FastCapability,
  type FastCodec,
  type FastQuality,
} from '../../core/export/fast'
import { composeMarks } from '../../core/export/compose'

export function useExportJob(
  song: Song,
  scheme: SchemeAnalysis | null,
  duration: number,
  flash: (msg: string) => void,
) {
  const preset = usePreset((s) => s.preset)
  const setPath = usePreset((s) => s.setPath)
  const marks = useMemo(() => composeMarks(song, scheme), [song, scheme])
  const tags = useMemo(
    () => song.lines.map((_, i) => {
      const tag = scheme?.tags[i]
      return tag ? `${tag.mod ? tag.mod + ' ' : ''}${tag.label}` : null
    }),
    [song, scheme],
  )

  const [clipStart, setClipStart] = useState(0)
  const [clipEnd, setClipEnd] = useState(duration)
  const [codec, setCodec] = useState<'balanced' | 'fast' | 'quality'>('balanced')
  const [withAudio, setWithAudio] = useState(true)
  const [stillScale, setStillScale] = useState(2)
  const [stillBusy, setStillBusy] = useState(false)
  const [progress, setProgress] = useState<ExportProgress | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const [fastCap, setFastCap] = useState<FastCapability | null>(null)
  const [fastCodec, setFastCodec] = useState<FastCodec>('software')
  const [fastQuality, setFastQuality] = useState<FastQuality>('balanced')
  const [fastFps, setFastFps] = useState(30)
  const [fastSubtitle, setFastSubtitle] = useState(false)
  const [fastBusy, setFastBusy] = useState(false)
  const [fastProgress, setFastProgress] = useState<{ ratio: number; message: string } | null>(null)
  const fastAbortRef = useRef<AbortController | null>(null)

  const previewRef = useRef<HTMLCanvasElement>(null)
  const [previewCover, setPreviewCover] = useState<HTMLImageElement | null>(null)
  const previewAt = Math.min(Math.max(0, clipStart + 0.8), Math.max(0, duration - 0.1))

  useEffect(() => {
    setClipStart(0)
    setClipEnd(duration)
  }, [song.id, duration])

  useEffect(() => {
    fastCapabilities().then(setFastCap)
  }, [])

  useEffect(() => {
    let alive = true
    if (!song.cover) {
      setPreviewCover(null)
      return
    }
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => alive && setPreviewCover(img)
    img.onerror = () => alive && setPreviewCover(null)
    img.src = song.cover
    return () => { alive = false }
  }, [song.cover])

  useEffect(() => {
    const cv = previewRef.current
    if (!cv) return
    const ctx = cv.getContext('2d', { alpha: false })
    if (!ctx) return
    const raf = requestAnimationFrame(() => {
      try {
        drawFrame(ctx, { song, preset, marks, tags, offset: usePlayer.getState().offset }, previewAt, previewCover)
      } catch { /* 预览失败不影响导出 */ }
    })
    return () => cancelAnimationFrame(raf)
  }, [preset, song, marks, tags, previewAt, previewCover])

  useEffect(
    () => () => {
      abortRef.current?.abort()
      fastAbortRef.current?.abort()
    },
    [],
  )

  const doExport = async () => {
    if (progress) return // prepare 阶段同样禁止重入
    const check = canExport()
    if (!check.ok) { flash(check.reason); return }
    const ctl = new AbortController()
    abortRef.current = ctl
    try {
      const blob = await exportVideo({
        song, preset, marks, tags,
        offset: usePlayer.getState().offset,
        startAt: clipStart,
        endAt: clipEnd > clipStart ? clipEnd : duration,
        codec, withAudio,
      }, setProgress, ctl.signal)
      downloadBlob(blob, `${song.title.replace(/[\\/:*?"<>|]/g, '_')}-韵脚检查.webm`)
      flash('视频已导出到下载目录')
    } catch (e: any) {
      flash(e?.message || '导出失败')
      setProgress(null)
    } finally {
      abortRef.current = null
    }
  }

  const doStill = async () => {
    if (stillBusy) return
    setStillBusy(true)
    try {
      const blob = await renderStill(
        { song, preset, marks, tags, offset: usePlayer.getState().offset },
        usePlayer.getState().time,
        stillScale,
      )
      const safe = song.title.replace(/[\\/:*?"<>|]/g, '_')
      downloadBlob(blob, `${safe}-韵脚检查@${stillScale}x.png`)
      flash('高清图片已导出到下载目录')
    } catch (e: any) {
      flash(e?.message || '图片导出失败')
    } finally {
      setStillBusy(false)
    }
  }

  const doFast = async () => {
    if (fastBusy) return
    const abort = new AbortController()
    fastAbortRef.current = abort
    setFastBusy(true)
    setFastProgress({ ratio: 0, message: '准备中…' })
    try {
      const out = await fastExport({
        opts: {
          song, preset, marks, tags,
          offset: usePlayer.getState().offset,
          startAt: clipStart,
          endAt: clipEnd > clipStart ? clipEnd : duration,
          withAudio,
        },
        fps: fastFps,
        codec: fastCodec,
        quality: fastQuality,
        subtitle: fastSubtitle,
        onProgress: (ratio, message) => setFastProgress({ ratio, message }),
        signal: abort.signal,
      })
      flash(`已导出：${out.split(/[\\/]/).pop()}`)
    } catch (e: any) {
      flash(e?.message || '高速导出失败')
    } finally {
      fastAbortRef.current = null
      setFastBusy(false)
      setFastProgress(null)
    }
  }

  return {
    preset, setPath, marks, previewRef, previewAt,
    clipStart, setClipStart, clipEnd, setClipEnd,
    codec, setCodec, withAudio, setWithAudio,
    stillScale, setStillScale, stillBusy, doStill,
    progress, doExport, cancelExport: () => abortRef.current?.abort(),
    fastCap, fastCodec, setFastCodec, fastQuality, setFastQuality,
    fastFps, setFastFps, fastSubtitle, setFastSubtitle,
    fastBusy, fastProgress, doFast, cancelFast: () => fastAbortRef.current?.abort(),
  }
}
