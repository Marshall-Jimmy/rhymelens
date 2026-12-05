import type { RawLine } from '../parse'
import { makeSong } from '../timeline'

/** 全曲歌词与颜色标注逐行对照原视频转录。 */
const raw: RawLine[] = [
  { raw: '才反应过来 {{ten years up|pink}}', s: 'verse' },
  { raw: '上课铃响这一节是{{签名课|pink}}', s: 'verse' },
  { raw: '下个十年你可能得问{{薛定谔|pink}}', s: 'verse' },

  { raw: "I'm {{totally|green}} fine", s: 'hook' },
  { raw: 'I got my young {{fresh|pink}} chin up', s: 'hook' },
  { raw: 'Look', s: 'hook' },
  { raw: '变成我六天的', s: 'hook' },
  { raw: '一百五十六根{{签名笔|red}}', s: 'hook' },

  { raw: "Wow. I {{can't|red}} {{believe|teal}}", s: 'hook' },
  { raw: 'I sign to this {{sky|green}}', s: 'hook' },
  { raw: '从嘉宾场到体育馆', s: 'hook' },

  { raw: '我像是活在{{电影里|red}}', s: 'verse' },
  { raw: '可我 最浮躁的{{时候|green}}', s: 'verse' },
  { raw: 'we are {{family|red}}', s: 'verse' },
  { raw: 'MVP to the {{championship|red}}', s: 'verse' },
  { raw: '他们在 {{Sing|violet}} for me', s: 'verse' },
  { raw: '我是在和每个歌迷{{签合同|amber}}', s: 'verse' },

  { raw: '巅峰对决或{{山谷人情|red}}', s: 'verse' },
  { raw: '不和同行{{三五成群|red}}', s: 'verse' },
  { raw: "Now it's my {{time|green}}", s: 'verse' },
  { raw: '也是我{{万不得已|red}}', s: 'verse' },
  { raw: '这一切不过是{{先行曲|red}}', s: 'verse' },
  { raw: '机翼划破天空 I sign to this {{sky|green}}', s: 'verse' },
  { raw: '我收获的太多 不止是{{七万份爱|green}}', s: 'verse' },
  { raw: '合不上的笔盖 懦弱{{排出体外|green}}', s: 'verse' },
  { raw: '他们不敢当面 {{judge|teal}}', s: 'verse' },
  { raw: '零点五毫米黑色{{签字笔|red}}', s: 'verse' },

  { raw: '{{All|orange}} my {{fans|orange}} 看我 Running {{man|orange}}', s: 'hook' },
  { raw: 'hands up hands {{up|amber}}', s: 'hook' },
  { raw: 'Look where I {{been|violet}} homie', s: 'hook' },
  { raw: 'I bet you all find out my {{answer|violet}} now', s: 'hook' },
  { raw: '我还需要买什么{{星空顶|violet}}', s: 'hook' },
  { raw: '一分一操场', s: 'hook' },
]

export const qianmingbi = makeSong(
  {
    id: '05',
    title: '签名笔',
    artist: 'Rapeter',
    duration: 184.37,
    audio: '/audio/05.mp3',
    cover: '/covers/05.jpg',
    source: 'https://www.douyin.com/video/7656029474269531444',
  },
  raw,
  12,
  5,
)
