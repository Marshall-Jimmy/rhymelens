import { useCallback, useEffect, useRef, useState } from 'react'
import WaveSurfer from 'wavesurfer.js'
import type { Song } from '../core/lyrics/types'
import { audioUrlFor } from '../core/import/netease'
import { usePlayer } from '../state/player'
import { useLibrary } from '../state/library'
import { wave } from '../state/wave'
import { fmtTime } from '../core/format'
import type { SchemeAnalysis } from '../core/rhyme/scheme'
import { crossfade, type FadeHandle } from '../core/audio/transition'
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

type DeckKey = 'a' | 'b'
type Deck = { ws: WaveSurfer; key: DeckKey; songId: string; token: number }

const friendlyAudioError = (e?: Error | null) => {
  const msg = e?.message || ''
  if (/403|404|failed to fetch|network|timeout|超时/i.test(msg)) {
    return '音频取不到（版权或音源限制），歌词仍可浏览；点播放可重试'
  }
  return msg || '音频加载失败'
}

export default function Transport({
  song,
  scheme,
  onImport,
  onNext,
}: {
  song: Song
  scheme: SchemeAnalysis | null
  onImport: () => void
  /** 播完 / 临近结尾自动续播，切歌曲线在主窗口内完成 */
  onNext: () => void
}) {
  const boxARef = useRef<HTMLDivElement>(null)
  const boxBRef = useRef<HTMLDivElement>(null)
  const nowRef = useRef<HTMLDivElement>(null)
  const dur = usePlayer((s) => s.duration) || song.duration
  const [menu, setMenu] = useState(false)
  const closeMenu = useCallback(() => setMenu(false), [])
  const playing = usePlayer((s) => s.playing)
  const audioState = usePlayer((s) => s.audioState)
  const audioError = usePlayer((s) => s.audioError)

  const decks = useRef<Partial<Record<DeckKey, Deck>>>({})
  const activeRef = useRef<DeckKey>('a')
  const songIdRef = useRef(song.id)
  const tokenRef = useRef(0)
  const fadeRef = useRef<FadeHandle | null>(null)
  const swappingRef = useRef(false)
  const nextFiredRef = useRef(false)
  const onNextRef = useRef(onNext)
  onNextRef.current = onNext

  const showDeck = (key: DeckKey) => {
    for (const k of ['a', 'b'] as const) {
      const el = (k === 'a' ? boxARef : boxBRef).current
      if (!el) continue
      el.style.opacity = k === key ? '1' : '0'
      el.style.pointerEvents = k === key ? 'auto' : 'none'
    }
  }

  const destroyDeck = (deck: Deck) => {
    if (decks.current[deck.key] === deck) delete decks.current[deck.key]
    try {
      deck.ws.destroy()
    } catch {
      /* 销毁失败无所谓 */
    }
    if (wave.instance === deck.ws) wave.instance = null
  }

  const createDeck = (
    key: DeckKey,
    target: Song,
    volume: number,
    onReady: (deck: Deck) => void,
  ): Deck | null => {
    const container = (key === 'a' ? boxARef : boxBRef).current
    if (!container) return null
    const token = ++tokenRef.current
    // 按「当前环境」解析音源，而不是用导入时写死在 Song.audio 里的地址
    const src = audioUrlFor(target)
    const external = /^https?:\/\//i.test(src)
    const ws = WaveSurfer.create({
      container,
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
    ws.setVolume(Math.max(0, Math.min(1, volume)))
    const deck: Deck = { ws, key, songId: target.id, token }
    decks.current[key] = deck

    let lastPush = 0
    const active = () =>
      activeRef.current === key && songIdRef.current === target.id && decks.current[key] === deck

    const pushTime = (t: number, force = false) => {
      const now = performance.now()
      if (!force && now - lastPush < 1000 / TIME_HZ) return
      lastPush = now
      usePlayer.getState().setTime(t)
    }

    ws.on('ready', () => {
      if (!active()) return
      const d = ws.getDuration()
      usePlayer.getState().setDuration(d)
      usePlayer.getState().setAudio('ready')
      onReady(deck)
    })
    ws.on('timeupdate', (t: number) => {
      if (!active()) return
      pushTime(t)
      // Apple Music 式续播：在结尾前就开始交叉，避免播完后留一段静音。
      const st = usePlayer.getState()
      const total = st.duration || target.duration
      const left = total - t
      if (
        st.playing &&
        !swappingRef.current &&
        !nextFiredRef.current &&
        total > 0 &&
        left <= 3.6 &&
        useLibrary.getState().songs.length > 1
      ) {
        nextFiredRef.current = true
        onNextRef.current()
      }
    })
    // 拖波形 / 点歌词跳转时不会触发 timeupdate，必须靠 seeking，否则歌词不跟手
    ws.on('seeking', (t: number) => {
      if (active()) pushTime(t, true)
    })
    ws.on('play', () => {
      if (active()) usePlayer.getState().setPlaying(true)
    })
    ws.on('pause', () => {
      if (!active()) return
      usePlayer.getState().setPlaying(false)
      // 转场中暂停：让两条轨立刻完成交接，否则旧轨会在后台继续响。
      fadeRef.current?.finish()
    })
    ws.on('finish', () => {
      if (!active()) return
      usePlayer.getState().setPlaying(false)
      if (!nextFiredRef.current && useLibrary.getState().songs.length > 1) {
        nextFiredRef.current = true
        onNextRef.current()
      }
    })
    ws.on('error', (e: Error) => {
      if (!active()) return
      usePlayer.getState().setAudio('error', friendlyAudioError(e))
    })
    ws.load(src).catch((e: Error) => {
      if (!active()) return
      usePlayer.getState().setAudio('error', friendlyAudioError(e))
    })
    return deck
  }

  /** 换曲：旧 deck 保持播放，新 deck 静音起播，ready 后等功率交叉 */
  useEffect(() => {
    // 连点下一首时，上一条转场可能还引用着即将被销毁的 deck，先停掉。
    fadeRef.current?.cancel()
    fadeRef.current = null
    swappingRef.current = false
    songIdRef.current = song.id
    nextFiredRef.current = false

    const fromKey = activeRef.current
    const from = decks.current[fromKey]
    const toKey: DeckKey = fromKey === 'a' ? 'b' : 'a'
    const stale = decks.current[toKey]
    if (stale) destroyDeck(stale)

    const st = usePlayer.getState()
    st.setAudio('loading')
    const willCrossfade = !!from && st.playing
    const deck = createDeck(toKey, song, willCrossfade ? 0 : 1, (incoming) => {
      if (!willCrossfade || !from) return
      incoming.ws
        .play()
        .then(() => {
          if (decks.current[toKey] !== incoming) return
          fadeRef.current?.cancel()
          swappingRef.current = true
          fadeRef.current = crossfade(
            (v) => from.ws.setVolume(v),
            (v) => incoming.ws.setVolume(v),
            () => usePlayer.getState().playing,
            3.2,
            () => {
              destroyDeck(from)
              fadeRef.current = null
              swappingRef.current = false
            },
          )
        })
        .catch((e: Error) => {
          if (decks.current[toKey] !== incoming) return
          usePlayer.getState().setAudio('error', friendlyAudioError(e))
        })
    })

    if (!deck) return
    activeRef.current = toKey
    songIdRef.current = song.id
    wave.instance = deck.ws
    showDeck(toKey)

    if (from && !willCrossfade) destroyDeck(from)
    // 新曲已开始加载，交叉期间 wave.instance 已指向它，歌词/小窗立刻跟随。
  }, [song.id])

  // 卸载（含 StrictMode 的二次挂载）时清干净两条轨
  useEffect(
    () => () => {
      fadeRef.current?.cancel()
      fadeRef.current = null
      for (const d of Object.values(decks.current)) if (d) destroyDeck(d)
      wave.instance = null
    },
    [],
  )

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
        <div className="wave__canvas" ref={boxARef} />
        <div className="wave__canvas wave__canvas--deck" ref={boxBRef} style={{ opacity: 0, pointerEvents: 'none' }} />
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
