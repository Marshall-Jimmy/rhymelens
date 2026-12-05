import { create } from 'zustand'
import type { Mark, RhymeColor, Song } from '../core/lyrics/types'

const KEY = 'rhymelens.marks.v1'

/** songId -> 行号 -> 手动标注。没有条目 = 用自动识别/人工原始数据 */
type OverrideMap = Record<string, Record<number, Mark[]>>

function load(): OverrideMap {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const obj = JSON.parse(raw)
      if (obj && typeof obj === 'object') return obj
    }
  } catch {
    /* ignore */
  }
  return {}
}

let timer: ReturnType<typeof setTimeout> | null = null
function persist(data: OverrideMap) {
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(data))
    } catch {
      /* ignore */
    }
  }, 120)
}

type AnnotationState = {
  overrides: OverrideMap
  /** 当前正在编辑的颜色（点字上色用） */
  brush: RhymeColor
  brushNear: boolean
  /** 橡皮擦：点字只清除染色 */
  eraser: boolean
  /** 选中的行号，-1 表示未选；最后一次点过的字所在行 */
  selectedLine: number
  setBrush: (c: RhymeColor) => void
  setBrushNear: (v: boolean) => void
  setEraser: (v: boolean) => void
  selectLine: (i: number) => void
  /** 取某一行最终生效的标注：手动覆盖 > 原数据 > 自动 */
  marksFor: (song: Song, autoMarks: Mark[][], lineIndex: number) => Mark[]
  setLineMarks: (songId: string, lineIndex: number, marks: Mark[]) => void
  resetLine: (songId: string, lineIndex: number) => void
  resetSong: (songId: string) => void
  hasOverride: (songId: string, lineIndex: number) => boolean
}

export const useAnnotations = create<AnnotationState>((setState, get) => ({
  overrides: load(),
  brush: 'red',
  brushNear: false,
  eraser: false,
  selectedLine: -1,

  setBrush: (c) => setState({ brush: c, eraser: false }),
  setBrushNear: (v) => setState({ brushNear: v }),
  setEraser: (v) => setState({ eraser: v }),
  selectLine: (i) => setState({ selectedLine: i }),

  marksFor: (song, autoMarks, i) => {
    const manual = get().overrides[song.id]?.[i]
    if (manual) return manual
    return song.lines[i]?.marks?.length ? song.lines[i].marks : (autoMarks[i] ?? [])
  },

  setLineMarks: (songId, lineIndex, marks) => {
    const overrides = structuredClone(get().overrides)
    overrides[songId] ??= {}
    // 空数组也保留：明确表示「这一行清除所有染色」，而不是退回自动
    overrides[songId][lineIndex] = marks
    persist(overrides)
    setState({ overrides })
  },

  resetLine: (songId, lineIndex) => {
    const overrides = structuredClone(get().overrides)
    if (overrides[songId]) {
      delete overrides[songId][lineIndex]
      if (!Object.keys(overrides[songId]).length) delete overrides[songId]
    }
    persist(overrides)
    setState({ overrides })
  },

  resetSong: (songId) => {
    const overrides = { ...get().overrides }
    delete overrides[songId]
    persist(overrides)
    setState({ overrides })
  },

  hasOverride: (songId, lineIndex) => !!get().overrides[songId]?.[lineIndex],
}))

/** 合并相邻同色 mark，避免编辑后出现一堆碎片 */
export function normalizeMarks(marks: Mark[]): Mark[] {
  if (!marks.length) return []
  const sorted = marks.slice().sort((a, b) => a.at - b.at)
  const out: Mark[] = []
  for (const m of sorted) {
    const last = out[out.length - 1]
    if (
      last &&
      last.color === m.color &&
      !!last.near === !!m.near &&
      last.at + last.len === m.at
    ) {
      last.len += m.len
    } else {
      out.push({ ...m })
    }
  }
  return out
}

/** 给某个字上色；若已上色则清除该字 */
export function paintChar(marks: Mark[], index: number, color: RhymeColor, near: boolean): Mark[] {
  const next: Mark[] = []
  let covered = false
  for (const m of marks) {
    const end = m.at + m.len
    if (index < m.at || index >= end) {
      next.push({ ...m })
      continue
    }
    covered = true
    if (index > m.at) next.push({ ...m, len: index - m.at })
    if (index < end - 1) next.push({ ...m, at: index + 1, len: end - index - 1 })
  }
  if (!covered) next.push({ at: index, len: 1, color, near })
  return normalizeMarks(next)
}

/** 清除某个字的染色（不动其他字） */
export function eraseChar(marks: Mark[], index: number): Mark[] {
  const next: Mark[] = []
  for (const m of marks) {
    const end = m.at + m.len
    if (index < m.at || index >= end) {
      next.push({ ...m })
      continue
    }
    if (index > m.at) next.push({ ...m, len: index - m.at })
    if (index < end - 1) next.push({ ...m, at: index + 1, len: end - index - 1 })
  }
  return normalizeMarks(next)
}

/** 给一段连续的字上色 */
export function paintRange(
  marks: Mark[],
  start: number,
  end: number,
  color: RhymeColor,
  near: boolean,
): Mark[] {
  let next = marks.slice()
  for (let i = start; i <= end; i++) {
    next = paintChar(next, i, color, near)
  }
  return normalizeMarks(next)
}

/** 取某行被染色的字下标集合（编辑态高亮用） */
export function markedIndices(marks: Mark[]): Set<number> {
  const s = new Set<number>()
  for (const m of marks) for (let i = 0; i < m.len; i++) s.add(m.at + i)
  return s
}
