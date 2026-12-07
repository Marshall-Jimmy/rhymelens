import type { Mark, RhymeColor, Song } from '../lyrics/types'
import { COLOR_ORDER } from '../lyrics/types'
import { buildLine, ensureEnDict, type Syll } from './units'
import { isCreditLine, isPlaceholderLine } from '../import/lrc'

/**
 * 押韵结构分析（**只说唱口径**）
 *
 * 说唱的韵脚分类：
 *   1. 句尾 + 相邻行      → 连押：单押 / 双押 / 三押 / 四押 / 五押 / 六押
 *   2. 句尾 + 隔一行      → 隔句押（ABAB / ABCB）
 *   3. 句尾 + 隔多行      → 跳押（远距离回押）
 *   4. 错位（一句在尾、一句在句中，距句尾相差 ≤1 音节） → 跳押
 *   5. 同一行内、中间隔字 → 句中押（也叫内韵、隔字押）
 *   6. 整行重复           → 重复句（不按 N 押计数）
 *
 * 正押 vs 斜韵：韵母完全相同为「正押」；只有十三辙韵族相同为「斜韵」（虚线下划线）。
 * 声调：说唱的双押通常要求声调一致，故意换调是进阶技巧 → 单独计「变调」。
 * 全曲层面另有「换韵」（韵段切换次数）与「押韵行」（有韵脚的行占比）。
 *
 * ⚠️ 术语边界：双声、叠韵、顶真、复沓、回环是**诗词格律 / 修辞学**的概念，
 *    不是说唱韵脚，不能算进押韵数。双声、叠韵作为音韵现象单独列一组（不计入押韵），
 *    顶真、复沓已从统计中移除。
 */

const MAX_LEN = 6
/** 句尾互押可以隔很多行（副歌回押），非句尾必须就近 */
const WINDOW_TAIL = 24
const WINDOW_OTHER = 4
const INNER_GAP = 4

export type RhymeKind = 'end' | 'gap' | 'jump' | 'inner'

type Win = {
  line: number
  start: number
  len: number
  tail: boolean
  /** 距离句尾还有几个音节（0 = 句尾） */
  rev: number
  /** 覆盖的单词数（英文用来看复合押） */
  words: number
  /** 含多读音词：严格命中降为低置信度，不与单读音混算 */
  ambiguous: boolean
  seq: string
  loose: string
  /** 多读音产生的其他宽松键，默认不进正押 */
  looseKeys: string[]
  text: string
  syls: Syll[]
}

type Match = {
  a: Win
  b: Win
  len: number
  kind: RhymeKind
  distance: number
  near: boolean
  compound: boolean
  priority: number
  color: RhymeColor
}

export type LineTag = {
  /** 单押 / 双押 / 三押 … / 句中押 / 重复句 */
  label: string
  /** 隔句 / 跳押 */
  mod?: string
  color: RhymeColor
  near?: boolean
}

export type SchemeLink = {
  line: number
  partner: number
  kind: RhymeKind
  len: number
  near: boolean
  compound: boolean
  textA: string
  textB: string
}

export type SchemeStats = {
  /* ---- 韵脚（说唱口径，计入押韵） ---- */
  single: number
  double: number
  triple: number
  quad: number
  penta: number
  hexa: number
  /** 隔句押（隔一行回押） */
  gap: number
  /** 跳押（跨多行，或句尾对句中） */
  jump: number
  /** 句中押（内韵） */
  inner: number
  /** 最长连押（连续同韵的行数） */
  maxChain: number
  /** 斜韵（只有韵族相同）的行数 */
  slant: number
  /** 变调：多音节韵脚里声调对不上的次数（说唱里属进阶技巧） */
  toneOff: number

  /* ---- 全曲结构 ---- */
  /** 换韵次数：句尾韵脚切换的次数 */
  modulation: number
  /** 有韵脚判定的行数 / 总行数 */
  rhymed: number
  lines: number
  /** 整行重复（副歌复沓），不按 N 押计数 */
  repeat: number

  /* ---- 音韵（诗词术语，不计入押韵，只作参考） ---- */
  /** 句首同声：相邻两行首字声母相同（alliteration） */
  head: number
  /** 叠韵：句内相邻两字韵母相同（诗词里的叠韵词） */
  redup: number

  /* ---- 英文 ---- */
  /** 元音韵：元音相同、韵尾不同 */
  assonance: number
  /** 最长元音链 */
  vowelChain: number
  /** 辅音韵：韵尾相同、元音不同 */
  consonance: number
  /** 复合押：整词 vs 跨词（compound / mosaic） */
  compound: number
}

export type SchemeAnalysis = {
  marks: Mark[][]
  tags: (LineTag | null)[]
  links: (SchemeLink | null)[]
  /** 韵式，如 "AABBABAB" */
  scheme: string
  /** 识别到的常见韵式 */
  patterns: string[]
  stats: SchemeStats
}

const LABEL = ['', '单押', '双押', '三押', '四押', '五押', '六押']
const PATTERN_SET = ['AABB', 'ABAB', 'ABBA', 'AAAA', 'AABA', 'ABCB', 'AAAB']

/** 多读音词：把每个合法读音代入宽松键，作为候选而不是正押 */
function expandLooseKeys(slice: Syll[]): string[] {
  let keys = [slice.map((s) => s.key).join('|')]
  for (let i = 0; i < slice.length; i++) {
    const alts = slice[i].alternatives
    if (!alts?.length) continue
    const base = keys.slice()
    for (const alt of alts) {
      for (const k of base) {
        keys.push(k.split('|').map((part, j) => (j === i ? alt : part)).join('|'))
      }
    }
  }
  return Array.from(new Set(keys))
}

function makeWindows(lines: Syll[][]): Win[] {
  const out: Win[] = []
  lines.forEach((syls, line) => {
    const n = syls.length
    for (let len = 1; len <= MAX_LEN; len++) {
      for (let start = 0; start + len <= n; start++) {
        const slice = syls.slice(start, start + len)
        if (slice.some((s) => !s.strict || s.key === 'none')) continue
        // 弱读尾音节单独成窗时不是词级正押（nation 的 AH0N 不能单独和 motion 的 AH0N 算严格）
        if (slice.every((s) => s.weakTail)) continue
        const words = new Set(slice.map((s) => `${s.at}:${s.len}`)).size
        out.push({
          line,
          start,
          len,
          tail: start + len === n,
          rev: n - (start + len),
          words,
          ambiguous: slice.some((s) => s.ambiguous),
          seq: slice.map((s) => s.strict).join('|'),
          loose: slice.map((s) => s.key).join('|'),
          looseKeys: expandLooseKeys(slice),
          text: slice.map((s) => s.text).join(''),
          syls: slice,
        })
      }
    }
  })
  return out
}

/**
 * 优先级：位置 > 音节数 > 正押/斜韵。
 * 双押哪怕只是斜韵，也强过单押的正押——这是说唱里公认的排序，
 * 否则一个“单字同韵”会先把位置占掉，长韵反而匹配不上。
 */
function priorityOf(kind: RhymeKind, len: number, distance: number, tail: boolean, strict: boolean) {
  const base: Record<RhymeKind, number> = { end: 1000, gap: 800, jump: 600, inner: 400 }
  return base[kind] + len * 120 + (strict ? 60 : 0) + (tail ? 40 : 0) - Math.max(0, distance - 1) * 10
}

/**
 * 判定一对窗口算不算押韵、算哪一类。
 *
 * 关键约束：非句尾的匹配必须「位置对齐」——两个窗口距离各自句尾的音节数相差 ≤1，
 * 且至少双字。否则任何一处单字巧合都会被算成跳押，统计会爆炸。
 */
function classify(a: Win, b: Win): { kind: RhymeKind; distance: number } | null {
  const distance = Math.abs(a.line - b.line)

  if (distance === 0) {
    if (a.start === b.start) return null // 同一个窗口
    const gap = Math.abs(a.start - b.start) - a.len
    if (gap < 1 || gap > INNER_GAP) return null // 挨着的两个词不算内押
    if (a.len < 2) return null // 单字内押太噪
    if (a.text === b.text) return null // 同句重复同一个词是叠词，不是内押
    return { kind: 'inner', distance: 0 }
  }

  // 同一个单字重复（BRO / BRO）是「同字」，信息量为零，不计
  if (a.len === 1 && a.text === b.text) return null

  if (a.tail && b.tail) {
    if (distance === 1) return { kind: 'end', distance }
    if (distance === 2) return { kind: 'gap', distance }
    return { kind: 'jump', distance }
  }

  if (a.len < 2) return null
  if (Math.abs(a.rev - b.rev) > 1) return null
  return { kind: 'jump', distance }
}

function pairKey(a: Win, b: Win): string {
  const id = (w: Win) => `${w.line}:${w.start}:${w.len}`
  const x = id(a)
  const y = id(b)
  return x < y ? `${x}|${y}` : `${y}|${x}`
}

function collect(
  windows: Win[],
  used: Set<string>,
  strict: boolean,
  out: Match[],
  colorOf: Map<string, RhymeColor>,
  colorSlot: { n: number },
  allowInnerLoose = false,
  strictPairs?: Set<string>,
) {
  const groups = new Map<string, Win[]>()
  for (const w of windows) {
    // 多读音词（如 read）与字母规则兜底都不进严格档：
    // 前者可能与 seed 同韵也可能不同，后者只是拼写近似。
    if (strict && (w.ambiguous || w.syls.some((s) => s.fallback))) continue
    const keys = strict ? [w.seq] : w.looseKeys
    for (const k of keys) {
      const arr = groups.get(k)
      if (arr) arr.push(w)
      else groups.set(k, [w])
    }
  }

  for (const [key, list] of groups) {
    if (list.length < 2) continue
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i]
        const b = list[j]
        if (!strict && a.seq === b.seq) continue // 严韵已经处理过
        // 宽松阶段只补严格阶段没接纳过的 span 对，避免同一处重复上色
        if (!strict && strictPairs?.has(pairKey(a, b))) continue
        const d = Math.abs(a.line - b.line)
        const limit = a.tail && b.tail ? WINDOW_TAIL : WINDOW_OTHER
        if (d > limit) continue
        const cls = classify(a, b)
        if (!cls) continue
        if (!strict && cls.kind === 'inner' && !allowInnerLoose) continue // 句中押默认只认严韵
        const free = (w: Win) => w.syls.every((_, k2) => !used.has(`${w.line}:${w.start + k2}`))
        if (!free(a) || !free(b)) continue
        const colorKey = strict ? key : `~${key}`
        let color = colorOf.get(colorKey)
        if (!color) {
          color = COLOR_ORDER[colorSlot.n % COLOR_ORDER.length]
          colorOf.set(colorKey, color)
          colorSlot.n++
        }
        out.push({
          a,
          b,
          len: a.len,
          kind: cls.kind,
          distance: cls.distance,
          near: !strict,
          compound: a.words !== b.words,
          priority: priorityOf(cls.kind, a.len, cls.distance, a.tail || b.tail, strict),
          color,
        })
      }
    }
  }
}

/**
 * 押韵链：原片的标法是「两行之间同时有 2~3 组对应位置的韵」，
 * 例如「我以为[赚]很多[钱]就不会再[有伤心]」/「那时能[站]你[面前]…[you love me]」。
 * 每条链各自一个颜色，不是只标句尾那一条。
 *
 * 约束：同韵族（严韵优先）、位置对齐（行首序号或距句尾序号相差 ≤1）、
 * 至少 2 条链才成立，避免任意单字巧合被当成链。
 */
type Chain = { at: number; len: number; color: RhymeColor; near: boolean; key: string }

function chainCandidates(a: Syll[], b: Syll[]) {
  type Seg = { at: number; len: number; ord: number; rev: number; key: string; strict: string; text: string }
  const segs = (syls: Syll[]): Seg[] => {
    const out: Seg[] = []
    syls.forEach((s, ord) => {
      // 英文按整个词算；中文取 1~2 字
      const maxLen = s.word ? 1 : 2
      for (let len = 1; len <= maxLen; len++) {
        const part = syls.slice(ord, ord + len)
        if (part.some((x) => !x.key || x.key === 'none')) continue
        if (s.word && part.length !== 1) continue
        out.push({
          at: s.at,
          len: s.word ? s.len : len,
          ord,
          rev: syls.length - ord - len,
          key: part.map((x) => x.key).join('|'),
          strict: part.map((x) => x.strict).join('|'),
          text: part.map((x) => x.text).join(''),
        })
      }
    })
    return out
  }

  const cand: { x: Seg; y: Seg; near: boolean; score: number }[] = []
  for (const x of segs(a)) {
    for (const y of segs(b)) {
      if (x.key !== y.key) continue
      // 链必须「行首序号对齐」；只靠距句尾对齐太松，会把「以/你」这种巧合算成链
      if (Math.abs(x.ord - y.ord) > 1) continue
      if (x.len === 1 && x.text === y.text) continue // 同字重复不算链
      const near = x.strict !== y.strict
      // 宽韵只接受单字 + 同调（赚 zhuàn / 站 zhàn），多字链必须严韵
      if (near && (x.len !== 1 || y.len !== 1)) continue
      const score = x.len * 10 + (near ? 0 : 4) - Math.abs(x.ord - y.ord) - Math.abs(x.rev - y.rev)
      cand.push({ x, y, near, score })
    }
  }
  cand.sort((p, q) => q.score - p.score)

  const usedA = new Set<number>()
  const usedB = new Set<number>()
  const picked: { x: Seg; y: Seg; near: boolean }[] = []
  for (const c of cand) {
    const span = (set: Set<number>, seg: Seg) => {
      for (let k = 0; k < seg.len; k++) if (set.has(seg.at + k)) return false
      return true
    }
    if (!span(usedA, c.x) || !span(usedB, c.y)) continue
    for (let k = 0; k < c.x.len; k++) usedA.add(c.x.at + k)
    for (let k = 0; k < c.y.len; k++) usedB.add(c.y.at + k)
    picked.push(c)
    if (picked.length >= 3) break
  }
  return picked.length >= 2 ? picked : []
}

export async function analyzeScheme(song: Song): Promise<SchemeAnalysis> {
  const needsEn = song.lines.some((l) => /[A-Za-z]/.test(l.text))
  if (needsEn) await ensureEnDict()

  const lines: Syll[][] = song.lines.map((l) => buildLine(l.text))
  const windows = makeWindows(lines)

  // 贪心：按优先级从高到低占位，每行最多参与两处
  const used = new Set<string>()
  const lineUsed = new Map<number, number>()
  // 防御：旧数据 / 手工粘贴的 LRC 里可能还留着「作词：」「Producer:」这些制作信息，
  // 它们不该被当成韵脚（哪怕导入时已经过滤过一遍）。
  const skipLine = song.lines.map((l) => isCreditLine(l.text) || isPlaceholderLine(l.text))
  const canUse = (line: number) => !skipLine[line] && (lineUsed.get(line) ?? 0) < 2
  const takeLine = (line: number) => lineUsed.set(line, (lineUsed.get(line) ?? 0) + 1)

  const all: Match[] = []
  const colorOf = new Map<string, RhymeColor>()
  const colorSlot = { n: 0 }

  collect(windows, used, true, all, colorOf, colorSlot)
  const strictPairs = new Set(all.map((m) => pairKey(m.a, m.b)))
  all.sort((x, y) => y.priority - x.priority)

  const accepted: Match[] = []
  for (const m of all) {
    const free = (w: Win) => w.syls.every((_, k) => !used.has(`${w.line}:${w.start + k}`))
    if (!canUse(m.a.line) || !canUse(m.b.line)) continue
    if (!free(m.a) || !free(m.b)) continue
    accepted.push(m)
    for (let k = 0; k < m.a.len; k++) used.add(`${m.a.line}:${m.a.start + k}`)
    for (let k = 0; k < m.b.len; k++) used.add(`${m.b.line}:${m.b.start + k}`)
    takeLine(m.a.line)
    takeLine(m.b.line)
  }

  // 严韵没覆盖到的位置，用宽韵补一遍（中文斜韵）
  const loose: Match[] = []
  collect(windows, used, false, loose, colorOf, colorSlot, false, strictPairs)
  loose.sort((x, y) => y.priority - x.priority)
  for (const m of loose) {
    const free = (w: Win) => w.syls.every((_, k) => !used.has(`${w.line}:${w.start + k}`))
    if (!canUse(m.a.line) || !canUse(m.b.line)) continue
    if (!free(m.a) || !free(m.b)) continue
    accepted.push(m)
    for (let k = 0; k < m.a.len; k++) used.add(`${m.a.line}:${m.a.start + k}`)
    for (let k = 0; k < m.b.len; k++) used.add(`${m.b.line}:${m.b.start + k}`)
    takeLine(m.a.line)
    takeLine(m.b.line)
  }

  // 句中宽韵（同辙/近音，未取到严韵者）：只作为虚线候选显示，
  // 不进 accepted → 不参与 tags/统计，避免「句中同辙」被当成正式押韵。
  const innerLoose: Match[] = []
  const usedForInner = new Set(used)
  const freeForInner = (w: Win) => w.syls.every((_, k) => !usedForInner.has(`${w.line}:${w.start + k}`))
  for (const w of windows) {
    if (!w.ambiguous && w.seq === w.loose) continue // 英文严韵已覆盖
  }
  collect(windows, usedForInner, false, innerLoose, colorOf, colorSlot, false, strictPairs)
  innerLoose.length = 0
  collect(windows, usedForInner, false, innerLoose, colorOf, colorSlot, true, strictPairs)
  const innerCandidates = innerLoose.filter(
    (m) => m.kind === 'inner' && m.near && freeForInner(m.a) && freeForInner(m.b),
  )

  /* ---------- 标注 ---------- */
  const marks: Mark[][] = song.lines.map(() => [])
  const seen = song.lines.map(() => new Set<string>())
  const addMark = (line: number, at: number, len: number, color: RhymeColor, near?: boolean) => {
    const key = `${at}:${len}`
    if (seen[line].has(key)) return
    seen[line].add(key)
    marks[line].push({ at, len, color, near })
  }


  /* ---------- 每行的标签 ---------- */
  const tags: (LineTag | null)[] = song.lines.map(() => null)
  const best = new Map<number, Match>()

  const consider = (line: number, m: Match, tailOfLine: boolean) => {
    const cur = best.get(line)
    const score = m.priority + (tailOfLine ? 500 : 0)
    const curScore = cur ? cur.priority + (cur.a.tail || cur.b.tail ? 500 : 0) : -1
    if (score > curScore) best.set(line, m)
  }

  for (const m of accepted) {
    // 两字以内的重复词组（「的是/的是」）只是虚词撞车，不当作结构判定
    if (m.a.text === m.b.text && m.len < 3 && song.lines[m.a.line].text !== song.lines[m.b.line].text) {
      continue
    }
    if (m.a.tail) consider(m.a.line, m, true)
    if (m.b.tail) consider(m.b.line, m, true)
    if (!m.a.tail) consider(m.a.line, m, false)
    if (!m.b.tail) consider(m.b.line, m, false)
  }

  // 句中宽韵候选：只画虚线，不进 best/tags/stats。
  // 用户能看到「这里同辙但不算正式押韵」，界面可解释，统计不被污染。
  for (const m of innerCandidates) {
    for (const w of [m.a, m.b]) {
      for (const s of w.syls) addMark(w.line, s.at, s.len, m.color, true)
    }
  }

  // 只按「每行的判定结果」上色：一行最多一处标注，画面不会被刷满，
  // 颜色也和行尾的标签对得上。
  for (const [, m] of best) {
    for (const w of [m.a, m.b]) {
      for (const s of w.syls) addMark(w.line, s.at, s.len, m.color, m.near)
    }
  }
  /* ---------- 押韵链：多行之间成组的对应韵脚 ---------- */
  const chainOf: Chain[][] = song.lines.map(() => [])
  for (let i = 0; i < lines.length; i++) {
    if (skipLine[i]) continue
    let bestPair: { j: number; picked: ReturnType<typeof chainCandidates>; score: number } | null = null
    for (const j of [i + 1, i + 2]) {
      if (j >= lines.length || skipLine[j]) continue
      const picked = chainCandidates(lines[i], lines[j])
      if (!picked.length) continue
      const score = picked.reduce((n, p) => n + p.x.len + p.y.len, 0)
      if (!bestPair || score > bestPair.score) bestPair = { j, picked, score }
    }
    if (!bestPair) continue
    for (const p of bestPair.picked) {
      const key = p.near ? `~${p.x.key}` : p.x.strict
      let color = colorOf.get(key)
      if (!color) {
        color = COLOR_ORDER[colorSlot.n % COLOR_ORDER.length]
        colorOf.set(key, color)
        colorSlot.n++
      }
      chainOf[i].push({ at: p.x.at, len: p.x.len, color, near: p.near, key })
      chainOf[bestPair.j].push({ at: p.y.at, len: p.y.len, color, near: p.near, key })
    }
  }

  // 有链的行用链着色（贴近原片的多链标法），没有链的行沿用单条最佳匹配
  marks.forEach((arr, i) => {
    if (chainOf[i].length) {
      arr.length = 0
      for (const c of chainOf[i]) arr.push({ at: c.at, len: c.len, color: c.color, near: c.near })
    }
  })

  for (const arr of marks) arr.sort((x, y) => x.at - y.at)


  const links: (SchemeLink | null)[] = song.lines.map(() => null)
  for (const [line, m] of best) {
    const mine = m.a.line === line ? m.a : m.b
    const other = m.a.line === line ? m.b : m.a
    links[line] = {
      line,
      partner: other.line,
      kind: m.kind,
      len: m.len,
      near: m.near,
      compound: m.compound,
      textA: mine.text,
      textB: other.text,
    }
  }

  for (const [line, m] of best) {
    if (m.kind === 'inner') {
      tags[line] = { label: '句中', color: m.color, near: m.near }
      continue
    }
    // 只有「整行一字不差」才算重复句（副歌复沓）。
    // 行内有一段相同韵脚串（如「条街的夜晚」）是说唱里的同词押，仍按 N 押计，
    // 否则会低估这种密集押法；两字以内的虚词撞车已在前面过滤掉。
    const wholeLine = song.lines[m.a.line].text === song.lines[m.b.line].text
    const label = wholeLine ? '重复句' : (LABEL[m.len] ?? `${m.len}押`)
    const mod = wholeLine || m.kind === 'end' ? undefined : m.kind === 'gap' ? '隔句' : '跳押'
    tags[line] = { label, mod, color: m.color, near: m.near }
  }

  /* ---------- 韵式 ---------- */
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  const endKeyOf = (syls: Syll[]) => {
    const last = [...syls].reverse().find((s) => s.key && s.key !== 'none')
    return last?.key ?? ''
  }
  const keyToLetter = new Map<string, string>()
  let slot = 0
  const scheme = lines
    .map((syls) => {
      const k = endKeyOf(syls)
      if (!k) return '·'
      let letter = keyToLetter.get(k)
      if (!letter) {
        letter = letters[slot % letters.length]
        keyToLetter.set(k, letter)
        slot++
      }
      return letter
    })
    .join('')

  const patterns: string[] = []
  for (let i = 0; i + 4 <= scheme.length; i++) {
    const w = scheme.slice(i, i + 4)
    if (PATTERN_SET.includes(w) && !patterns.includes(w)) patterns.push(w)
  }

  /* ---------- 统计（按行，不按配对） ---------- */
  const stats: SchemeStats = {
    single: 0,
    double: 0,
    triple: 0,
    quad: 0,
    penta: 0,
    hexa: 0,
    gap: 0,
    jump: 0,
    inner: 0,
    maxChain: 0,
    slant: 0,
    toneOff: 0,
    modulation: 0,
    rhymed: 0,
    lines: song.lines.length,
    repeat: 0,
    head: 0,
    redup: 0,
    assonance: 0,
    vowelChain: 0,
    consonance: 0,
    compound: 0,
  }

  for (const tag of tags) {
    if (!tag) continue
    if (tag.label === '重复句') stats.repeat++
    else if (tag.label === '句中') stats.inner++
    else if (tag.label === '单押') stats.single++
    else if (tag.label === '双押') stats.double++
    else if (tag.label === '三押') stats.triple++
    else if (tag.label === '四押') stats.quad++
    else if (tag.label === '五押') stats.penta++
    else if (tag.label === '六押') stats.hexa++
    if (tag.mod === '隔句') stats.gap++
    if (tag.mod === '跳押') stats.jump++
    if (tag.near) stats.slant++
    stats.rhymed++
  }

  for (const m of accepted) if (m.compound) stats.compound++

  // 变调：多音节韵脚里声调序列不一致（英文无字调，跳过）
  for (const m of accepted) {
    if (m.len < 2 || m.near) continue
    const ta = m.a.syls.map((x) => x.tone).join('')
    const tb = m.b.syls.map((x) => x.tone).join('')
    if (!ta || !tb || ta === '0'.repeat(ta.length) || tb === '0'.repeat(tb.length)) continue
    if (ta !== tb) stats.toneOff++
  }

  /* ---------- 技法：头韵 / 叠韵 / 顶真 / 英文元音韵、辅音韵 ---------- */
  for (let i = 1; i < lines.length; i++) {
    const a = lines[i - 1][0]
    const b = lines[i][0]
    if (a && b && a.initial && a.initial === b.initial && a.text !== b.text) stats.head++
  }

  for (const syls of lines) {
    for (let i = 1; i < syls.length; i++) {
      const a = syls[i - 1]
      const b = syls[i]
      if (a.text !== b.text && a.strict && a.strict === b.strict && a.len === 1) {
        stats.redup++
        break // 每行最多算一次
      }
    }
  }

  /**
   * 元音链（Eminem 的招牌）：只比元音、不管辅音。
   * summa / lumma / dooma 都是 AH，连成一串；「gotta back up」/「mob attack us」
   * 也是靠元音序列对上的。中文已有十三辙，这里只算英文行。
   */
  const enVowelLines = lines.map((syls) => syls.filter((s) => s.word && s.vowel))
  const vGroups = new Map<string, { line: number; start: number; len: number; rev: number }[]>()
  enVowelLines.forEach((syls, line) => {
    for (let len = 3; len <= 4; len++) {
      for (let start = 0; start + len <= syls.length; start++) {
        const key = syls
          .slice(start, start + len)
          .map((s) => s.vowel)
          .join('|')
        const arr = vGroups.get(key) ?? []
        arr.push({ line, start, len, rev: syls.length - (start + len) })
        vGroups.set(key, arr)
      }
    }
  })

  const assonanceLines = new Set<number>()
  const consonanceLines = new Set<number>()
  for (const [, list] of vGroups) {
    if (list.length < 2) continue
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i]
        const b = list[j]
        const d = Math.abs(a.line - b.line)
        const sameLine = d === 0 && Math.abs(a.start - b.start) >= a.len
        const near = d > 0 && d <= 1 && Math.abs(a.rev - b.rev) <= 1
        if (!sameLine && !near) continue
        assonanceLines.add(a.line)
        assonanceLines.add(b.line)
        stats.vowelChain = Math.max(stats.vowelChain, a.len)
      }
    }
  }
  // 同一元音连续出现（AH AH AH AH），这才是 Eminem 那种「元音链」
  enVowelLines.forEach((syls, line) => {
    let run = 1
    for (let i = 1; i < syls.length; i++) {
      if (syls[i].vowel && syls[i].vowel === syls[i - 1].vowel) {
        run++
        if (run >= 3) {
          assonanceLines.add(line)
          stats.vowelChain = Math.max(stats.vowelChain, run)
        }
      } else {
        run = 1
      }
    }
  })

  // 英文的元音韵 / 辅音韵：句尾逐对比较（距离 ≤4），只统计韵尾不完全一致的
  for (let i = 1; i < lines.length; i++) {
    for (let j = i - 1; j >= 0 && i - j <= 4; j--) {
      const a = lines[j][lines[j].length - 1]
      const b = lines[i][lines[i].length - 1]
      if (!a || !b || !a.word || !b.word || a.strict === b.strict) continue
      if (a.vowel && a.vowel === b.vowel && a.coda !== b.coda) {
        assonanceLines.add(i)
        assonanceLines.add(j)
      } else if (a.coda && a.coda === b.coda && a.vowel !== b.vowel) {
        consonanceLines.add(i)
        consonanceLines.add(j)
      }
    }
  }

  // 按「行」计数：一行有元音链就记 1 次，不会被重复副歌的配对数量刷爆
  stats.assonance = assonanceLines.size
  stats.consonance = consonanceLines.size

  let run = 1
  for (let i = 1; i < lines.length; i++) {
    const a = endKeyOf(lines[i - 1])
    const b = endKeyOf(lines[i])
    if (a && a === b) {
      run++
      stats.maxChain = Math.max(stats.maxChain, run)
    } else {
      run = 1
    }
  }
  if (stats.maxChain === 0) stats.maxChain = 1

  // 换韵：相邻两行句尾韵脚不同且都判得出韵，记一次切换
  for (let i = 1; i < lines.length; i++) {
    const a = endKeyOf(lines[i - 1])
    const b = endKeyOf(lines[i])
    if (a && b && a !== b) stats.modulation++
  }

  return { marks, tags, links, scheme, patterns, stats }
}

/* ------------------------------------------------------------------
 * 结果缓存：来回切歌时不必重复分析（1523 首歌单场景下收益明显）
 * 用 songId + 歌词指纹做键，存 sessionStorage，会话结束自动清空。
 * ------------------------------------------------------------------ */

const CACHE_PREFIX = 'rhymelens.scheme.v1:'
const CACHE_INDEX = 'rhymelens.scheme.v1:__keys'
const CACHE_LIMIT = 80

function lyricsFingerprint(song: Song): string {
  let h = 2166136261
  for (const line of song.lines) {
    for (const ch of line.text) {
      h ^= ch.charCodeAt(0)
      h = Math.imul(h, 16777619)
    }
    h ^= 0x9e3779b9
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(36)
}

function touchCacheKey(key: string): void {
  try {
    const keys: string[] = JSON.parse(sessionStorage.getItem(CACHE_INDEX) || '[]')
    const next = keys.filter((k) => k !== key)
    next.push(key)
    while (next.length > CACHE_LIMIT) {
      sessionStorage.removeItem(next.shift()!)
    }
    sessionStorage.setItem(CACHE_INDEX, JSON.stringify(next))
  } catch {
    /* 缓存只是优化，失败不影响功能 */
  }
}

/** 带缓存的版本；命中直接返回上次的分析结果 */
export async function analyzeSchemeCached(song: Song): Promise<SchemeAnalysis> {
  const key = `${CACHE_PREFIX}${song.id}:${lyricsFingerprint(song)}`
  try {
    const raw = sessionStorage.getItem(key)
    if (raw) {
      touchCacheKey(key)
      return JSON.parse(raw) as SchemeAnalysis
    }
  } catch {
    /* 解析失败就当没缓存 */
  }

  const result = await analyzeScheme(song)
  try {
    sessionStorage.setItem(key, JSON.stringify(result))
    touchCacheKey(key)
  } catch {
    /* 容量不足时放弃缓存 */
  }
  return result
}
