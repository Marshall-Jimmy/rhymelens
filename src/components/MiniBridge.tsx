import { useEffect } from 'react'
import {
  emitMiniState,
  hideMiniWindow,
  onMiniCommand,
  showMainWindow,
  type MiniState,
} from '../core/mini/bridge'
import { useLibrary } from '../state/library'
import { usePlayer } from '../state/player'
import { usePreset } from '../state/preset'
import { wave } from '../state/wave'
import { stepSong } from '../core/audio/queue'

/** 二分找当前行（和 LyricStage 的口径一致：+0.04s 提前量） */
function lineIndexAt(times: number[], t: number): number {
  if (!times.length) return 0
  let lo = 0
  let hi = times.length - 1
  let hit = 0
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (times[mid] <= t) {
      hit = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  return hit
}

/**
 * 主窗口侧的消息泵。4Hz 推送足够桌面歌词用了；不订阅高频的 time，
 * 免得 Zustand 每次 20Hz 更新都让主界面重渲染。
 */
export default function MiniBridge() {
  useEffect(() => {
    let alive = true
    let unCmd: (() => void) | void

    let lastSongSent = ''
    const pushState = (force = false) => {
      const st = usePlayer.getState()
      const song = useLibrary.getState().songs.find((s) => s.id === st.songId)
      if (!song) return
      const pr = usePreset.getState().preset
      const times = song.lines.map((l) => l.t)
      const sendLines = force || song.id !== lastSongSent
      lastSongSent = song.id
      const state: MiniState = {
        songId: song.id,
        title: song.title,
        artist: song.artist,
        cover: song.cover || '',
        idx: lineIndexAt(times, st.time - st.offset + 0.04),
        time: st.time,
        duration: st.duration || song.duration,
        playing: st.playing,
        accent: pr.lyric.nowColor || pr.bg.colors[0] || '#ff4d5e',
        fontFamily: pr.font.family,
        ...(sendLines ? { lines: song.lines.map((l) => ({ t: l.t, text: l.text })) } : {}),
      }
      void emitMiniState(state)
    }

    onMiniCommand((cmd) => {
      if (cmd === 'toggle') {
        if (wave.instance) void wave.instance.playPause().catch(() => {})
        pushState()
      } else if (cmd === 'prev' || cmd === 'next') {
        // 和主窗口共用队列逻辑：切歌保留播放态，交由 Transport 做交叉淡化。
        stepSong(cmd === 'next' ? 1 : -1)
        pushState()
      } else if (cmd === 'open-main') {
        void showMainWindow()
      } else if (cmd === 'close') {
        void hideMiniWindow()
      } else if (cmd === 'sync') {
        // 小窗刚打开时立刻补一帧完整歌词，不用等 250ms 的下一个 tick。
        pushState(true)
      }
    }).then((fn) => {
      unCmd = fn
      if (!alive) fn()
    })

    pushState()
    const timer = window.setInterval(pushState, 250)

    return () => {
      alive = false
      window.clearInterval(timer)
      unCmd?.()
    }
  }, [])

  return null
}
