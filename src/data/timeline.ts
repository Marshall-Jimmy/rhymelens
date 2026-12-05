import type { LyricLine, Song } from '../core/lyrics/types'
import { buildLines, withEnds, type RawLine } from './parse'

/**
 * 铺时间轴。
 * 关键事实：原视频的歌词是「等时距滚动」——每句停留时长相同（约 4 秒，
 * 用 4 秒步长抽帧时每帧刚好滚过一行）。所以按固定节奏排，而不是按字数长短，
 * 否则长句被拖慢、短句被加速，越往后偏得越多。
 */
export function layout(lines: RawLine[], duration: number, intro: number, outro: number) {
  const n = Math.max(1, lines.length)
  const span = Math.max(1, duration - intro - outro)
  // 视频实测约 4 秒一句；句子比时长多时按比例压缩
  const per = Math.min(3.0, span / n)
  let acc = intro
  return lines.map((l) => {
    const t = acc
    acc += per
    return { ...l, t: Math.round(t * 100) / 100 }
  })
}

export function makeSong(
  meta: Omit<Song, 'lines'>,
  raw: RawLine[],
  intro: number,
  outro: number,
): Song {
  const timed = layout(raw, meta.duration, intro, outro)
  const lines: LyricLine[] = withEnds(buildLines(timed), meta.duration)
  return { ...meta, lines }
}
