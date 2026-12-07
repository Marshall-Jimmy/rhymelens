/**
 * 统一播放时钟：主屏歌词、桌面小窗、导出共用同一套口径。
 * 以前三处各自写 `time - offset + 0.04`，改一处就悄悄不同步。
 */
import type { LyricLine, Song } from './types'
import { estimateCharTimes, litCountAt } from './timing'

/** 提前量：歌词比音频早 40ms 亮，观感上更贴人声 */
export const LEAD = 0.04

export function effectiveTime(mediaTime: number, offset = 0, lead = LEAD): number {
  const t = mediaTime - offset + lead
  return Number.isFinite(t) ? t : 0
}

export function activeLineAt(times: number[], t: number, fallback = 0): number {
  if (!times.length) return fallback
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

/** 行时间窗：真实 wordT 必须单调且在窗内，否则退回估算 */
export function lineWindow(
  lines: LyricLine[],
  index: number,
  offset = 0,
): { start: number; end: number } {
  const line = lines[index]
  if (!line) return { start: 0, end: 0.35 }
  const start = (line.t ?? 0) + offset
  const rawEnd = line.end ?? lines[index + 1]?.t ?? start + 3
  const end = rawEnd > start ? rawEnd + offset : start + 0.35
  return { start, end }
}

export function charTimesFor(lines: LyricLine[], index: number, offset = 0): number[] {
  const line = lines[index]
  if (!line) return []
  const { start, end } = lineWindow(lines, index, offset)
  const chars = Array.from(line.text)
  const wordT = line.wordT
  const usable =
    Array.isArray(wordT) &&
    wordT.length === chars.length &&
    wordT.every((t, i) => Number.isFinite(t) && t >= start - 0.01 && t <= end + 0.01 && (i === 0 || t >= wordT[i - 1]))
  return estimateCharTimes(line.text, start, end, usable ? wordT : undefined)
}

export function litCountFor(times: number[], mediaTime: number, offset = 0, lead = LEAD): number {
  return litCountAt(times, effectiveTime(mediaTime, offset, lead))
}

export function activeLineFor(song: Song, mediaTime: number, offset = 0, lead = LEAD): number {
  return activeLineAt(song.lines.map((l) => l.t), effectiveTime(mediaTime, offset, lead))
}
