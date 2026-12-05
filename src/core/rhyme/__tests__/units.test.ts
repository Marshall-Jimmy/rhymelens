import { describe, expect, it } from 'vitest'
import { buildLine, ensureEnDict, splitFinal } from '../units'

describe('音节切分（中文）', () => {
  it('整句取拼音，多音字按上下文（了 → le 而不是 liao）', () => {
    const syls = buildLine('知道了')
    expect(syls).toHaveLength(3)
    expect(syls[2].strict).toBe('e')
    expect(syls[2].tone).toBe(0)
  })

  it('平舌/翘舌的 -i 与「衣」分开（知 ≠ 衣）', () => {
    expect(buildLine('知')[0].strict).toBe('ii')
    expect(buildLine('衣')[0].strict).toBe('i')
    expect(buildLine('字')[0].strict).toBe('ii')
    expect(buildLine('西')[0].strict).toBe('i')
  })

  it('声调跟着字走', () => {
    expect(buildLine('妈')[0].tone).toBe(1)
    expect(buildLine('马')[0].tone).toBe(3)
    expect(buildLine('骂')[0].tone).toBe(4)
  })

  it('韵母拆成韵腹 + 韵尾', () => {
    expect(splitFinal('uang')).toEqual({ vowel: 'a', coda: 'ng' })
    expect(splitFinal('ian')).toEqual({ vowel: 'a', coda: 'n' })
    expect(splitFinal('er')).toEqual({ vowel: 'e', coda: 'r' })
    expect(splitFinal('ao')).toEqual({ vowel: 'ao', coda: '' })
  })

  it('声母用于头韵', () => {
    expect(buildLine('寂')[0].initial).toBe('j')
    expect(buildLine('脚')[0].initial).toBe('j')
    expect(buildLine('天')[0].initial).toBe('t')
  })
})

describe('音节切分（英文，CMU）', () => {
  it('money / honey 的音素韵尾一致', async () => {
    await ensureEnDict()
    const a = buildLine('money')
    const b = buildLine('honey')
    expect(a.map((s) => s.strict)).toEqual(['AHN', 'IY'])
    expect(b.map((s) => s.strict)).toEqual(['AHN', 'IY'])
  })

  it('standing / landing 是双音节同韵', async () => {
    await ensureEnDict()
    const a = buildLine('standing').map((s) => s.strict).join('|')
    const b = buildLine('landing').map((s) => s.strict).join('|')
    expect(a).toBe('AEND|IHNG')
    expect(a).toBe(b)
  })

  it('life / knife 同韵，life / light 不同韵', async () => {
    await ensureEnDict()
    expect(buildLine('life')[0].strict).toBe('AYF')
    expect(buildLine('knife')[0].strict).toBe('AYF')
    expect(buildLine('light')[0].strict).toBe('AYT')
  })

  it('词典外的词退回字母规则，仍能组成韵键', () => {
    const s = buildLine('blorptastic')
    expect(s.length).toBeGreaterThan(0)
    expect(s[0].strict.startsWith('~')).toBe(true)
  })
})
