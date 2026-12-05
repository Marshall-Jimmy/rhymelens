import type { RhymeColor } from '../lyrics/types'
import { COLOR_ORDER } from '../lyrics/types'

/** 背景模式：封面模糊 / 纯黑 / 纯色 / 渐变 / 随机取色 / 流体 / 极光 */
export type BgMode =
  | 'cover'
  | 'video'
  | 'black'
  | 'solid'
  | 'gradient'
  | 'random'
  | 'flow'
  | 'aurora'

/** 歌词花式：实心 / 描边 / 霓虹 / 渐变描边 */
export type LyricStyle = 'solid' | 'outline' | 'neon' | 'shadow'

/** 歌词对齐 */
export type Align = 'left' | 'center' | 'right'

export type Preset = {
  v: 1
  name: string
  bg: {
    mode: BgMode
    /** 柔化半径 px（越小越能看出封面的构图） */
    blur: number
    /** 暗角遮罩强度 0..1 */
    dim: number
    /** solid 模式颜色 */
    color: string
    /** gradient / random 的调色板 */
    colors: string[]
    grain: boolean
    glow: boolean
    /** 封面模式是否显示右侧方形封面 */
    showCover: boolean
    /** 封面「显影」强度 0..1：叠一层很淡的原图，让背景真的是那张封面 */
    reveal: number
    /** 电影镜头：底色层极慢推近 + 跟鼓点轻推，0 关闭 */
    camera: number
    /** 星河流粒子强度 0..1，0 关闭 */
    particles: number
    /** 节拍冲击（闪光 + 背景轻震）0..1，0 关闭 */
    beat: number
    /** 封面涟漪 0..1，0 关闭 */
    ripple: number
    /** 悬浮大封面背板 0..1，0 关闭 */
    backplate: number
    /** 流体 / 极光的动画速度 0.2~2 */
    effectSpeed: number
    /** 流体 / 极光的色彩强度 0.4~1.4 */
    effectIntensity: number
  }
  font: {
    family: string
    weight: number
    /** 当前行字号 px（作为基准，非当前行按比例缩小） */
    size: number
    /** 行距 px */
    lineHeight: number
    /** 字间距 em */
    letterSpacing: number
  }
  lyric: {
    style: LyricStyle
    align: Align
    nowColor: string
    pastColor: string
    futureColor: string
    /** 当前行放大倍数 */
    activeScale: number
    /** 当前行光晕强度 px */
    activeGlow: number
    /** 上下淡出遮罩 */
    mask: boolean
    /** 显示行尾押韵标签 */
    showTag: boolean
    /** 显示左上曲名水印 */
    showWatermark: boolean
    /** 非当前行不透明度 */
    dimOpacity: number
    /** 逐字点亮：当前行按唱到的位置逐字亮起 */
    lit: boolean
  }
  rhyme: {
    /** 11 个韵色 */
    palette: Record<RhymeColor, string>
    /** 押韵字光晕 px */
    glow: number
    /** 斜韵虚线 */
    nearUnderline: boolean
    /** 押韵字进场点亮动画 */
    pop: boolean
  }
  stage: {
    width: number
    height: number
    fps: number
  }
}

export const FONT_PRESETS: { label: string; value: string }[] = [
  { label: 'Noto Sans SC', value: '"Noto Sans SC", "Microsoft YaHei", sans-serif' },
  { label: '思源黑体', value: '"Source Han Sans SC", "Noto Sans SC", sans-serif' },
  { label: '微软雅黑', value: '"Microsoft YaHei", "PingFang SC", sans-serif' },
  { label: '苹方', value: '"PingFang SC", "Microsoft YaHei", sans-serif' },
  { label: '宋体', value: '"Noto Serif SC", "SimSun", serif' },
  { label: '等宽', value: '"JetBrains Mono", "Consolas", monospace' },
  { label: '系统', value: 'system-ui, sans-serif' },
]

export const COLOR_LABELS: Record<RhymeColor, string> = {
  red: '红',
  orange: '橙',
  amber: '琥珀',
  lime: '青柠',
  green: '绿',
  teal: '蓝绿',
  blue: '蓝',
  violet: '紫',
  pink: '粉',
  magenta: '品红',
  rose: '玫红',
}

export const colorEntries = (palette: Record<RhymeColor, string>) =>
  COLOR_ORDER.map((c) => ({ key: c, label: COLOR_LABELS[c], value: palette[c] }))
