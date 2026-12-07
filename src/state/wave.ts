import type WaveSurfer from 'wavesurfer.js'

/** 全局波形实例，供歌词区点击跳转使用 */
export const wave: { instance: WaveSurfer | null } = { instance: null }

/** 播放/暂停的统一入口：切歌转场中也要走控制器，不能直接 playPause 新轨 */
export const playback: { toggle?: () => void } = {}

export function seekTo(t: number): boolean {
  const ws = wave.instance
  const dur = ws?.getDuration() ?? 0
  if (!ws || dur <= 0) return false
  ws.seekTo(Math.min(1, Math.max(0, t / dur)))
  return true
}
