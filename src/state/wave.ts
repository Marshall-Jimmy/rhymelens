import type WaveSurfer from 'wavesurfer.js'

/** 全局波形实例，供歌词区点击跳转使用 */
export const wave: { instance: WaveSurfer | null } = { instance: null }

export function seekTo(t: number): boolean {
  const ws = wave.instance
  const dur = ws?.getDuration() ?? 0
  if (!ws || dur <= 0) return false
  ws.seekTo(Math.min(1, Math.max(0, t / dur)))
  return true
}
