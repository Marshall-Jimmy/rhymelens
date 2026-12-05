import type { LyricLine, Mark, RhymeColor, Section } from '../core/lyrics/types'

/**
 * 行内标注语法：
 *   "当年说了{{再见|orange}}果然成了{{永别|pink}}"
 * 花括号内为「文本|颜色」，支持多字。
 */
const MARK_RE = /\{\{(.+?)\|(\w+)\}\}/g

export function parseMarked(raw: string): { text: string; marks: Mark[] } {
  const marks: Mark[] = []
  let text = ''
  let last = 0
  let m: RegExpExecArray | null
  MARK_RE.lastIndex = 0
  while ((m = MARK_RE.exec(raw))) {
    const before = raw.slice(last, m.index)
    text += before
    const at = text.length
    const word = m[1]
    text += word
    marks.push({ at, len: word.length, color: m[2] as RhymeColor })
    last = m.index + m[0].length
  }
  text += raw.slice(last)
  return { text, marks }
}

export type RawLine = {
  t?: number
  s?: string
  raw: string
}

export function buildLines(raw: RawLine[]): LyricLine[] {
  return raw.map((r, i) => {
    const { text, marks } = parseMarked(r.raw)
    return {
      id: i + 1,
      t: r.t ?? 0,
      text,
      section: (r.s as Section) ?? undefined,
      marks,
    }
  })
}

/** 按顺序自动补 end */
export function withEnds(lines: LyricLine[], duration: number): LyricLine[] {
  return lines.map((l, i) => ({
    ...l,
    end: i + 1 < lines.length ? lines[i + 1].t : duration,
  }))
}
