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
  it('money / honey 的音素韵尾一致（含重音）', async () => {
    await ensureEnDict()
    const a = buildLine('money')
    const b = buildLine('honey')
    expect(a.map((s) => s.strict)).toEqual(['AH1N', 'IY0'])
    expect(b.map((s) => s.strict)).toEqual(['AH1N', 'IY0'])
    // 宽松键去掉重音数字，只留音素骨架
    expect(a.map((s) => s.key)).toEqual(['AHN', 'IY'])
  })

  it('standing / landing 是双音节同韵', async () => {
    await ensureEnDict()
    const a = buildLine('standing').map((s) => s.strict).join('|')
    const b = buildLine('landing').map((s) => s.strict).join('|')
    expect(a).toBe(b)
    expect(a).toContain('1') // 重音保留
  })

  it('life / knife 同韵，life / light 不同韵', async () => {
    await ensureEnDict()
    expect(buildLine('life')[0].strict).toBe('AY1F')
    expect(buildLine('knife')[0].strict).toBe('AY1F')
    expect(buildLine('light')[0].strict).toBe('AY1T')
  })

  it('严格档从最后重音元音起算：nation / motion 不再因弱读 -tion 误判同韵', async () => {
    await ensureEnDict()
    const nation = buildLine('nation').map((s) => s.strict)
    const motion = buildLine('motion').map((s) => s.strict)
    // 两条链的最后一个音节都是弱读 AH0N，但严格键的首音节不同
    expect(nation[0]).toBe('EY1SH')
    expect(motion[0]).toBe('OW1SH')
    expect(nation.join('|')).not.toBe(motion.join('|'))
  })

  it('多读音词标低置信度：read 第一读音是 EH1D（过去式），另一读音 IY1D', async () => {
    await ensureEnDict()
    const read = buildLine('read')[0]
    expect(read.strict).toBe('EH1D')
    expect(read.ambiguous).toBe(true)
    const seed = buildLine('seed')[0]
    expect(seed.strict).toBe('IY1D')
    expect(seed.ambiguous).toBe(false)
  })

  it('词典外的词退回字母规则，仍能组成韵键', () => {
    const s = buildLine('blorptastic')
    expect(s.length).toBeGreaterThan(0)
    expect(s[0].strict.startsWith('~')).toBe(true)
  })
})

describe('多读音与弱读尾', () => {
  it('多读音词保留 alternatives 但不进严格档', async () => {
    await ensureEnDict()
    const read = buildLine('read').filter((s) => s.word)
    expect(read.length).toBeGreaterThan(0)
    expect(read.every((s) => s.ambiguous === true)).toBe(true)
    expect(read.some((s) => !!s.alternatives?.length)).toBe(true)
  })

  it('弱读尾音节被标记，不能单独成严格韵', async () => {
    await ensureEnDict()
    const nation = buildLine('nation')
    expect(nation.some((s) => s.weakTail)).toBe(true)
    expect(nation[nation.length - 1].weakTail).toBe(true)
  })
})
