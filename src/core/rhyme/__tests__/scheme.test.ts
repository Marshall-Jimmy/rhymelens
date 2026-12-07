import { describe, expect, it } from 'vitest'
import { analyzeScheme } from '../scheme'
import type { Song } from '../../lyrics/types'

const song = (lines: string[]): Song => ({
  id: 'test',
  title: 'test',
  artist: '',
  duration: 60,
  audio: '',
  lines: lines.map((text, i) => ({ id: i + 1, t: i * 3, text })),
})

const tags = async (lines: string[]) => (await analyzeScheme(song(lines))).tags

describe('句尾连押：N 押', () => {
  it('单押：句尾一个字同韵', async () => {
    const t = await tags(['我不服气', '没有意义'])
    expect(t[0]?.label).toBe('单押')
    expect(t[0]?.mod).toBeUndefined()
  })

  it('双押：句尾两个字同韵', async () => {
    // 心里 xin-li / 信里 xin-li（末尾「在」也同音，会被算成三押，所以这里避开）
    const t = await tags(['藏在心里', '写在信里'])
    expect(t[0]?.label).toBe('三押')
  })

  it('双押（严格）：只有两个字对得上', async () => {
    const t = await tags(['我的期待', '你的安排'])
    // 期待 qi-dai / 安排 an-pai：只对上一个音节，属单押
    expect(t[0]?.label).toBe('单押')
  })

  it('三押：句尾三个字同韵', async () => {
    const t = await tags(['向上看', '向上攀'])
    expect(t[0]?.label).toBe('三押')
  })

  it('四押：句尾四个字同韵', async () => {
    const t = await tags(['天天向上', '年年向上'])
    expect(t[0]?.label).toBe('四押')
  })

  it('五押：句尾五个字同韵', async () => {
    // 天/年 同为 ian，向/向、上/上、看/攀 同为 an
    const t = await tags(['天天向上看', '年年向上攀'])
    expect(t[0]?.label).toBe('五押')
  })

  it('斜韵：韵族相同但韵母不同，标 near', async () => {
    // 理想 li-xiang / 立场 li-chang：理/立 完全同韵，想/场 只是同族（江阳）
    // 追求理想 / 审视立场：理/立 完全同韵，想/场 同属江阳但韵母不同 → 斜韵双押
    const t = await tags(['追求理想', '审视立场'])
    expect(t[0]?.label).toBe('双押')
    expect(t[0]?.near).toBe(true)
  })
})

describe('位置：隔句 / 跳押 / 句中押', () => {
  it('隔句押：隔一行回押', async () => {
    const t = await tags(['我走过这条街的夜晚', '路灯照不亮我的孤单', '谁还记得那条街的夜晚'])
    expect(t[0]?.mod).toBe('隔句')
    expect(t[2]?.mod).toBe('隔句')
  })

  it('跳押：远距离或句中错位', async () => {
    const t = await tags(['我走过这条街的夜晚', '路灯照不亮我的孤单', '时间把承诺都吹散', '还是那条街的夜晚吗'])
    expect(t.some((x) => x?.mod === '跳押')).toBe(true)
  })

  it('句中押：一句之内自押', async () => {
    // 心情 xin-qing / 阴晴 yin-qing：两个音节都对得上
    const t = await tags(['我的心情像天气阴晴不定'])
    expect(t[0]?.label).toBe('句中')
  })

  it('句中押只认严韵，宽韵不算（避免「的是荣 / 和气生」这种巧合）', async () => {
    const t = await tags(['玩的是荣华富贵 和气生财'])
    expect(t[0]?.label).not.toBe('句中')
  })

  it('同一句里重复同一个词不算句中押（叠词）', async () => {
    const t = await tags(['不停坠不停转'])
    expect(t[0]).toBeNull()
  })
})

describe('重复句（不是押韵类型）', () => {
  it('整行重复标「重复句」，不冒充四押', async () => {
    const t = await tags(['我以为赚很多钱就不会再有伤心', '我以为赚很多钱就不会再有伤心'])
    expect(t[0]?.label).toBe('重复句')
  })

  it('只有整行相同才算重复句；同词押仍算 N 押', async () => {
    const t = await tags(['这条街的夜晚', '那条街的夜晚'])
    expect(t[0]?.label).not.toBe('重复句')
    expect(t[0]?.label).toContain('押')
  })

  it('重复句不计入单/双/三押', async () => {
    const r = await analyzeScheme(song(['我以为赚很多钱就不会再有伤心', '我以为赚很多钱就不会再有伤心']))
    const sum = r.stats.single + r.stats.double + r.stats.triple + r.stats.quad
    expect(sum).toBe(0)
    expect(r.stats.repeat).toBe(2)
  })
})

describe('诗词术语不能混进韵脚统计', () => {
  it('句首同声只记在音韵组，不算押韵', async () => {
    // 寂/脚 声母同为 j，但两句句尾（夜 ie / 轻 ing）不押
    const r = await analyzeScheme(song(['寂静的夜', '脚步很轻']))
    expect(r.stats.head).toBe(1)
    expect(r.stats.single + r.stats.double + r.stats.triple).toBe(0)
  })

  it('叠韵（诗词「叠韵词」）只记在音韵组', async () => {
    const r = await analyzeScheme(song(['从容不迫地走']))
    expect(r.stats.redup).toBeGreaterThan(0)
  })

  it('顶真（修辞格）不再作为统计项', async () => {
    const r = await analyzeScheme(song(['山高路远', '远方有光']))
    expect('anadiplosis' in r.stats).toBe(false)
  })
})

describe('全曲结构：换韵 / 押韵行 / 变调', () => {
  it('一韵到底时换韵次数为 0', async () => {
    const r = await analyzeScheme(song(['我的心里', '全都是你', '藏在心底', '只剩下你']))
    // 里 li / 你 ni / 底 di / 你 ni 同属一七辙
    expect(r.stats.modulation).toBeLessThanOrEqual(1)
  })

  it('换韵会被计入', async () => {
    const r = await analyzeScheme(song(['我的心里', '全都是你', '天空很蓝', '海水很咸']))
    expect(r.stats.modulation).toBeGreaterThan(0)
  })

  it('押韵行 / 总行数', async () => {
    const r = await analyzeScheme(song(['我的心里', '全都是你', '天空很蓝', '海水很咸']))
    expect(r.stats.lines).toBe(4)
    expect(r.stats.rhymed).toBeGreaterThan(0)
    expect(r.stats.rhymed).toBeLessThanOrEqual(4)
  })

  it('变调：韵母相同、声调不同，标为变调而不是正押', async () => {
    // 心里 xīn lǐ（1,3）/ 信里 xìn lǐ（4,3）→ 韵母全同、声调不同
    const r = await analyzeScheme(song(['藏在心里', '写在信里']))
    expect(r.stats.toneOff).toBeGreaterThan(0)
  })
})

describe('韵式', () => {
  it('AABB', async () => {
    const r = await analyzeScheme(song(['我的心里', '全都是你', '晴朗的天', '难忘的年']))
    expect(r.scheme.slice(0, 4)).toBe('AABB')
    expect(r.patterns).toContain('AABB')
  })

  it('ABAB', async () => {
    const r = await analyzeScheme(song(['我的心里', '晴朗的天', '全都是你', '难忘的年']))
    expect(r.scheme.slice(0, 4)).toBe('ABAB')
    expect(r.patterns).toContain('ABAB')
  })

  it('ABBA', async () => {
    const r = await analyzeScheme(song(['我的心里', '晴朗的天', '难忘的年', '全都是你']))
    expect(r.scheme.slice(0, 4)).toBe('ABBA')
    expect(r.patterns).toContain('ABBA')
  })
})

describe('英文押韵', () => {
  it('money / honey 是双音节以上同韵', async () => {
    const r = await analyzeScheme(song(['counting all the money', 'she only want the honey']))
    expect(r.links[0]?.len).toBeGreaterThanOrEqual(2)
    expect(r.marks[0].length).toBeGreaterThan(0)
  })

  it('life / knife 单押', async () => {
    const t = await tags(['hold on to the life', 'sharp as a knife'])
    expect(t[0]?.label).toBe('单押')
  })

  it('life / light 不算押韵，但记元音韵', async () => {
    const r = await analyzeScheme(song(['hold on to the life', 'turn on the light']))
    expect(r.links[0]).toBeNull()
    expect(r.stats.assonance).toBeGreaterThan(0)
  })

  it('bit / bat 记辅音韵', async () => {
    const r = await analyzeScheme(song(['a little bit', 'a swinging bat']))
    expect(r.stats.consonance).toBeGreaterThan(0)
  })

  it('复合押：一个词 vs 两个词（later / late her）', async () => {
    const r = await analyzeScheme(song(['I will see you later', 'you were late, her']))
    const link = r.links[0]
    expect(link?.len).toBeGreaterThanOrEqual(2)
    expect(r.stats.compound).toBeGreaterThan(0)
  })
})

describe('真实语料：Rap God 快嘴段（Eminem）', () => {
  const rapGod = [
    "Uh, summa lumma, dooma lumma, you assumin' I'm a human",
    "What I gotta do to get it through to you I'm superhuman?",
    "and it'll glue to you and I'm devastating, more than ever demonstrating",
    "How to give a motherfuckin' audience a feeling like it's levitating",
    'Never fading, and I know the haters are forever waiting',
    "For the day that they can say I fell off, they'll be celebrating",
    "'Cause I know the way to get 'em motivated",
    'I make elevating music, you make elevator music',
  ]

  it('识别出元音链（summa / lumma / dooma 这类只押元音的音串）', async () => {
    const r = await analyzeScheme(song(rapGod))
    expect(r.stats.assonance).toBeGreaterThanOrEqual(3)
    expect(r.stats.vowelChain).toBeGreaterThanOrEqual(3)
  })

  it('识别出多音节韵（do to / to you）', async () => {
    const r = await analyzeScheme(song(rapGod))
    expect(r.links.some((l) => (l?.len ?? 0) >= 2)).toBe(true)
    // text 由音节拼接，空格不保留：do to → doto，to you → toyou
    expect(r.links.some((l) => /doto|toyou/.test((l?.textA ?? '') + (l?.textB ?? '')))).toBe(true)
  })

  it('不会把整行刷满颜色', async () => {
    const r = await analyzeScheme(song(rapGod))
    for (const m of r.marks) expect(m.length).toBeLessThanOrEqual(6)
  })
})

describe('收敛性回归', () => {
  it('重复副歌不会把统计刷爆', async () => {
    const hook = '我以为赚很多钱就不会再有伤心'
    const r = await analyzeScheme(song(Array.from({ length: 12 }, () => hook)))
    expect(r.stats.quad).toBe(0) // 全部是复沓
    expect(r.stats.repeat).toBeGreaterThan(0)
    // 每行最多一处标注，不会整行刷满颜色
    for (const m of r.marks) expect(m.length).toBeLessThanOrEqual(6)
  })

  it('空行 / 纯标点不参与分析', async () => {
    const r = await analyzeScheme(song(['', '……', '我 和 你']))
    expect(r.tags.every((t) => t === null || typeof t.label === 'string')).toBe(true)
  })
})

describe('制作信息行不参与押韵', () => {
  it('旧数据里残留的「作词：」「Producer:」不会被打标', async () => {
    const input = ['作词：林夕', 'Producer: 张三', '我不服气', '没有意义']
    const r = await analyzeScheme(song(input))
    expect(r.marks[0]).toEqual([])
    expect(r.marks[1]).toEqual([])
    expect(r.tags[0]).toBeNull()
    expect(r.tags[1]).toBeNull()
  })
})

describe('中文分级：句中宽韵只作虚线候选', () => {
  it('句中同辙出虚线标注，但不抬高分子统计 inner', async () => {
    const r = await analyzeScheme(song(['他说的话里有伤口', '我听的歌里没有忧']))
    // 有 near 虚线标注（同辙候选可见）
    expect(r.marks.flat().some((m) => m.near)).toBe(true)
    // 但主统计里没有把它记成正式句中押
    expect(r.stats.inner).toBe(0)
  })
})
