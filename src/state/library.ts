import { create } from 'zustand'
import type { Song } from '../core/lyrics/types'
import { SONGS } from '../data'
import { isCreditLine, isPlaceholderLine } from '../core/import/lrc'

const KEY = 'rhymelens.imported.v2'
const LEGACY = 'rhymelens.imported.v1'
// localStorage 上限约 5M 字符。超出时不再静默截断：宁可明确报「未保存」，
// 也不能让用户以为 500 首都在，重开却只剩 30 首（见 writeOut 的注释）。
const MAX_IMPORTED = 500

const builtinIds = new Set(SONGS.map((s) => s.id))

/** 只认结构完整的对象，避免旧版本残留把界面搞崩 */
function isValidSong(v: any): v is Song {
  return (
    v &&
    typeof v.id === 'string' &&
    typeof v.title === 'string' &&
    typeof v.audio === 'string' &&
    Array.isArray(v.lines) &&
    v.lines.every((l: any) => typeof l.t === 'number' && typeof l.text === 'string')
  )
}

function loadLocal(): Song[] {
  for (const key of [KEY, LEGACY]) {
    try {
      const raw = localStorage.getItem(key)
      if (!raw) continue
      const arr = JSON.parse(raw)
      if (!Array.isArray(arr)) continue
      // 旧版本导入的曲目里可能带着纯音乐占位句，读出来时顺手清掉
      const list = arr
        .filter(isValidSong)
        .filter((s) => !builtinIds.has(s.id))
        .map((s) => ({
          ...s,
          lines: s.lines.filter((l) => !isPlaceholderLine(l.text) && !isCreditLine(l.text)),
        }))
      if (list.length) {
        // v1 是按导入先后存的（旧→新），v2 起统一为新的在前
        const ordered = key === LEGACY ? list.slice().reverse() : list
        return ordered.slice(0, MAX_IMPORTED)
      }
    } catch {
      /* 坏数据直接忽略 */
    }
  }
  return []
}

/* ---------- 持久化（纯逻辑可测） ---------- */

/** 落库内容：只存导入曲目，最多 MAX_IMPORTED 首，新导入的在前。 */
export function serializeLibrary(songs: Song[]): string {
  return JSON.stringify(songs.filter((s) => !builtinIds.has(s.id)).slice(0, MAX_IMPORTED))
}

export type SaveState =
  | { status: 'saved'; at: number }
  | { status: 'error'; message: string; at: number }
  | { status: 'idle' }

/**
 * 写入失败时的处理原则：**保留上一次成功保存的数据，绝不截断后覆盖**。
 * 截断会让界面与磁盘不一致（界面还是 50 首，重开只剩 30 首），是更隐蔽的数据丢失。
 * 这里只把失败状态交给 UI 提示，并让用户能导出备份；磁盘内容保持原样。
 */
export function applyWrite(
  write: (serialized: string) => void,
  songs: Song[],
): SaveState {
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

/** 导出可恢复的 JSON 备份：带上版本号，方便以后按 schema 迁移。 */
export function backupJson(songs: Song[]): string {
  return JSON.stringify(
    { app: 'rhymelens', schema: 2, exportedAt: new Date().toISOString(), songs: serializeArray(songs) },
    null,
    2,
  )
}
function serializeArray(songs: Song[]) {
  return songs.filter((s) => !builtinIds.has(s.id)).slice(0, MAX_IMPORTED)
}

/**
 * 批量导入时 add() 会连着触发十几次，每次都 stringify 整库会很卡。
 * 这里合并到一次写入（150ms），页面关闭前再兜底 flush。
 */
let pending: Song[] | null = null
let saveTimer: ReturnType<typeof setTimeout> | null = null

function writeOut(songs: Song[]): SaveState {
  const state = applyWrite((serialized) => localStorage.setItem(KEY, serialized), songs)
  useLibrary.setState({ saveState: state })
  return state
}

function persist(songs: Song[]) {
  pending = songs
  if (saveTimer) return
  saveTimer = setTimeout(() => {
    saveTimer = null
    if (pending) writeOut(pending)
    pending = null
  }, 150)
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    if (pending) writeOut(pending)
  })
}

type Library = {
  songs: Song[]
  /** 最近一次持久化结果，UI 用来提示「未保存」并给出备份入口 */
  saveState: SaveState
  add: (s: Song) => void
  addMany: (list: Song[]) => void
  remove: (id: string) => void
  clearImported: () => void
  isImported: (id: string) => boolean
  /** 立即重试保存（用户清理空间后可手动触发） */
  retrySave: () => void
}

export const useLibrary = create<Library>((set, get) => ({
  // 导入的排在前面：日常用的就是这些，内置样例放后面当参考
  songs: [...loadLocal(), ...SONGS],
  saveState: { status: 'idle' },

  add: (song) => {
    if (!isValidSong(song)) return
    const songs = [song, ...get().songs.filter((x) => x.id !== song.id)]
    persist(songs)
    set({ songs })
  },

  addMany: (list) => {
    const valid = list.filter(isValidSong)
    if (!valid.length) return
    const ids = new Set(valid.map((s) => s.id))
    // 整批按歌单顺序插到最前，避免逐首 unshift 把顺序倒过来
    const songs = [...valid, ...get().songs.filter((x) => !ids.has(x.id))]
    persist(songs)
    set({ songs })
  },

  remove: (id) => {
    if (builtinIds.has(id)) return
    const songs = get().songs.filter((x) => x.id !== id)
    persist(songs)
    set({ songs })
  },

  clearImported: () => {
    const songs = get().songs.filter((x) => builtinIds.has(x.id))
    persist(songs)
    set({ songs })
  },

  isImported: (id) => !builtinIds.has(id),

  retrySave: () => {
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = null
    }
    writeOut(get().songs)
  },
}))
