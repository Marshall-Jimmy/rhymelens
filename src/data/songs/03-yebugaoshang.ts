import type { RawLine } from '../parse'
import { makeSong } from '../timeline'

/** 全曲歌词与颜色标注逐行对照原视频转录。 */
const raw: RawLine[] = [
  { raw: '我用不再吃{{早餐|violet}} 换了更闪的{{表盘|violet}}', s: 'verse' },
  { raw: '填不满的那些一直拍打我的{{小船|violet}}', s: 'verse' },
  { raw: '眼看快被{{吞噬|red}} 别再夸我{{真挚|red}}', s: 'verse' },

  { raw: '我妈不在乎我还有几首{{热单|teal}}', s: 'verse' },
  { raw: '她只盯着我到牛奶{{喝完|teal}}', s: 'verse' },
  { raw: '我真的非常抱歉把身体弄坏', s: 'verse' },
  { raw: '自从得到这些 我就{{日夜颠倒|red}}', s: 'verse' },
  { raw: '那些虚伪的祝福回地很{{熟练|amber}}', s: 'verse' },
  { raw: '关于以前 我记得我只剩{{烟草|red}}', s: 'verse' },
  { raw: '冷天里写歌在我大学的{{湖边|amber}}', s: 'verse' },
  { raw: '睁大眼睛 在漆黑的夜里{{远眺|red}}', s: 'verse' },
  { raw: '安慰自己“我还年轻{{可能性无限|amber}}”', s: 'verse' },
  { raw: '可迷失在欲望的{{河川|teal}}', s: 'verse' },
  { raw: '意识到了就很难再{{乐观|teal}}', s: 'verse' },

  { raw: '怎么我也这么肤浅快认不出', s: 'verse' },
  { raw: '那时只想当足球解说员要考{{浙传|blue}}', s: 'verse' },
  { raw: '怎么一觉醒来 我就不再{{年少|red}}', s: 'verse' },
  { raw: '关于昨天的声音我快{{听不见|amber}}', s: 'verse' },

  { raw: '是我真的想不通我还在为什么{{启程|orange}}', s: 'bridge' },
  { raw: '{{一根根|orange}}又一根', s: 'bridge' },
  { raw: '我一声不吭走过{{一程又一程|orange}}', s: 'bridge' },
  { raw: '不是没有力气继续完成后面的{{旅程|orange}}', s: 'bridge' },

  { raw: '今年家里温馨了只剩我自己在{{争执|red}}', s: 'hook' },
  { raw: 'baby how much for this', s: 'hook' },
  { raw: '我搞不懂', s: 'hook' },
  { raw: 'baby how much for this', s: 'hook' },
  { raw: '原来到今天我才明白你说的 快乐{{好难|red}}', s: 'hook' },
  { raw: '请给我真正的平静吧', s: 'hook' },
  { raw: '谈什么{{提心吊胆|red}}', s: 'hook' },
  { raw: '什么名 什么钱', s: 'hook' },
  { raw: '总有{{人天|teal}} 没人{{念|teal}}', s: 'hook' },

  { raw: '冠冕堂皇说得{{漂亮|green}}', s: 'hook' },
  { raw: '原来连我也不{{高尚|green}}', s: 'hook' },
  { raw: '这就是我所谓{{理想|green}}?', s: 'hook' },
  { raw: '又一只迷路的{{羔羊|green}}', s: 'hook' },
  { raw: '害怕会被{{遗忘|green}}', s: 'hook' },
]

export const yebugaoshang = makeSong(
  {
    id: '03',
    title: '也不高尚',
    artist: '陈一豪 Clear',
    duration: 249.08,
    audio: '/audio/03.mp3',
    cover: '/covers/03.jpg',
    source: 'https://www.douyin.com/video/7658333872668642566',
  },
  raw,
  14,
  6,
)
