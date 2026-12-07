/**
 * 逐字时间估算
 *
 * 网易云的逐字歌词（yrc）要登录态才给，匿名接口只返回行级 LRC，
 * 所以「逐字点亮」只能估。估得好不好，直接决定看起来像不像在唱。
 *
 * 关键不是「按字符数均分」——那样中文还行，英文会变成字母一个个蹦，
 * 因为 `falling` 五个字母其实只占一个音节的时间。
 * 这里的做法是把文本切成「发音单元」：
 *   · 汉字 / 假名：一字一个单元；
 *   · 连续拉丁字母：整个单词算一个单元（长度只做轻微加权）；
 *   · 数字：一个单元；
 *   · 空格与标点：几乎不占时间（0.12），但仍要给一个时间点，否则会出现空档。
 * 再把行长按单元权重切分，同一单元内的字共享同一时间点。
 */

import { graphemes } from './textSpan'

export type CharTiming = {
  /** 每个字符的绝对时间（秒），长度等于 [...text].length */
  times: number[]
}

type Unit = { from: number; to: number; weight: number }

/** 把字符切成发音单元：连续拉丁字母/数字各自成组，汉字一字一组 */
function buildUnits(chars: string[]): Unit[] {
  const units: Unit[] = []
  const isLatin = (c: string) => /[A-Za-z]/.test(c)
  const isDigit = (c: string) => /[0-9]/.test(c)
  const isCjk = (c: string) => /[\u3000-\u9fff\uac00-\ud7af]/.test(c)
  let i = 0
  while (i < chars.length) {
    const c = chars[i]
    if (isLatin(c)) {
      let j = i
      while (j < chars.length && isLatin(chars[j])) j++
      // 一个单词算 1 个单元，长词略多一点时间
      units.push({ from: i, to: j, weight: 1 + Math.min(0.6, (j - i - 1) * 0.08) })
      i = j
      continue
    }
    if (isDigit(c)) {
      let j = i
      while (j < chars.length && isDigit(chars[j])) j++
      units.push({ from: i, to: j, weight: 0.6 + Math.min(0.8, (j - i - 1) * 0.1) })
      i = j
      continue
    }
    if (isCjk(c)) {
      units.push({ from: i, to: i + 1, weight: 1 })
      i++
      continue
    }
    // 空格 / 标点 / 其他：几乎不占时间，但仍占一个位置
    units.push({ from: i, to: i + 1, weight: 0.12 })
    i++
  }
  return units
}

/**
 * 给一行歌词估逐字时间。
 * @param text 行文本
 * @param start 行起始秒
 * @param end 行结束秒（下一句的时间，或按字数兜底）
 * @param wordT 如果已经有真实逐字时间就原样返回（按 grapheme 计）
 */
export function estimateCharTimes(
  text: string,
  start: number,
  end: number,
  wordT?: number[],
): number[] {
  const chars = graphemes(text)
  if (wordT && wordT.length === chars.length) return wordT
  const total = Math.max(0.35, (end > start ? end : start + chars.length * 0.16) - start)
  const units = buildUnits(chars)
  const sum = units.reduce((a, u) => a + u.weight, 0) || 1
  const out = new Array(chars.length).fill(start)
  let acc = 0
  for (const u of units) {
    // 同一单元里的字共享同一个时间点：英文单词才会整体亮起，而不是一个字母一个字母蹦
    const t0 = start + (acc / sum) * total
    for (let k = u.from; k < u.to; k++) out[k] = t0
    acc += u.weight
  }
  return out
}

/** 某时刻已唱到第几个字（返回 0..n） */
export function litCountAt(times: number[], t: number): number {
  let lo = 0
  let hi = times.length - 1
  let hit = 0
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (times[mid] <= t) {
      hit = mid + 1
      lo = mid + 1
    } else hi = mid - 1
  }
  return t < times[0] ? 0 : hit
}
