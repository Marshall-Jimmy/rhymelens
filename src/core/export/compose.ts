import type { Mark, Song } from '../lyrics/types'
import type { SchemeAnalysis } from '../rhyme/scheme'
import { lyricRevision, type OverrideMap } from '../library/backup'
import { useAnnotations } from '../../state/annotations'

/** 屏幕渲染与视频导出共用同一份「最终标注」，保证所见即所得 */
export function composeMarks(
  song: Song,
  scheme: SchemeAnalysis | null,
  overrides = useAnnotations.getState().overrides,
): Mark[][] {
  const auto = song.lines.map((l, i) => (l.marks?.length ? l.marks : (scheme?.marks[i] ?? [])))
  // 修订号不匹配时旧行号不可信，退回原始数据，避免换 LRC 后串色
  const entry = overrides[song.id]
  const usable = entry && entry.revision === lyricRevision(song) ? entry.lines : null
  return song.lines.map((_, i) => usable?.[i] ?? auto[i] ?? [])
}

export function composeTags(song: Song, scheme: SchemeAnalysis | null): (string | null)[] {
  return song.lines.map((_, i) => {
    const tag = scheme?.tags[i]
    return tag ? `${tag.mod ? tag.mod + ' ' : ''}${tag.label}` : null
  })
}
