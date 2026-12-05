import type { RawLine } from '../parse'
import { makeSong } from '../timeline'

/** 逐行对照原视频转录。 */
const raw: RawLine[] = [
  { raw: '不要打我电话问我昨晚在{{哪|red}}', s: 'hook' },
  { raw: '我的 {{real talk|red}}你会觉得{{太假|red}}', s: 'hook' },
  { raw: '我们两个之间就像在{{打游戏|green}}', s: 'hook' },
  { raw: '就算你要火冒三丈也{{没有关系|red}}', s: 'hook' },
  { raw: '对我来说都 So {{Easy|amber}}', s: 'hook' },
  { raw: '直到我有天{{想起你|red}}的{{时候|red}}', s: 'hook' },
  { raw: '再把你{{抱紧|red}}', s: 'hook' },
  { raw: '我知道你也会离开我 有天如果{{会|amber}}', s: 'hook' },
  { raw: '我是否还能假装正经 {{装作无所谓|red}}', s: 'hook' },
  { raw: '我并不多情 只是外表看着{{特别 Rich|amber}}', s: 'hook' },
  { raw: '也总让漂亮女孩偷偷为我{{抹眼泪|red}}', s: 'hook' },

  { raw: 'we look so {{different|green}} 看见的 {{pretty|green}} {{bitches|green}}', s: 'verse' },
  { raw: '不是我{{花言巧语|green}} 歌词里讲的{{动听|amber}}', s: 'verse' },
  { raw: '总是让你伤透{{脑筋|violet}}很{{小心|violet}}', s: 'verse' },
  { raw: '我有一个{{小小|teal}}的问题', s: 'verse' },
  { raw: '东京下雨怎么淋湿{{巴黎|amber}}', s: 'verse' },
  { raw: '对你的爱在我的{{银行卡里|violet}}', s: 'verse' },
  { raw: '每天和你 {{shopping|violet}} 特别 {{popping|violet}}', s: 'verse' },
  { raw: '不用自主{{靠近|amber}} 我的腰里', s: 'verse' },
  { raw: '我喜欢去把你打扮的像个{{妖精|violet}}', s: 'verse' },
  { raw: '我的手段并没有你想的那么{{高明|violet}}', s: 'verse' },

  { raw: 'Prada Gucci {{YSL|violet}}', s: 'verse' },
  { raw: 'FOG 双份的{{外套|teal}}', s: 'verse' },
  { raw: '眼睛藏不住{{心里的笑|violet}}', s: 'verse' },
  { raw: '56楼的餐厅{{亲密合照|violet}}', s: 'verse' },
  { raw: '失去了自由但{{赢得了你|violet}}', s: 'verse' },
  { raw: '但也会脾气暴躁到{{冰河世纪|blue}}', s: 'verse' },
  { raw: 'OH MA GOD像 {{TNT|green}}', s: 'verse' },
  { raw: '易燃易爆但只有我能{{欺负你|blue}}', s: 'verse' },

  { raw: '就算你要火冒三丈也{{没有关系|red}}', s: 'hook' },
  { raw: '对我来说都 So {{Easy|amber}}', s: 'hook' },
  { raw: '直到我有天{{想起你|red}}的{{时候|red}}', s: 'hook' },
  { raw: '再把你{{抱紧|red}} {{抱紧|red}}', s: 'hook' },
  { raw: '我有一个{{小小|teal}}的问题', s: 'hook' },
  { raw: '东京下雨怎么淋湿{{巴黎|amber}}', s: 'hook' },
  { raw: '对你的爱在我的{{银行卡里|violet}}', s: 'hook' },
  { raw: '每天和你 {{shopping|violet}} 特别 {{popping|violet}}', s: 'hook' },
  { raw: '不用自主{{靠近|amber}} 我的腰里', s: 'hook' },
  { raw: '我喜欢去把你打扮的像个{{妖精|violet}}', s: 'hook' },
  { raw: '我的手段并没有你想的那么{{高明|violet}}', s: 'hook' },
]

export const dongjing = makeSong(
  {
    id: '07',
    title: '东京下雨夜',
    artist: '贝贝 / AZ啊之',
    duration: 169.17,
    audio: '/audio/07.mp3',
    cover: '/covers/07.jpg',
    source: 'https://www.douyin.com/video/7359152084916210955',
  },
  raw,
  12,
  8,
)
