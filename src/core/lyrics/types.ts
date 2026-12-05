export type RhymeColor =
  | 'red'
  | 'orange'
  | 'amber'
  | 'lime'
  | 'green'
  | 'teal'
  | 'blue'
  | 'violet'
  | 'pink'
  | 'magenta'
  | 'rose'

export const COLOR_ORDER: RhymeColor[] = [
  'red',
  'orange',
  'amber',
  'lime',
  'green',
  'teal',
  'blue',
  'violet',
  'pink',
  'magenta',
  'rose',
]

export type Section = 'intro' | 'verse' | 'hook' | 'bridge' | 'outro'

/** 原视频里的一处染色标记 */
export type Mark = {
  /** 起始字序号（0-based，含标点计数的原始下标） */
  at: number
  /** 覆盖字数 */
  len: number
  color: RhymeColor
  /** 斜韵（韵族相近但韵母不完全相同） */
  near?: boolean
}

export type LyricLine = {
  id: number
  /** 起始秒 */
  t: number
  /** 结束秒（可缺省，由下一句推断） */
  end?: number
  /** 逐字时间（秒，绝对时间）。增强 LRC 才有；没有就按字符数均分 */
  wordT?: number[]
  text: string
  section?: Section
  /** 原视频的人工标注（ground truth） */
  marks?: Mark[]
}

export type Song = {
  id: string
  title: string
  artist: string
  album?: string
  duration: number
  bpm?: number
  audio: string
  cover?: string
  /** 原视频来源，仅作学习记录 */
  source?: string
  lines: LyricLine[]
}

export type AnalyzeTarget = 'word' | 'line' | 'song'
