/**
 * 歌词字符坐标。
 *
 * 内部统一用 UTF-16 offset（与 DOM Range、Mark.at 一致），
 * 需要逐字动画时再显式换算成 grapheme / 码点下标。
 * 这样可以避免 emoji、扩展汉字、组合重音导致「标注在第 3 个字，动画点亮第 4 个字」。
 */

export type TextSpan = { start: number; end: number }

export function graphemes(text: string): string[] {
  const Seg = (Intl as any)?.Segmenter
  if (Seg) {
    const seg = new Seg(undefined, { granularity: 'grapheme' })
    return Array.from(seg.segment(text), (s: any) => s.segment as string)
  }
  return Array.from(text)
}

/** 每个 grapheme 在 UTF-16 中的起始 offset，末尾再补一个 text.length */
export function graphemeOffsets(text: string): number[] {
  const out: number[] = []
  let at = 0
  for (const g of graphemes(text)) {
    out.push(at)
    at += g.length
  }
  out.push(text.length)
  return out
}

/** UTF-16 offset → grapheme 下标（夹在合法范围内） */
export function offsetToGrapheme(text: string, offset: number): number {
  const offsets = graphemeOffsets(text)
  if (!offsets.length) return 0
  let lo = 0
  let hi = offsets.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (offsets[mid] <= offset) lo = mid + 1
    else hi = mid - 1
  }
  return Math.max(0, Math.min(offsets.length - 2, hi))
}

/** Mark 的 [at, at+len) → grapheme 区间 */
export function spanToGraphemes(text: string, span: TextSpan): [number, number] {
  return [
    offsetToGrapheme(text, span.start),
    offsetToGrapheme(text, Math.max(span.start, span.end - 1)),
  ]
}

/** grapheme 区间 → UTF-16 span */
export function graphemesToSpan(text: string, from: number, to: number): TextSpan {
  const offsets = graphemeOffsets(text)
  if (offsets.length < 2) return { start: 0, end: 0 }
  const a = Math.max(0, Math.min(offsets.length - 2, from))
  const b = Math.max(a, Math.min(offsets.length - 2, to))
  return { start: offsets[a], end: offsets[b + 1] }
}
