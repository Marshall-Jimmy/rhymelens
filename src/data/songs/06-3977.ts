import type { RawLine } from '../parse'
import { makeSong } from '../timeline'

/**
 * 逐行对照原视频转录。
 * 原片只给「韵脚字」上色（不是整句），我早期把它整句刷成了同一色，属于转录错误。
 * 现在的配色是从各帧逐字采样、跨帧投票重建的：只标有足够证据的韵脚字；
 * 采样不清晰的句子留空，交给引擎按韵脚位置补色。
 */
const raw: RawLine[] = [
  { raw: 'MY BRO 玩{{双色球|orange}} 玩{{菠菜|red}} {{赛马|red}} 打{{快三BRO|orange}}', s: 'verse' },
  { raw: '{{带|red}}劳力士吃{{快餐|orange}}', s: 'verse' },
  { raw: '{{开|red}}香堂和手足们{{拜山头|orange}}', s: 'verse' },
  { raw: '{{玩|red}}的是荣华富贵 和气生财', s: 'verse' },
  { raw: '不是六臂和{{三头|orange}}', s: 'verse' },
  { raw: '从新加坡到马来西亚 *到上海{{外滩BRO|orange}}', s: 'verse' },
  { raw: '拿三条A {{通杀牌|amber}}打东南西北 {{中发白|amber}}', s: 'verse' },
  { raw: '叔辈们喝的是年份茅{{台|amber}}', s: 'verse' },
  { raw: '茶杯装的是{{各瓜排|amber}}骨', s: 'verse' },
  { raw: '{{东|amber}}京 {{东|amber}}莞 {{东|amber}}港 {{东|amber}}南亚', s: 'verse' },
  { raw: '我们来 抢了{{东家|amber}}的{{台|amber}}', s: 'verse' },

  { raw: '狂风骤雨兄弟们见的太多', s: 'verse' },
  { raw: '你就尽情让{{风刮来|amber}}', s: 'verse' },
  { raw: '菲律宾没有雪 马尼拉没有爱', s: 'verse' },
  { raw: '柬埔寨的男人{{不回家|green}}', s: 'verse' },
  { raw: '兄弟们24 HOUR 在澳门', s: 'verse' },
  { raw: '野心太大{{不陪她|green}}', s: 'verse' },
  { raw: '我们要拿钱 拿分 拿走属于我的一切', s: 'verse' },
  { raw: '装满后备箱{{FULL THIS CAR|green}}', s: 'verse' },
  { raw: '你们玩的那套早TM过时', s: 'verse' },
  { raw: '让西固城的小伙伴{{来DO THIS PART|green}}', s: 'verse' },

  { raw: '没钞票哪有{{情义买|teal}}', s: 'verse' },
  { raw: '我们靠的就是{{名气换|teal}}', s: 'verse' },
  { raw: 'FEEL LIKE东兴乌鸦 难办就别办', s: 'verse' },
  { raw: '十八万要{{零一百|teal}}', s: 'verse' },
  { raw: '穿VERSACE开{{570的|blue}}', s: 'verse' },
  { raw: '半两的量 我要{{赔一倍的|blue}}', s: 'verse' },
  { raw: '抽黑兰州不是抽那{{群韵的|blue}}', s: 'verse' },
  { raw: '不用自我介绍你也知道我的{{名字|blue}}', s: 'verse' },
  { raw: 'I FEEL LIKE {{PABLO|violet}} x3', s: 'hook' },
  { raw: '我们的口袋里装的是{{W|violet}}', s: 'hook' },
  { raw: '我们想要的东西他们{{拿不走|violet}}', s: 'hook' },
  { raw: '他们的卡里面余额都{{差不多|violet}}', s: 'hook' },
  { raw: 'I MAKE IT{{POSSIBLE|violet}}', s: 'hook' },
  { raw: '所有可能性不再是可能', s: 'hook' },
  { raw: '也没什么大{{不了了|violet}}', s: 'hook' },

  { raw: '我们兄弟们盘踞在每一个角落', s: 'verse' },
  { raw: '低调的搞经济做事从{{话不多|violet}}', s: 'verse' },
  { raw: '戴黑墨镜 配{{小平头|red}}', s: 'verse' },
  { raw: '带漂亮妹妹打{{保龄球|red}}', s: 'verse' },
  { raw: '法国赢西班牙赢球我一笔抹掉{{小零头|red}}', s: 'verse' },
  { raw: '你们穿什么{{行头|red}}各界{{名流|red}}', s: 'verse' },
  { raw: '火眼金睛看穿你{{龟头|red}}', s: 'verse' },
  { raw: '爱恨{{情仇|red}} 诡计{{阴谋|red}} 哥们也不怕你{{寻仇|red}}', s: 'verse' },

  { raw: '红花绿叶{{白莲藕|orange}}', s: 'bridge' },
  { raw: '我跪二哥 {{摆满酒|orange}}', s: 'bridge' },
  { raw: '五湖四海的兄弟们是一家', s: 'bridge' },
  { raw: '同舟共济 {{台前走|orange}}', s: 'bridge' },
  { raw: '我要的是风云{{叱咤|amber}}癫狂又{{自大|amber}}', s: 'bridge' },
  { raw: '别对我的{{事插手|amber}}', s: 'bridge' },
  { raw: 'FEEL LIKE车宝山 十二底 白纸扇', s: 'bridge' },
  { raw: '大路元帅{{四八九|amber}}', s: 'bridge' },
  { raw: '我长大的地方在兰州 西固城', s: 'bridge' },
  { raw: '桥洞火车轨道北侧', s: 'bridge' },
  { raw: '老子们混到了长安 澳门 威尼斯', s: 'bridge' },
]

export const song3977 = makeSong(
  {
    id: '06',
    title: '3977',
    artist: 'Ljz329',
    duration: 141.7,
    audio: '/audio/06.mp3',
    cover: '/covers/06.jpg',
    source: 'https://www.douyin.com/video/7610873722530024739',
  },
  raw,
  14,
  6,
)
