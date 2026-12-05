import { describe, expect, it } from 'vitest'
import { estimateCharTimes, litCountAt } from '../timing'

describe('estimateCharTimes 逐字时间估算', () => {
  it('英文按单词共享时间点，不会一个字母一个字母蹦', () => {
    const t = estimateCharTimes('see falling', 0, 2)
    const chars = [...'see falling']
    // "falling" 七个字母必须是同一个时间点
    const startIdx = chars.indexOf('f')
    const same = t.slice(startIdx, startIdx + 7)
    expect(new Set(same.map((v) => v.toFixed(4))).size).toBe(1)
    // 而 "see" 和 "falling" 之间必须有先后
    expect(t[startIdx]).toBeGreaterThan(t[0])
  })

  it('中文一字一个时间点，且严格递增、落在行区间内', () => {
    const t = estimateCharTimes('我们都在听', 10, 12)
    expect(t).toHaveLength(5)
    for (let i = 1; i < t.length; i++) expect(t[i]).toBeGreaterThan(t[i - 1])
    expect(t[0]).toBeCloseTo(10, 3)
    expect(t[t.length - 1]).toBeLessThan(12)
  })

  it('已有真实逐字时间时原样返回', () => {
    const real = [1, 2, 3]
    expect(estimateCharTimes('abc', 0, 5, real)).toBe(real)
  })

  it('空文本 / 零长度行也不炸', () => {
    expect(estimateCharTimes('', 0, 0)).toEqual([])
    const t = estimateCharTimes('啊', 3, 3)
    expect(t).toHaveLength(1)
    expect(t[0]).toBeCloseTo(3, 3)
  })
})

describe('litCountAt', () => {
  const times = [0, 1, 2, 3]

  it('返回已唱过的字数（含刚好到点的那一个）', () => {
    expect(litCountAt(times, -1)).toBe(0)
    expect(litCountAt(times, 0)).toBe(1)
    expect(litCountAt(times, 2.5)).toBe(3)
    expect(litCountAt(times, 99)).toBe(4)
  })
})
