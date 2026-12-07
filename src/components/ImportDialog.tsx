import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  fetchPlaylist,
  isVip,
  resolvePlaylistId,
  toSong,
  type NePlaylist,
  type NeTrack,
} from '../core/import/netease'
import type { Song } from '../core/lyrics/types'
import { useLibrary } from '../state/library'
import { usePlayer } from '../state/player'
import { importTracks, type ImportProgress } from '../core/import/pipeline'

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

/** localStorage 曲库上限就是 500，再多也会被截断，不如明确告知 */
const MAX_BATCH = 500
const phaseLabel: Record<ImportProgress['phase'], string> = {
  lyrics: '并发拉取歌词',
  parse: '解析歌词与押韵',
  done: '完成',
}

export default function ImportDialog({
  onClose,
  initialId,
}: {
  onClose: () => void
  /** 从「我的歌单」带入的歌单 ID，进入后自动解析 */
  initialId?: string
}) {
  const [input, setInput] = useState(initialId || '')
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState('')
  const [pl, setPl] = useState<NePlaylist | null>(null)
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState<Set<number>>(new Set())
  const [progress, setProgress] = useState<ImportProgress | null>(null)
  const [visibleCount, setVisibleCount] = useState(80)
  const [retry, setRetry] = useState<NeTrack[]>([])

  const add = useLibrary((s) => s.add)
  const addMany = useLibrary((s) => s.addMany)
  const songs = useLibrary((s) => s.songs)
  const setSong = usePlayer((s) => s.setSong)
  const inputRef = useRef<HTMLInputElement>(null)

  const imported = useMemo(() => new Set(songs.map((s) => s.id)), [songs])

  useEffect(() => {
    inputRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const load = async () => {
    const id = await resolvePlaylistId(input)
    if (!id) {
      setErr('没认出歌单 ID，贴分享文本、短链或纯数字都行')
      return
    }
    setErr('')
    setLoading(true)
    try {
      const next = await fetchPlaylist(id)
      setPl(next)
      setVisibleCount(80)
      if (next.tracks.length === 0) setErr('这个歌单是空的，或被设成了私密')
    } catch (e: any) {
      setErr(e?.message ?? '拉取失败')
      setPl(null)
    } finally {
      setLoading(false)
    }
  }

  // 从「我的歌单」带入时自动解析一次
  useEffect(() => {
    if (!initialId) return
    let alive = true
    setLoading(true)
    setErr('')
    fetchPlaylist(initialId)
      .then((next) => {
        if (!alive) return
        setPl(next)
        setVisibleCount(80)
        if (!next.tracks.length) setErr('这个歌单是空的，或被设成了私密')
      })
      .catch((e: any) => alive && setErr(e?.message ?? '拉取失败'))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [initialId])

  const mark = (id: number, on: boolean) =>
    setBusy((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })

  const pick = async (t: NeTrack, openAfter = false) => {
    mark(t.id, true)
    try {
      const song = await toSong(t)
      add(song)
      if (openAfter) setSong(song.id)
    } catch (e: any) {
      setErr(`${t.name}：${e?.message ?? '导入失败'}`)
    } finally {
      mark(t.id, false)
    }
  }

  const todo = useMemo(
    () => (pl ? pl.tracks.filter((t) => !imported.has(`ne-${t.id}`)) : []),
    [pl, imported],
  )

  const pickAll = async () => {
    if (!todo.length || progress) return
    setErr('')
    setRetry([])
    // 一次最多导到曲库上限；歌词在 Rust/Node 侧并发批量拉取。
    const batch = todo.slice(0, MAX_BATCH)
    setProgress({ phase: 'lyrics', done: 0, total: batch.length })

    const result = await importTracks(batch, setProgress)
    setProgress(null)
    if (result.ok.length) {
      // 按歌单原序返回；首播曲就是最靠前的那首，不是最快返回的
      addMany(result.ok)
      setSong(result.ok[0].id)
    }
    if (result.failed.length) {
      setRetry(result.failed)
      setErr(`${result.failed.length} 首导入失败：${result.failed.slice(0, 3).map((t) => t.name).join('、')}${result.failed.length > 3 ? ' 等' : ''}`)
    }
  }

  const retryFailed = async () => {
    if (!retry.length || progress) return
    setErr('')
    setProgress({ phase: 'lyrics', done: 0, total: retry.length })
    const result = await importTracks(retry, setProgress)
    setProgress(null)
    if (result.ok.length) addMany(result.ok)
    setRetry(result.failed)
    if (result.failed.length) setErr(`仍有 ${result.failed.length} 首失败，可再次重试`)
  }

  const filtered = useMemo(() => {
    if (!pl) return []
    const q = query.trim().toLowerCase()
    if (!q) return pl.tracks
    return pl.tracks.filter(
      (t) => t.name.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q),
    )
  }, [pl, query])

  const list = useMemo(() => filtered.slice(0, visibleCount), [filtered, visibleCount])

  return createPortal(
    <div className="modal-mask" onClick={onClose}>
      <div className="modal glass" data-origin="center center" onClick={(e) => e.stopPropagation()}>
        <div className="modal__head">
          <div>
            <div className="modal__title">导入歌单</div>
            <div className="modal__desc">贴网易云歌单链接，歌词带官方时间轴</div>
          </div>
          <button className="modal__x" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </div>

        <div className="modal__row">
          <input
            ref={inputRef}
            className="modal__input"
            placeholder="分享文本 / 163cn.tv 短链 / 完整链接 / 歌单 ID"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load()}
          />
          <button className="modal__go" onClick={load} disabled={loading}>
            {loading ? '解析中' : '解析'}
          </button>
        </div>

        {progress && (
          <div className="modal__progress" role="status" aria-live="polite">
            <div className="modal__progress-head">
              <span>{phaseLabel[progress.phase]}</span>
              <span>
                {progress.done}/{progress.total}
                {progress.total ? ` · ${Math.round((progress.done / progress.total) * 100)}%` : ''}
              </span>
            </div>
            <div className="modal__progress-track">
              <i
                style={{
                  width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%`,
                }}
              />
            </div>
          </div>
        )}
        {err && <div className="modal__err">{err}</div>}
        {!!retry.length && !progress && (
          <button className="modal__all modal__retry" onClick={retryFailed}>
            重试失败的 {retry.length} 首
          </button>
        )}

        {pl && (
          <>
            <div className="modal__pl">
              {pl.cover ? (
                <img className="modal__cover" src={pl.cover} alt="" />
              ) : (
                <div className="modal__cover modal__cover--ph" />
              )}
              <div className="modal__plinfo">
                <div className="modal__plname">{pl.name}</div>
                <div className="modal__plmeta">
                  {pl.tracks.length} 首 · 已导入 {pl.tracks.length - todo.length}
                </div>
              </div>
              <button
                className="modal__all"
                onClick={pickAll}
                disabled={!todo.length || !!progress}
              >
                {progress
                  ? `导入中 ${progress.done}/${progress.total}`
                  : todo.length > MAX_BATCH
                    ? `导入前 ${MAX_BATCH} 首`
                    : '全部导入'}
              </button>
            </div>

            <div className="modal__search">
              <input
                className="modal__input modal__input--sm"
                placeholder="筛选歌名或歌手"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>

            <div className="modal__list">
              {list.map((t) => {
                const key = `ne-${t.id}`
                const has = imported.has(key)
                return (
                  <div key={t.id} className="track" data-has={has}>
                    <div className="track__main">
                      <span className="track__name">
                        {t.name}
                        {isVip(t.fee) && <em className="track__vip">VIP</em>}
                      </span>
                      <span className="track__artist">{t.artist}</span>
                    </div>
                    <span className="track__dur">{fmt(t.duration)}</span>
                    <button
                      className="track__add"
                      disabled={has || busy.has(t.id)}
                      onClick={() => pick(t, true)}
                    >
                      {has ? '已加入' : busy.has(t.id) ? '…' : '导入'}
                    </button>
                  </div>
                )
              })}
              {list.length === 0 && <div className="track__none">没有匹配的曲目</div>}
              {filtered.length > visibleCount && (
                <button
                  className="track__more"
                  onClick={() => setVisibleCount((n) => n + 80)}
                >
                  加载更多（还有 {filtered.length - visibleCount} 首）
                </button>
              )}
            </div>

            <div className="modal__tip">
              歌词来自网易云 LRC，时间轴即官方时间；押韵颜色由本地引擎按十三辙生成。
              标 <em className="track__vip">VIP</em> 的曲目会尝试多个音源，部分只能试听 30 秒；歌词照常可用。
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  )
}
