import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLibrary } from '../state/library'
import { usePlayer } from '../state/player'
import type { Song } from '../core/lyrics/types'

const fmtDur = (s: number) => {
  if (!s || !Number.isFinite(s)) return '—'
  const m = Math.floor(s / 60)
  return `${m}:${String(Math.round(s % 60)).padStart(2, '0')}`
}

/** 导入曲目用真实封面，内置样例用字形块（它们的 cover 是视频帧裁的） */
function Art({ song }: { song: Song }) {
  if (song.id.startsWith('ne-') && song.cover) {
    return <img className="mrow__art" src={song.cover} alt="" draggable={false} />
  }
  return <span className="mrow__art mrow__art--ph">{[...song.title][0] ?? '韵'}</span>
}

/** 曲库面板：搜索 + 分组 + 当前项高亮 */
export default function SongMenu({
  anchor,
  onClose,
  onImport,
  placement = 'down',
}: {
  anchor: HTMLElement | null
  onClose: () => void
  onImport: () => void
  placement?: 'down' | 'up'
}) {
  const songs = useLibrary((s) => s.songs)
  const remove = useLibrary((s) => s.remove)
  const isImported = useLibrary((s) => s.isImported)
  const songId = usePlayer((s) => s.songId)
  const setSong = usePlayer((s) => s.setSong)

  const [q, setQ] = useState('')
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)

  const groups = useMemo(() => {
    const key = q.trim().toLowerCase()
    const match = (s: Song) =>
      !key || s.title.toLowerCase().includes(key) || s.artist.toLowerCase().includes(key)
    return {
      imported: songs.filter((s) => isImported(s.id) && match(s)),
      builtin: songs.filter((s) => !isImported(s.id) && match(s)),
    }
  }, [songs, q, isImported])

  // 挂到 body 上，用 fixed 定位在「当前曲目」下方（避免被歌词层盖住）
  /**
   * 面板贴在当前曲目右下方：歌词在左侧，这样展开时基本只压住空白区，
   * 右侧放不下才回退到「下方左对齐」。
   */
  const place = () => {
    if (!anchor) return
    const r = anchor.getBoundingClientRect()
    const width = Math.min(392, window.innerWidth - 40)
    const maxLeft = window.innerWidth - width - 16

    if (placement === 'up') {
      // 底部入口：面板向上弹，左边缘贴住当前曲目按钮
      const h = Math.min(window.innerHeight * 0.52, 460)
      setPos({
        top: Math.round(Math.max(16, Math.min(r.top - h - 10, window.innerHeight - h - 16))),
        left: Math.round(Math.max(16, Math.min(r.left, maxLeft))),
      })
      return
    }

    const beside = r.right + 12
    setPos({
      top: Math.round(r.bottom + 10),
      left: Math.round(beside <= maxLeft ? beside : Math.max(16, Math.min(r.left, maxLeft))),
    })
  }

  useLayoutEffect(() => {
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchor, placement])

  // 打开时把当前项滚进可视区
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>('[data-active="true"]')
    el?.scrollIntoView({ block: 'nearest' })
  }, [])

  // 点外面 / Esc 收起
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (boxRef.current?.contains(t) || anchor?.contains(t)) return
      onClose()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [anchor, onClose])

  const row = (s: Song) => (
    <button
      key={s.id}
      className="mrow"
      data-active={s.id === songId}
      onClick={() => {
        setSong(s.id)
        onClose()
      }}
    >
      <Art song={s} />
      <span className="mrow__text">
        <span className="mrow__title">{s.title}</span>
        <span className="mrow__artist">{s.artist}</span>
      </span>
      <span className="mrow__dur">{fmtDur(s.duration)}</span>
      {isImported(s.id) && (
        <span
          className="mrow__x"
          role="button"
          title="移出曲库"
          onClick={(e) => {
            e.stopPropagation()
            remove(s.id)
          }}
        >
          ×
        </span>
      )}
    </button>
  )

  const total = groups.imported.length + groups.builtin.length

  const node = (
    <div
      className="menu glass"
      data-placement={placement}
      role="dialog"
      aria-label="曲库"
      ref={boxRef}
      style={pos ? { top: pos.top, left: pos.left } : { visibility: 'hidden' }}
    >
      <div className="menu__search">
        <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
          <circle cx="7" cy="7" r="4.4" />
          <path d="M10.4 10.4 14 14" strokeLinecap="round" />
        </svg>
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose()
            if (e.key === 'Enter') {
              const first = groups.imported[0] ?? groups.builtin[0]
              if (first) {
                setSong(first.id)
                onClose()
              }
            }
          }}
          placeholder="搜索曲目或歌手"
        />
      </div>

      <div className="menu__list" ref={listRef}>
        {groups.imported.length > 0 && (
          <>
            <div className="menu__sec">
              <span>已导入</span>
              <i className="menu__rule" />
              <em>{groups.imported.length}</em>
            </div>
            {groups.imported.map(row)}
          </>
        )}
        {groups.builtin.length > 0 && (
          <>
            <div className="menu__sec">
              <span>内置样例</span>
              <i className="menu__rule" />
              <em>{groups.builtin.length}</em>
            </div>
            {groups.builtin.map(row)}
          </>
        )}
        {total === 0 && <div className="menu__empty">没有匹配的曲目</div>}
      </div>

      <div className="menu__foot">
        <span>共 {songs.length} 首</span>
        <button
          onClick={() => {
            onImport()
            onClose()
          }}
        >
          导入歌单
        </button>
      </div>
    </div>
  )

  return createPortal(node, document.body)
}
