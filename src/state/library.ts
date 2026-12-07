import { create } from 'zustand'
import type { Song } from '../core/lyrics/types'
import { SONGS } from '../data'
import { isCreditLine, isPlaceholderLine } from '../core/import/lrc'
import { buildBackup, parseBackup, type OverrideMap } from '../core/library/backup'
import { onWriteResult, retryWrite, scheduleWrite } from './persistence'
import { useAnnotations } from './annotations'

const KEY = 'rhymelens.imported.v2'
const LEGACY = 'rhymelens.imported.v1'
/** localStorage 的实践上限；超过后明确拒绝新增，不再静默截断 */
export const MAX_IMPORTED = 500

const builtinIds = new Set(SONGS.map((s) => s.id))

function isValidSong(v: any): v is Song {
  return (
    v &&
    typeof v.id === 'string' && !!v.id &&
    typeof v.title === 'string' &&
    typeof v.artist === 'string' &&
    typeof v.audio === 'string' &&
    Array.isArray(v.lines) &&
    v.lines.every((l: any) => typeof l.t === 'number' && typeof l.text === 'string')
  )
}

/** 过滤无效项、剥掉内置曲目、清理旧版占位句 */
function normalize(list: any[]): Song[] {
  return list
    .filter(isValidSong)
    .filter((s) => !builtinIds.has(s.id))
    .map((s) => ({
      ...s,
      lines: s.lines.filter((l) => !isPlaceholderLine(l.text) && !isCreditLine(l.text)),
    }))
}

export type LoadResult = { songs: Song[]; error?: string }

/**
 * v2 存在就是权威数据：即使是合法的空数组，也不能回退到 v1 复活用户清掉的曲目。
 * 只有 v2 键不存在时才迁移 v1；迁移后回读验证成功才删除 v1。
 */
export function loadImported(): LoadResult {
  let rawV2: string | null
  try {
    rawV2 = localStorage.getItem(KEY)
  } catch {
    return { songs: [], error: '无法读取本地存储，曲库未加载' }
  }
  if (rawV2 !== null) {
    try {
      const arr = JSON.parse(rawV2)
      if (!Array.isArray(arr)) return { songs: [], error: '曲库数据格式不正确，原始内容已保留' }
      const list = normalize(arr)
      return {
        songs: list,
        ...(list.length !== arr.length ? { error: '部分曲目数据无效，已跳过；原始内容会在下次写入时覆盖' } : {}),
      }
    } catch {
      return { songs: [], error: '曲库数据读取失败，原始内容已保留' }
    }
  }

  let rawV1: string | null
  try {
    rawV1 = localStorage.getItem(LEGACY)
  } catch {
    return { songs: [] }
  }
  if (rawV1 === null) return { songs: [] }
  try {
    const arr = JSON.parse(rawV1)
    if (!Array.isArray(arr)) return { songs: [], error: '旧版曲库格式不正确，已保留等待人工处理' }
    // v1 旧→新；v2 新的在前
    const list = normalize(arr).slice().reverse()
    localStorage.setItem(KEY, JSON.stringify(list))
    const back = localStorage.getItem(KEY)
    if (back === null || JSON.parse(back).length !== list.length) {
      throw new Error('迁移后回读校验失败')
    }
    localStorage.removeItem(LEGACY)
    return { songs: list }
  } catch (e: any) {
    return { songs: [], error: `旧版曲库迁移失败，已保留原始数据：${e?.message || '未知错误'}` }
  }
}

/* ---------- 纯逻辑：容量与备份 ---------- */

/** 序列化不再 slice：界面有多少首就写多少首，超限在 add 阶段就被拒绝 */
export function serializeLibrary(songs: Song[]): string {
  return JSON.stringify(songs.filter((s) => !builtinIds.has(s.id)))
}

export type SaveState =
  | { status: 'idle' }
  | { status: 'saved'; at: number }
  | { status: 'warning'; message: string; at: number }
  | { status: 'error'; message: string; at: number }

export function applyWrite(write: (serialized: string) => void, songs: Song[]): SaveState {
  const at = Date.now()
  try {
    write(serializeLibrary(songs))
    return { status: 'saved', at }
  } catch (e: any) {
    return {
      status: 'error',
      message: e?.name === 'QuotaExceededError' ? '浏览器存储空间不足' : (e?.message ?? '写入失败'),
      at,
    }
  }
}

/** schema3：曲库 + 人工标注，不截断 */
export function backupJson(
  songs: Song[],
  overrides?: OverrideMap,
): string {
  const marks = overrides ?? useAnnotations.getState().overrides
  return buildBackup(songs, marks)
}

export type MergeResult = {
  songs: Song[]
  accepted: Song[]
  /** 重复 id / 与内置冲突 / 无效数据 */
  duplicate: Song[]
  /** 曲库满而被拒绝，旧曲目一律不牺牲 */
  overflow: Song[]
}

export function mergeImported(existing: Song[], incoming: Song[]): MergeResult {
  const current = existing.filter((s) => !builtinIds.has(s.id))
  const ids = new Set(current.map((s) => s.id))
  const accepted: Song[] = []
  const duplicate: Song[] = []
  for (const s of incoming) {
    if (!isValidSong(s) || builtinIds.has(s.id) || ids.has(s.id)) {
      duplicate.push(s)
      continue
    }
    ids.add(s.id)
    accepted.push(s)
  }
  const room = Math.max(0, MAX_IMPORTED - current.length)
  const keep = accepted.slice(0, room)
  const overflow = accepted.slice(room)
  return { songs: [...keep, ...existing], accepted: keep, duplicate, overflow }
}

/* ---------- 落库调度 ---------- */

let pendingNotice: string | null = null

onWriteResult('library', (result) => {
  const at = Date.now()
  if (!result.ok) {
    useLibrary.setState({ saveState: { status: 'error', message: result.message, at } })
    return
  }
  const message = pendingNotice
  pendingNotice = null
  useLibrary.setState({
    saveState: message ? { status: 'warning', message, at } : { status: 'saved', at },
  })
})

function persist(songs: Song[], notice?: string) {
  if (notice) pendingNotice = notice
  scheduleWrite('library', () => {
    const state = applyWrite((serialized) => localStorage.setItem(KEY, serialized), songs)
    return state.status === 'error'
      ? { ok: false as const, message: state.message }
      : { ok: true as const }
  })
}

type Library = {
  songs: Song[]
  saveState: SaveState
  add: (s: Song) => MergeResult
  addMany: (list: Song[]) => MergeResult
  remove: (id: string) => void
  clearImported: () => void
  isImported: (id: string) => boolean
  retrySave: () => void
  /** 从 schema2/3 备份恢复：校验通过才替换曲库和标注 */
  restoreBackup: (text: string) => { ok: boolean; message: string }
}

const loaded = loadImported()

export const useLibrary = create<Library>((set, get) => ({
  songs: [...loaded.songs, ...SONGS],
  saveState: loaded.error ? { status: 'error', message: loaded.error, at: Date.now() } : { status: 'idle' },

  add: (song) => {
    const result = mergeImported(get().songs, [song])
    if (!result.accepted.length) {
      set({
        saveState: {
          status: 'warning',
          message: result.overflow.length ? `曲库已满（${MAX_IMPORTED} 首），未加入新曲目` : '曲目无效或已存在',
          at: Date.now(),
        },
      })
      return result
    }
    const notice = result.overflow.length ? `${result.overflow.length} 首因曲库已满未加入` : undefined
    set({ songs: result.songs })
    persist(result.songs, notice)
    return result
  },

  addMany: (list) => {
    const result = mergeImported(get().songs, list)
    if (!result.accepted.length) {
      set({
        saveState: {
          status: 'warning',
          message: result.overflow.length ? `曲库已满（${MAX_IMPORTED} 首），未加入新曲目` : '没有可导入的新曲目',
          at: Date.now(),
        },
      })
      return result
    }
    const notice = result.overflow.length ? `${result.overflow.length} 首因曲库已满未加入` : undefined
    set({ songs: result.songs })
    persist(result.songs, notice)
    return result
  },

  remove: (id) => {
    const songs = get().songs.filter((x) => x.id !== id)
    set({ songs })
    persist(songs)
  },

  clearImported: () => {
    const songs = get().songs.filter((x) => builtinIds.has(x.id))
    set({ songs })
    persist(songs)
  },

  isImported: (id) => !builtinIds.has(id),

  retrySave: () => retryWrite('library'),

  restoreBackup: (text) => {
    let parsed
    try {
      parsed = parseBackup(text)
    } catch (e: any) {
      return { ok: false, message: e?.message || '备份解析失败' }
    }
    const result = mergeImported(SONGS, parsed.songs)
    if (result.overflow.length) {
      return {
        ok: false,
        message: `备份含 ${parsed.songs.length} 首，超过 ${MAX_IMPORTED} 首上限；请先清理旧库`,
      }
    }
    set({ songs: result.songs })
    useAnnotations.getState().replaceAll(parsed.overrides)
    persist(result.songs)
    return {
      ok: true,
      message: parsed.warnings.length
        ? `已恢复 ${result.accepted.length} 首；${parsed.warnings.join('；')}`
        : `已恢复 ${result.accepted.length} 首及人工标注`,
    }
  },
}))
