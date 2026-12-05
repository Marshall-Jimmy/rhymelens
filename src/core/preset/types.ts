import type { RhymeColor } from '../lyrics/types'
import { COLOR_ORDER } from '../lyrics/types'

/** 背景模式：封面模糊 / 纯黑 / 纯色 / 渐变 / 随机取色 / 流体 / 极光 */
export type BgMode = 'cover' | 'black' | 'solid' | 'gradient' | 'random' | 'flow' | 'aurora'

/** 歌词花式：实心 / 描边 / 霓虹 / 渐变描边 */
export type LyricStyle = 'solid' | 'outline' | 'neon' | 'shadow'

/** 歌词对齐 */
export type Align = 'left' | 'center' | 'right'

export type Preset = {
  v: 1
  name: string
  bg: {
    mode: BgMode
    /** 毛玻璃模糊半径 px */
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
