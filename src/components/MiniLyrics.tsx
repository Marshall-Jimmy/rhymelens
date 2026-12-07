import { useEffect, useMemo, useState } from 'react'
import {
  onMiniState,
  sendMiniCommand,
  type MiniCommand,
  type MiniState,
} from '../core/mini/bridge'
import { usePreset } from '../state/preset'

/**
 * 桌面歌词窗口：只画三行和一条进度，不解码音频、不跑背景特效。
 * 所有数据由主窗口推过来，按钮通过事件回传主窗口执行。
 */
export default function MiniLyrics() {
  const [st, setSt] = useState<MiniState | null>(null)
  const preset = usePreset((s) => s.preset)

  useEffect(() => {
    let alive = true
    let dispose: (() => void) | void
    let lastSeq = -1
    onMiniState((s) => {
      if (!alive || s.seq <= lastSeq) return // 丢弃乱序 / 重复消息
      lastSeq = s.seq
      // 只有 revision 变化才带整份歌词；其余 tick 沿用缓存
      setSt((prev) => ({ ...s, lines: s.lines ?? prev?.lines ?? [] }))
    }).then((fn) => {
      dispose = fn
      if (!alive) fn()
      // listener 真正注册完才握手，避免主窗口 push 时这边还没订阅
      void sendMiniCommand('ready')
    })
    const onVis = () => void sendMiniCommand(document.hidden ? 'hidden' : 'visible')
    document.addEventListener('visibilitychange', onVis)
    return () => {
      alive = false
      document.removeEventListener('visibilitychange', onVis)
      dispose?.()
    }
  }, [])

  const idx = st?.idx ?? 0
  const lines = st?.lines ?? []
  const rows = useMemo(() => {
    if (!lines.length) return []
    return [
      { i: idx - 1, text: lines[idx - 1]?.text || '' },
      { i: idx, text: lines[idx]?.text || '' },
      { i: idx + 1, text: lines[idx + 1]?.text || '' },
    ].filter((r) => r.i >= 0 && r.i < lines.length && r.text)
  }, [lines, idx])

  const act = (cmd: MiniCommand) => {
    void sendMiniCommand(cmd)
  }

  const pct = st && st.duration > 0 ? Math.min(100, (st.time / st.duration) * 100) : 0
  const accent = st?.accent || preset.lyric.nowColor || '#ff4d5e'
  const family = st?.fontFamily || preset.font.family

  return (
    <div className="mini" style={{ ['--mini-accent' as string]: accent, ['--mini-font' as string]: family }}>
      <div className="mini__head" data-tauri-drag-region>
        {st?.cover ? <img className="mini__cover" src={st.cover} alt="" /> : <i className="mini__cover mini__cover--empty" />}
        <div className="mini__meta" data-tauri-drag-region>
          <div className="mini__title">{st?.title || '韵镜'}</div>
          <div className="mini__artist">{st?.artist || '等待播放…'}</div>
        </div>
        <div className="mini__actions">
          <button title="上一首" onClick={() => act('prev')}>
            <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor">
              <path d="M4 3h1.4v10H4zM12.5 3v10L6.8 8z" />
            </svg>
          </button>
          <button className="mini__play" title={st?.playing ? '暂停' : '播放'} onClick={() => act('toggle')}>
            {st?.playing ? (
              <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor">
                <path d="M4.5 3h2.3v10H4.5zM9.2 3h2.3v10H9.2z" />
              </svg>
            ) : (
              <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor">
                <path d="M5 3.2v9.6L12.5 8z" />
              </svg>
            )}
          </button>
          <button title="下一首" onClick={() => act('next')}>
            <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor">
              <path d="M10.6 3H12v10h-1.4zM3.5 3v10l5.7-5z" />
            </svg>
          </button>
          <span className="mini__sep" />
          <button title="回到主窗口" onClick={() => act('open-main')}>
            <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.5">
              <rect x="2.6" y="3" width="10.8" height="8" rx="1.4" />
              <path d="M5.5 13h5" strokeLinecap="round" />
            </svg>
          </button>
          <button title="关闭桌面歌词" onClick={() => act('close')}>
            <svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </div>

      <div className="mini__lyrics" data-tauri-drag-region>
        {rows.length === 0 && <div className="mini__line mini__line--now">在主窗口播放，歌词会出现在这里</div>}
        {rows.map((r) => (
          <div
            key={r.i}
            className={`mini__line ${r.i === idx ? 'mini__line--now' : r.i < idx ? 'mini__line--past' : 'mini__line--next'}`}
            data-tauri-drag-region
          >
            {r.text}
          </div>
        ))}
      </div>

      <div className="mini__progress" data-tauri-drag-region>
        <i style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}
