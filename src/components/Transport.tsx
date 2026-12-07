import { useCallback, useEffect, useRef, useState } from 'react'
import WaveSurfer from 'wavesurfer.js'
import type { Song } from '../core/lyrics/types'
import { audioUrlFor } from '../core/import/netease'
import { usePlayer } from '../state/player'
import { useLibrary } from '../state/library'
import { playback, wave } from '../state/wave'
import { fmtTime } from '../core/format'
import type { SchemeAnalysis } from '../core/rhyme/scheme'
import {
  DeckController,
  type Deck,
  type DeckKey,
} from '../core/audio/deckController'
import RhymeStats from './RhymeStats'
import SpectrumWave from './SpectrumWave'
import BeatGrid from './BeatGrid'
import SongMenu from './SongMenu'

/** 每帧最多推一次，够歌词跟随用，也不会把 React 拖到 60fps */
const TIME_HZ = 20

type WaveDeck = Deck & { ws: WaveSurfer }

function Clock({ fallback }: { fallback: number }) {
  const duration = usePlayer((s) => s.duration)
  const timeRef = useRef<HTMLElement>(null)
  const last = useRef(fmtTime(usePlayer.getState().time))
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
      <button className="offset__btn" data-active={offset !== 0} onClick={() => setOpen((v) => !v)} title="歌词与音频对齐">
        {offset === 0 ? '对齐' : `${offset > 0 ? '+' : ''}${offset.toFixed(1)}s`}
      </button>
      {open && (
        <div className="offset__pop glass">
          <div className="offset__row">
            {[-1, -0.5, 0.5, 1].map((v) => (
              <button key={v} onClick={() => setOffset(offset + v)}>{v > 0 ? `+${v}` : v}</button>
            ))}
          </div>
          <div className="offset__reset" onClick={() => setOffset(0)}>复位 · Shift + ←/→ 微调</div>
        </div>
      )}
    </div>
  )
}

const friendlyAudioError = (message: string) => {
  if (/403|404|failed to fetch|network|timeout|超时/i.test(message)) {
    return '音频取不到（版权或音源限制），歌词仍可浏览；点播放可重试'
  }
  return message || '音频加载失败'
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

  const ctrlRef = useRef<DeckController | null>(null)
  const lastSongRef = useRef('')
  const nextFiredRef = useRef(false)
  const onNextRef = useRef(onNext)
  onNextRef.current = onNext
  const lastPushRef = useRef(0)

  const showDeck = (key: DeckKey | null) => {
    for (const k of ['a', 'b'] as const) {
      const el = (k === 'a' ? boxARef : boxBRef).current
      if (!el) continue
      el.style.opacity = k === key ? '1' : '0'
      el.style.pointerEvents = k === key ? 'auto' : 'none'
    }
  }

  const createDeck = (key: DeckKey, volume: number, gen: number): WaveDeck => {
    const container = (key === 'a' ? boxARef : boxBRef).current!
    const src = ctrlRef.current?.pending() || audioUrlFor(song)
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
      ...(external ? { backend: 'MediaElement' as const } : {}),
    })
    const deck: WaveDeck = {
      key,
      gen,
      ws,
      play: () => ws.play(),
      pause: () => ws.pause(),
      setVolume: (v) => ws.setVolume(Math.max(0, Math.min(1, v))),
      getVolume: () => ws.getVolume(),
      destroy: () => {
        try { ws.destroy() } catch { /* 已销毁 */ }
      },
      getCurrentTime: () => ws.getCurrentTime(),
    }
    const emit = (type: 'ready' | 'error' | 'play' | 'pause' | 'finish' | 'timeupdate', payload?: number | Error) => {
      ctrlRef.current?.event(deck, type, payload)
    }
    ws.on('ready', () => emit('ready'))
    ws.on('error', (e: Error) => emit('error', e))
    ws.on('play', () => emit('play'))
    ws.on('pause', () => emit('pause'))
    ws.on('finish', () => emit('finish'))
    ws.on('timeupdate', (t: number) => emit('timeupdate', t))
    ws.on('seeking', (t: number) => emit('timeupdate', t))
    ws.load(src).catch((e: Error) => emit('error', e))
    return deck
  }

  // 控制器创建一次；后续 song.id 变化只发 requestSong
  useEffect(() => {
    if (!ctrlRef.current) {
      const ctrl = new DeckController({
        create: createDeck,
        crossfadeSeconds: 3.2,
        onActiveChange: (deck) => {
          wave.instance = deck ? (deck as WaveDeck).ws : null
          showDeck(deck ? deck.key : null)
        },
        onDeckReady: (deck) => {
          const ws = (deck as WaveDeck).ws
          usePlayer.getState().setDuration(ws.getDuration())
          usePlayer.getState().setAudio('ready')
        },
        onPlayState: (v) => usePlayer.getState().setPlaying(v),
        onError: (message) => usePlayer.getState().setAudio('error', friendlyAudioError(message)),
        onTime: (t) => {
          const now = performance.now()
          if (now - lastPushRef.current < 1000 / TIME_HZ) return
          lastPushRef.current = now
          usePlayer.getState().setTime(t)
          const st = usePlayer.getState()
          const total = st.duration || song.duration
          if (
            st.playing &&
            ctrl.getPhase() === 'stable' &&
            !nextFiredRef.current &&
            total > 0 &&
            total - t <= 3.6 &&
            useLibrary.getState().songs.length > 1
          ) {
            nextFiredRef.current = true
            onNextRef.current()
          }
        },
        onFinish: () => {
          if (useLibrary.getState().songs.length > 1 && !nextFiredRef.current) {
            nextFiredRef.current = true
            onNextRef.current()
          }
        },
      })
      ctrlRef.current = ctrl
      playback.toggle = () => ctrl.toggle()
      lastSongRef.current = song.id
      usePlayer.getState().setAudio('loading')
      ctrl.requestSong(audioUrlFor(song), usePlayer.getState().playing)
      return
    }
    if (song.id !== lastSongRef.current) {
      lastSongRef.current = song.id
      nextFiredRef.current = false
      usePlayer.getState().setAudio('loading')
      ctrlRef.current.requestSong(audioUrlFor(song), usePlayer.getState().playing)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [song.id])

  useEffect(
    () => () => {
      ctrlRef.current?.destroy()
      ctrlRef.current = null
      delete playback.toggle
      wave.instance = null
    },
    [],
  )

  const toggle = () => {
    const ctrl = ctrlRef.current
    if (!ctrl) return
    if (usePlayer.getState().audioState === 'error') {
      // 上次失败：清理残留 deck 后重新加载，而不是把按钮锁死
      ctrl.abortTransition()
      usePlayer.getState().setAudio('loading')
      ctrl.requestSong(audioUrlFor(song), true)
      return
    }
    ctrl.toggle()
  }

  return (
    <footer className="transport glass">
      <div className="transport__now" ref={nowRef}>
        <button className="now__btn" data-open={menu} onClick={() => setMenu((v) => !v)} aria-expanded={menu} aria-haspopup="dialog" title="打开曲库">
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
          <SongMenu anchor={nowRef.current} placement="up" onClose={closeMenu} onImport={onImport} />
        )}
      </div>

      <button className="transport__play" onClick={toggle} aria-label={playing ? '暂停' : '播放'}>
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
