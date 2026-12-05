import type { RawLine } from '../parse'
import { makeSong } from '../timeline'

/** 全曲歌词与颜色标注逐行对照原视频转录。 */
const raw: RawLine[] = [
  { raw: 'Always {{cool|red}} on my mind', s: 'hook' },
  { raw: 'Black {{horse|red}} on the ride', s: 'hook' },
  { raw: 'Golden {{Colt45|red}}', s: 'hook' },
  { raw: '时刻敏感每个{{迹象|violet}}', s: 'verse' },
  { raw: '城镇的墙壁上贴满了画像', s: 'verse' },
  { raw: '但始终也没有人{{第一个去|teal}}', s: 'verse' },
  { raw: '保持我的{{步调|red}}', s: 'verse' },
  { raw: '这个世界太过{{浮躁|red}}', s: 'verse' },

  { raw: '从不会在意我{{受过的伤|green}}', s: 'verse' },
  { raw: '情人身上散发{{诱惑的香|green}}', s: 'verse' },
  { raw: '就算睡觉也都{{透露着光|green}}', s: 'verse' },
  { raw: '在我面前敌人就像{{瘦弱的狼|green}}', s: 'verse' },
  { raw: '一边射击一边唱着歌', s: 'verse' },
  { raw: '出招的速度 都罩不住{{命运的计|teal}}', s: 'verse' },

  { raw: '太过{{华丽|violet}} 像是赢家{{座椅|violet}}', s: 'verse' },
  { raw: '马刺{{叮叮叮叮|pink}} 声音太{{动听|pink}}', s: 'verse' },
  { raw: '拿出半瓶{{威士忌|orange}} 倒进我的{{杯子里|orange}}', s: 'verse' },
  { raw: '火柴划动 露出{{伤疤|green}} 开始{{惩罚|green}}', s: 'verse' },

  { raw: '危险{{靠近|orange}} 也不会{{迟疑|orange}}', s: 'verse' },
  { raw: '漫无目的地随它去往{{哪里|violet}}', s: 'verse' },
  { raw: '让年轻女孩为我{{伤心|amber}}', s: 'verse' },
  { raw: '混蛋也在我手下{{认命|amber}}', s: 'verse' },
  { raw: '齿轮{{转动|teal}} 我把{{真相合一|teal}}', s: 'verse' },
  { raw: '六发{{六中|violet}} 腰间瞄准{{射击|teal}}', s: 'verse' },
  { raw: '他们反应过来 我早已经{{撤离|teal}}', s: 'verse' },

  { raw: '带上鎏金怀表 还有秘银{{项链|green}}', s: 'verse' },
  { raw: '出没在熟悉的唐人街{{商店|green}}', s: 'verse' },
  { raw: '暗道里的 peace maker 闪出{{光线|green}}', s: 'verse' },
  { raw: '留下的只有{{话题|teal}} 和高额的{{奖励|teal}}', s: 'verse' },

  { raw: '我曾在山谷里挖出{{黄金|amber}}', s: 'verse' },
  { raw: '也坐在酒馆里弹奏{{钢琴|amber}}', s: 'verse' },

  { raw: "Let's go", s: 'outro' },
  { raw: 'I take a {{horse|red}} for a ride', s: 'outro' },
]

export const colt45 = makeSong(
  {
    id: '04',
    title: 'colt.45',
    artist: '弹壳 DANKO',
    duration: 208.56,
    audio: '/audio/04.mp3',
    cover: '/covers/04.jpg',
    source: 'https://www.douyin.com/video/7656306873926225162',
  },
  raw,
  15,
  6,
)
