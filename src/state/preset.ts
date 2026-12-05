import { create } from 'zustand'
import type { Preset } from '../core/preset/types'
import { defaultPreset, builtinPresets } from '../core/preset/defaults'
import { normalizePreset } from '../core/preset/codec'

const KEY = 'rhymelens.preset.v1'
const SLOTS_KEY = 'rhymelens.preset.slots.v1'

function load(): Preset {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const obj = JSON.parse(raw)
      // 老预设是照着「重度模糊」那一版调的（默认就是 92px），
      // 迁移到新的封面柔光，否则老用户永远看不到封面的构图。
      const bg = obj?.bg
      if (bg && bg.reveal === undefined) {
        if (bg.blur === 92) bg.blur = 34
        bg.reveal = 0.42
      }
      return normalizePreset(obj)
    }
  } catch {
    /* 坏数据回默认 */
  }
  return defaultPreset()
}

function loadSlots(): Preset[] {
  try {
    const raw = localStorage.getItem(SLOTS_KEY)
    if (raw) {
      const arr = JSON.parse(raw)
      if (Array.isArray(arr)) return arr.slice(0, 24).map(normalizePreset)
    }
  } catch {
    /* ignore */
  }
  return []
}

type PresetState = {
  preset: Preset
  slots: Preset[]
  /** 编辑面板是否打开 */
  panelOpen: boolean
  /** 手动标注编辑模式是否开启 */
  editMode: boolean
  set: (patch: Partial<Preset>) => void
  /** 深路径修改，例如 setPath('bg.blur', 40) */
  setPath: (path: string, value: unknown) => void
  replace: (p: Preset) => void
  reset: () => void
  saveSlot: (p?: Preset) => void
  removeSlot: (index: number) => void
  applySlot: (index: number) => void
  setPanelOpen: (v: boolean) => void
  setEditMode: (v: boolean) => void
}

function persist(preset: Preset) {
  try {
    localStorage.setItem(KEY, JSON.stringify(preset))
  } catch {
    /* 存储满则忽略 */
  }
}

export const usePreset = create<PresetState>((setState, get) => ({
  preset: load(),
  slots: loadSlots(),
  panelOpen: false,
  editMode: false,

  set: (patch) => {
    const next = { ...get().preset, ...patch }
    persist(next)
    setState({ preset: next })
  },

  setPath: (path, value) => {
    const next = structuredClone(get().preset) as any
    const keys = path.split('.')
    const last = keys.pop()!
    let cur: any = next
    for (const k of keys) cur = cur[k] ?? (cur[k] = {})
    cur[last] = value
    persist(next)
    setState({ preset: next })
  },

  replace: (p) => {
    const next = normalizePreset(p)
    persist(next)
    setState({ preset: next })
  },

  reset: () => {
    const next = defaultPreset()
    persist(next)
    setState({ preset: next })
  },

  saveSlot: (p) => {
    const item = structuredClone(p ?? get().preset)
    const slots = [item, ...get().slots].slice(0, 24)
    try {
      localStorage.setItem(SLOTS_KEY, JSON.stringify(slots))
    } catch {
      /* ignore */
    }
    setState({ slots })
  },

  removeSlot: (index) => {
    const slots = get().slots.filter((_, i) => i !== index)
    try {
      localStorage.setItem(SLOTS_KEY, JSON.stringify(slots))
    } catch {
      /* ignore */
    }
    setState({ slots })
  },

  applySlot: (index) => {
    const item = get().slots[index]
    if (item) get().replace(item)
  },

  setPanelOpen: (v) => setState({ panelOpen: v }),
  setEditMode: (v) => setState({ editMode: v }),
}))

export { builtinPresets }
