export type LrcLine = { t: number; text: string }

// 制作名单 / 版权信息。
// 光列举完整标签永远列不完——真实 LRC 里有「配唱制作人」「和声编写」「音频编辑」
// 这种在角色前后加字的写法。所以按「冒号前 0~8 个字里出现制作角色关键词」来判，
// 并且必须有冒号，正常歌词（「你说你受伤 总比好过没有感情」）不会被误伤。
const CREDIT_WORD =
  '作词|作詞|作曲|编曲|編曲|制作|製作|出品|监制|監製|统筹|統籌|策划|策劃|发行|發行|混音|母带|母帶|录音|錄音|和声|和聲|合声|合聲|人声|人聲|配唱|音频|音頻|编辑|編輯|编写|編寫|吉他|贝斯|貝斯|鼓|后期|後期|视觉|視覺|设计|設計|词|曲'
const META_ZH = new RegExp(
  `^[\\u4e00-\\u9fff]{0,4}(?:${CREDIT_WORD})[\\u4e00-\\u9fffA-Za-z\\s]{0,16}\\s*[:：]`,
)
const META_EN =
  /^(Lyrics?|Lyricist|Written\s+by|Compos(?:er|ed\s+by)|Music(?:\s+by)?|Arrangement|Arranged\s+by|Producer|Produced\s+by|Executive\s+Producer|Mixing|Mixed\s+by|Mastering|Mastered\s+by|Recorded\s+by|Recording|Vocals?|Guitar|Bass|Drums?|Keyboards?|Piano|Programming|Art(?:\s+Design)?|Cover|Label|Copyright|OP|SP|℗|©)\s*[:：]/i
const META_BRACKET = /^\[\s*[^\]]{0,10}(?:作词|作曲|编曲|制作人|Lyrics?|Lyricist|Composer|Producer|Arranger)[^\]]{0,10}\s*[:：][^\]]+\]\s*$/i
const OFFSET_TAG = /^\[offset:\s*([+-]?\d+)\]\s*$/i
const TS_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g
const MAX_LINES = 400
/** 网易云给纯音乐填的占位句，不该当成歌词 */
const PLACEHOLDER = /^(纯音乐|此歌曲为没有填词的纯音乐|请您欣赏|请欣赏|暂无歌词|instrumental)/i

/** 制作名单/版权行，不是歌词 */
export const isCreditLine = (text: string) => {
  const s = text.trim().replace(/^\[|\]$/g, '').trim()
  return META_ZH.test(s) || META_EN.test(s) || META_BRACKET.test(text.trim())
}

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
    if (isCreditLine(text) || PLACEHOLDER.test(text)) continue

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

/** 从分享文本 / 链接里抠歌单 ID。
 *  分享文本可能是「分享歌单: xxx https://… (@网易云音乐)」整段，
 *  所以先从里面找出 URL，再按明确的 id= 参数取，避免误命中 userid= / creatorId=。
 */
export function parsePlaylistId(input: string): string | null {
  const s = input.trim()
  if (/^\d{5,}$/.test(s)) return s
  const url = s.match(/https?:\/\/[^\s<>"'）)]+/)?.[0] || s
  // 不要退化成裸 id=：那会把 userid= / creatorId= 也认成歌单
  const m = url.match(/[?&]id=(\d+)/) || url.match(/playlist\/(\d+)/)
  return m ? m[1] : null
}

/** 取出分享文本里的链接（短链解析用） */
export function extractSharedUrl(input: string): string | null {
  return input.match(/https?:\/\/[^\s<>"'）)]+/)?.[0] || null
}
