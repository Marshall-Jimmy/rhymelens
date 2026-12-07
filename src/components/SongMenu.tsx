import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Virtualizer, type VirtualizerHandle } from 'virtua'
import { useLibrary } from '../state/library'
import { usePlayer } from '../state/player'
import type { Song } from '../core/lyrics/types'

const fmtDur = (s: number) => {
  if (!s || !Number.isFinite(s)) return '—'
  const m = Math.floor(s / 60)
  return `${m}:${String(Math.round(s % 60)).padStart(2, '0')}`
}

/** 位置算成纯函数：首次渲染就要有确定坐标，不能先 visibility:hidden 再等 layout effect。
 *  虚拟列表在隐藏的第一帧会量到 0 高度，之后不滚动就一直 blank。 */
function computePos(
  anchor: HTMLElement | null,
  placement: 'down' | 'up',
): { top: number; left: number } | null {
  if (!anchor) return null
  const r = anchor.getBoundingClientRect()
  const width = Math.min(392, window.innerWidth - 40)
  const maxLeft = window.innerWidth - width - 16

  if (placement === 'up') {
    const h = Math.min(window.innerHeight * 0.52, 460)
    return {
      top: Math.round(Math.max(16, Math.min(r.top - h - 10, window.innerHeight - h - 16))),
      left: Math.round(Math.max(16, Math.min(r.left, maxLeft))),
    }
  }
  const beside = r.right + 12
  return {
    top: Math.round(r.bottom + 10),
    left: Math.round(beside <= maxLeft ? beside : Math.max(16, Math.min(r.left, maxLeft))),
  }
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
  const [pos, setPos] = useState(() => computePos(anchor, placement))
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

  /**
   * 扁平化成「分组标题 + 曲目行」的一维数组，交给 Virtualizer。
   * 1500+ 首的曲库只渲染视口内约 20 行，滚动不掉帧。
   */
  type Item =
    | { kind: 'sec'; key: string; label: string; count: number }
    | { kind: 'song'; key: string; song: Song }
  const items = useMemo<Item[]>(() => {
    const out: Item[] = []
    if (groups.imported.length) {
      out.push({ kind: 'sec', key: 'sec-imported', label: '已导入', count: groups.imported.length })
      for (const s of groups.imported) out.push({ kind: 'song', key: s.id, song: s })
    }
    if (groups.builtin.length) {
      out.push({ kind: 'sec', key: 'sec-builtin', label: '内置样例', count: groups.builtin.length })
      for (const s of groups.builtin) out.push({ kind: 'song', key: s.id, song: s })
    }
    return out
  }, [groups])

  const vRef = useRef<VirtualizerHandle>(null)
  const activeIndex = useMemo(
    () => items.findIndex((it) => it.kind === 'song' && it.song.id === songId),
    [items, songId],
  )

  // 挂到 body 上，用 fixed 定位在「当前曲目」下方（避免被歌词层盖住）
  /**
   * 面板贴在当前曲目右下方：歌词在左侧，这样展开时基本只压住空白区，
   * 右侧放不下才回退到「下方左对齐」。
   */
  useLayoutEffect(() => {
    const place = () => setPos(computePos(anchor, placement))
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [anchor, placement])

  // 打开时把当前项滚进可视区（虚拟列表要用 scrollToIndex，DOM 里可能还没这一行）。
  // 位置已在首次 render 就算好，容器高度也是确定的；这里只等一帧让 ResizeObserver 量完。
  useEffect(() => {
    if (activeIndex < 0) return
    let raf2 = 0
    const raf1 = requestAnimationFrame(() => {
      vRef.current?.scrollToIndex(activeIndex, { align: 'nearest' })
      // 极端情况下（窗口刚创建还没完成布局）再补一次
      raf2 = requestAnimationFrame(() => {
        if (!vRef.current?.viewportSize) vRef.current?.scrollToIndex(activeIndex, { align: 'nearest' })
      })
    })
    return () => {
      cancelAnimationFrame(raf1)
      cancelAnimationFrame(raf2)
    }
  }, [activeIndex])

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
      data-origin={placement === 'up' ? 'left bottom' : 'right top'}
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
        {total > 0 && (
          <Virtualizer
            ref={vRef}
            scrollRef={listRef}
            itemSize={46}
            overscan={8}
          >
            {items.map((it) =>
              it.kind === 'sec' ? (
                <div className="menu__sec" key={it.key}>
                  <span>{it.label}</span>
                  <i className="menu__rule" />
                  <em>{it.count}</em>
                </div>
              ) : (
                <div key={it.key}>{row(it.song)}</div>
              ),
            )}
          </Virtualizer>
        )}
        {total === 0 && (
          <div className="menu__empty">
            <span className="menu__empty__title">
              {q.trim() ? `没找到「${q.trim()}」` : '曲库还是空的'}
            </span>
            <span className="menu__empty__hint">
              {q.trim() ? '试试歌名、歌手，或换个关键词' : '导入网易云歌单，或从内置样例开始'}
            </span>
            {q.trim() ? (
              <button className="menu__empty__btn" onClick={() => setQ('')}>清空搜索</button>
            ) : (
              <button
                className="menu__empty__btn"
                onClick={() => {
                  onImport()
                  onClose()
                }}
              >
                导入歌单
              </button>
            )}
          </div>
        )}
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
