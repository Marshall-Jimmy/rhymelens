import { create } from 'zustand'

/**
 * 视频 / 壁纸背景的来源。
 * 只存 blob URL，不进预设（预设要能分享，塞不进几 MB 的视频）。
 * 换视频时把上一个 URL revoke 掉，避免内存泄漏。
 */
type BgVideoState = {
  url: string | null
  name: string
  set: (url: string | null, name?: string) => void
}

export const useBgVideo = create<BgVideoState>((set, get) => ({
  url: null,
  name: '',
  set: (url, name = '') => {
    const prev = get().url
    if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev)
    set({ url, name })
  },
}))
