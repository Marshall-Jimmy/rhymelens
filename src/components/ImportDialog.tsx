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
import { isAbortError, throwIfAborted } from '../core/import/cancel'
import { useModalFocus } from './ui/useModalFocus'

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
  const boxRef = useRef<HTMLDivElement>(null)
  // 每次新请求都换 generation 并 abort 上一个：关闭弹窗或连续导入都不会被旧结果覆盖
  const genRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)

  const imported = useMemo(() => new Set(songs.map((s) => s.id)), [songs])

  const newTask = () => {
    genRef.current += 1
    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl
    return { gen: genRef.current, signal: ctrl.signal }
  }
  const alive = (gen: number) => gen === genRef.current && !abortRef.current?.signal.aborted
  const close = () => {
    genRef.current += 1
    abortRef.current?.abort()
    onClose()
  }

  useModalFocus(boxRef, close)
  useEffect(() => () => {
    genRef.current += 1
    abortRef.current?.abort()
  }, [])

  const load = async () => {
    const { gen, signal } = newTask()
    try {
      const id = await resolvePlaylistId(input, signal)
      throwIfAborted(signal)
      if (!id) {
        if (alive(gen)) setErr('没认出歌单 ID，贴分享文本、短链或纯数字都行')
        return
      }
      if (alive(gen)) {
        setErr('')
        setLoading(true)
      }
      const next = await fetchPlaylist(id, signal)
      if (!alive(gen)) return
      setPl(next)
      setVisibleCount(80)
      if (next.tracks.length === 0) setErr('这个歌单是空的，或被设成了私密')
    } catch (e: any) {
      if (isAbortError(e) || !alive(gen)) return
      setErr(e?.message ?? '拉取失败')
      setPl(null)
    } finally {
      if (alive(gen)) setLoading(false)
    }
  }

  // 从「我的歌单」带入时自动解析一次
  useEffect(() => {
    if (!initialId) return
    const { gen, signal } = newTask()
    setLoading(true)
    setErr('')
    fetchPlaylist(initialId, signal)
      .then((next) => {
        if (!alive(gen)) return
        setPl(next)
        setVisibleCount(80)
        if (!next.tracks.length) setErr('这个歌单是空的，或被设成了私密')
      })
      .catch((e: any) => {
        if (!isAbortError(e) && alive(gen)) setErr(e?.message ?? '拉取失败')
      })
      .finally(() => {
        if (alive(gen)) setLoading(false)
      })
    return () => {
      if (gen === genRef.current) abortRef.current?.abort()
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialId])

  const mark = (id: number, on: boolean) =>
    setBusy((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })

  const pick = async (t: NeTrack, openAfter = false) => {
    const { gen, signal } = newTask()
    mark(t.id, true)
    try {
      const song = await toSong(t, undefined, signal)
      throwIfAborted(signal)
      if (!alive(gen)) return
      const { accepted } = add(song)
      if (openAfter && accepted[0]) setSong(accepted[0].id)
    } catch (e: any) {
      if (isAbortError(e) || !alive(gen)) return
      setErr(`${t.name}：${e?.message ?? '导入失败'}`)
    } finally {
      mark(t.id, false)
    }
  }

  const todo = useMemo(
    () => (pl ? pl.tracks.filter((t) => !imported.has(`ne-${t.id}`)) : []),
    [pl, imported],
  )

  const runImport = async (batch: NeTrack[]) => {
    const { gen, signal } = newTask()
    setErr('')
    setRetry([])
    setProgress({ phase: 'lyrics', done: 0, total: batch.length })
    try {
      const result = await importTracks(batch, (p) => {
        if (alive(gen)) setProgress(p)
      }, signal)
      throwIfAborted(signal)
      if (!alive(gen)) return
      setProgress(null)
      if (result.ok.length) {
        const { accepted } = addMany(result.ok)
        // Only select a song that actually made it into the library.
        if (alive(gen) && accepted[0]) setSong(accepted[0].id)
      }
      if (result.failed.length) {
        setRetry(result.failed)
        setErr(`${result.failed.length} 首导入失败：${result.failed.slice(0, 3).map((t) => t.name).join('、')}${result.failed.length > 3 ? ' 等' : ''}`)
      } else if (result.pendingLyric.length) {
        setErr(`${result.pendingLyric.length} 首已导入但歌词待补齐（上游暂时拿不到，可稍后重新导入）`)
      }
    } catch (e: any) {
      if (!isAbortError(e) && alive(gen)) {
        setErr(e?.message ?? '导入失败')
        setProgress(null)
      }
    }
  }

  const pickAll = async () => {
    if (!todo.length || progress) return
    await runImport(todo.slice(0, MAX_BATCH))
  }

  const retryFailed = async () => {
    if (!retry.length || progress) return
    await runImport(retry)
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
    <div className="modal-mask" onClick={close}>
      <div ref={boxRef} className="modal glass" data-origin="center center" role="dialog" aria-modal="true" aria-label="导入歌单" onClick={(e) => e.stopPropagation()} tabIndex={-1}>
        <div className="modal__head">
          <div>
            <div className="modal__title">导入歌单</div>
            <div className="modal__desc">贴网易云歌单链接，歌词带官方时间轴</div>
          </div>
          <button className="modal__x" onClick={close} aria-label="关闭">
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
