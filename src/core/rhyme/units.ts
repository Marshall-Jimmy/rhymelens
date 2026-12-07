import { pinyin } from 'pinyin-pro'
import { familyOf, normalizeFinal, type RhymeFamily } from './finals'

/**
 * 音节化：把一行歌词拆成「可比对的音节序列」。
 *
 * 中文：一个字 = 一个音节。韵母 + 声调，并拆出声母 / 韵腹 / 韵尾，
 *       用来判头韵（声母相同）、叠韵（韵母相同）、谐韵（韵腹或韵尾相同）。
 * 英文：一个单词 = 1~3 个音节，韵尾来自 CMU 发音词典（money → AHN|IY）。
 *       词典没收录的（俚语、人名）退回字母规则，只当单音节。
 *
 * 每个音节的键分三层：
 *   strict —— 韵母/音素串完全一致（正押）
 *   key    —— 中文按十三辙韵族，英文同 strict（不认「只比元音」的宽韵）
 *   另有 vowel（韵腹）与 coda（韵尾），用于英文的元音韵/辅音韵判断。
 */
export type Syll = {
  at: number
  len: number
  text: string
  strict: string
  key: string
  tone: number
  /** 声母 / 首辅音，用于头韵 */
  initial: string
  vowel: string
  coda: string
  /** 是否英文单词（英文只标整个词） */
  word: boolean
  /** 英文词典多读音词：低置信度，不与单读音命中混算 */
  ambiguous?: boolean
  /** 其他合法读音的韵尾串，供宽松候选使用（默认不计正押） */
  alternatives?: string[]
  /** 字母规则兜底，不进严格统计 */
  fallback?: boolean
  /** 主重音之后的弱读音节：不能单独充当词尾严格韵 */
  weakTail?: boolean
}

const HAN = /[\u3400-\u4dbf\u4e00-\u9fff]/
const APICAL = new Set(['zh', 'ch', 'sh', 'r', 'z', 'c', 's'])
const WORD = /[A-Za-z][A-Za-z'’-]*/g

/* ---------- 韵母拆分 ---------- */

/** 韵母 → 韵腹 + 韵尾（ian → a/n，uang → a/ng，er → e/r） */
export function splitFinal(f: string): { vowel: string; coda: string } {
  if (!f) return { vowel: '', coda: '' }
  let coda = ''
  if (f.endsWith('ng')) coda = 'ng'
  else if (f.endsWith('n')) coda = 'n'
  else if (f.endsWith('r')) coda = 'r'
  const body = coda ? f.slice(0, -coda.length) : f
  // 去掉介音 i/u/v，留下主元音
  const nucleus = body.replace(/^[iuv]+/, '') || body
  return { vowel: nucleus, coda }
}

/* ---------- 英文发音词典 ---------- */

type EnDict = Record<string, string>
let EN: EnDict | null = null

/** 按需加载（文本词典，gzip 约 64KB） */
let enPromise: Promise<void> | null = null

export async function ensureEnDict(): Promise<void> {
  if (EN) return
  if (enPromise) return enPromise
  enPromise = (async () => {
  const map: EnDict = {}
  try {
    const mod = await import('../../data/en-rhyme.txt?raw')
    const raw = ((mod as any).default ?? '') as string
    for (const line of raw.split('\n')) {
      const tab = line.indexOf('\t')
      if (tab < 0) continue
      map[line.slice(0, tab)] = line.slice(tab + 1).trim()
    }
  } catch {
    /* 词典缺失时全部退回字母规则 */
  }
  EN = map
  })().finally(() => {
    enPromise = null
  })
  return enPromise
}

export function hasEnDict() {
  return !!EN && Object.keys(EN).length > 0
}

const VOWEL_PHON = /^(AA|AE|AH|AO|AW|AY|EH|ER|EY|IH|IY|OW|OY|UH|UW)/

/** 英文首音：用于头韵，按字母近似（sh/ch/th/ph/wh 视作一个音） */
function enOnset(word: string): string {
  const w = word.toLowerCase().replace(/[^a-z]/g, '')
  const digraph = /^(sh|ch|th|ph|wh|gh|ck)/.exec(w)
  if (digraph) return digraph[1]
  return w[0] ?? ''
}

/**
 * 词典里的韵尾串（新格式）：`EH1D,IY1D` 是多读音，`EY1SH|AH0N` 是多音节。
 * 重音数字保留在 key/strict 里：严格档从最后重音元音比到词尾，
 * 因此 nation(EY1SH) 与 motion(OW1SH) 不会因弱读 AH0N 被判成完全同韵。
 * 多读音词标 ambiguous=true，运行时按低置信度处理。
 */
function fromDict(word: string): Syll[] | null {
  const v = EN?.[word]
  if (!v) return null
  const prons = v.split(',').map((p) => p.trim()).filter(Boolean)
  if (!prons.length) return null
  const ambiguous = prons.length > 1
  const syls = prons[0].split('|')
  // 词级严格尾韵：只有最后一个主重音音节能代表这个词。
  // nation 的末尾 AH0N 是弱读，不能拿它和 motion 的 AH0N 判正押。
  let lastPrimary = -1
  syls.forEach((rime, i) => {
    if (/1/.test(rime)) lastPrimary = i
  })
  if (lastPrimary < 0) lastPrimary = syls.length - 1
  return syls.map((rime, i) => {
    const vowel = VOWEL_PHON.exec(rime)?.[1] ?? rime
    const skeleton = rime.replace(/[0-9]/g, '')
    const weakTail = i > lastPrimary
    return {
      at: -1,
      len: 0,
      text: word,
      strict: rime,
      weakTail,
      key: skeleton,
      tone: 0,
      initial: enOnset(word),
      vowel,
      coda: rime.slice(vowel.length),
      word: true,
      ambiguous,
      // 其他读音保留为候选；read/seed 与 read/bed 可以同时成立
      alternatives: ambiguous ? prons.slice(1).map((p) => p.split('|').map((r) => r.replace(/[0-9]/g, '')).join('|')) : undefined,
    }
  })
}

/** 词典没收录时退回字母规则，只给一个音节 */
function fromRule(word: string): Syll[] {
  const w = word.toLowerCase().replace(/[^a-z]/g, '')
  if (!w) return []
  const r = ruleRime(w)
  const key = r.split(':')[0] || r
  return [
    {
      at: -1,
      len: 0,
      text: word,
      strict: `~${r}`,
      key: `~${key}`,
      tone: 0,
      initial: enOnset(word),
      vowel: key,
      coda: r.split(':')[1] ?? '',
      word: true,
      fallback: true,
    },
  ]
}

/** 字母规则韵尾：life → i:f，me → i: */
function ruleRime(w: string): string {
  const vowels = 'aeiouy'
  if (w.length < 2) return w
  if (/^(me|he|be|we|she|the)$/.test(w)) return 'i:'
  if (w === 'you') return 'u:'
  let end = w.length - 1
  if (w[end] === 'e' && end > 1 && !vowels.includes(w[end - 1])) end -= 1
  let i = end
  while (i >= 0 && !vowels.includes(w[i])) i--
  if (i < 0) return w
  let start = i
  while (start > 0 && vowels.includes(w[start - 1])) start--
  if (w[i + 1] === 'w' && i + 1 <= end && /^(e|a)$/.test(w.slice(start, i + 1))) i += 1
  let v = w.slice(start, i + 1)
  if (/^(ee|ea|ie|ei|ey|i|y)$/.test(v)) v = 'i'
  else if (/^(oo|ue|ew|ui|u)$/.test(v)) v = 'u'
  else if (/^(ou|au|aw)$/.test(v)) v = 'au'
  else if (/^(ai|ay)$/.test(v)) v = 'ai'
  else if (/^(oa|ow|oe|o)$/.test(v)) v = 'o'
  let coda = w.slice(i + 1, end + 1).replace(/ck$/, 'k').replace(/ph$/, 'f').replace(/gh/, '')
  coda = coda.replace(/(.)\1$/, '$1').replace(/mb$/, 'm')
  return `${v}:${coda}`
}

/* ---------- 单行切分 ---------- */

export function isHan(ch: string) {
  return HAN.test(ch)
}

export function hasHan(text: string) {
  return HAN.test(text)
}

export function buildLine(text: string): Syll[] {
  const out: Syll[] = []
  const chars = [...text]

  // 中文
  if (chars.some(isHan)) {
    const hanChars: { ch: string; at: number }[] = []
    chars.forEach((ch, i) => {
      if (isHan(ch)) hanChars.push({ ch, at: i })
    })
    let finals: string[] = []
    let initials: string[] = []
    try {
      finals = pinyin(text, {
        pattern: 'final',
        toneType: 'num',
        type: 'array',
        nonZh: 'removed',
      }) as string[]
      initials = pinyin(text, {
        pattern: 'initial',
        toneType: 'none',
        type: 'array',
        nonZh: 'removed',
      }) as string[]
    } catch {
      /* 退回单字 */
    }

    hanChars.forEach((c, i) => {
      const raw = finals[i] ?? ''
      const m = /^([^\d]+)(\d)?$/.exec(String(raw))
      const final = normalizeFinal(m?.[1] ?? String(raw))
      const tone = m?.[2] ? Number(m[2]) : 0
      const initial = String(initials[i] ?? '')
      // 知/吃/诗/日/资/次/思 的 -i 与「衣」不是同一个韵
      const strict = final === 'i' && APICAL.has(initial) ? 'ii' : final
      const { vowel, coda } = splitFinal(strict)
      out.push({
        at: c.at,
        len: 1,
        text: c.ch,
        strict,
        key: familyOf(strict) as RhymeFamily | 'none',
        tone,
        initial,
        vowel,
        coda,
        word: false,
      })
    })
  }

  // 英文
  if (/[A-Za-z]/.test(text)) {
    WORD.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = WORD.exec(text))) {
      const word = m[0]
      const syl = fromDict(word.toLowerCase()) ?? fromRule(word)
      for (const s of syl) out.push({ ...s, at: m.index, len: word.length, text: word })
    }
  }

  return out.sort((a, b) => a.at - b.at)
}
