import { describe, expect, it } from 'vitest'
import {
  activeLineAt,
  charTimesFor,
  effectiveTime,
  lineWindow,
} from '../clock'
import { graphemes, graphemesToSpan, offsetToGrapheme, spanToGraphemes } from '../textSpan'
import type { LyricLine } from '../types'

const line = (t: number, text: string, extra: Partial<LyricLine> = {}): LyricLine => ({
  id: t,
  t,
  text,
  ...extra,
})

describe('统一歌词时钟', () => {
  it('effectiveTime 应用偏移与提前量', () => {
    expect(effectiveTime(10, 0.5)).toBeCloseTo(9.54)
    expect(effectiveTime(Number.NaN)).toBe(0)
  })

  it('activeLineAt 处理空数组、跳转与乱序', () => {
    expect(activeLineAt([], 3)).toBe(0)
    expect(activeLineAt([1, 2, 5], 0)).toBe(0)
    expect(activeLineAt([1, 2, 5], 3)).toBe(1)
    expect(activeLineAt([1, 2, 5], 9)).toBe(2)
  })

  it('真实 wordT 必须单调且在行窗内，否则退回估算', () => {
    const lines = [line(0, 'abc', { wordT: [0, 0.1, 0.2] }), line(3, 'def')]
    expect(charTimesFor(lines, 0)[2]).toBeCloseTo(0.2)
    const bad = [line(0, 'abc', { wordT: [0, 0.9, 0.1] }), line(3, 'def')]
    const times = charTimesFor(bad, 0)
    expect(times[1]).toBeLessThanOrEqual(times[2])
    expect(lineWindow(lines, 0).end).toBe(3)
  })
})

describe('歌词字符坐标', () => {
  it('emoji 与组合字符的 UTF-16/grapheme 换算', () => {
    const text = 'a😀b'
    expect(graphemes(text)).toHaveLength(3)
    expect(offsetToGrapheme(text, 1)).toBe(1) // emoji 高位 surrogate
    expect(offsetToGrapheme(text, 2)).toBe(1) // 低位 surrogate 仍属同一个字
    expect(offsetToGrapheme(text, 3)).toBe(2) // 'b' 的起点
    expect(spanToGraphemes(text, { start: 1, end: 3 })).toEqual([1, 1])
    expect(graphemesToSpan(text, 1, 1)).toEqual({ start: 1, end: 3 })
  })
})
