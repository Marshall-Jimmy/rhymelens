import { create } from 'zustand'
import type { Song } from '../core/lyrics/types'
import { SONGS } from '../data'
import { isCreditLine, isPlaceholderLine } from '../core/import/lrc'

const KEY = 'rhymelens.imported.v2'
const LEGACY = 'rhymelens.imported.v1'
// localStorage 上限约 5M 字符；单首约 2~4KB，500 首约 1.5MB，留足余量。
// 超过这个数会先截断再尝试写入（见 writeOut），不会把整库弄坏。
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

/**
 * 批量导入时 add() 会连着触发十几次，每次都 stringify 整库会很卡。
 * 这里合并到一次写入（150ms），页面关闭前再兜底 flush。
 */
let pending: Song[] | null = null
let saveTimer: ReturnType<typeof setTimeout> | null = null

function writeOut(songs: Song[]) {
  const imported = songs.filter((s) => !builtinIds.has(s.id)).slice(0, MAX_IMPORTED)
  try {
    localStorage.setItem(KEY, JSON.stringify(imported))
  } catch {
    try {
      localStorage.setItem(KEY, JSON.stringify(imported.slice(0, 30)))
    } catch {
      /* 存不下就只在内存里 */
    }
  }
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
  add: (s: Song) => void
  addMany: (list: Song[]) => void
  remove: (id: string) => void
  clearImported: () => void
  isImported: (id: string) => boolean
}

export const useLibrary = create<Library>((set, get) => ({
  // 导入的排在前面：日常用的就是这些，内置样例放后面当参考
  songs: [...loadLocal(), ...SONGS],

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
}))
