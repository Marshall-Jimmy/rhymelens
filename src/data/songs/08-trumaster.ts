import type { RawLine } from '../parse'
import { makeSong } from '../timeline'

/** 逐行对照原视频转录。 */
const raw: RawLine[] = [
  { raw: '当我把麦克风握在我的手上', s: 'verse' },
  { raw: '做 rapper 们的偶像接力这第九十九棒', s: 'verse' },
  { raw: '看市场的走向 小爷我从不沾肮脏 同样也不胜酒量', s: 'verse' },
  { raw: '但是姿态不能放低同样穿的必须{{洋样|amber}}', s: 'verse' },
  { raw: '黄金 {{KUSH|amber}} 搭配{{雪茄皮|amber}}', s: 'verse' },
  { raw: '身边有数不清的{{烂桃花|amber}}和{{野鸭梨|amber}}', s: 'verse' },
  { raw: '当听到了我们的 {{VERSE|amber}}', s: 'verse' },
  { raw: '虚伪的跟风的评论家伪 {{RAPPER|amber}} 所有人全都被{{吓掉|amber}}', s: 'verse' },
  { raw: '在健身房里 {{freestyle|amber}} 在录音棚里{{打炮|amber}}', s: 'verse' },

  { raw: '我们把 {{HIPHOP|amber}} 当做{{游戏|green}} 你却当做{{事业|amber}}', s: 'verse' },
  { raw: '所以你现在还没{{头脑|green}} 我们却{{开辟了新的世界|green}}', s: 'verse' },
  { raw: '我们 {{FLOW|amber}} 都特别 {{HOT|amber}} 每一段 {{VERSE|amber}} 都特别{{炸|amber}}', s: 'verse' },
  { raw: '{{K DOT|amber}} {{该庆幸|green}}我们没有生在{{加利福尼亚|green}}', s: 'verse' },
  { raw: '快睁大{{眼睛|amber}}看看我们是怎么越飞{{越高|red}}', s: 'verse' },
  { raw: '先把你所有的 {{homie|amber}} 都干了再把{{你女歌迷当夜宵|amber}}', s: 'verse' },
  { raw: '看{{押韵|amber}}在嘴巴里转着不同的节奏在不停的换着', s: 'verse' },
  { raw: '志在三万六千平方公里{{杀人从不借刀|amber}} HA', s: 'verse' },
  { raw: '{{BACK TO DA OLDSCHOOL FLOW|green}} 一定要足够的{{酷|amber}}', s: 'verse' },

  { raw: '{{穷得没人能受得住|amber}} 够把你燃到 {{60 度|amber}}', s: 'verse' },
  { raw: '谁说中文说唱 {{FLOW|amber}} 比{{韩国低级|amber}}', s: 'verse' },
  { raw: '我们两个人的 {{VERSE|amber}} 价值{{一辆兰博基尼|amber}}', s: 'verse' },

  { raw: '再次跌破你们眼镜 都在说马思唯怎么能{{这么的强|magenta}}', s: 'verse' },
  { raw: '同样的问题就不要再问了 如你们所见我{{特别的忙|magenta}}', s: 'verse' },
  { raw: '做了个伴奏我起床以后 下午词写好了晚上录音', s: 'verse' },
  { raw: '我得父亲 我的母亲 在旁边讲话我根本{{不听|magenta}}', s: 'verse' },

  { raw: '不是没孝心 是我太{{投入|red}} 做好了决定就不会再{{跨步|red}}', s: 'verse' },
  { raw: '机会被错过就不会再重来 保持好状态把每一次{{留住|red}}', s: 'verse' },
  { raw: '所有得{{筹码|red}} 都被我{{投注|red}} 要相信稳赚不{{赔|red}} 唉', s: 'verse' },
  { raw: '{{杀死了懦弱|red}} {{枪毙了懒惰|red}} 接下来该轮到{{谁|red}} 呜', s: 'verse' },
  { raw: '全新的世界即将映入你的{{眼帘|magenta}}', s: 'bridge' },

  { raw: '我清楚哪些{{东西|blue}}是我应该{{远离的|blue}}', s: 'verse' },
  { raw: '太多的例子其中{{包括我的兄弟|green}}以身作则', s: 'verse' },
  { raw: '更{{坚定我的信念|green}}{{财富要靠音乐获得|green}}', s: 'verse' },
  { raw: '人性最坏的{{恶魔|red}} 是{{嫉妒|red}} 我{{不需要|red}}', s: 'verse' },
  { raw: '我尊重了你们的选择信赖{{中药|red}} 或{{西药|red}}', s: 'verse' },

  { raw: '我唯一能控制的就是我个人的 作品继续{{高调|red}}', s: 'verse' },
  { raw: '做人{{低调|red}} 用事实来说话看评论家脑袋被{{踢爆|red}}', s: 'verse' },
  { raw: 'I am tru master 玩儿的{{游刃有余|amber}}', s: 'hook' },
  { raw: '言论太{{低级|amber}}不能进入我的{{眼耳口鼻|red}}', s: 'hook' },
  { raw: '我{{驾驭|amber}}新鲜的经典的风格像个变脸的', s: 'hook' },
  { raw: '门外的那些欠扁的 就别再丢人现眼了', s: 'hook' },
]

export const trumaster = makeSong(
  {
    id: '08',
    title: 'Tru master',
    artist: '贝贝 / 马思唯',
    duration: 171.5,
    audio: '/audio/08.mp3',
    cover: '/covers/08.jpg',
    source: 'https://www.douyin.com/video/7651274059757578722',
  },
  raw,
  16,
  8,
)
