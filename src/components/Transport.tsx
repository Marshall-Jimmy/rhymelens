import { useCallback, useEffect, useRef, useState } from 'react'
import WaveSurfer from 'wavesurfer.js'
import type { Song } from '../core/lyrics/types'
import { audioUrlFor } from '../core/import/netease'
import { usePlayer } from '../state/player'
import { wave } from '../state/wave'
import { fmtTime } from '../core/format'
import type { SchemeAnalysis } from '../core/rhyme/scheme'
import RhymeStats from './RhymeStats'
import SpectrumWave from './SpectrumWave'
import BeatGrid from './BeatGrid'
import SongMenu from './SongMenu'

/** 每帧最多推一次，够歌词跟随用，也不会把 React 拖到 60fps */
const TIME_HZ = 20

function Clock({ fallback }: { fallback: number }) {
  const duration = usePlayer((s) => s.duration)
  const timeRef = useRef<HTMLElement>(null)
  const last = useRef(fmtTime(usePlayer.getState().time))
  // 时钟每秒才变一次，直接改文本节点，不触发 React，也不替换 DOM 节点
  useEffect(() =>
    usePlayer.subscribe((state, prev) => {
      if (state.time === prev.time) return
      const v = fmtTime(state.time)
      if (v === last.current) return
      last.current = v
      const node = timeRef.current?.firstChild
      if (node) node.nodeValue = v
    }),
  [])
  return (
    <div className="transport__clock">
      <b ref={timeRef}>{last.current}</b>
      <span>/ {fmtTime(duration || fallback)}</span>
    </div>
  )
}

function OffsetControl() {
  const offset = usePlayer((s) => s.offset)
  const setOffset = usePlayer((s) => s.setOffset)
  const [open, setOpen] = useState(false)
  const boxRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  return (
    <div className="offset" ref={boxRef}>
      <button
        className="offset__btn"
        data-active={offset !== 0}
        onClick={() => setOpen((v) => !v)}
        title="歌词与音频对齐"
      >
        {offset === 0 ? '对齐' : `${offset > 0 ? '+' : ''}${offset.toFixed(1)}s`}
      </button>
      {open && (
        <div className="offset__pop glass">
          <div className="offset__row">
            {[-1, -0.5, 0.5, 1].map((v) => (
              <button key={v} onClick={() => setOffset(offset + v)}>
                {v > 0 ? `+${v}` : v}
              </button>
            ))}
          </div>
          <div className="offset__reset" onClick={() => setOffset(0)}>
            复位 · Shift + ←/→ 微调
          </div>
        </div>
      )}
    </div>
  )
}

export default function Transport({
  song,
  scheme,
  onImport,
}: {
  song: Song
  scheme: SchemeAnalysis | null
  onImport: () => void
}) {
  const boxRef = useRef<HTMLDivElement>(null)
  const nowRef = useRef<HTMLDivElement>(null)
  // 节拍网格按「真实时长」定位；音频没就绪时退回曲目元数据
  const dur = usePlayer((s) => s.duration) || song.duration
  const [menu, setMenu] = useState(false)
  const closeMenu = useCallback(() => setMenu(false), [])
  const playing = usePlayer((s) => s.playing)
  const audioState = usePlayer((s) => s.audioState)
  const audioError = usePlayer((s) => s.audioError)

  const friendlyAudioError = (e?: Error | null) => {
    const msg = e?.message || ''
    if (/403|404|failed to fetch|network|timeout|超时/i.test(msg)) {
      return '音频取不到（版权或音源限制），歌词仍可浏览；点播放可重试'
    }
    return msg || '音频加载失败'
  }

  useEffect(() => {
    const box = boxRef.current
    if (!box) return

    const st = usePlayer.getState()
    st.setAudio('loading')

    // 按「当前环境」解析音源，而不是用导入时写死在 Song.audio 里的地址
    const src = audioUrlFor(song)
    const external = /^https?:\/\//i.test(src)
    let disposed = false

    const ws = WaveSurfer.create({
      container: box,
      height: 'auto',
      waveColor: 'rgba(255,255,255,0.13)',
      progressColor: 'rgba(255,255,255,0.8)',
      cursorColor: 'rgba(255,77,94,0.95)',
      cursorWidth: 2,
      barWidth: 2,
      barGap: 2,
      barRadius: 4,
      normalize: true,
      fillParent: true,
      // 桌面端音频是跨域的，用 media 标签直接播放（不做解码）
      ...(external ? { backend: 'MediaElement' as const } : {}),
    })

    wave.instance = ws

    let lastPush = 0
    ws.on('ready', () => {
      if (disposed) return
      const d = ws.getDuration()
      usePlayer.getState().setDuration(d)
      usePlayer.getState().setAudio('ready')
    })
    const pushTime = (t: number, force = false) => {
      const now = performance.now()
      if (!force && now - lastPush < 1000 / TIME_HZ) return
      lastPush = now
      usePlayer.getState().setTime(t)
    }
    ws.on('timeupdate', (t: number) => pushTime(t))
    // 拖波形 / 点歌词跳转时不会触发 timeupdate，必须靠 seeking，否则歌词不跟手
    ws.on('seeking', (t: number) => pushTime(t, true))
    ws.on('play', () => usePlayer.getState().setPlaying(true))
    ws.on('pause', () => usePlayer.getState().setPlaying(false))
    ws.on('finish', () => usePlayer.getState().setPlaying(false))
    ws.on('error', (e: Error) => {
      if (disposed) return
      usePlayer.getState().setAudio('error', friendlyAudioError(e))
    })

    ws.load(src).catch((e: Error) => {
      if (disposed) return
      usePlayer.getState().setAudio('error', friendlyAudioError(e))
    })

    return () => {
      disposed = true
      wave.instance = null
      try {
        ws.destroy()
      } catch {
        /* 销毁失败无所谓 */
      }
    }
  }, [song.id, song.audio])

  const toggle = () => {
    const st = usePlayer.getState()
    const ws = wave.instance
    if (!ws) return
    // 上次失败：再试一次加载，而不是把按钮锁死
    if (st.audioState === 'error') {
      st.setAudio('loading')
      ws.load(audioUrlFor(song)).catch((e: Error) => st.setAudio('error', e?.message || '音频加载失败'))
      return
    }
    ws.playPause().catch(() => st.setAudio('error', '这个音频播不了，换一首试试'))
  }

  return (
    <footer className="transport glass">
      <div className="transport__now" ref={nowRef}>
        <button
          className="now__btn"
          data-open={menu}
          onClick={() => setMenu((v) => !v)}
          aria-expanded={menu}
          aria-haspopup="dialog"
          title="打开曲库"
        >
          <span className={`now__art${playing ? ' is-playing' : ''}`}>
            {song.id.startsWith('ne-') && song.cover ? (
              <img src={song.cover} alt="" draggable={false} />
            ) : (
              <span className="now__art-fallback">{[...song.title][0] ?? '韵'}</span>
            )}
          </span>
          <span className="now__text">
            <span className="now__title">{song.title}</span>
            <span className="now__artist">{song.artist}</span>
          </span>
          <svg className="now__chev" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.4">
            <path d="M2 4l3 3 3-3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        {menu && (
          <SongMenu
            anchor={nowRef.current}
            placement="up"
            onClose={closeMenu}
            onImport={onImport}
          />
        )}
      </div>

      <button
        className="transport__play"
        onClick={toggle}
        aria-label={playing ? '暂停' : '播放'}
      >
        {playing ? (
          <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor">
            <rect x="3" y="2" width="3.4" height="12" rx="1.2" />
            <rect x="9.6" y="2" width="3.4" height="12" rx="1.2" />
          </svg>
        ) : (
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
            <path d="M4 2.6v10.8c0 .5.55.8.98.55l9-5.4a.64.64 0 0 0 0-1.1l-9-5.4A.64.64 0 0 0 4 2.6Z" />
          </svg>
        )}
      </button>

      <Clock fallback={song.duration} />

      <div className="wave">
        <div className="wave__canvas" ref={boxRef} />
        <BeatGrid songId={song.id} duration={dur} />
        <SpectrumWave />
        {audioState === 'loading' && <div className="wave__mask">正在载入音频…</div>}
        {audioState === 'error' && <div className="wave__mask wave__mask--err">{audioError}</div>}
      </div>

      <RhymeStats scheme={scheme} />

      <OffsetControl />
    </footer>
  )
}
