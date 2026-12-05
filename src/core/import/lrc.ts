export type LrcLine = { t: number; text: string }

const META =
  /^(作词|作曲|编曲|制作|制作人|出品|出品人|监制|统筹|策划|发行|混音|母带|录音|和声|合声|人声|吉他|贝斯|鼓|后期|视觉|OP|SP|词|曲)\s*[:：]/
const OFFSET_TAG = /^\[offset:\s*([+-]?\d+)\]\s*$/i
const TS_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g
const MAX_LINES = 400
/** 网易云给纯音乐填的占位句，不该当成歌词 */
const PLACEHOLDER = /^(纯音乐|此歌曲为没有填词的纯音乐|请您欣赏|请欣赏|暂无歌词|instrumental)/i

/** 制作名单/版权行，不是歌词 */
export const isCreditLine = (text: string) => META.test(text.trim())

/** 纯音乐的占位句（网易云会填「纯音乐，请欣赏」） */
export const isPlaceholderLine = (text: string) => PLACEHOLDER.test(text.trim())

/** 有汉字、英文或数字才算正文，纯标点/装饰音丢掉 */
function hasContent(s: string) {
  return /[\u4e00-\u9fffA-Za-z0-9]/.test(s)
}

/**
 * 解析 LRC。
 *
 * 三个容易踩的坑，这里都处理了：
 *  1. 一行多个时间戳（副歌复用）`[00:12.00][01:20.50]词` —— 必须展开，否则后半段直接丢词；
 *  2. 同一时间戳多行（原文 + 翻译）—— 去重，保留信息量更大的那条；
 *  3. `[offset:±毫秒]` 全局偏移 —— 网易云部分曲目靠它对齐，不处理会整体错位。
 */
export function parseLrc(lrc: string): LrcLine[] {
  if (!lrc) return []

  let shift = 0
  for (const raw of lrc.split(/\r?\n/)) {
    const o = OFFSET_TAG.exec(raw.trim())
    // offset 为正表示歌词提前出现
    if (o) shift = -Number(o[1]) / 1000
  }

  const byTime = new Map<number, string>()

  for (const raw of lrc.split(/\r?\n/)) {
    if (!raw.includes('[')) continue

    TS_TAG.lastIndex = 0
    const stamps: number[] = []
    let lastEnd = 0
    let m: RegExpExecArray | null
    while ((m = TS_TAG.exec(raw))) {
      // 标签必须从行首连续出现，避免正文里的 [xx] 被误认
      if (m.index > lastEnd && raw.slice(lastEnd, m.index).trim()) break
      const ms = Number((m[3] || '0').padEnd(3, '0').slice(0, 3))
      stamps.push(Number(m[1]) * 60 + Number(m[2]) + ms / 1000)
      lastEnd = m.index + m[0].length
    }
    if (stamps.length === 0) continue

    const text = raw.slice(lastEnd).trim()
    if (!text || !hasContent(text)) continue
    if (META.test(text) || PLACEHOLDER.test(text)) continue

    for (const s of stamps) {
      const t = Math.round((s + shift) * 100) / 100
      if (t < 0) continue
      const prev = byTime.get(t)
      // 同刻重复时保留更长的那条（通常是原句而不是残句）
      if (prev === undefined || text.length > prev.length) byTime.set(t, text)
    }
  }

  return [...byTime.entries()]
    .map(([t, text]) => ({ t, text }))
    .sort((a, b) => a.t - b.t)
    .slice(0, MAX_LINES)
}

/** 从分享链接里抠歌单 ID */
export function parsePlaylistId(input: string): string | null {
  const s = input.trim()
  if (/^\d{5,}$/.test(s)) return s
  const m = s.match(/playlist[/?].*?id=(\d+)/) || s.match(/playlist\/(\d+)/) || s.match(/[?&]id=(\d+)/)
  return m ? m[1] : null
}
