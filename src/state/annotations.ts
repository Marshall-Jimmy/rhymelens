import { create } from 'zustand'
import type { Mark, RhymeColor, Song } from '../core/lyrics/types'
import {
  lyricRevision,
  type LineMarks,
  type OverrideMap,
  type SongOverride,
} from '../core/library/backup'
import { retryWrite, onWriteResult, scheduleWrite } from './persistence'

const KEY = 'rhymelens.marks.v1'

export type AnnotationSaveState =
  | { status: 'idle' }
  | { status: 'saved'; at: number }
  | { status: 'error'; message: string; at: number }

function load(): OverrideMap {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return {}
    const obj = JSON.parse(raw)
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {}
    // v1 是 songId -> 行号 -> Mark[]，统一成带修订号的结构
    const out: OverrideMap = {}
    for (const [songId, entry] of Object.entries<any>(obj)) {
      if (entry?.revision && entry?.lines) {
        out[songId] = entry as SongOverride
      } else if (entry && typeof entry === 'object') {
        out[songId] = { revision: 'legacy', lines: entry as LineMarks }
      }
    }
    return out
  } catch {
    return {}
  }
}

function writeOutcome(overrides: OverrideMap) {
  scheduleWrite('annotations', () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(overrides))
      return { ok: true as const }
    } catch (e: any) {
      return {
        ok: false as const,
        message: e?.name === 'QuotaExceededError' ? '标注存储空间不足' : (e?.message ?? '标注写入失败'),
      }
    }
  })
}

onWriteResult('annotations', (result) => {
  useAnnotations.setState({
    saveState: result.ok
      ? { status: 'saved', at: Date.now() }
      : { status: 'error', message: result.message, at: Date.now() },
  })
})

type AnnotationState = {
  overrides: OverrideMap
  saveState: AnnotationSaveState
  brush: RhymeColor
  brushNear: boolean
  eraser: boolean
  selectedLine: number
  setBrush: (c: RhymeColor) => void
  setBrushNear: (v: boolean) => void
  setEraser: (v: boolean) => void
  selectLine: (i: number) => void
  marksFor: (song: Song, autoMarks: Mark[][], lineIndex: number) => Mark[]
  setLineMarks: (song: Song, lineIndex: number, marks: Mark[]) => void
  resetLine: (songId: string, lineIndex: number) => void
  resetSong: (songId: string) => void
  replaceAll: (overrides: OverrideMap) => void
  retrySave: () => void
  hasOverride: (songId: string, lineIndex: number) => boolean
}

export const useAnnotations = create<AnnotationState>((setState, get) => ({
  overrides: load(),
  saveState: { status: 'idle' },
  brush: 'red',
  brushNear: false,
  eraser: false,
  selectedLine: -1,

  setBrush: (c) => setState({ brush: c, eraser: false }),
  setBrushNear: (v) => setState({ brushNear: v }),
  setEraser: (v) => setState({ eraser: v }),
  selectLine: (i) => setState({ selectedLine: i }),

  marksFor: (song, autoMarks, i) => {
    const entry = get().overrides[song.id]
    if (!entry) return song.lines[i]?.marks?.length ? song.lines[i].marks : (autoMarks[i] ?? [])
    const revision = lyricRevision(song)
    if (entry.revision === 'legacy') {
      // 旧数据没有修订号：按当前歌词接管，之后再做版本校验
      const overrides = { ...get().overrides, [song.id]: { revision, lines: entry.lines } }
      setState({ overrides })
      writeOutcome(overrides)
      const legacy = entry.lines[i]
      return legacy ?? song.lines[i]?.marks ?? (autoMarks[i] ?? [])
    }
    // 换过 LRC / 加过行后旧行号不可信，直接退回原始数据，绝不串色
    if (entry.revision !== revision) {
      return song.lines[i]?.marks?.length ? song.lines[i].marks : (autoMarks[i] ?? [])
    }
    return entry.lines[i] ?? song.lines[i]?.marks ?? (autoMarks[i] ?? [])
  },

  setLineMarks: (song, lineIndex, marks) => {
    const overrides = structuredClone(get().overrides)
    const revision = lyricRevision(song)
    const entry = overrides[song.id] ?? { revision, lines: {} }
    entry.revision = revision
    // 空数组也要保留：明确表示这一行清色
    entry.lines[lineIndex] = marks
    overrides[song.id] = entry
    writeOutcome(overrides)
    setState({ overrides })
  },

  resetLine: (songId, lineIndex) => {
    const overrides = structuredClone(get().overrides)
    const entry = overrides[songId]
    if (entry) {
      delete entry.lines[lineIndex]
      if (!Object.keys(entry.lines).length) delete overrides[songId]
    }
    writeOutcome(overrides)
    setState({ overrides })
  },

  resetSong: (songId) => {
    const overrides = { ...get().overrides }
    delete overrides[songId]
    writeOutcome(overrides)
    setState({ overrides })
  },

  replaceAll: (overrides) => {
    writeOutcome(overrides)
    setState({ overrides })
  },

  retrySave: () => retryWrite('annotations'),

  hasOverride: (songId, lineIndex) => !!get().overrides[songId]?.lines[lineIndex],
}))

/** 合并相邻同色 mark */
export function normalizeMarks(marks: Mark[]): Mark[] {
  if (!marks.length) return []
  const sorted = marks.slice().sort((a, b) => a.at - b.at)
  const out: Mark[] = []
  for (const m of sorted) {
    const last = out[out.length - 1]
    if (last && last.color === m.color && !!last.near === !!m.near && last.at + last.len === m.at) {
      last.len += m.len
    } else {
      out.push({ ...m })
    }
  }
  return out
}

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

/** 区间覆盖：刷过的地方直接设为新色，不会像逐个 toggle 那样擦掉已上色的字 */
export function paintRange(
  marks: Mark[],
  start: number,
  end: number,
  color: RhymeColor,
  near: boolean,
): Mark[] {
  if (end < start) return marks
  let next = marks.filter((m) => m.at + m.len <= start || m.at > end)
  // 裁掉与区间相交部分
  const trimmed: Mark[] = []
  for (const m of marks) {
    const e = m.at + m.len
    if (e <= start || m.at > end) continue
    if (m.at < start) trimmed.push({ ...m, len: start - m.at })
    if (e > end) trimmed.push({ ...m, at: end + 1, len: e - end })
  }
  next = next.concat(trimmed)
  next.push({ at: start, len: end - start + 1, color, near })
  return normalizeMarks(next)
}

/** 橡皮：区间减法，不影响未覆盖部分 */
export function eraseRange(marks: Mark[], start: number, end: number): Mark[] {
  if (end < start) return marks
  const out: Mark[] = []
  for (const m of marks) {
    const e = m.at + m.len
    if (e <= start || m.at > end) {
      out.push({ ...m })
      continue
    }
    if (m.at < start) out.push({ ...m, len: start - m.at })
    if (e > end) out.push({ ...m, at: end + 1, len: e - end })
  }
  return normalizeMarks(out)
}

export function markedIndices(marks: Mark[]): Set<number> {
  const s = new Set<number>()
  for (const m of marks) for (let i = 0; i < m.len; i++) s.add(m.at + i)
  return s
}
