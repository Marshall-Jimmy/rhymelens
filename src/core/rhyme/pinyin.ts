import { pinyin } from 'pinyin-pro'

const HAN = /[\u3400-\u4dbf\u4e00-\u9fff]/

export function isHan(ch: string): boolean {
  return HAN.test(ch)
}

/** 单字韵母（不含声调），多音字按最常见读音 */
export function charFinal(ch: string): string {
  if (!isHan(ch)) return ''
  try {
    const r = pinyin(ch, { pattern: 'final', toneType: 'none', type: 'array' }) as string[]
    return (r && r[0]) || ''
  } catch {
    return ''
  }
}

/**
 * 整句逐字韵母：交给 pinyin-pro 做上下文分词，多音字准确率高得多。
 * 返回与「汉字序列」等长的数组。
 */
export function lineFinals(text: string): { chars: string[]; finals: string[] } {
  const chars: string[] = []
  for (const ch of text) if (isHan(ch)) chars.push(ch)
  if (chars.length === 0) return { chars, finals: [] }
  try {
    const arr = pinyin(text, {
      pattern: 'final',
      toneType: 'none',
      type: 'array',
      nonZh: 'removed',
    }) as string[]
    const finals = arr.filter((s) => s !== undefined && s !== null).map((s) => String(s))
    // 长度不齐时退回单字
    if (finals.length !== chars.length) {
      return { chars, finals: chars.map(charFinal) }
    }
    return { chars, finals }
  } catch {
    return { chars, finals: chars.map(charFinal) }
  }
}

export function sentencePinyin(text: string): string {
  try {
    return pinyin(text, { toneType: 'none', type: 'string' })
  } catch {
    return ''
  }
}
