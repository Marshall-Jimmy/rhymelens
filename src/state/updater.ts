import { create } from 'zustand'
import pkg from '../../package.json'

/** 自动更新模式：off 关闭 / startup 每次启动 / daily 每天一次 */
export type UpdateMode = 'off' | 'startup' | 'daily'

export const APP_VERSION: string = pkg.version

export const isDesktop = () =>
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

export type UpdateInfo = {
  version: string
  date: string | null
  notes: string | null
}

type CheckEvent =
  | { event: 'Started'; data: { contentLength?: number | null } }
  | { event: 'Progress'; data: { chunkLength: number } }
  | { event: 'Finished'; data: Record<string, never> }

type Installable = {
  version: string
  date: string | null
  body: string | null
  downloadAndInstall: (cb: (e: CheckEvent) => void) => Promise<void>
}

const MODE_KEY = 'rhymelens.update.mode.v1'
const LAST_KEY = 'rhymelens.update.lastCheck.v1'
const SKIP_KEY = 'rhymelens.update.skip.v1'

function readMode(): UpdateMode {
  const v = localStorage.getItem(MODE_KEY)
  return v === 'startup' || v === 'daily' || v === 'off' ? v : 'startup'
}

let pending: Installable | null = null

type UpdaterState = {
  mode: UpdateMode
  checking: boolean
  available: UpdateInfo | null
  progress: number | null
  lastCheck: number
  error: string
  setMode: (m: UpdateMode) => void
  /** 自动检查：按模式决定是否真的发请求 */
  autoCheck: () => Promise<void>
  /** 手动检查：总会请求 */
  checkNow: () => Promise<void>
  install: () => Promise<void>
  skip: () => void
}

export const useUpdater = create<UpdaterState>((set, get) => ({
  mode: readMode(),
  checking: false,
  available: null,
  progress: null,
  lastCheck: Number(localStorage.getItem(LAST_KEY) || 0),
  error: '',

  setMode: (m) => {
    localStorage.setItem(MODE_KEY, m)
    set({ mode: m })
  },

  autoCheck: async () => {
    const mode = get().mode
    if (mode === 'off' || !isDesktop()) return
    const last = get().lastCheck
    if (mode === 'daily' && Date.now() - last < 24 * 60 * 60 * 1000) return
    await get().checkNow()
  },

  checkNow: async () => {
    if (get().checking) return
    if (!isDesktop()) {
      set({ error: '浏览器版无需更新，刷新页面即为最新；自动更新仅桌面版可用。' })
      return
    }
    set({ checking: true, error: '', available: null })
    const now = Date.now()
    localStorage.setItem(LAST_KEY, String(now))
    set({ lastCheck: now })
    try {
      const { check } = await import('@tauri-apps/plugin-updater')
      const update = await check() as Installable | null
      if (!update || update.version === localStorage.getItem(SKIP_KEY)) {
        set({ available: null })
        return
      }
      pending = update
      set({
        available: {
          version: update.version,
          date: update.date,
          notes: update.body,
        },
      })
    } catch (e: any) {
      set({ error: e?.message || '检查更新失败，请稍后重试' })
    } finally {
      set({ checking: false })
    }
  },

  install: async () => {
    if (!pending) return
    let downloaded = 0
    let total = 0
    set({ progress: 0, error: '' })
    try {
      await pending.downloadAndInstall((ev) => {
        if (ev.event === 'Started') {
          total = ev.data.contentLength || 0
          downloaded = 0
          set({ progress: 0 })
        } else if (ev.event === 'Progress') {
          downloaded += ev.data.chunkLength
          set({ progress: total ? Math.min(1, downloaded / total) : (get().progress ?? 0) })
        } else {
          set({ progress: 1 })
        }
      })
      const { relaunch } = await import('@tauri-apps/plugin-process')
      await relaunch()
    } catch (e: any) {
      set({ error: e?.message || '安装更新失败', progress: null })
    }
  },

  skip: () => {
    if (get().available) localStorage.setItem(SKIP_KEY, get().available!.version)
    pending = null
    set({ available: null, progress: null })
  },
}))
