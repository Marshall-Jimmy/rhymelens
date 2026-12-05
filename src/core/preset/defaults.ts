import { COLOR_ORDER } from '../lyrics/types'
import type { Preset } from './types'

/** 与现有 app.css 的配色一致，保证默认外观不突变 */
const RHYME_COLORS = [
  '#ff4d5e', // red
  '#ff8b3d', // orange
  '#ffc44d', // amber
  '#a8e05f', // lime
  '#45d68a', // green
  '#3fd3c6', // teal
  '#4aa6ff', // blue
  '#a98bff', // violet
  '#ff6fb5', // pink
  '#e000f0', // magenta
  '#e00060', // rose
]

export function defaultPreset(): Preset {
  const palette = {} as Preset['rhyme']['palette']
  COLOR_ORDER.forEach((c, i) => (palette[c] = RHYME_COLORS[i]))
  return {
    v: 1,
    name: '默认 · 液态玻璃',
    bg: {
      mode: 'cover',
      // 34px 是个刻意的取值：再大就只能看到糊成一片的颜色，看不出这是哪张封面；
      // 再小就把画面细节推到歌词后面抢注意力。
      blur: 34,
      dim: 0.72,
      color: '#08080d',
      colors: ['#ff4d5e', '#4aa6ff', '#a98bff'],
      grain: true,
      glow: true,
      showCover: true,
      reveal: 0.42,
      camera: 0.7,
      particles: 0.55,
      beat: 0.45,
      ripple: 0.5,
      backplate: 0.35,
      effectSpeed: 1,
      effectIntensity: 0.9,
    },
    font: {
      family: '"Noto Sans SC", "Microsoft YaHei", sans-serif',
      weight: 900,
      size: 38,
      lineHeight: 78,
      letterSpacing: 0.008,
    },
    lyric: {
      style: 'solid',
      align: 'left',
      nowColor: '#ffffff',
      pastColor: 'rgba(245,247,251,0.30)',
      futureColor: 'rgba(245,247,251,0.15)',
      activeScale: 1.012,
      activeGlow: 44,
      mask: true,
      showTag: true,
      showWatermark: true,
      dimOpacity: 1,
      lit: true,
    },
    rhyme: {
      palette,
      glow: 16,
      nearUnderline: true,
      pop: true,
    },
    stage: {
      width: 1280,
      height: 720,
      fps: 30,
    },
  }
}

/** 一键切换的成品预设 */
export function builtinPresets(): Preset[] {
  const base = defaultPreset()
  const withColor = (
    name: string,
    colors: string[],
    patch: (p: Preset) => void,
  ): Preset => {
    const p = structuredClone(base)
    p.name = name
    p.bg.colors = colors
    patch(p)
    return p
  }

  return [
    base,
    withColor('纯黑 · 影院', ['#000000'], (p) => {
      p.bg.mode = 'black'
      p.bg.grain = false
      p.bg.glow = false
      p.bg.showCover = false
      p.bg.camera = 0
      p.bg.particles = 0
      p.bg.beat = 0
      p.bg.ripple = 0
      p.bg.backplate = 0
      p.lyric.activeGlow = 24
      p.rhyme.glow = 22
    }),
    withColor('赛博 · 霓虹', ['#ff2d95', '#00e5ff', '#7c3aed'], (p) => {
      p.bg.mode = 'gradient'
      p.bg.blur = 110
      p.bg.camera = 0.55
      p.bg.particles = 0.8
      p.bg.beat = 0.7
      p.bg.ripple = 0.7
      p.lyric.style = 'neon'
      p.lyric.nowColor = '#e9fbff'
      p.rhyme.glow = 26
      p.lyric.activeGlow = 60
    }),
    withColor('奶油 · 描边', ['#ffd9a0', '#ffb3c1', '#c9b6ff'], (p) => {
      p.bg.mode = 'gradient'
      p.bg.dim = 0.42
      p.lyric.style = 'outline'
      p.lyric.nowColor = '#fffdf7'
      p.rhyme.glow = 6
      p.lyric.activeGlow = 12
    }),
    withColor('深海 · 静谧', ['#0a2342', '#134e6f', '#2d7d9a'], (p) => {
      p.bg.mode = 'gradient'
      p.bg.dim = 0.8
      p.lyric.style = 'shadow'
      p.font.weight = 700
      p.lyric.activeScale = 1.0
    }),
    withColor('随机 · 每次不同', [], (p) => {
      p.bg.mode = 'random'
    }),
  ]
}
