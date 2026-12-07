import { create } from 'zustand'

export type AudioState = 'idle' | 'loading' | 'ready' | 'error'

type PlayerStore = {
  songId: string
  playing: boolean
  /** 播放位置（秒），用于歌词跟随 */
  time: number
  duration: number
  audioState: AudioState
  audioError: string
  /** 歌词整体偏移（秒）：正值表示歌词滞后 */
  offset: number
  setSong: (id: string) => void
  setPlaying: (v: boolean) => void
  setTime: (t: number) => void
  setDuration: (d: number) => void
  setAudio: (state: AudioState, error?: string) => void
  setOffset: (v: number) => void
}

export const usePlayer = create<PlayerStore>((set) => ({
  songId: '',
  playing: false,
  time: 0,
  duration: 0,
  audioState: 'idle',
  audioError: '',
  offset: 0,

  // 切歌保留 playing：Apple Music 式的连续播放由播放器负责续播，
  // 这里若把 playing 清成 false，交叉淡化的新轨会被立刻暂停。
  setSong: (id) =>
    set((s) => ({ songId: id, time: 0, duration: 0, playing: s.playing, audioState: 'loading', audioError: '', offset: 0 })),
  setPlaying: (v) => set({ playing: v }),
  setTime: (t) => set({ time: t }),
  setDuration: (d) => set({ duration: d }),
  setAudio: (state, error = '') => set({ audioState: state, audioError: error }),
  setOffset: (v) => set({ offset: Math.max(-30, Math.min(30, Math.round(v * 10) / 10)) }),
}))
