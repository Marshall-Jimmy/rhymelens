import type { Mark, Song } from '../lyrics/types'
import type { SchemeAnalysis } from '../rhyme/scheme'
import { useAnnotations } from '../../state/annotations'

/** 屏幕渲染与视频导出共用同一份「最终标注」，保证所见即所得 */
export function composeMarks(
  song: Song,
  scheme: SchemeAnalysis | null,
  overrides = useAnnotations.getState().overrides,
): Mark[][] {
  const auto = song.lines.map((l, i) => (l.marks?.length ? l.marks : (scheme?.marks[i] ?? [])))
  return song.lines.map((_, i) => overrides[song.id]?.[i] ?? auto[i] ?? [])
}

export function composeTags(song: Song, scheme: SchemeAnalysis | null): (string | null)[] {
  return song.lines.map((_, i) => {
    const tag = scheme?.tags[i]
    return tag ? `${tag.mod ? tag.mod + ' ' : ''}${tag.label}` : null
  })
}
