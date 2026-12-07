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
import { playback, wave } from '../state/wave'
import { stepSong } from '../core/audio/queue'
import { activeLineAt, effectiveTime } from '../core/lyrics/clock'
import { lyricRevision } from '../core/library/backup'

/**
 * 主窗口侧的消息泵。4Hz 推送足够桌面歌词用了；不订阅高频的 time，
 * 免得 Zustand 每次 20Hz 更新都让主界面重渲染。
 */
export default function MiniBridge() {
  useEffect(() => {
    let alive = true
    let unCmd: (() => void) | void

    let lastRevision = ''
    let seq = 0
    let miniVisible = true
    let cachedSongId = ''
    let cachedTimes: number[] = []

    const pushState = (force = false) => {
      if (!miniVisible) return
      const st = usePlayer.getState()
      const song = useLibrary.getState().songs.find((s) => s.id === st.songId)
      if (!song) return
      const pr = usePreset.getState().preset
      if (song.id !== cachedSongId) {
        cachedSongId = song.id
        cachedTimes = song.lines.map((l) => l.t)
      }
      // 同 id 改歌词也要重发整份；只用 songId 判断会漏掉换 LRC
      const revision = `${song.id}:${lyricRevision(song)}`
      const full = force || revision !== lastRevision
      lastRevision = revision
      const state: MiniState = {
        seq: ++seq,
        revision,
        songId: song.id,
        title: song.title,
        artist: song.artist,
        cover: song.cover || '',
        idx: activeLineAt(cachedTimes, effectiveTime(st.time, st.offset)),
        time: st.time,
        duration: st.duration || song.duration,
        playing: st.playing,
        accent: pr.lyric.nowColor || pr.bg.colors[0] || '#ff4d5e',
        fontFamily: pr.font.family,
        ...(full ? { lines: song.lines.map((l) => ({ t: l.t, text: l.text })) } : {}),
      }
      void emitMiniState(state)
    }

    onMiniCommand((cmd) => {
      if (cmd === 'toggle') {
        if (playback.toggle) playback.toggle()
        else if (wave.instance) void wave.instance.playPause().catch(() => {})
        pushState()
      } else if (cmd === 'prev' || cmd === 'next') {
        // 和主窗口共用队列逻辑：切歌保留播放态，交由 Transport 做交叉淡化。
        stepSong(cmd === 'next' ? 1 : -1)
        pushState(true)
      } else if (cmd === 'open-main') {
        void showMainWindow()
      } else if (cmd === 'close') {
        void hideMiniWindow()
      } else if (cmd === 'ready' || cmd === 'sync' || cmd === 'visible') {
        // 小窗 listener 就绪后才握手；隐藏期间不发 tick，显示时补一帧完整快照
        miniVisible = true
        pushState(true)
      } else if (cmd === 'hidden') {
        miniVisible = false
      }
    }).then((fn) => {
      unCmd = fn
      if (!alive) fn()
    })

    const timer = window.setInterval(() => pushState(), 250)

    return () => {
      alive = false
      window.clearInterval(timer)
      unCmd?.()
    }
  }, [])

  return null
}
