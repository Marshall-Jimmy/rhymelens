import type { RawLine } from '../parse'
import { makeSong } from '../timeline'

/**
 * 全部歌词与颜色标注均逐行对照原视频「韵脚检查」帧转录。
 * 颜色：red/orange/amber/green/teal/blue/violet/pink
 */
const raw: RawLine[] = [
  { raw: '“先生，我们飞机马上起飞了，', s: 'intro' },
  { raw: '请您把手机调成飞行模式，谢谢。”', s: 'intro' },
  { raw: '“哦好，谢谢啊…”', s: 'intro' },

  { raw: '我的 beat 承蒙于 XXLOKI', s: 'verse' },
  { raw: 'Did you see the {{falling|violet}}', s: 'verse' },
  { raw: "That's ************* {{boring|blue}}", s: 'verse' },
  { raw: 'Pay me what you {{owe|violet}} me', s: 'verse' },
  { raw: 'Pay me what you {{owe|violet}} me', s: 'verse' },
  { raw: '就开启飞行模式填满你的{{胃|red}}', s: 'verse' },
  { raw: '用电鳗照样可以堵住你的{{嘴|red}}', s: 'verse' },

  { raw: '我的歌词不限格式 {{模式|amber}} 不跟着押 {{韵走|red}}', s: 'verse' },
  { raw: '我的风格服务于大众 大众以我为{{中心轴|red}}', s: 'verse' },
  { raw: '我遵从音乐性的{{前提|blue}}能巧妙的发挥作品的{{三秒原理|blue}}', s: 'verse' },
  { raw: '素人只爱{{炫技|blue}}博眼球却没价值的{{东西|blue}}', s: 'verse' },
  { raw: '我来自{{西部|red}} 但透露着高雅的{{江南|red}}{{气息|orange}}', s: 'verse' },
  { raw: '我不太{{易怒|orange}} 但不证明不会发声{{异议|orange}}', s: 'verse' },

  { raw: '但我依然可以完美地{{发力|green}}', s: 'verse' },
  { raw: '{{拉开|green}}{{差距|green}} 明显{{差异|green}}', s: 'verse' },
  { raw: 'Eminew 看了之后都要倒吸一口{{凉气|teal}}', s: 'verse' },
  { raw: '我的话也说的{{好听|teal}} 人也平和{{谦逊|green}}', s: 'verse' },
  { raw: '不是我{{乐意|violet}}我也不想煞了一个夏天的{{风景|violet}}', s: 'verse' },

  { raw: '不需要华而不实的{{文凭|violet}} 在这里无需{{澄清|violet}}', s: 'verse' },
  { raw: '对号入座的把扶手都{{抓紧|violet}} 我深得{{民心|violet}}', s: 'verse' },
  { raw: '所憧憬所恭敬的人却配不上这虚伪拙劣的{{崇敬|violet}}', s: 'verse' },
  { raw: '舞台作品 内容{{滑稽|teal}}', s: 'verse' },
  { raw: '嫌我说的{{过分了|red}} 精力{{过盛了|red}}', s: 'verse' },
  { raw: 'Hip-hop 的 love peace 被我丢的一干二{{净|blue}}？', s: 'verse' },

  { raw: '你要{{取消关注了|red}} 或者想要{{切歌了|red}}', s: 'hook' },
  { raw: '但你是否{{真的|red}}了解到这层文化的{{精神内核|red}}', s: 'hook' },
  { raw: '你想 {{看看|blue}} {{探探|blue}} {{错对先不管|blue}}', s: 'hook' },
  { raw: '“要评价冰箱的好坏得先学会制冷再{{判断|teal}}?”', s: 'hook' },

  { raw: '我作为从业者 你只是爱好者', s: 'verse' },
  { raw: '井底之蛙乐于给予别人无知的{{评判|blue}}', s: 'verse' },
  { raw: '读{{百遍|orange}}才其{{义自见|orange}} 的歌词{{包容万物大千|orange}}', s: 'verse' },
  { raw: '世界里{{人人可见|orange}} 而你{{楚楚可怜|orange}}', s: 'verse' },
  { raw: '如果中气十足的唱腔被定义成是{{喊麦|green}}', s: 'verse' },
  { raw: '那你应该做做“电击疗法”抢救一下{{赶快|green}}', s: 'verse' },

  { raw: '我和我兄弟绑定的只可能是兄弟{{情义|violet}}', s: 'verse' },
  { raw: '而我的创作结构初衷也是忠于{{自己|violet}}', s: 'verse' },
  { raw: '低俗的市场{{效益|violet}} 谁具备{{引导能力|violet}}？', s: 'verse' },
  { raw: '我改变群体审美一切都只是{{时间问题|violet}}', s: 'verse' },

  { raw: '“打扰您一下，咱们廊桥已经对接好了。', s: 'outro' },
  { raw: '请您带好您的全部行李物品从前登机门下飞机。”', s: 'outro' },
  { raw: '“是场梦啊，有、意思…”', s: 'outro' },
]

export const feixing = makeSong(
  {
    id: '01',
    title: '飞行随笔',
    artist: '福克斯 / Ice Paper',
    duration: 239.3,
    audio: '/audio/01.mp3',
    cover: '/covers/01.jpg',
    source: 'https://www.douyin.com/video/7389859884948294948',
  },
  raw,
  16,
  8,
)
