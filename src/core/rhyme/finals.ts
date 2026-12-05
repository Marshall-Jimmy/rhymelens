/**
 * 韵母归一化：把拼音韵母映射到「十三辙」韵族。
 * 说唱押韵以韵腹 + 韵尾为准，介音（i/u/ü）不改变韵族。
 */

export type RhymeFamily =
  | 'fa'    // 发花  a ia ua
  | 'suo'   // 梭波  o e uo
  | 'xie'   // 乜斜  ie üe
  | 'gu'    // 姑苏  u
  | 'yi'    // 一七  i ü er
  | 'huai'  // 怀来  ai uai
  | 'hui'   // 灰堆  ei ui
  | 'yao'   // 遥条  ao iao
  | 'you'   // 由求  ou iu
  | 'yan'   // 言前  an ian uan üan
  | 'ren'   // 人辰  en in un ün
  | 'jiang' // 江阳  ang iang uang
  | 'dong'  // 中东  eng ing ong iong
  | 'none'

type FamilyDef = {
  name: string
  finals: string[]
  /** 同族内天然通押 */
  near: RhymeFamily[]
}

export const FAMILIES: Record<Exclude<RhymeFamily, 'none'>, FamilyDef> = {
  fa:    { name: '发花', finals: ['a', 'ia', 'ua'],            near: [] },
  suo:   { name: '梭波', finals: ['o', 'e', 'uo', 'uo'],       near: ['xie'] },
  xie:   { name: '乜斜', finals: ['ie', 've', 'ue'],           near: ['suo'] },
  gu:    { name: '姑苏', finals: ['u'],                        near: [] },
  yi:    { name: '一七', finals: ['i', 'v', 'er', 'ii', 'iii'], near: [] },
  huai:  { name: '怀来', finals: ['ai', 'uai'],                near: ['hui'] },
  hui:   { name: '灰堆', finals: ['ei', 'ui', 'uei'],          near: ['huai'] },
  yao:   { name: '遥条', finals: ['ao', 'iao'],                near: [] },
  you:   { name: '由求', finals: ['ou', 'iu', 'iou'],          near: [] },
  yan:   { name: '言前', finals: ['an', 'ian', 'uan', 'van'],  near: ['ren', 'jiang'] },
  ren:   { name: '人辰', finals: ['en', 'in', 'un', 'vn'],     near: ['yan', 'dong'] },
  jiang: { name: '江阳', finals: ['ang', 'iang', 'uang'],      near: ['yan'] },
  dong:  { name: '中东', finals: ['eng', 'ing', 'ong', 'iong'], near: ['ren'] },
}

const FINAL_INDEX = new Map<string, RhymeFamily>()
for (const [key, def] of Object.entries(FAMILIES)) {
  for (const f of def.finals) FINAL_INDEX.set(f, key as RhymeFamily)
}

/** 去掉声调标记，兼容 pinyin-pro 返回 ü/v 两种写法 */
export function normalizeFinal(raw: string): string {
  if (!raw) return ''
  let f = raw.toLowerCase().trim()
  f = f.replace(/[0-9]/g, '').replace(/ü/g, 'v').replace(/u:/g, 'v')
  // pinyin-pro 对 zhi/chi/shi/ri/zi/ci/si 返回 -i，这里统一
  if (f === '-i' || f === 'i0') f = 'i'
  return f
}

export function familyOf(final: string): RhymeFamily {
  const f = normalizeFinal(final)
  if (!f) return 'none'
  const direct = FINAL_INDEX.get(f)
  if (direct) return direct
  // 兜底：按韵尾推断
  if (f.endsWith('iang') || f.endsWith('uang') || f.endsWith('ang')) return 'jiang'
  if (f.endsWith('iong') || f.endsWith('ong')) return 'dong'
  if (f.endsWith('ing') || f.endsWith('eng')) return 'dong'
  if (f.endsWith('ian') || f.endsWith('uan') || f.endsWith('van') || f.endsWith('an')) return 'yan'
  if (f.endsWith('in') || f.endsWith('un') || f.endsWith('vn') || f.endsWith('en')) return 'ren'
  if (f.endsWith('iao') || f.endsWith('ao')) return 'yao'
  if (f.endsWith('iu') || f.endsWith('ou')) return 'you'
  if (f.endsWith('uai') || f.endsWith('ai')) return 'huai'
  if (f.endsWith('ui') || f.endsWith('ei')) return 'hui'
  if (f.endsWith('ie') || f.endsWith('ve')) return 'xie'
  if (f.endsWith('ia') || f.endsWith('ua') || f.endsWith('a')) return 'fa'
  if (f.endsWith('uo') || f.endsWith('o') || f.endsWith('e')) return 'suo'
  if (f.endsWith('v')) return 'yi'
  if (f.endsWith('i')) return 'yi'
  if (f.endsWith('u')) return 'gu'
  return 'none'
}

export function isNearFamily(a: RhymeFamily, b: RhymeFamily): boolean {
  if (a === b) return true
  if (a === 'none' || b === 'none') return false
  return FAMILIES[a].near.includes(b) || FAMILIES[b].near.includes(a)
}

/** 韵脚相似度 0~1，用于「斜韵」打分 */
export function finalSimilarity(a: string, b: string): number {
  const fa = familyOf(a)
  const fb = familyOf(b)
  if (fa === fb && fa !== 'none') return 1
  if (isNearFamily(fa, fb)) return 0.72
  const na = normalizeFinal(a)
  const nb = normalizeFinal(b)
  if (!na || !nb) return 0
  // 共享韵尾
  const tail = (s: string) => (s.match(/[aeiouv]+$/)?.[0] ?? s.slice(-1))
  if (tail(na) === tail(nb)) return 0.6
  return 0
}
